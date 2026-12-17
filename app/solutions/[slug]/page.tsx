import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import JsonLd from "@/components/JsonLd";
import LiveStudioDownloads from "@/components/LiveStudioDownloads";
import LiveStudioGuide from "@/components/LiveStudioGuide";
import {
  LIVE_STUDIO_DOWNLOADS_ENABLED,
  LIVE_STUDIO_TRIAL_HREF,
} from "@/components/live-studio-releases-data";
import { GUIDE } from "@/components/live-studio-guide-data";
import Reveal from "@/components/Reveal";
import SolutionClientsMarquee from "@/components/SolutionClientsMarquee";
import SolutionFlow from "@/components/SolutionFlow";
import SolutionMock from "@/components/SolutionMock";
import SolutionTabs from "@/components/SolutionTabs";
import ZoomableImage from "@/components/ZoomableImage";
import { asset } from "@/components/site-config";
import { VISIBLE_SOLUTIONS, getSolution } from "@/components/solutions-data";
import { pageMetadata } from "@/components/seo";
import { solutionJsonLd } from "@/components/structured-data";

type Params = { slug: string };

/** 모든 솔루션을 정적 페이지로 생성(output: export). */
export function generateStaticParams(): Params[] {
  return VISIBLE_SOLUTIONS.map((s) => ({ slug: s.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { slug } = await params;
  const s = getSolution(slug);
  if (!s) return {};
  return pageMetadata({
    title: `${s.name} · ${s.ko}`,
    description: s.desc,
    path: `/solutions/${s.id}/`,
    image: s.image,
  });
}

export default async function SolutionPage({
  params,
}: {
  params: Promise<Params>;
}) {
  const { slug } = await params;
  const active = getSolution(slug);
  if (!active) notFound();

  const others = VISIBLE_SOLUTIONS.filter((s) => s.id !== active.id);
  const steps = active.workflow.map((w, i, arr) => ({
    n: String(i + 1).padStart(2, "0"),
    label: w,
    notLast: i < arr.length - 1,
  }));
  return (
    <div className="gem-dark gem-solutions">
      <JsonLd data={solutionJsonLd(active)} />
      {/* 브레드크럼 */}
      <nav className="sol-breadcrumb" aria-label="Breadcrumb">
        <div className="gem-container sol-breadcrumb__inner">
          <Link href="/">Home</Link>
          <span className="gem-sep">›</span>
          <Link href="/#solutions">Solutions</Link>
          <span className="gem-sep">›</span>
          <span className="sol-breadcrumb__current">{active.ko}</span>
        </div>
      </nav>

      {/* 솔루션 탭 (sticky) */}
      <SolutionTabs activeId={active.id} />

      {/* 히어로 */}
      <section className="sol-hero">
        <div className="gem-container sol-hero__grid">
          <Reveal>
            <div className="sol-hero__eyebrow">
              <span className="sol-hero__tick" />
              <span className="sol-hero__code">{active.code}</span>
              <span className="sol-hero__cat">{active.cat}</span>
            </div>
            <h1 className="sol-hero__title">{active.tagline}</h1>
            <p className="sol-hero__desc">{active.desc}</p>
            <div className="sol-hero__actions">
              {/* 다운로드 비활성 시: Contact Us 대신 30일 무료 체험 문의를 메인 CTA로 노출 */}
              {active.downloads && !LIVE_STUDIO_DOWNLOADS_ENABLED ? (
                <Link href={LIVE_STUDIO_TRIAL_HREF} className="gem-btn gem-btn--primary">
                  For your Free 30 day trial please contact us
                  <span className="gem-arrow-slide" aria-hidden="true">
                    <span>→</span>
                    <span>→</span>
                  </span>
                </Link>
              ) : (
                <>
                  <Link href="/support/#inquiry" className="gem-btn gem-btn--primary">
                    Contact Us
                    <span className="gem-arrow-slide" aria-hidden="true">
                      <span>→</span>
                      <span>→</span>
                    </span>
                  </Link>
                  {active.downloads && (
                    <a href="#download" className="gem-btn gem-btn--outline">
                      Download
                    </a>
                  )}
                </>
              )}
              <p className="sol-hero__trust">{active.trust}</p>
            </div>
          </Reveal>

          <Reveal>
            {active.image ? (
              <div className="sol-shot">
                <ZoomableImage
                  src={asset(active.image)}
                  alt={`${active.name} ${active.cat} screenshot — ${active.tagline}`}
                />
              </div>
            ) : (
              <SolutionMock type={active.mock} name={active.name} ko={active.ko} />
            )}
          </Reveal>
        </div>
      </section>

      {/* 핵심 기능 */}
      <section id="features" className="gem-section">
        <div className="gem-container">
          <Reveal className="sol-section__head">
            <div className="gem-eyebrow gem-eyebrow--mono">
              <span>Key Features</span>
            </div>
            <h2 className="gem-title">Everything You Need for {active.ko}</h2>
          </Reveal>

          <Reveal as="div" className="sol-features">
            {active.features.map((f) => (
              <div
                key={f.t}
                className={`sol-feature${
                  f.ai ? " sol-feature--ai" : f.mark ? " sol-feature--mark" : ""
                }`}
              >
                <h3>{f.t}</h3>
                {f.ai ? (
                  <span className="sol-feature__badge">AI</span>
                ) : f.mark ? (
                  <span className="sol-feature__badge sol-feature__badge--mark">
                    {f.mark}
                  </span>
                ) : null}
                <p>{f.d}</p>
              </div>
            ))}
          </Reveal>
        </div>
      </section>

      {/* 기능 상세 (있는 경우만) */}
      {active.details && active.details.length > 0 && (
        <section className="gem-section gem-section--alt">
          <div className="gem-container">
            <Reveal className="sol-section__head">
              <div className="gem-eyebrow gem-eyebrow--mono">
                <span>Feature Details</span>
              </div>
              <h2 className="gem-title">
                {active.detailsHeading ?? `Five Engines, One ${active.name}`}
              </h2>
            </Reveal>

            <div className="sol-details">
              {active.details.map((d) => (
                <Reveal as="div" key={d.code} className="sol-detail">
                  <div
                    className={`sol-detail__media${
                      d.flow
                        ? " sol-detail__media--flow"
                        : d.image
                        ? d.imageNarrow
                          ? " sol-detail__media--narrow"
                          : d.extraImage
                          ? " sol-detail__media--full sol-detail__media--stack"
                          : d.imageFull
                          ? " sol-detail__media--full"
                          : ""
                        : " sol-detail__media--mock"
                    }`}
                  >
                    {d.flow ? (
                      <SolutionFlow flow={d.flow} />
                    ) : d.image ? (
                      <>
                        <ZoomableImage src={asset(d.image)} alt={`${d.code} screenshot — ${d.title}${d.sub && d.sub !== d.title ? ` (${d.sub})` : ""}`} />
                        {d.extraImage && (
                          <ZoomableImage src={asset(d.extraImage)} alt={d.extraImageAlt ?? `${d.code} screenshot`} />
                        )}
                      </>
                    ) : (
                      <SolutionMock
                        type={d.mock ?? active.mock}
                        name={active.name}
                        ko={d.title}
                      />
                    )}
                  </div>
                  <div className="sol-detail__body">
                    <div className="sol-detail__heading">
                      <h3 className="sol-detail__title">{d.title}</h3>
                      <span className="sol-detail__sub">{d.sub}</span>
                    </div>
                    <p className="sol-detail__desc">{d.desc}</p>
                    <ul
                      className={`sol-detail__points${
                        d.wideGap ? " sol-detail__points--wide" : ""
                      }`}
                    >
                      {d.points.map((p, pi) => {
                        const i = p.indexOf(" — ");
                        return (
                          <li key={p} className="sol-detail__point">
                            <span className="sol-detail__point-num">
                              {String(pi + 1).padStart(2, "0")}
                            </span>
                            <span className="sol-detail__point-body">
                              {i === -1 ? (
                                p
                              ) : (
                                <>
                                  <strong className="sol-detail__point-label">
                                    {p.slice(0, i)}
                                  </strong>
                                  <br />
                                  {p.slice(i + 3)}
                                </>
                              )}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 작동 방식 */}
      <section className="gem-section">
        <div className="gem-container">
          <Reveal className="sol-section__head">
            <div className="gem-eyebrow gem-eyebrow--mono">
              <span>How It Works</span>
            </div>
            <h2 className="gem-title">One Seamless Workflow</h2>
          </Reveal>

          <Reveal as="div" className="sol-steps">
            {steps.map((st) => (
              <div key={st.n} className="sol-step">
                <span className="sol-step__num">{st.n}</span>
                <span className="sol-step__label">{st.label}</span>
                {st.notLast && <span className="sol-step__arrow">→</span>}
              </div>
            ))}
          </Reveal>
        </div>
      </section>

      {/* 성과 · 사양 */}
      <section className="gem-section gem-section--alt">
        <div className="gem-container">
          <Reveal className="sol-section__head">
            <div className="gem-eyebrow gem-eyebrow--mono">
              <span>Performance · Specs</span>
            </div>
            <h2 className="gem-title">Proven Technology, Measured Results</h2>
          </Reveal>

          <Reveal as="div" className="sol-perf">
            <div className="sol-stats">
              {active.stats.map((s) => (
                <div key={s.k} className="sol-stat">
                  <div className="sol-stat__num">{s.v}</div>
                  <div className="sol-stat__label">{s.k}</div>
                </div>
              ))}
            </div>
            <div className="sol-specs">
              {active.specs.map((sp) => (
                <div key={sp.k} className="sol-spec">
                  <span className="sol-spec__k">{sp.k}</span>
                  <span className="sol-spec__v">{sp.v}</span>
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      {/* 릴리스 노트 · 버전별 다운로드 (있는 경우만) */}
      {active.downloads && (
        <section id="download" className="gem-section">
          <div className="gem-container">
            <Reveal className="sol-section__head">
              <div className="gem-eyebrow gem-eyebrow--mono">
                <span>{LIVE_STUDIO_DOWNLOADS_ENABLED ? "Download" : "Coming soon"}</span>
              </div>
              <h2 className="gem-title">
                {LIVE_STUDIO_DOWNLOADS_ENABLED ? `Download ${active.name}` : `${active.name} Releases`}
              </h2>
            </Reveal>
            <LiveStudioDownloads />
          </div>
        </section>
      )}

      {/* 하드웨어 가속 가이드 (Live Studio 하단) */}
      {active.downloads && (
        <section id="guide" className="gem-section gem-section--alt">
          <div className="gem-container">
            <Reveal className="sol-section__head">
              <div className="gem-eyebrow gem-eyebrow--mono">
                <span>{GUIDE.badge}</span>
              </div>
              <h2 className="gem-title">{GUIDE.title}</h2>
              <p className="gem-lead">{GUIDE.desc}</p>
            </Reveal>
            <LiveStudioGuide />
          </div>
        </section>
      )}

      {/* 도입 고객 마키 */}
      {active.clients && active.clients.length > 0 && (
        <section className="gem-marquee" aria-label={`${active.name} customers`}>
          <Reveal className="gem-marquee__head">
            <div className="gem-eyebrow gem-eyebrow--mono">
              <span>Customers</span>
            </div>
            <h2 className="gem-title gem-title--sm">
              Customers Who Chose {active.name}
            </h2>
          </Reveal>
          <SolutionClientsMarquee clients={active.clients} />
        </section>
      )}

      {/* 다른 솔루션 — 다운로드 섹션이 끼면 배경 교차(기본 ↔ alt)가 어긋나지 않도록 alt로 */}
      <section className="gem-section">
        <div className="gem-container">
          <Reveal className="sol-others__head">
            <div>
              <div className="gem-eyebrow gem-eyebrow--mono">
                <span>More Solutions</span>
              </div>
              <h2 className="gem-title gem-title--sm">The Entire Media Lifecycle as One</h2>
            </div>
            <Link href="/#solutions" className="gem-news__more">
              View All Solutions →
            </Link>
          </Reveal>

          <Reveal as="div" className="sol-others">
            {others.map((o) => (
              <Link key={o.id} href={`/solutions/${o.id}/`} className="sol-other">
                <span className="sol-other__code">{o.code}</span>
                <h3 className="sol-other__title">{o.ko}</h3>
                <p className="sol-other__desc">{o.tagline}</p>
                <span className="gem-arrow">
                  Learn More
                  <span className="gem-arrow-slide" aria-hidden="true">
                    <span>→</span>
                    <span>→</span>
                  </span>
                </span>
              </Link>
            ))}
          </Reveal>
        </div>
      </section>

      {/* 솔루션 CTA (accent 배경) */}
      <section className="sol-cta">
        <Reveal className="gem-container sol-cta__grid">
          <div>
            <h2 className="sol-cta__title">Evaluating {active.name}?</h2>
            <p className="sol-cta__desc">
              Tell us about your broadcast workflow and our team will design
              how {active.ko} fits into it, together with you.
            </p>
            <div className="sol-cta__actions">
              <Link
                href="/support/#inquiry"
                className="gem-btn gem-btn--invert"
              >
                Contact Us
                <span className="gem-arrow-slide" aria-hidden="true">
                  <span>→</span>
                  <span>→</span>
                </span>
              </Link>
            </div>
          </div>
        </Reveal>
      </section>
    </div>
  );
}
