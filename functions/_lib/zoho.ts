import type { InquiryPayload } from "../../components/inquiry-options";
import { UPSTREAM_TIMEOUT_MS, type Env, type TargetOutcome } from "./types";

const DEFAULT_ACCOUNTS_URL = "https://accounts.zoho.com";
const DEFAULT_API_DOMAIN = "https://www.zohoapis.com";
/** 만료 5분 전이면 미리 갱신 */
const REFRESH_MARGIN_MS = 5 * 60 * 1000;
const KV_KEY = "zoho_access_token";
const KV_TTL_SECONDS = 3300;

/** Zoho 호출 실패 — code만 로그에 남긴다(개인정보 없음). */
export class ZohoError extends Error {
  constructor(
    public code: string,
    public httpStatus?: number,
  ) {
    super(code);
    this.name = "ZohoError";
  }
}

/** ZOHO_* 비밀 값이 모두 설정되어 있는가. 없으면 Zoho는 건너뛴다(롤아웃 안전장치). */
export function isZohoConfigured(env: Env): boolean {
  return Boolean(env.ZOHO_CLIENT_ID && env.ZOHO_CLIENT_SECRET && env.ZOHO_REFRESH_TOKEN);
}

/* ------------------------------------------------------------- 액세스 토큰 */

type CachedToken = { token: string; expiresAt: number };
/** isolate(모듈) 단위 캐시 */
let memoryToken: CachedToken | null = null;

function isFresh(t: CachedToken | null): t is CachedToken {
  return !!t && t.expiresAt - Date.now() > REFRESH_MARGIN_MS;
}

async function dropCachedToken(env: Env): Promise<void> {
  memoryToken = null;
  if (env.ZOHO_TOKEN_KV) {
    try {
      await env.ZOHO_TOKEN_KV.delete(KV_KEY);
    } catch {
      /* 캐시 삭제 실패는 무시 */
    }
  }
}

export async function getAccessToken(env: Env): Promise<string> {
  if (isFresh(memoryToken)) return memoryToken.token;

  if (env.ZOHO_TOKEN_KV) {
    try {
      const cached = await env.ZOHO_TOKEN_KV.get<CachedToken>(KV_KEY, "json");
      if (isFresh(cached)) {
        memoryToken = cached;
        return cached.token;
      }
    } catch {
      /* KV 오류 시 그냥 새로 발급 */
    }
  }

  const accounts = (env.ZOHO_ACCOUNTS_URL || DEFAULT_ACCOUNTS_URL).replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetch(`${accounts}/oauth/v2/token`, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: env.ZOHO_CLIENT_ID ?? "",
        client_secret: env.ZOHO_CLIENT_SECRET ?? "",
        refresh_token: env.ZOHO_REFRESH_TOKEN ?? "",
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    throw new ZohoError(`token_${networkCode(err)}`);
  }

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
  };
  if (!res.ok || !data.access_token) {
    // 예: invalid_client, invalid_code (리프레시 토큰 무효)
    throw new ZohoError(`token_${data.error ?? "refresh_failed"}`, res.status);
  }

  const token: CachedToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  memoryToken = token;
  if (env.ZOHO_TOKEN_KV) {
    try {
      await env.ZOHO_TOKEN_KV.put(KV_KEY, JSON.stringify(token), {
        expirationTtl: KV_TTL_SECONDS,
      });
    } catch {
      /* 캐시 저장 실패는 무시 */
    }
  }
  return token.token;
}

/* ------------------------------------------------------------- 리드 매핑 */

/** 폼 → Zoho Leads 필드(API 이름). 빈 값은 보내지 않는다. */
export function toZohoLead(input: InquiryPayload): Record<string, unknown> {
  const description = [
    input.message,
    input.referral && `How did you hear about us: ${input.referral}`,
    "Source: gemiso.com Contact form",
  ]
    .filter(Boolean)
    .join("\n\n");

  const lead: Record<string, unknown> = {
    First_Name: input.firstName,
    Last_Name: input.lastName,
    Company: input.company,
    Email: input.email,
    Phone: input.phone,
    Street: input.address?.street,
    City: input.address?.city,
    State: input.address?.state,
    Zip_Code: input.address?.zip,
    Country: input.address?.country,
    Solutions_of_Interest: input.solutions.length ? input.solutions : undefined,
    TimeLine: input.timeline,
    Inquiry_Type: input.inquiryType,
    Description: description,
  };
  for (const k of Object.keys(lead)) {
    if (lead[k] === undefined || lead[k] === "") delete lead[k];
  }
  return lead;
}

/* ------------------------------------------------------------- upsert */

type UpsertResponse = {
  code?: string;
  data?: Array<{
    code?: string;
    action?: "insert" | "update";
    details?: { id?: string };
    status?: string;
  }>;
};

/** Leads upsert (중복 판정: Email). 토큰 만료 시 1회 갱신 후 재시도. */
export async function upsertLead(
  env: Env,
  input: InquiryPayload,
): Promise<{ action: string; id: string }> {
  const api = (env.ZOHO_API_DOMAIN || DEFAULT_API_DOMAIN).replace(/\/+$/, "");
  const body = JSON.stringify({
    data: [toZohoLead(input)],
    duplicate_check_fields: ["Email"],
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getAccessToken(env);
    let res: Response;
    try {
      res = await fetch(`${api}/crm/v8/Leads/upsert`, {
        method: "POST",
        headers: {
          Authorization: `Zoho-oauthtoken ${token}`,
          "Content-Type": "application/json",
        },
        body,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch (err) {
      throw new ZohoError(`upsert_${networkCode(err)}`);
    }

    const data = (await res.json().catch(() => ({}))) as UpsertResponse;
    const row = data.data?.[0];
    const code = row?.code ?? data.code ?? "unknown";

    if ((res.status === 401 || code === "INVALID_TOKEN") && attempt === 0) {
      await dropCachedToken(env);
      continue;
    }
    if (res.ok && row?.code === "SUCCESS") {
      return { action: row.action ?? "unknown", id: row.details?.id ?? "" };
    }
    throw new ZohoError(code, res.status);
  }
  throw new ZohoError("INVALID_TOKEN", 401);
}

/** 핸들러용 래퍼 — 예외 대신 결과 객체로. */
export async function sendToZoho(env: Env, input: InquiryPayload): Promise<TargetOutcome> {
  if (!isZohoConfigured(env)) return { status: "skipped", code: "zoho_not_configured" };
  try {
    const { action } = await upsertLead(env, input);
    return { status: "ok", detail: action };
  } catch (err) {
    if (err instanceof ZohoError) {
      return { status: "fail", code: err.code, httpStatus: err.httpStatus };
    }
    return { status: "fail", code: "unexpected" };
  }
}

function networkCode(err: unknown): string {
  if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
    return "timeout";
  }
  return "network_error";
}
