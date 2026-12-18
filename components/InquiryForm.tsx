"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { COMPANY } from "@/components/site-config";
import {
  DEFAULT_INQUIRY_TYPE,
  INQUIRY_ENDPOINT,
  INQUIRY_FORM_ACTION,
  INQUIRY_LIMITS,
  INQUIRY_PRESETS,
  INQUIRY_REFERRALS,
  INQUIRY_SOLUTIONS,
  INQUIRY_TIMELINES,
  TURNSTILE_SITE_KEY,
  buildGoogleFormBody,
  type InquiryPayload,
  type InquiryType,
} from "@/components/inquiry-data";

type Status = "idle" | "sending" | "done" | "error";
type ErrorKind = "upstream" | "invalid" | "captcha";

/* ------------------------------------------------------------- Turnstile */

type TurnstileApi = {
  render: (
    el: HTMLElement,
    opts: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let turnstileLoader: Promise<TurnstileApi> | null = null;

/** 스크립트를 한 번만 지연 로드한다. */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!turnstileLoader) {
    turnstileLoader = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = TURNSTILE_SRC;
      s.async = true;
      s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject());
      s.onerror = () => {
        turnstileLoader = null;
        reject();
      };
      document.head.appendChild(s);
    });
  }
  return turnstileLoader;
}

/* ------------------------------------------------------------- 전환기 폴백 */

