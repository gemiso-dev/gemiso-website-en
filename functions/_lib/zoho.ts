import { formatAddress, type InquiryPayload } from "../../components/inquiry-options";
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

/* ------------------------------------------------------------- API 호출 공통 */

/**
 * 인증 헤더를 붙여 Zoho CRM API를 호출한다. 401 / INVALID_TOKEN이면
 * 캐시된 토큰을 버리고 1회만 갱신·재시도한다. 204(검색 결과 없음)는 body=null.
 */
async function zohoFetch(
  env: Env,
  step: string,
  path: string,
  init: { method: "GET" | "POST"; body?: unknown },
): Promise<{ status: number; body: ZohoResponse | null }> {
  const api = (env.ZOHO_API_DOMAIN || DEFAULT_API_DOMAIN).replace(/\/+$/, "");
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getAccessToken(env);
    let res: Response;
    try {
      res = await fetch(`${api}${path}`, {
        method: init.method,
        headers: {
          Authorization: `Zoho-oauthtoken ${token}`,
          ...(init.body ? { "Content-Type": "application/json" } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch (err) {
      throw new ZohoError(`${step}_${networkCode(err)}`);
    }
    if (res.status === 204) return { status: 204, body: null };

    const body = (await res.json().catch(() => ({}))) as ZohoResponse;
    const code = body.data?.[0]?.code ?? body.code;
    if ((res.status === 401 || code === "INVALID_TOKEN") && attempt === 0) {
      await dropCachedToken(env);
      continue;
    }
    return { status: res.status, body };
  }
  throw new ZohoError(`${step}_INVALID_TOKEN`, 401);
}

type ZohoResponse = {
  code?: string;
  data?: Array<{
    id?: string;
    code?: string;
    details?: { id?: string };
    status?: string;
  }>;
};

/** 쓰기 응답(insert·note)에서 성공 여부 확인 후 생성된 id를 돌려준다. */
function expectSuccess(step: string, r: { status: number; body: ZohoResponse | null }): string {
  const row = r.body?.data?.[0];
  if (r.status >= 200 && r.status < 300 && row?.code === "SUCCESS") {
    return row.details?.id ?? "";
  }
  throw new ZohoError(`${step}_${row?.code ?? r.body?.code ?? "unknown"}`, r.status);
}

/* ------------------------------------------------------------- 리드 처리 */

/** 이메일로 기존 리드(미전환)를 찾는다. 없으면 null. */
export async function findLeadByEmail(env: Env, email: string): Promise<string | null> {
  const r = await zohoFetch(env, "search", `/crm/v8/Leads/search?email=${encodeURIComponent(email)}`, {
    method: "GET",
  });
  if (r.status === 204) return null;
  if (r.status >= 200 && r.status < 300) return r.body?.data?.[0]?.id ?? null;
  throw new ZohoError(`search_${r.body?.code ?? "unknown"}`, r.status);
}

/** 새 문의 내용 전체를 노트 본문으로 — 기존 리드의 필드는 건드리지 않는다. */
export function toInquiryNote(input: InquiryPayload): { title: string; content: string } {
  const address = formatAddress(input.address);
  const lines = [
    `Name: ${input.firstName} ${input.lastName}`,
    `Company: ${input.company}`,
    `Email: ${input.email}`,
    input.phone && `Phone: ${input.phone}`,
    address && `Address: ${address}`,
    input.solutions.length > 0 && `Solutions of Interest: ${input.solutions.join(", ")}`,
    input.timeline && `Timeline: ${input.timeline}`,
    `Inquiry Type: ${input.inquiryType}`,
    input.referral && `How did you hear about us: ${input.referral}`,
  ].filter(Boolean);
  const content = [lines.join("\n"), input.message, "Source: gemiso.com Contact form"]
    .filter(Boolean)
    .join("\n\n");
  return { title: `New website inquiry (${input.inquiryType})`, content };
}

async function addNoteToLead(env: Env, leadId: string, input: InquiryPayload): Promise<string> {
  const note = toInquiryNote(input);
  const r = await zohoFetch(env, "note", "/crm/v8/Notes", {
    method: "POST",
    body: {
      data: [
        {
          Note_Title: note.title,
          Note_Content: note.content,
          Parent_Id: { module: { api_name: "Leads" }, id: leadId },
        },
      ],
    },
  });
  return expectSuccess("note", r);
}

async function insertLead(env: Env, input: InquiryPayload): Promise<string> {
  const r = await zohoFetch(env, "insert", "/crm/v8/Leads", {
    method: "POST",
    body: { data: [toZohoLead(input)] },
  });
  return expectSuccess("insert", r);
}

/**
 * 이메일이 같은 리드가 있으면 그 리드에 노트로 문의를 추가하고(덮어쓰지 않음),
 * 없으면 새 리드를 만든다.
 * 참고: Zoho 검색 색인은 약간 늦을 수 있어, 같은 이메일로 몇 초 안에 연달아
 * 제출하면 드물게 리드가 2개 생길 수 있다(덮어쓰기는 일어나지 않음).
 */
export async function submitToZoho(
  env: Env,
  input: InquiryPayload,
): Promise<{ action: "insert" | "note"; id: string }> {
  const existing = await findLeadByEmail(env, input.email);
  if (existing) {
    return { action: "note", id: await addNoteToLead(env, existing, input) };
  }
  return { action: "insert", id: await insertLead(env, input) };
}

/** 핸들러용 래퍼 — 예외 대신 결과 객체로. */
export async function sendToZoho(env: Env, input: InquiryPayload): Promise<TargetOutcome> {
  if (!isZohoConfigured(env)) return { status: "skipped", code: "zoho_not_configured" };
  try {
    const { action } = await submitToZoho(env, input);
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
