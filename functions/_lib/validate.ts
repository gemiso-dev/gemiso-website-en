import {
  INQUIRY_LIMITS,
  INQUIRY_REFERRALS,
  INQUIRY_SOLUTIONS,
  INQUIRY_TIMELINES,
  INQUIRY_TYPES,
  type InquiryAddress,
  type InquiryPayload,
  type InquiryType,
} from "../../components/inquiry-options";

const SOLUTION_VALUES = new Set(INQUIRY_SOLUTIONS.map((o) => o.value));
const TIMELINE_VALUES = new Set(INQUIRY_TIMELINES.map((o) => o.value));
const REFERRAL_VALUES = new Set(INQUIRY_REFERRALS.map((o) => o.value));
const TYPE_VALUES = new Set<string>(INQUIRY_TYPES);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 한 줄 필드: 제어 문자·줄바꿈을 공백으로 바꾸고 연속 공백 정리 + trim. */
function singleLine(v: unknown): string {
  if (typeof v !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001F\u007F\u2028\u2029]+/g, " ").replace(/ {2,}/g, " ").trim();
}

/**
 * 옵션 값: 구글폼 옵션 중 이중 공백이 들어간 것이 있어 공백을 접지 않는다.
 * 허용 목록과 바이트 단위로 비교하므로 정규화하지 않고 trim만 한다.
 */
function optionValue(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** 여러 줄 필드: 줄바꿈·탭은 남기고 나머지 제어 문자 제거. */
function multiLine(v: unknown): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
    .trim();
}

export type ValidationResult =
  | { ok: true; value: InquiryPayload }
  | { ok: false; fields: string[] };

/** 서버가 최종 검증 기준이다. 알 수 없는 선택 값은 전달하지 않고 거절한다. */
export function validateInquiry(raw: unknown): ValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, fields: ["body"] };
  }
  const r = raw as Record<string, unknown>;
  const bad: string[] = [];
  const L = INQUIRY_LIMITS;

  const text = (key: keyof typeof L, required: boolean): string => {
    const v = singleLine(r[key]);
    if ((required && !v) || v.length > L[key]) bad.push(key);
    return v;
  };

  const company = text("company", true);
  const firstName = text("firstName", true);
  const lastName = text("lastName", true);
  const email = text("email", true);
  if (email && !EMAIL_RE.test(email)) bad.push("email");
  const phone = text("phone", false);

  const message = multiLine(r.message);
  if (message.length > L.message) bad.push("message");

  // 주소 (선택)
  let address: InquiryAddress | undefined;
  if (r.address !== undefined && r.address !== null) {
    if (typeof r.address !== "object" || Array.isArray(r.address)) {
      bad.push("address");
    } else {
      const a = r.address as Record<string, unknown>;
      const part = (key: "country" | "street" | "city" | "state" | "zip") => {
        const v = singleLine(a[key]);
        if (v.length > L[key]) bad.push(`address.${key}`);
        return v || undefined;
      };
      const candidate: InquiryAddress = {
        country: part("country"),
        street: part("street"),
        city: part("city"),
        state: part("state"),
        zip: part("zip"),
      };
      if (Object.values(candidate).some(Boolean)) address = candidate;
    }
  }

  // 선택형
  let solutions: string[] = [];
  if (r.solutions !== undefined) {
    if (!Array.isArray(r.solutions) || r.solutions.length > SOLUTION_VALUES.size) {
      bad.push("solutions");
    } else {
      solutions = [...new Set(r.solutions.map(optionValue))];
      if (solutions.some((v) => !SOLUTION_VALUES.has(v))) bad.push("solutions");
    }
  }

  const timeline = optionValue(r.timeline);
  if (timeline && !TIMELINE_VALUES.has(timeline)) bad.push("timeline");

  const referral = optionValue(r.referral);
  if (referral && !REFERRAL_VALUES.has(referral)) bad.push("referral");

  const inquiryType = optionValue(r.inquiryType) || "General Inquiry";
  if (!TYPE_VALUES.has(inquiryType)) bad.push("inquiryType");

  if (bad.length) return { ok: false, fields: [...new Set(bad)] };

  return {
    ok: true,
    value: {
      company,
      firstName,
      lastName,
      email,
      phone: phone || undefined,
      address,
      solutions,
      timeline: timeline || undefined,
      message: message || undefined,
      referral: referral || undefined,
      inquiryType: inquiryType as InquiryType,
      turnstileToken: typeof r.turnstileToken === "string" ? r.turnstileToken : undefined,
    },
  };
}
