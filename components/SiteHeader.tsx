"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PRIMARY_NAV, asset, type NavItem } from "@/components/site-config";
import ComingSoonBadge from "@/components/ComingSoonBadge";

/** 경로 정규화: 끝 슬래시 제거(루트 "/"는 유지). */
const stripSlash = (s: string) => (s !== "/" && s.endsWith("/") ? s.slice(0, -1) : s);

/**
 * 다크 테마로 전환된 페이지 경로(prefix). 홈은 항상 포함.
 * 다른 섹션(Solutions/Technology/Support 등)을 다크 테마로 옮길 때마다
 * 여기에 prefix를 추가한다 — 전체가 전환되면 이 배열째로 걷어내고
 * 헤더를 항상 다크로 고정해도 된다.
 */
const DARK_PATH_PREFIXES = [
  "/mission",
  "/history",
  "/certification",
  "/customers",
  "/solutions",
  "/technology",
  "/support",
  "/partners",
];

/**
 * 현재 경로가 해당 탭(또는 그 하위 페이지)에 속하면 true.
 * 탭 자신의 href와 children href들을 후보로 모아 prefix 매칭한다.
 */
function isNavActive(item: NavItem, pathname: string): boolean {
  const path = stripSlash(pathname || "/");
  // 출시 예정(comingSoon) 항목은 href가 비어 있어 모든 경로에 매칭되므로 제외한다.
  const children = item.children?.filter((c) => !c.comingSoon) ?? [];
  const hrefs = [item.href, ...children.map((c) => c.href)];
  return hrefs.some((h) => {
    const base = stripSlash(h);
    return base !== "/" && (path === base || path.startsWith(base + "/"));
  });
}

/**
 * 공통 헤더 — 상단 유틸리티 바 + sticky 내비게이션 + 모바일 메뉴.
 * 모바일 메뉴 토글 + 데스크탑 드롭다운 상태 때문에 클라이언트 컴포넌트.
 */
