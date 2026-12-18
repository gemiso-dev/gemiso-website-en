/**
 * 문의 폼 공용 데이터 — 브라우저 폼(InquiryForm)과 Cloudflare Pages Function
 * (functions/api/inquiry.ts)이 함께 쓰는 단일 소스.
 *
 * 순수 데이터만 둔다: React·`@/` 별칭 import 금지(Functions 번들러가
 * 해석하지 못할 수 있다). 다른 모듈이 필요하면 상대 경로로 import한다.
 *
 * 주의: 선택형 옵션의 `value` 문자열은 구글폼 정의 및 Zoho CRM 픽리스트 값과
 * 바이트 단위로 일치해야 한다(em dash `—`, 가운뎃점 `·` 포함 — 다르면
 * 구글폼은 조용히 버리고 Zoho는 거부한다). 화면 표시는 `label`을 쓴다.
 * 구글폼·Zoho 필드를 수정하면 이 파일도 함께 갱신할 것.
 */

/* ------------------------------------------------------------- 구글폼 (백업) */

const GOOGLE_FORM_ID = "1FAIpQLSfnc3SXzc5kPrc_--P7fm2qXZmnNZ_eyqIFE3TvgY4KyHc9jg";

/** 구글폼 제출 엔드포인트. */
export const INQUIRY_FORM_ACTION = `https://docs.google.com/forms/d/e/${GOOGLE_FORM_ID}/formResponse`;

/** 구글폼 필드별 entry ID. */
export const INQUIRY_ENTRY = {
  /** 고객사명 */
  company: "entry.1074900279",
  /** 담당자 성함 (필수) — 구글폼은 이름 칸이 하나라 "이름 성"으로 합쳐 보낸다. */
  name: "entry.245811556",
  /** 연락처 (전화번호) */
  phone: "entry.726976256",
  /** 이메일 주소 (필수) */
  email: "entry.1891017430",
  /** 관심 있는 솔루션 분야 (체크박스, 복수) */
  solutions: "entry.422132355",
  /** 솔루션 도입 희망 시기 (객관식) */
  timeline: "entry.1350514734",
  /** 문의 상세 내용 (장문) — 주소는 이 칸 끝에 덧붙인다. */
  message: "entry.1634809982",
  /** 우리 서비스를 어떻게 알게 되셨나요? (드롭다운) */
  referral: "entry.1824020655",
} as const;

/* ------------------------------------------------------------- 선택형 옵션 */

/** 선택형 옵션 한 개 — label은 화면 표시용, value는 제출용 원본. */
export type InquiryOption = {
  label: string;
  value: string;
};

/** 관심 있는 솔루션 분야 (복수 선택). Zoho `Solutions_of_Interest`. */
export const INQUIRY_SOLUTIONS: InquiryOption[] = [
  { label: "Media Asset Management — Proxima", value: "Media Asset Management — Proxima" },
  { label: "Newsroom — Zodiac", value: "Newsroom — Zodiac" },
  { label: "Automated Playout — Talos", value: "Automated Playout — Talos" },
  // 현재 미취급 솔루션 — 숨김. 복구하려면 주석을 해제한다.
  // { label: "Radio — Emotion", value: "Radio — Emotion" },
  { label: "Audio File System — Gemiso Radio Live", value: "Audio File System — Gemiso Radio Live" },
  { label: "AI Technology — MAIA", value: "AI Technology — MAIA" },
  { label: "Content Archive — Stratos", value: "Content Archive — Stratos" },
  { label: "Content Distribution — Nexus", value: "Content Distribution — Nexus" },
  { label: "Live Production — Gemiso Live Studio", value: "Live Production — Gemiso Live Studio" },
  { label: "Broadcast Graphics — Vivid CG", value: "Broadcast Graphics — Vivid CG" },
];

/** 솔루션 도입 희망 시기 (단일 선택). Zoho `Timeline`. */
export const INQUIRY_TIMELINES: InquiryOption[] = [
  { label: "As soon as possible", value: "As soon as possible" },
  { label: "Within 1 month", value: "Within 1 month" },
  { label: "Within 3 months", value: "Within 3 months" },
  { label: "Not decided · gathering information", value: "Not decided · gathering information" },
];

/** 우리 서비스를 알게 된 경로 (드롭다운). Zoho에는 `Description`에 포함. */
export const INQUIRY_REFERRALS: InquiryOption[] = [
  { label: "Search engine (Google, etc.)", value: "Search engine (Google, etc.)" },
  { label: "Social media ads", value: "Social media ads" },
  { label: "Referral", value: "Referral" },
  { label: "Existing business partner", value: "Existing business partner" },
  { label: "Other", value: "Other" },
];

/** 문의 유형 (화면에 노출하지 않음, 프리셋으로 결정). Zoho `Inquiry_Type`. */
export const INQUIRY_TYPES = ["General Inquiry", "Free Trial Request"] as const;
export type InquiryType = (typeof INQUIRY_TYPES)[number];

/* ------------------------------------------------------------- 길이 제한 */

/** 필드별 최대 길이 — 폼의 maxLength와 서버 검증이 함께 쓴다. */
export const INQUIRY_LIMITS = {
  company: 100,
  firstName: 50,
  lastName: 50,
  email: 100,
  phone: 30,
  message: 3000,
  country: 60,
  street: 200,
  city: 60,
  state: 60,
  zip: 20,
} as const;

/* ------------------------------------------------------------- 제출 페이로드 */

/** 주소 (선택). */
export type InquiryAddress = {
  country?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
};

/** 브라우저 → POST /api/inquiry 로 보내는 JSON 본문. */
export type InquiryPayload = {
  company: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  address?: InquiryAddress;
  solutions: string[];
  timeline?: string;
  message?: string;
  referral?: string;
  inquiryType: InquiryType;
  turnstileToken?: string;
  /** 허니팟 — 사람은 비워 둔다. */
  website?: string;
};

/** 주소를 한 줄로: "street, city, state zip, country" (빈 칸은 생략). */
export function formatAddress(a: InquiryAddress | undefined): string {
  if (!a) return "";
  const stateZip = [a.state, a.zip].filter(Boolean).join(" ");
  return [a.street, a.city, stateZip, a.country].filter(Boolean).join(", ");
}

/**
 * 구글폼 formResponse 본문을 만든다 — 서버(백업 전송)와 브라우저(전환기 폴백)가 공용.
 * 이름은 "이름 성"으로 합치고, 주소는 문의 내용 끝에 `[Address] ...`로 덧붙인다.
 */
export function buildGoogleFormBody(p: InquiryPayload): URLSearchParams {
  const body = new URLSearchParams();
  body.append(INQUIRY_ENTRY.company, p.company);
  body.append(INQUIRY_ENTRY.name, `${p.firstName} ${p.lastName}`.trim());
  body.append(INQUIRY_ENTRY.email, p.email);
  if (p.phone) body.append(INQUIRY_ENTRY.phone, p.phone);
  p.solutions.forEach((v) => body.append(INQUIRY_ENTRY.solutions, v));
  if (p.timeline) body.append(INQUIRY_ENTRY.timeline, p.timeline);
  const address = formatAddress(p.address);
  const message = [p.message, address && `[Address] ${address}`]
    .filter(Boolean)
    .join("\n\n");
  if (message) body.append(INQUIRY_ENTRY.message, message);
  if (p.referral) body.append(INQUIRY_ENTRY.referral, p.referral);
  return body;
}
