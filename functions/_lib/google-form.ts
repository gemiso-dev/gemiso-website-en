import {
  INQUIRY_FORM_ACTION,
  buildGoogleFormBody,
  type InquiryPayload,
} from "../../components/inquiry-options";
import { UPSTREAM_TIMEOUT_MS, type TargetOutcome } from "./types";

/**
 * 구글폼(백업)으로 서버에서 전송한다. 브라우저와 달리 상태 코드를 볼 수 있다.
 * 정상 제출은 200(또는 리다이렉트)이므로 2xx·3xx를 성공으로 본다.
 */
export async function sendToGoogleForm(input: InquiryPayload): Promise<TargetOutcome> {
  try {
    const res = await fetch(INQUIRY_FORM_ACTION, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: buildGoogleFormBody(input),
      redirect: "manual",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (res.status >= 200 && res.status < 400) {
      return { status: "ok", detail: String(res.status) };
    }
    return { status: "fail", code: "http_error", httpStatus: res.status };
  } catch (err) {
    return { status: "fail", code: errorCode(err) };
  }
}

function errorCode(err: unknown): string {
  if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
    return "timeout";
  }
  return "network_error";
}
