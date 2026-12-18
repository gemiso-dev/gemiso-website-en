import type { Env } from "./types";

/**
 * CORS — 운영 사이트는 같은 오리진이라 필요 없고, 로컬 개발처럼
 * 다른 오리진에서 호출할 때만 ALLOWED_ORIGINS에 있는 오리진을 허용한다.
 *
 * 반환값:
 * - allowed=false → 403으로 거절
 * - headers → 모든 응답에 붙일 헤더(교차 오리진 허용 시에만 채워짐)
 */
export function checkOrigin(
  request: Request,
  env: Env,
): { allowed: boolean; headers: Record<string, string> } {
  const origin = request.headers.get("Origin");
  // Origin 없음(서버 간 호출·curl) 또는 같은 오리진 → CORS 불필요
  if (!origin || origin === new URL(request.url).origin) {
    return { allowed: true, headers: {} };
  }

  const allowList = (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!allowList.includes(origin)) {
    return { allowed: false, headers: { Vary: "Origin" } };
  }

  return {
    allowed: true,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    },
  };
}