// TODO(remove after Zoho rollout is stable): 함수(/api/inquiry)가 배포되지 않았거나
// 5xx·네트워크 오류일 때 예전처럼 브라우저에서 구글폼으로 직접 보낸다(no-cors,
// 응답을 읽을 수 없어 예외가 없으면 성공으로 본다). 함수는 두 대상이 모두 실패할
// 때만 5xx를 주므로, 이 폴백이 구글폼에 중복을 만들지 않는다.
async function legacyGooglePost(payload: InquiryPayload): Promise<boolean> {
  try {
    await fetch(INQUIRY_FORM_ACTION, {
      method: "POST",
      mode: "no-cors",
      body: buildGoogleFormBody(payload),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * 문의 폼 — 화면은 사이트 디자인 그대로, 제출은 POST /api/inquiry
 * (Cloudflare Pages Function → Zoho CRM + 구글폼 백업).
 * 함수가 실제 결과를 돌려주므로 2xx만 성공으로 처리한다.
 */
export default function InquiryForm() {
  const [solutions, setSolutions] = useState<string[]>([]);
  const [timeline, setTimeline] = useState("");
  const [inquiryType, setInquiryType] = useState<InquiryType>(DEFAULT_INQUIRY_TYPE);
  const [addressOpen, setAddressOpen] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [errorKind, setErrorKind] = useState<ErrorKind>("upstream");
  const [token, setToken] = useState("");
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const turnstileRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);

  const turnstileActive = Boolean(TURNSTILE_SITE_KEY);
  const done = status === "done";

  // ?interest= 프리셋으로 관심 솔루션 · 문의 내용 · 문의 유형을 미리 채운다(정적 export라 마운트 후 URL을 읽음).
  useEffect(() => {
    const key = new URLSearchParams(window.location.search).get("interest");
    const preset = key ? INQUIRY_PRESETS[key] : undefined;
    if (!preset) return;
    setSolutions(preset.solutions);
    setInquiryType(preset.inquiryType);
    if (messageRef.current && !messageRef.current.value) {
      messageRef.current.value = preset.message;
    }
  }, []);

  // Turnstile 위젯 — 사이트 키가 있을 때만 지연 로드해 렌더링
  useEffect(() => {
    if (!turnstileActive || done) return;
    let cancelled = false;
    loadTurnstile()
      .then((ts) => {
        if (cancelled || !turnstileRef.current || widgetId.current) return;
        widgetId.current = ts.render(turnstileRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: (t) => setToken(t),
          "expired-callback": () => setToken(""),
          "error-callback": () => setToken(""),
        });
      })
      .catch(() => {
        /* 스크립트 로드 실패 — 버튼은 비활성 상태로 남고, 오류 안내의 mailto로 연락 가능 */
      });
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) {
        window.turnstile.remove(widgetId.current);
        widgetId.current = null;
      }
    };
  }, [turnstileActive, done]);

  /** 토큰은 1회용 — 실패 후 다시 받는다. */
  const resetTurnstile = useCallback(() => {
    setToken("");
    if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
  }, []);

  function toggleSolution(value: string) {
    setSolutions((prev) =>
      prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value],
    );
  }

  function fail(kind: ErrorKind) {
    setErrorKind(kind);
    setStatus("error");
    resetTurnstile();
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (status === "sending") return;
    if (turnstileActive && !token) return;

    const data = new FormData(e.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "").trim();

    // 허니팟(봇 차단): 숨겨진 칸이 채워져 있으면 보내지 않고 조용히 성공 처리
    if (field("website")) {
      setStatus("done");
      return;
    }

    const address = {
      country: field("country"),
      street: field("street"),
      city: field("city"),
      state: field("state"),
      zip: field("zip"),
    };
    const hasAddress = Object.values(address).some(Boolean);

    const payload: InquiryPayload = {
      company: field("company"),
      firstName: field("firstName"),
      lastName: field("lastName"),
      email: field("email"),
      phone: field("phone") || undefined,
      address: hasAddress ? address : undefined,
      solutions,
      timeline: timeline || undefined,
      message: field("message") || undefined,
      referral: field("referral") || undefined,
      inquiryType,
      turnstileToken: token || undefined,
      website: "",
    };

    setStatus("sending");
    let res: Response | null = null;
    try {
      res = await fetch(INQUIRY_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch {
      res = null; // 네트워크 오류 → 폴백
    }

    if (res?.ok) {
      setStatus("done");
      return;
    }

    // 4xx는 입력·캡차 문제 → 폴백하지 않는다.
    // 단 404·405는 함수가 아직 배포되지 않은 경우(정적 호스트가 응답)라 폴백 대상.
    const endpointMissing = res?.status === 404 || res?.status === 405;
    if (res && res.status >= 400 && res.status < 500 && !endpointMissing) {
      fail(res.status === 403 ? "captcha" : "invalid");
      return;
    }

    // 네트워크 오류·404·405·5xx → 구글폼 직접 전송(전환기 폴백)
    if (await legacyGooglePost(payload)) {
      setStatus("done");
    } else {
      fail("upstream");
    }
  }

  if (done) {
    return (
      <div className="inq-done" role="status">
        <span className="inq-done__mark" aria-hidden>
          ✓
        </span>
        <h3 className="inq-done__title">Your inquiry has been received</h3>
        <p className="inq-done__desc">
          We will review your message and get back to you within 24 hours on
          business days.
        </p>
      </div>
    );
  }

  const L = INQUIRY_LIMITS;

  return (
    <form className="inq-form" onSubmit={handleSubmit}>
      {/* Honeypot — invisible to people. If a bot fills it, the submit is dropped. */}
      <div className="inq-hp" aria-hidden="true">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div className="inq-field">
        <label className="inq-label" htmlFor="inq-first-name">
          First Name <span className="inq-req">*</span>
        </label>
        <input
          id="inq-first-name"
          name="firstName"
          className="inq-input"
          required
          maxLength={L.firstName}
          placeholder="First name"
          autoComplete="given-name"
        />
      </div>

      <div className="inq-field">
        <label className="inq-label" htmlFor="inq-last-name">
          Last Name <span className="inq-req">*</span>
        </label>
        <input
          id="inq-last-name"
          name="lastName"
          className="inq-input"
          required
          maxLength={L.lastName}
          placeholder="Last name"
          autoComplete="family-name"
        />
      </div>

      <div className="inq-field">
        <label className="inq-label" htmlFor="inq-company">
          Company Name <span className="inq-req">*</span>
        </label>
        <input
          id="inq-company"
          name="company"
          className="inq-input"
          required
          maxLength={L.company}
          placeholder="Company or organization"
          autoComplete="organization"
        />
      </div>

      <div className="inq-field">
        <label className="inq-label" htmlFor="inq-email">
          Email Address <span className="inq-req">*</span>
        </label>
        <input
          id="inq-email"
          name="email"
          type="email"
          className="inq-input"
          required
          maxLength={L.email}
          placeholder="name@company.com"
          autoComplete="email"
        />
      </div>

      <div className="inq-field">
        <label className="inq-label" htmlFor="inq-phone">
          Phone
        </label>
        <input
          id="inq-phone"
          name="phone"
          type="tel"
          className="inq-input"
          maxLength={L.phone}
          placeholder="+1 555 000 0000"
          autoComplete="tel"
        />
      </div>

      <div className="inq-field inq-disclosure">
        <button
          type="button"
          className="inq-disclosure__btn"
          aria-expanded={addressOpen}
          aria-controls="inq-address"
          onClick={() => setAddressOpen((v) => !v)}
        >
          <span className="inq-disclosure__icon" aria-hidden>
            {addressOpen ? "−" : "+"}
          </span>
          Add address (optional)
        </button>
      </div>

      <div
        id="inq-address"
        className="inq-field--full inq-address"
        role="group"
        aria-label="Address (optional)"
        hidden={!addressOpen}
      >
        <div className="inq-field inq-field--full">
          <label className="inq-label" htmlFor="inq-street">
            Street Address
          </label>
          <input
            id="inq-street"
            name="street"
            className="inq-input"
            maxLength={L.street}
            placeholder="Street and number"
            autoComplete="street-address"
          />
        </div>
        <div className="inq-field">
          <label className="inq-label" htmlFor="inq-city">
            City
          </label>
          <input
            id="inq-city"
            name="city"
            className="inq-input"
            maxLength={L.city}
            autoComplete="address-level2"
          />
        </div>
        <div className="inq-field">
          <label className="inq-label" htmlFor="inq-state">
            State / Province
          </label>
          <input
            id="inq-state"
            name="state"
            className="inq-input"
            maxLength={L.state}
            autoComplete="address-level1"
          />
        </div>
        <div className="inq-field">
          <label className="inq-label" htmlFor="inq-zip">
            ZIP / Postal Code
          </label>
          <input
            id="inq-zip"
            name="zip"
            className="inq-input"
            maxLength={L.zip}
            autoComplete="postal-code"
          />
        </div>
        <div className="inq-field">
          <label className="inq-label" htmlFor="inq-country">
            Country
          </label>
          <input
            id="inq-country"
            name="country"
            className="inq-input"
            maxLength={L.country}
            autoComplete="country-name"
          />
        </div>
      </div>

      <fieldset className="inq-field inq-field--full inq-fieldset">
        <legend className="inq-label">Solutions of Interest</legend>
        <div className="inq-chips">
          {INQUIRY_SOLUTIONS.map((o) => {
            const on = solutions.includes(o.value);
            return (
              <label key={o.value} className={`inq-chip${on ? " is-on" : ""}`}>
                <input
                  type="checkbox"
                  className="inq-chip__input"
                  checked={on}
                  onChange={() => toggleSolution(o.value)}
                />
                <span className="inq-chip__dot" aria-hidden />
                {o.label}
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="inq-field inq-field--full inq-fieldset">
        <legend className="inq-label">Desired Implementation Timeline</legend>
        <div className="inq-chips">
          {INQUIRY_TIMELINES.map((o) => {
            const on = timeline === o.value;
            return (
              <label key={o.value} className={`inq-chip${on ? " is-on" : ""}`}>
                <input
                  type="radio"
                  name="inq-timeline"
                  className="inq-chip__input"
                  checked={on}
                  onChange={() => setTimeline(o.value)}
                />
                <span className="inq-chip__dot" aria-hidden />
                {o.label}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="inq-field inq-field--full">
        <label className="inq-label" htmlFor="inq-message">
          Message
        </label>
        <textarea
          ref={messageRef}
          id="inq-message"
          name="message"
          className="inq-textarea"
          rows={6}
          maxLength={L.message}
          placeholder="Tell us about your environment (broadcaster, channel scale, etc.), your timeline, and any questions you have."
        />
      </div>

      <div className="inq-field inq-field--full">
        <label className="inq-label" htmlFor="inq-referral">
          How did you hear about us?
        </label>
        <select
          id="inq-referral"
          name="referral"
          className="inq-select"
          defaultValue=""
        >
          <option value="">Not specified</option>
          {INQUIRY_REFERRALS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      {turnstileActive && (
        <div className="inq-field--full inq-turnstile" ref={turnstileRef} />
      )}

      {status === "error" && (
        <p className="inq-error inq-field--full" role="alert">
          {errorKind === "captcha" ? (
            <>Verification failed. Please complete the check above and try again.</>
          ) : errorKind === "invalid" ? (
            <>
              Some of your entries could not be accepted. Please check them and
              try again, or email us at{" "}
              <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a>.
            </>
          ) : (
            <>
              Failed to send. Please try again later or email us at{" "}
              <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a>.
            </>
          )}
        </p>
      )}

      <div className="inq-field--full inq-actions">
        <button
          type="submit"
          className="gem-btn gem-btn--primary"
          disabled={status === "sending" || (turnstileActive && !token)}
        >
          {status === "sending" ? "Sending…" : "Send Inquiry"}
          <span className="gem-arrow-slide" aria-hidden="true">
            <span>→</span>
            <span>→</span>
          </span>
        </button>
        {/* DRAFT — pending client/legal approval of the wording. */}
        <p className="inq-privacy">
          We use your information to respond to your inquiry and to share
          information about GEMISO products. You can opt out at any time.
        </p>
      </div>
    </form>
  );
}
