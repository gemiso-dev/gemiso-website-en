/**
 * 문의 폼 데이터 — 고객지원 페이지(/support) 문의 폼의 화면용 데이터.
 *
 * 제출 흐름: 브라우저 → POST /api/inquiry (Cloudflare Pages Function,
 * functions/api/inquiry.ts) → Zoho CRM(주) + 구글폼(백업)에 병렬 전송.
 * Zoho: 같은 이메일의 리드가 있으면 노트로 추가(덮어쓰지 않음), 없으면 새 리드 생성.
 *
 * 옵션 목록·구글폼 entry ID·길이 제한은 서버 검증과 공유해야 하므로
 * components/inquiry-options.ts 에 단일 소스로 두고 여기서 다시 내보낸다.
 */

import type { InquiryType } from "./inquiry-options";

export {
  INQUIRY_ENTRY,
  INQUIRY_FORM_ACTION,
  INQUIRY_LIMITS,
  INQUIRY_REFERRALS,
  INQUIRY_SOLUTIONS,
  INQUIRY_TIMELINES,
  buildGoogleFormBody,
} from "./inquiry-options";
export type { InquiryOption, InquiryPayload, InquiryType } from "./inquiry-options";

/**
 * URL `?interest=` 프리셋 — 다른 페이지에서 문의 폼을 미리 채워 열 때 쓴다.
 * 예: /support/?interest=live-studio-trial#inquiry (Live Studio 30일 무료 체험 요청)
 * `inquiryType`은 화면에 보이지 않고 Zoho `Inquiry_Type`으로만 전송된다.
 */
export const INQUIRY_PRESETS: Record<
  string,
  { solutions: string[]; message: string; inquiryType: InquiryType }
> = {
  "live-studio-trial": {
    solutions: ["Live Production — Gemiso Live Studio"],
    message: "[Free 30-Day Trial Request] I would like to request a free 30-day trial of Gemiso Live Studio.",
    inquiryType: "Free Trial Request",
  },
};

/** 프리셋이 없을 때의 문의 유형. */
export const DEFAULT_INQUIRY_TYPE: InquiryType = "General Inquiry";

/** 제출 엔드포인트 — 운영은 같은 오리진. 로컬·비 Cloudflare 호스트에서만 환경 변수로 지정. */
export const INQUIRY_ENDPOINT =
  process.env.NEXT_PUBLIC_INQUIRY_ENDPOINT || "/api/inquiry";

/** Cloudflare Turnstile 사이트 키(공개값). 비어 있으면 위젯을 띄우지 않는다. */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "";
