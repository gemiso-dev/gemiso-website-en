/** Cloudflare Pages 환경 변수·바인딩 (Settings → Environment variables). */
export interface Env {
  /** secret */
  ZOHO_CLIENT_ID?: string;
  /** secret */
  ZOHO_CLIENT_SECRET?: string;
  /** secret */
  ZOHO_REFRESH_TOKEN?: string;
  /** 기본 https://accounts.zoho.com (US 데이터센터) */
  ZOHO_ACCOUNTS_URL?: string;
  /** 기본 https://www.zohoapis.com */
  ZOHO_API_DOMAIN?: string;
  /** secret — 비어 있으면 캡차 검증을 건너뛴다(개발용). */
  TURNSTILE_SECRET_KEY?: string;
  /** 쉼표 구분. 예: https://www.gemiso.com,http://localhost:3000 */
  ALLOWED_ORIGINS?: string;
  /** 선택 — 액세스 토큰 캐시 (isolate 간 공유) */
  ZOHO_TOKEN_KV?: KVNamespace;
}

/** 대상별 전송 결과. skipped = 설정이 없어 호출하지 않음(실패 아님). */
export type TargetOutcome =
  | { status: "ok"; detail?: string }
  | { status: "fail"; code: string; httpStatus?: number }
  | { status: "skipped"; code: string };

/** 외부 호출 1건당 타임아웃. */
export const UPSTREAM_TIMEOUT_MS = 8000;
