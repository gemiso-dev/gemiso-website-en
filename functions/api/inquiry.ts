/**
 * POST /api/inquiry — 문의 폼 제출 (Cloudflare Pages Function).
 *
 * 1. CORS(교차 오리진 호출일 때만) → 2. JSON 파싱·허니팟·검증 → 3. Turnstile
 * → 4. Zoho CRM(주)·구글폼(백업)에 병렬 전송 → 5. 결과 매트릭스에 따라 응답.
 *
 * 둘 중 하나라도 접수되면 200. 둘 다 실패해야 502(이때 브라우저는 mailto 안내).
 * ZOHO_* 가 설정되지 않았으면 Zoho는 건너뛰고(실패 아님) 구글폼만으로 동작한다.
 * 로그에는 결과 코드만 남기고 이름·이메일·본문 등 개인정보는 절대 남기지 않는다.
 */

import { checkOrigin } from "../_lib/cors";
import { sendToGoogleForm } from "../_lib/google-form";
import { verifyTurnstile } from "../_lib/turnstile";
import type { Env, TargetOutcome } from "../_lib/types";
import { validateInquiry } from "../_lib/validate";
import { sendToZoho } from "../_lib/zoho";

const MAX_BODY_BYTES = 20 * 1024;

function json(status: number, body: unknown, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });
}

function settled(r: PromiseSettledResult<TargetOutcome>): TargetOutcome {
  return r.status === "fulfilled" ? r.value : { status: "fail", code: "unexpected" };
}

export const onRequestOptions: PagesFunction<Env> = ({ request, env }) => {
  const cors = checkOrigin(request, env);
  if (!cors.allowed) return new Response(null, { status: 403, headers: cors.headers });
  return new Response(null, { status: 204, headers: cors.headers });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const rid = (request.headers.get("CF-Ray") ?? crypto.randomUUID()).slice(0, 16);
  const cors = checkOrigin(request, env);
  if (!cors.allowed) return json(403, { ok: false, error: "origin" }, cors.headers);
  const h = cors.headers;

  // 본문: JSON만, 크기 제한
  const contentType = request.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return json(415, { ok: false, error: "invalid" }, h);
  }
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (declared > MAX_BODY_BYTES) return json(413, { ok: false, error: "invalid" }, h);
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    return json(413, { ok: false, error: "invalid" }, h);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return json(400, { ok: false, error: "invalid", fields: ["body"] }, h);
  }

  // 허니팟: 봇이면 아무 데도 보내지 않고 성공처럼 응답
  const honeypot = (raw as { website?: unknown } | null)?.website;
  if (typeof honeypot === "string" && honeypot.trim()) {
    console.log(JSON.stringify({ rid, outcome: "honeypot" }));
    return json(200, { ok: true }, h);
  }

  const result = validateInquiry(raw);
  if (!result.ok) {
    console.log(JSON.stringify({ rid, outcome: "invalid", fields: result.fields }));
    return json(400, { ok: false, error: "invalid", fields: result.fields }, h);
  }
  const input = result.value;

  if (env.TURNSTILE_SECRET_KEY) {
    const passed = await verifyTurnstile(
      env.TURNSTILE_SECRET_KEY,
      input.turnstileToken,
      request.headers.get("CF-Connecting-IP"),
    );
    if (!passed) {
      console.log(JSON.stringify({ rid, outcome: "captcha_failed" }));
      return json(403, { ok: false, error: "captcha" }, h);
    }
  }

  const [zohoRes, googleRes] = await Promise.allSettled([
    sendToZoho(env, input),
    sendToGoogleForm(input),
  ]);
  const zoho = settled(zohoRes);
  const google = settled(googleRes);
  const delivered = zoho.status === "ok" || google.status === "ok";

  console.log(
    JSON.stringify({ rid, outcome: delivered ? "delivered" : "upstream_failed", zoho, google }),
  );

  if (!delivered) return json(502, { ok: false, error: "upstream" }, h);
  return json(200, { ok: true }, h);
};