export default function SiteHeader() {
  const pathname = usePathname();
  const path = stripSlash(pathname || "/");
  const isHome = path === "/";
  const isDarkPage =
    isHome || DARK_PATH_PREFIXES.some((p) => path === p || path.startsWith(p + "/"));
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  /*
   * 데스크탑 내비가 한 줄에 다 들어가는지 실측해, 넘치면 햄버거 메뉴로 전환한다(is-compact).
   * 탭 이름은 nowrap이라 줄바꿈 대신 가로로 넘치고(scrollWidth > clientWidth),
   * 그때 필요한 폭을 기억해 두었다가 그 폭 이상으로 넓어지면 다시 펼친다.
   * ≤1200px은 globals.css가 측정 없이 바로 햄버거로 고정한다(첫 화면 깜빡임 방지).
   */
  const innerRef = useRef<HTMLDivElement | null>(null);
  const neededWidth = useRef(0);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const inner = innerRef.current;
    if (!inner) return;
    const measure = () => {
      setCompact((wasCompact) => {
        if (wasCompact) return inner.clientWidth < neededWidth.current;
        if (inner.scrollWidth > inner.clientWidth + 1) {
          neededWidth.current = inner.scrollWidth;
          return true;
        }
        return false;
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(inner);
    // 웹폰트가 늦게 로드되면 글자 폭이 바뀌므로 다시 잰다.
    document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, []);

  // 데스크탑 내비가 다시 보이는 상태(>1200px 이고 넘치지 않음)가 되면
  // 열려 있던 모바일 메뉴를 자동으로 닫는다.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1201px)");
    const sync = () => {
      if (mq.matches && !compact) setMenuOpen(false);
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [compact]);

  // 모바일 메뉴가 열려 있는 동안 뒤 페이지 스크롤을 잠근다(스크롤바 이중 노출 방지).
  useEffect(() => {
    if (!menuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [menuOpen]);

  // 최상단에서는 투명, 스크롤하면 흰 배경 표시
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // 데스크탑 드롭다운: 한 번에 하나만 열리도록 인덱스 하나로 관리한다.
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };
  const openDropdown = (i: number) => {
    cancelClose();
    setOpenIndex(i);
  };
  // 트리거 ↔ 패널 사이 12px 간격을 지날 때 깜빡 닫히지 않도록 지연 후 닫는다.
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpenIndex(null), 120);
  };

  return (
    <>
      {/* sticky 헤더 */}
      <header
        className={`gem-header${scrolled ? " is-scrolled" : ""}${
          isDarkPage ? " gem-header--dark" : ""
        }${
          /* 홈은 히어로 위에 겹치도록 스크롤 전엔 투명 유지, 그 외 다크 페이지는
             겹칠 히어로 비주얼이 없으니 처음부터 배경을 채운다. */
          isDarkPage && !isHome ? " gem-header--dark-solid" : ""
        }${compact ? " is-compact" : ""}`}
        id="top"
      >
        <div className="gem-container gem-header__inner" ref={innerRef}>
          <Link
            href="/"
            className="gem-logo"
            aria-label="GEMISO home"
            onClick={closeMenu}
          >
            <Image
              src={asset(
                isDarkPage
                  ? "/assets/gemiso-logo-invert.svg"
                  : "/assets/gemiso-logo.svg",
              )}
              alt="GEMISO"
              width={154}
              height={36}
              style={{ height: 36, width: "auto" }}
              priority
            />
          </Link>

          <nav className="gem-nav gem-hide-sm" aria-label="Primary navigation">
            {PRIMARY_NAV.map((item, i) => {
              const active = isNavActive(item, pathname);
              return item.children ? (
                <div
                  key={i}
                  className="gem-nav__item"
                  onMouseEnter={() => openDropdown(i)}
                  onMouseLeave={scheduleClose}
                  onFocus={() => openDropdown(i)}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      scheduleClose();
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setOpenIndex(null);
                  }}
                >
                  <Link
                    href={item.href}
                    className={`gem-nav__link${active ? " is-active" : ""}`}
                    aria-haspopup="true"
                    aria-expanded={openIndex === i}
                    aria-current={active ? "page" : undefined}
                  >
                    {item.label}
                  </Link>
                  <div
                    className={`gem-nav__dropdown${
                      openIndex === i ? " is-open" : ""
                    }`}
                    role="menu"
                    aria-hidden={openIndex !== i}
                  >
                    {item.children.map((child, j) =>
                      child.comingSoon ? (
                        <span
                          key={j}
                          className="gem-nav__drop-link is-soon"
                          role="menuitem"
                          aria-disabled="true"
                        >
                          {child.label}
                          <ComingSoonBadge />
                        </span>
                      ) : (
                      <Link
                        key={j}
                        href={child.href}
                        className="gem-nav__drop-link"
                        role="menuitem"
                        tabIndex={openIndex === i ? undefined : -1}
                      >
                        {child.label}
                      </Link>
                      ),
                    )}
                  </div>
                </div>
              ) : (
                <div key={i} className="gem-nav__item">
                  <Link
                    href={item.href}
                    className={`gem-nav__link${active ? " is-active" : ""}`}
                    aria-current={active ? "page" : undefined}
                  >
                    {item.label}
                  </Link>
                </div>
              );
            })}
          </nav>

          <div className="gem-header__actions">
            <Link href="/support/#inquiry" className="gem-header__cta gem-hide-sm">
              Contact Us
            </Link>
            <button
              type="button"
              className="gem-menu-btn gem-show-sm"
              aria-label="Open menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <span />
              <span />
              <span />
            </button>
          </div>
        </div>

        {/* 모바일 메뉴 패널 */}
        {menuOpen && (
          <div className="gem-mobile-menu" style={{ display: "flex" }}>
            {PRIMARY_NAV.map((item, i) => (
              <div key={i} className="gem-mobile-menu__group">
                <Link
                  href={item.href}
                  onClick={closeMenu}
                  className={isNavActive(item, pathname) ? "is-active" : undefined}
                  aria-current={isNavActive(item, pathname) ? "page" : undefined}
                >
                  {item.label}
                </Link>
                {item.children?.map((child, j) =>
                  child.comingSoon ? (
                    <span
                      key={j}
                      className="gem-mobile-menu__sub is-soon"
                      aria-disabled="true"
                    >
                      {child.label}
                      <ComingSoonBadge />
                    </span>
                  ) : (
                    <Link
                      key={j}
                      href={child.href}
                      className="gem-mobile-menu__sub"
                      onClick={closeMenu}
                    >
                      {child.label}
                    </Link>
                  ),
                )}
              </div>
            ))}
            <Link
              href="/support/#inquiry"
              className="gem-mobile-menu__cta"
              onClick={closeMenu}
            >
              Contact Us
              <span className="gem-arrow-slide" aria-hidden="true">
                <span>→</span>
                <span>→</span>
              </span>
            </Link>
          </div>
        )}
      </header>
    </>
  );
}
