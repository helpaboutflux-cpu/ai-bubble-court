// AI 거품 법정 — 서버 사이드 렌더러 (SSR HTML). 모든 문자열은 esc()로 이스케이프합니다.
import {
  buildToday, buildEvidence, buildCharge, computeVerdict, summarize,
  VERDICTS, THRESHOLDS, COURT_VERSION, scoreBand, BUCKET_LABEL,
} from "./rules.js";

export const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function jsonForScript(obj) {
  return JSON.stringify(obj).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

// ISO 시각 → "YYYY-MM-DD HH:MM KST" (스냅샷 관측·확인 시각 표기용)
export function fmtKst(iso) {
  const m = String(iso || "").match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  return m ? `${m[1]} ${m[2]} KST` : (String(iso || "").slice(0, 16) || "-");
}

// 사건 카드·재판정에 다는 GenRank 원문 링크 3종 (지어낸 URL 0 — 모두 스냅샷의 실제 링크)
function sourceLinks(it) {
  const l = (it && it.links) || [];
  const out = [];
  if (l[0]) out.push(["항목 원문", l[0]]);
  if (l[1]) out.push(["질문 원문", l[1]]);
  if (l[2]) out.push(["카테고리 원문", l[2]]);
  return out;
}

const P = {
  scales: '<path d="M12 3v18M8 21h8M4 7h16M6 7l-3 6a3 3 0 0 0 6 0L6 7Zm12 0-3 6a3 3 0 0 0 6 0l-3-6Z"/>',
  gavel: '<path d="m14.5 12.5-8 8a2.12 2.12 0 1 1-3-3l8-8"/><path d="m16 16 6-6"/><path d="m8 8 6-6"/><path d="m9 7 8 8"/><path d="m21 11-8-8"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
  arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  shieldCheck: '<path d="M12 3 5 6v5c0 4.5 2.9 7.7 7 10 4.1-2.3 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2.2 2.2L15 10.5"/>',
  pause: '<rect x="6.5" y="5" width="3.6" height="14" rx="1"/><rect x="13.9" y="5" width="3.6" height="14" rx="1"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  download: '<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14"/>',
  share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M11 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
  alert: '<path d="M12 4 3 20h18L12 4Z"/><path d="M12 10v4.5M12 17.5v.4"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8v.4"/>',
  quote: '<path d="M10 7H6.5A2.5 2.5 0 0 0 4 9.5v2A2.5 2.5 0 0 0 6.5 14H8v1.2c0 1.4-.8 2.3-2.2 2.8M20 7h-3.5A2.5 2.5 0 0 0 14 9.5v2A2.5 2.5 0 0 0 16.5 14H18v1.2c0 1.4-.8 2.3-2.2 2.8"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.3L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.3L20 16M20 20v-4h-4"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  home: '<path d="M4 11 12 4l8 7M6 9.5V20h12V9.5"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5v-16ZM4 19a2.5 2.5 0 0 1 2.5-2.5H20"/>',
  stamp: '<path d="M5 20h14M7 16h10l-1-4.2a2 2 0 0 0-1.2-1.4l-1.3-.5V6a1.5 1.5 0 0 0-3 0v3.9l-1.3.5A2 2 0 0 0 8 11.8L7 16Z"/>',
};

export function icon(name, size = 20, cls = "") {
  const d = P[name] || P.info;
  return `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}

function head({ title, description, canonical, extra = "", image = "", jsonLd = null }) {
  const img = image || "";
  const ld = jsonLd
    ? `<script type="application/ld+json">${jsonForScript(jsonLd)}</script>`
    : "";
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index,follow">
<meta name="theme-color" content="#14120F">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:locale" content="ko_KR">
<meta property="og:type" content="website">
<meta property="og:site_name" content="AI 거품 법정">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">${img ? `
<meta property="og:image" content="${esc(img)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="AI 거품 법정 — 내가 판사야? GenRank.com 실측 증거 재판">` : ""}
<meta name="twitter:card" content="${img ? "summary_large_image" : "summary"}">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">${img ? `
<meta name="twitter:image" content="${esc(img)}">` : ""}
<link rel="preload" href="/fonts/PretendardVariable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/styles.css?v=${COURT_VERSION}">
${ld}
${extra}
</head>`;
}

function topbar(meta, active) {
  const isLobby = active === "lobby";
  return `<header class="topbar">
  <a class="brand" href="/" aria-label="AI 거품 법정 홈">
    <span class="brand-mark">${icon("scales", 22)}</span>
    <span class="brand-text"><strong>AI 거품 법정</strong><small>내가 판사야?</small></span>
  </a>
  <nav class="nav" aria-label="주요 메뉴">
    <a href="/#cases" class="${isLobby ? "is-on" : ""}">오늘의 사건</a>
    <a href="/#rules">법정 규칙</a>
    <a href="/live" class="${active === "live" ? "is-on" : ""}">실시간 API</a>
  </nav>
  <p class="src-tag"><span class="dot" aria-hidden="true"></span>출처: GenRank.com · ${esc(meta.weekLabel)}</p>
</header>`;
}

function footer(meta, data) {
  const c = meta.counts || {};
  return `<footer class="foot">
  <div class="foot-top">
    <div class="foot-brand">
      <span class="brand-mark">${icon("scales", 20)}</span>
      <div><strong>AI 거품 법정</strong><p>AI 6곳의 추천을 증거로 재판하는 법정형 제품 검증 프로토타입.</p></div>
    </div>
    <div class="foot-meta">
      <p>데이터 출처: <a href="${esc(meta.sourceBase || "https://www.genrank.com/ko-kr")}" target="_blank" rel="noopener">${esc(meta.source || "GenRank.com")}</a> · ${esc(meta.weekLabel)} (${esc(meta.weekStart)}) · 방법론 ${esc(meta.methodologyVersion)} · 제품 ${esc(c.products ?? data.stats.products)} · 인용 ${esc(c.citations ?? data.stats.citations)}</p>
      <p>GenRank.com과 별개로 운영하는 독립 프로토타입입니다. 구매를 권유하지 않으며, 판결은 공개 데이터를 정해진 규칙으로 계산한 참고용 결과입니다. LLM 호출 0회 · KV 0회 · GenRank API v2 런타임 호출(캐시 10~60분 · 실패 시 스냅샷 폴백).</p>
    </div>
    <div class="foot-actions">
      <button type="button" class="link-btn" data-random-trial>${icon("refresh", 15)} 무작위 사건 소환</button>
      <a class="link-btn" href="/live">${icon("eye", 15)} 실시간 GenRank API 상태</a>
      <a class="link-btn" href="${esc(meta.apiDocs || "https://www.genrank.com/api/v2/docs.md")}" target="_blank" rel="noopener">GenRank API v2 문서 ${icon("arrowUpRight", 14)}</a>
    </div>
  </div>
  <p class="foot-bottom">© 2026 AI 거품 법정 · court v${COURT_VERSION} · GenRank API v2 스냅샷 ${esc(meta.weekLabel)} (관측 ${esc(fmtKst(meta.observedAt || meta.builtAt))}) · data built ${esc(String(meta.dataBuiltAt || "").slice(0, 10))}</p>
</footer>`;
}

function sealRound(text) {
  return `<svg class="seal-svg" viewBox="0 0 120 120" aria-hidden="true">
    <circle cx="60" cy="60" r="55" fill="none" stroke="currentColor" stroke-width="4"/>
    <circle cx="60" cy="60" r="47" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 4"/>
    <text x="60" y="54" text-anchor="middle" class="seal-big">${esc(text.slice(0, 2))}</text>
    <text x="60" y="78" text-anchor="middle" class="seal-small">AI 거품 법정</text>
    <text x="60" y="94" text-anchor="middle" class="seal-small">2026-53</text>
  </svg>`;
}

// ======================= 로비 (/) =======================
export function renderLobby(data, base) {
  const meta = data.meta;
  const st = data.stats;
  const today = buildToday(data);
  const week = meta.weekLabel;

  const cards = today.map((c, i) => {
    const it = data.items[c.slug];
    const charge = buildCharge(it);
    const links = sourceLinks(it);
    const cites = (it.citations || []).slice(0, 2);
    return `<div class="case-item" style="--i:${i}">
      <a class="case-card" href="/trial/${encodeURIComponent(c.slug)}">
        <div class="case-top"><span class="case-no">사건 ${String(i + 1).padStart(2, "0")}</span><span class="case-tag">${esc(c.tag)}</span></div>
        <p class="case-stat">${esc(c.stat)}</p>
        <h3 class="case-name">${esc(c.name)}</h3>
        <p class="case-cat">${esc(c.catName)} · ${esc(c.rank ?? "-")}위 / ${esc(c.total ?? "-")}</p>
        <p class="case-charge">${esc(charge)}</p>
        <span class="case-go">재판 참여 ${icon("arrowRight", 16)}</span>
      </a>
      <div class="case-src" aria-label="${esc(c.name)} 근거 원문 링크">
        <span class="case-src-k">${icon("book", 12)} GenRank 근거 원문</span>
        ${links.map(([label, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(label)} ${icon("arrowUpRight", 11)}</a>`).join("")}
        ${cites.map((ct) => `<a class="case-cite" href="${esc(validUrl(ct[0]) || "#")}" target="_blank" rel="noopener nofollow">${esc(ct[1])} 인용 원문 ${icon("arrowUpRight", 11)}</a>`).join("")}
        <span class="case-obs">관측 ${esc(week)} (${esc(meta.weekStart)}) · 확인 ${esc(fmtKst(meta.observedAt || meta.builtAt))} · 인용 ${esc((it.citations || []).length)}건</span>
      </div>
    </div>`;
  }).join("");

  const body = `
${topbar(meta, "lobby")}
<main class="lobby">
  <section class="hero">
    <div class="hero-glow" aria-hidden="true"></div>
    <div class="hero-watermark" aria-hidden="true">${icon("scales", 560)}</div>
    <div class="hero-copy">
      <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>OPEN COURT · ${esc(week)} · 제1호 법정</p>
      <h1 class="hero-title"><span>내가</span> <em>판사야?</em></h1>
      <p class="hero-sub">AI 6곳이 추천한 제품, 정말 사도 될까. <br>검사와 변호인의 실제 증거를 읽고 — <strong>판결봉은 당신 손에.</strong></p>
      <div class="hero-cta">
        <a class="btn btn-gold" href="#cases">오늘의 재판 사건 ${icon("arrowDown", 18)}</a>
        <button type="button" class="btn btn-ghost" data-focus-search>아무 제품이나 법정에 세우기</button>
      </div>
      <p class="hero-note">LLM 호출 0 · KV 0 · GenRank API v2 실측 스냅샷 + <a href="/live" class="hero-live-link">실시간 API 근거</a></p>
    </div>
    <aside class="docket" aria-label="법정 기록">
      <div class="docket-head"><span>COURT RECORD</span><span>${esc(week)}</span></div>
      <div class="docket-grid">
        <div class="docket-stat"><strong>${esc(st.products)}</strong><span>심리 대상 제품</span></div>
        <div class="docket-stat"><strong>${esc(st.citations.toLocaleString("en-US"))}</strong><span>인용 원문</span></div>
        <div class="docket-stat"><strong>6</strong><span>AI 증인 (글로벌 4 · 네이버 2)</span></div>
        <div class="docket-stat"><strong>${esc(st.engineRatio ?? "-")}<small>배</small></strong><span>글로벌 AI만 ${esc(st.globalOnly)} vs 국내 AI만 ${esc(st.naverOnly)}</span></div>
      </div>
      <div class="docket-bar">
        <div class="docket-bar-head"><span>블로그·커뮤니티 인용 비중</span><strong>${esc(st.ugcPct)}%</strong></div>
        <div class="bar-track"><span class="bar-fill" style="width:${Number(st.ugcPct) || 0}%"></span></div>
        <p>${esc(st.ugcCount)} / ${esc(st.citations.toLocaleString("en-US"))}건 · 나머지는 공식몰·언론·쇼핑 플랫폼·영상</p>
      </div>
      <div class="docket-seal" aria-hidden="true">${sealRound("판결")}</div>
      <p class="docket-foot"><a href="${esc(meta.sourceBase || "https://www.genrank.com/ko-kr")}" target="_blank" rel="noopener">GenRank.com</a> ${esc(week)} · 방법론 ${esc(meta.methodologyVersion)} · ${esc(meta.weekStart)}<br>관측 ${esc(fmtKst(meta.observedAt || meta.builtAt))} · 계산 근거 <a href="/api/health" target="_blank" rel="noopener">/api/health</a> · <a href="/live">실시간 API</a></p>
    </aside>
  </section>

  <section class="search-strip" id="search" aria-label="사건 검색">
    <div class="search-copy">
      <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>사건 접수</p>
      <h2>아무 제품이나 법정에 세우세요</h2>
      <p>${esc(st.products)}개 제품의 이름·브랜드·모델명으로 즉시 검색합니다.</p>
    </div>
    <div class="search-box" role="search">
      <span class="search-ic">${icon("search", 22)}</span>
      <input id="case-search" type="search" inputmode="search" enterkeyhint="go" autocomplete="off" spellcheck="false" placeholder="예: 에어팟 프로 3, 다이슨, 신라면, MX Keys" aria-label="제품 검색" aria-controls="search-drop" aria-expanded="false">
      <button type="button" class="search-go" id="search-go">법정에 세우기 ${icon("arrowRight", 17)}</button>
      <ul class="search-drop" id="search-drop" role="listbox" aria-label="검색 결과" hidden></ul>
    </div>
    <p class="search-hint">${icon("info", 14)} ↑↓로 고르고 Enter로 입정 · 즉시 결과가 없으면 법정 서버(/api/search)에서 한 번 더 찾습니다.</p>
  </section>

  <section class="cases" id="cases">
    <div class="sec-head">
      <div>
        <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>DOCKET · ${esc(week)}</p>
        <h2 class="sec-title">오늘의 재판 사건</h2>
      </div>
      <p class="sec-desc">8가지 반전 원형으로 실제 스냅샷에서 자동 선정했습니다.<br>합의 붕괴 · 국내 AI 사각지대 · 커뮤니티 인용 · 1위인데 0/6 · 역주행 · 4주 급등락.</p>
    </div>
    <div class="case-grid">${cards}</div>
  </section>

  <section class="api-strip" id="api" aria-label="GenRank API v2 런타임 연동">
    <div class="api-strip-head">
      <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>GENRANK API v2 · RUNTIME</p>
      <h2 class="sec-title">판결 근거는 실시간 GenRank API v2로 확인합니다</h2>
      <p class="sec-desc">번들 스냅샷(${esc(week)} · 관측 ${esc(fmtKst(meta.observedAt || meta.builtAt))})을 기본 증거로 쓰고, <code>src/genrank.js</code>가 <code>https://www.genrank.com/api/v2</code>를 런타임에 직접 호출해 최신 완료 주차와 제품 순위를 확인합니다. 응답은 캐시(10~60분)되고, 키 없음·한도 초과·타임아웃이면 스냅샷으로 폴백합니다.</p>
    </div>
    <div class="api-grid">
      <a class="api-card" href="/api/genrank/runs" target="_blank" rel="noopener"><strong>GET /api/genrank/runs</strong><span>→ <code>/runs?language=ko&amp;weeks=4</code> 최신 완료 주차</span></a>
      <a class="api-card" href="/api/genrank/live" target="_blank" rel="noopener"><strong>GET /api/genrank/live</strong><span>→ <code>/runs</code> + <code>/categories/{{key}}/rankings</code> 실시간 확인</span></a>
      <a class="api-card" href="/api/genrank/entity/airpods-pro-3" target="_blank" rel="noopener"><strong>GET /api/genrank/entity/{{slug}}</strong><span>→ <code>/entities/{{id}}/overview</code> 제품별 실시간 개요</span></a>
      <a class="api-card" href="/live"><strong>실시간 API 근거 보기</strong><span>응답 상태 · 캐시 · 쿼터 · 스냅샷 폴백을 그대로 표시</span></a>
    </div>
  </section>

  <section class="rules" id="rules">
    <div class="sec-head">
      <div>
        <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>COURT RULES</p>
        <h2 class="sec-title">법정 규칙</h2>
      </div>
      <p class="sec-desc">점수를 보여 주는 대시보드가 아닙니다.<br>당신이 증거를 읽고 판결을 내리면, 데이터 기준 판결이 공개됩니다.</p>
    </div>
    <ol class="rule-grid">
      <li class="rule-card">
        <span class="rule-no">01</span>
        <h3>증거 공방</h3>
        <p>검사 측은 이탈·누락·커뮤니티 인용 쏠림을, 변호인 측은 순위·합의·신뢰 출처·상승세를 실제 수치와 GenRank.com 원문 링크로 제출합니다.</p>
      </li>
      <li class="rule-card">
        <span class="rule-no">02</span>
        <h3>당신의 판결</h3>
        <p>증거를 다 읽고 <strong>구매 승인(무죄) · 보류(관망) · 거품 기각(유죄)</strong> 중 하나를 선택합니다. 판결봉이 떨어지고 도장이 찍힙니다.</p>
      </li>
      <li class="rule-card">
        <span class="rule-no">03</span>
        <h3>데이터 판결 · 판결문</h3>
        <p>고정 규칙으로 산출한 <strong>거품 의심 지수(0~100)</strong>와 가중치를 투명하게 공개합니다. 내 판결과의 일치 여부를 확인하고 한 장짜리 판결문 PNG로 공유하세요.</p>
      </li>
    </ol>
    <div class="rule-note">
      <h4>${icon("scales", 18)} 데이터 기준 판결은 이렇게 계산합니다</h4>
      <p><strong>검사 가중(+)</strong> — 주간 합의 이탈 · 국내/글로벌 AI 누락 · 블로그·커뮤니티 인용 쏠림 · 고순위·저합의 · 인용 0건 · 낮은 포함률 · 4주 하락</p>
      <p><strong>변호인 가중(−)</strong> — 만장일치/강한 합의 · 글로벌·국내 교차 추천 · 주간 상승 · 4주 순위 상승 · 공식몰·언론 등 신뢰 출처</p>
      <p class="rule-thr">합산 점수 0~${THRESHOLDS.innocentMax} <strong>구매 승인(무죄)</strong> · ${THRESHOLDS.innocentMax + 1}~${THRESHOLDS.guiltyMin - 1} <strong>보류(관망)</strong> · ${THRESHOLDS.guiltyMin}~100 <strong>거품 기각(유죄)</strong>. 가중치는 모든 제품에 동일하게 적용되며, 판결 공개 화면에 항목별 점수가 그대로 표시됩니다.</p>
    </div>
  </section>
</main>
${footer(meta, data)}
<script id="search-data" type="application/json">${jsonForScript(data.search)}</script>
<script src="/app.js?v=${COURT_VERSION}" defer></script>`;

  const lobbyTitle = `AI 거품 법정 — 내가 판사야? | GenRank.com ${week} 실측 판결`;
  const lobbyDesc = `AI 6곳이 추천한 ${st.products}개 제품을 실제 GenRank.com ${week} 데이터 증거로 재판합니다. 검사와 변호인의 증거를 읽고 구매 승인·보류·거품 기각 판결을 내리세요.`;
  const lobbyLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "AI 거품 법정 — 내가 판사야?",
      url: base + "/",
      inLanguage: "ko",
      description: lobbyDesc,
      publisher: { "@type": "Organization", name: "AI 거품 법정" },
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: `오늘의 재판 사건 8건 (${week})`,
      numberOfItems: today.length,
      itemListElement: today.map((c, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: `${c.name} — ${c.tag}`,
        url: `${base}/trial/${encodeURIComponent(c.slug)}`,
      })),
    },
  ];

  return head({
    title: lobbyTitle,
    description: lobbyDesc,
    canonical: base + "/",
    image: base + "/og.png",
    jsonLd: lobbyLd,
  }) + body;
}

// ======================= 재판정 (/trial/{slug}) =======================
function evidenceCard(e, side, idx) {
  const label = side === "p" ? "검사" : "변호";
  const links = (e.links || []).map((l) => {
    if (l.external) {
      return `<a class="ev-link ev-link-ext" href="${esc(l.url)}" target="_blank" rel="noopener nofollow">${icon("external", 13)}<span>${esc(l.label)}</span></a>`;
    }
    return `<a class="ev-link" href="${esc(l.url)}" target="_blank" rel="noopener">${icon("arrowUpRight", 13)}<span>${esc(l.label)}</span></a>`;
  }).join("");
  return `<article class="ev-card ev-${side} ev-${esc(e.strength || "weak")}">
    <div class="ev-head"><span class="ev-no">${label} ${idx + 1}</span><span class="ev-tag">${esc(e.tag || "")}</span></div>
    <h3 class="ev-title">${esc(e.title)}</h3>
    <p class="ev-detail">${esc(e.detail)}</p>
    ${links ? `<div class="ev-links">${links}</div>` : ""}
  </article>`;
}

function factorRow(f) {
  const cls = f.side === "prosecution" ? "f-p" : f.side === "defense" ? "f-d" : "f-n";
  const pts = f.points > 0 ? `+${f.points}` : f.points < 0 ? `${f.points}` : "0";
  return `<li class="factor ${cls}">
    <span class="factor-pts">${esc(pts)}</span>
    <div class="factor-body"><strong>${esc(f.label)}</strong><p>${esc(f.detail)}</p></div>
  </li>`;
}

function validUrl(u) {
  return typeof u === "string" && /^https?:\/\//i.test(u) ? u : null;
}

export function renderTrial(data, slug, base, activeEnv) {
  const meta = data.meta;
  const it = data.items[slug];
  const today = buildToday(data);
  const todayIdx = today.findIndex((c) => c.slug === slug);
  const todayCase = todayIdx >= 0 ? today[todayIdx] : null;
  const nextCase = today[(todayIdx >= 0 ? todayIdx + 1 : 0) % today.length];

  const s = summarize(it);
  const verdict = computeVerdict(it);
  const ev = buildEvidence(it);
  const charge = ev.charge;
  const catName = it.cat[1] || "미분류";
  const rank = it.cat[2];
  const total = it.cat[3];
  const caseNo = todayIdx >= 0 ? `2026-53-${String(todayIdx + 1).padStart(2, "0")}` : "2026-53-임시";
  const tag = todayCase ? todayCase.tag : "임시 사건";
  const img = validUrl(it.img);
  const monogram = String(it.name || "?").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2) || "?";

  const pList = ev.prosecution.map((e, i) => evidenceCard(e, "p", i)).join("");
  const dList = ev.defense.map((e, i) => evidenceCard(e, "d", i)).join("");

  const factorsHtml = verdict.factors.map(factorRow).join("");
  const dv = VERDICTS[verdict.verdict];

  const altLinks = (it.alts || []).map((a) => {
    const [aname, aslug, arank, aprev] = a;
    const deltaTxt = aprev != null && arank != null ? (aprev > arank ? `지난주 ${aprev}위 → ▲${aprev - arank}` : aprev < arank ? `지난주 ${aprev}위 → ▼${arank - aprev}` : `지난주 ${aprev}위 → 변동 없음`) : "";
    return `<a class="alt-card" href="/trial/${encodeURIComponent(aslug)}">
      <span class="alt-rank">${esc(arank ?? "-")}위</span>
      <span class="alt-body"><strong>${esc(aname)}</strong><small>${esc(catName)}${deltaTxt ? " · " + esc(deltaTxt) : ""}</small></span>
      <span class="alt-go">${icon("arrowRight", 16)}</span>
    </a>`;
  }).join("");

  const srcLinks = sourceLinks(it);
  const citeLinks = (it.citations || []).slice(0, 3).map((ct) => [ct[1], ct[0]]);

  const facts = [
    { k: "AI 합의", v: `${s.m}/${s.of}`, sub: s.prevM != null ? `지난주 ${s.prevM}/${s.prevOf}` : "지난주 비교 없음" },
    { k: "글로벌 AI", v: `${s.gl}/4`, sub: "Claude · Gemini · GPT · Google AIO" },
    { k: "국내 AI", v: `${s.nv}/2`, sub: "Naver AI Tab · Briefing" },
    { k: "인용 원문", v: `${s.nc}건`, sub: `블로그·커뮤니티 ${s.buckets.ugc}건` },
  ].map((f) => `<div class="fact"><dt>${esc(f.k)}</dt><dd>${esc(f.v)}</dd><small>${esc(f.sub)}</small></div>`).join("");

  const json = {
    slug,
    name: it.name,
    entityName: it.entityName || "",
    img,
    monogram,
    catName,
    rank,
    total,
    caseNo,
    tag,
    url: `${base}/trial/${encodeURIComponent(slug)}`,
    base,
    weekLabel: meta.weekLabel,
    weekStart: meta.weekStart,
    observedAt: meta.observedAt || meta.builtAt,
    source: meta.source || "GenRank.com",
    entityId: it.eid || null,
    links: { entity: it.links[0] || null, question: it.links[1] || null, category: it.links[2] || null },
    dataVerdictLabel: `${dv.label} (${dv.sub})`,
    verdict: { score: verdict.score, verdict: verdict.verdict, insufficient: !!verdict.insufficient },
    factors: verdict.factors,
    evidences: { p: ev.prosecution.map((e) => e.title), d: ev.defense.map((e) => e.title) },
    nextSlug: nextCase ? nextCase.slug : null,
    nextName: nextCase ? nextCase.name : null,
    nextTag: nextCase ? nextCase.tag : null,
    alts: (it.alts || []).map((a) => ({ name: a[0], slug: a[1], rank: a[2] })),
  };

  const body = `
${topbar(meta, "trial")}
<main class="trial">
  <nav class="crumbs" aria-label="사건 경로">
    <a class="back" href="/">${icon("arrowRight", 15, "flip")} 법정 로비</a>
    <span class="crumb-sep" aria-hidden="true">/</span>
    <span class="crumb-case">사건번호 ${esc(caseNo)}</span>
    <span class="crumb-tag">${esc(tag)}</span>
    <span class="crumb-src">출처: GenRank.com · ${esc(meta.weekLabel)}</span>
  </nav>

  <section class="accused" aria-label="피고인 정보">
    <div class="accused-photo ${img ? "has-img" : "no-img"}">
      ${img ? `<img src="${esc(img)}" alt="${esc(it.name)} 제품 사진" loading="eager" referrerpolicy="no-referrer" onerror="this.closest('.accused-photo').classList.add('img-failed');this.remove();">` : ""}
      <span class="accused-mono" aria-hidden="true">${esc(monogram)}</span>
      <span class="accused-role">피고인</span>
    </div>
    <div class="accused-main">
      <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>${esc(tag)} · ${esc(catName)} · GenRank ${esc(rank ?? "-")}위 / ${esc(total ?? "-")}개</p>
      <h1 class="accused-name">${esc(it.name)}</h1>
      <p class="charge"><span class="charge-label">기소장</span><span>${esc(charge)}</span></p>
      ${srcLinks.length ? `<p class="accused-src"><span class="accused-src-k">${icon("book", 13)} 근거 원문</span>${srcLinks.map(([label, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(label)} ${icon("arrowUpRight", 12)}</a>`).join("")}${citeLinks.map(([dom, u]) => validUrl(u) ? `<a class="accused-cite" href="${esc(u)}" target="_blank" rel="noopener nofollow">${esc(dom)} 인용 원문 ${icon("arrowUpRight", 11)}</a>` : "").join("")}<span class="accused-src-src">출처: GenRank.com · ${esc(meta.weekLabel)} · 관측 ${esc(meta.weekStart)} · 확인 ${esc(fmtKst(meta.observedAt || meta.builtAt))}</span></p>` : ""}
      <div class="live-check" id="live-check" data-slug="${esc(slug)}">
        <button type="button" class="link-btn" id="btn-live-check">${icon("refresh", 14)} 실시간 GenRank API v2로 다시 확인</button>
        <span class="live-check-status" id="live-check-status" role="status"></span>
      </div>
    </div>
    <dl class="accused-facts">${facts}</dl>
  </section>

  <section class="arena" id="evidence" aria-label="증거 공방">
    <div class="sec-head tight">
      <div>
        <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>EVIDENCE</p>
        <h2 class="sec-title">증거 공방</h2>
      </div>
      <p class="sec-desc">양측이 제출한 증거는 모두 GenRank.com ${esc(meta.weekLabel)} 실측 데이터와 실제 인용 URL에서 나왔습니다.</p>
    </div>
    <div class="arena-tabs" role="tablist" aria-label="증거 측 선택">
      <button type="button" role="tab" id="tab-p" aria-controls="panel-p" aria-selected="true" class="arena-tab is-on" data-side="p">검사 측 <span>거품 의심</span></button>
      <button type="button" role="tab" id="tab-d" aria-controls="panel-d" aria-selected="false" class="arena-tab" data-side="d">변호인 측 <span>진짜 가치</span></button>
    </div>
    <div class="arena-grid">
      <section class="side side-p" id="panel-p" data-panel="p" role="tabpanel" aria-labelledby="tab-p">
        <header class="side-head">
          <span class="side-ic">${icon("alert", 22)}</span>
          <div><p class="side-role">검사 측</p><h3>거품 의심</h3><p class="side-sub">${ev.prosecution.length}건의 기소 증거</p></div>
        </header>
        <div class="ev-list">${pList}</div>
      </section>
      <section class="side side-d" id="panel-d" data-panel="d" role="tabpanel" aria-labelledby="tab-d">
        <header class="side-head">
          <span class="side-ic">${icon("shieldCheck", 22)}</span>
          <div><p class="side-role">변호인 측</p><h3>진짜 가치</h3><p class="side-sub">${ev.defense.length}건의 변호 증거</p></div>
        </header>
        <div class="ev-list">${dList}</div>
      </section>
    </div>
  </section>

  <section class="bench" id="verdict" aria-label="판결">
    <div class="sec-head tight">
      <div>
        <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>YOUR VERDICT</p>
        <h2 class="sec-title">내가 판사야?</h2>
      </div>
      <p class="sec-desc">양쪽 증거를 다 읽었다면, 판결봉을 내리세요.<br>누르는 순간 데이터 기준 판결과 산출 근거가 공개됩니다.</p>
    </div>

    <div class="verdict-options" role="group" aria-label="판결 선택">
      <button type="button" class="vbtn vbtn-innocent" data-verdict="innocent">
        <span class="vbtn-ic">${icon("shieldCheck", 26)}</span>
        <span class="vbtn-main"><strong>구매 승인</strong><small>무죄 · 사도 된다</small></span>
        <span class="vbtn-key">A</span>
      </button>
      <button type="button" class="vbtn vbtn-hold" data-verdict="hold">
        <span class="vbtn-ic">${icon("pause", 26)}</span>
        <span class="vbtn-main"><strong>보류</strong><small>관망 · 더 지켜본다</small></span>
        <span class="vbtn-key">B</span>
      </button>
      <button type="button" class="vbtn vbtn-guilty" data-verdict="guilty">
        <span class="vbtn-ic">${icon("gavel", 26)}</span>
        <span class="vbtn-main"><strong>거품 기각</strong><small>유죄 · 지금은 안 산다</small></span>
        <span class="vbtn-key">C</span>
      </button>
    </div>

    <div class="gavel-stage" id="gavel-stage" aria-hidden="true">
      <div class="gavel-swing">${icon("gavel", 88)}</div>
      <div class="gavel-impact"><span>쾅!</span></div>
    </div>

    <div class="reveal is-hidden" id="reveal" aria-live="polite">
      <div class="reveal-head">
        <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>JUDGMENT · 판결 선고</p>
        <h3 class="reveal-title">판결이 선고되었습니다</h3>
      </div>
      <div class="reveal-grid">
        <div class="my-verdict">
          <p class="cell-label">나의 판결</p>
          <div class="stamp-wrap"><div class="stamp" id="my-stamp" data-verdict="">${sealRound("판결")}</div></div>
          <p class="my-verdict-label" id="my-verdict-label">—</p>
          <p class="my-verdict-line" id="my-verdict-line"></p>
        </div>
        <div class="data-verdict">
          <p class="cell-label">데이터 기준 판결 <span class="cell-note">GenRank.com ${esc(meta.weekLabel)} · 고정 규칙</span></p>
          <p class="data-verdict-label" id="data-verdict-label">
            <strong>${esc(dv.label)} (${esc(dv.sub)})</strong>
          </p>
          <p class="match-line" id="match-line"></p>
          <div class="score-wrap">
            <div class="score-head"><span>거품 의심 지수</span><strong><span id="score-num">${esc(verdict.score)}</span><small> / 100</small></strong></div>
            <div class="score-track" role="img" aria-label="거품 의심 지수 ${esc(verdict.score)}점 (100점 만점)">
              <span class="score-zone z-ok" style="width:${THRESHOLDS.innocentMax + 1}%"></span>
              <span class="score-zone z-hold" style="left:${THRESHOLDS.innocentMax + 1}%;width:${THRESHOLDS.guiltyMin - THRESHOLDS.innocentMax - 1}%"></span>
              <span class="score-zone z-bad" style="left:${THRESHOLDS.guiltyMin}%;width:${100 - THRESHOLDS.guiltyMin}%"></span>
              <span class="score-marker" id="score-marker" style="left:${Math.max(0, Math.min(100, verdict.score))}%"></span>
            </div>
            <div class="score-scale"><span>0 무죄</span><span>${THRESHOLDS.innocentMax + 1}–${THRESHOLDS.guiltyMin - 1} 보류</span><span>${THRESHOLDS.guiltyMin}–100 유죄</span></div>
            <p class="score-band">판정 구간: <strong>${esc(scoreBand(verdict.score))}</strong></p>
          </div>
        </div>
      </div>

      <div class="factors-wrap">
        <h4>데이터 판결의 산출 근거 <span>점수 = 검사 가중 합 − 변호인 가중 합 (0~100)</span></h4>
        <ul class="factors" id="factors">${factorsHtml}</ul>
      </div>

      <nav class="next-actions" aria-label="판결 후 다음 행동">
        <p class="next-actions-k">${icon("gavel", 15)} 판결 후 다음 행동</p>
        <div class="na-grid">
          <a class="na-card na-1" href="${nextCase ? "/trial/" + encodeURIComponent(nextCase.slug) : "/"}" id="na-next">
            <span class="na-no">①</span>
            <strong>다음 사건 계속 심리하기</strong>
            <small>${esc(nextCase ? `${nextCase.name} · ${nextCase.tag}` : "오늘의 재판 사건 보기")} ${icon("arrowRight", 13)}</small>
          </a>
          <button type="button" class="na-card na-2" id="na-copy">
            <span class="na-no">②</span>
            <strong>내 판결 결과 링크 공유·복사</strong>
            <small>이 사건 판결 링크와 요약을 복사합니다 ${icon("copy", 13)}</small>
          </button>
          <button type="button" class="na-card na-3" id="na-records" aria-expanded="false" aria-controls="records-panel">
            <span class="na-no">③</span>
            <strong>전체 판결 기록표</strong>
            <small>내가 내린 판결 vs AI 쏠림(데이터 기준 판결) 비교</small>
          </button>
          <a class="na-card na-4" href="/live?slug=${encodeURIComponent(slug)}" id="na-live">
            <span class="na-no">④</span>
            <strong>실시간 GenRank API 근거 보기</strong>
            <small>${esc(meta.source || "GenRank.com")} API v2 · 원문 링크 · 스냅샷/라이브 출처 ${icon("arrowUpRight", 13)}</small>
          </a>
        </div>
        <section class="records-panel is-hidden" id="records-panel" aria-label="내 판결 기록표">
          <div class="records-head"><h4>${icon("book", 15)} 내 판결 기록표</h4><p>이 브라우저(localStorage)에 저장된 판결만 표시합니다. 실제 다른 사용자 통계가 아닙니다.</p></div>
          <div class="records-table-wrap" id="records-table"></div>
        </section>
      </nav>

      <div class="votes" id="votes">
        <h4>이 브라우저의 판결 기록</h4>
        <p class="votes-note">${icon("info", 14)} 실제 다른 사용자 통계가 아닙니다. 이 브라우저(localStorage)에 저장된 판결만 집계합니다.</p>
        <div class="vote-bars" id="vote-bars"></div>
        <p class="vote-total" id="vote-total"></p>
      </div>

      <div class="share" id="share">
        <div class="share-copy">
          <h4>한 장짜리 공유 판결문</h4>
          <p>내 판결과 데이터 판결을 담은 판결문 카드를 저장하거나 링크를 복사하세요.</p>
          <div class="share-actions">
            <button type="button" class="btn btn-gold" id="btn-png">${icon("download", 17)} 판결문 PNG 저장</button>
            <button type="button" class="btn btn-ghost" id="btn-copy">${icon("copy", 16)} 링크 복사</button>
            <button type="button" class="btn btn-ghost" id="btn-share" hidden>${icon("share", 16)} 공유하기</button>
          </div>
          <p class="share-status" id="share-status" role="status"></p>
        </div>
        <div class="share-preview"><canvas id="verdict-card" width="1080" height="1350" aria-label="공유 판결문 카드 미리보기"></canvas></div>
      </div>
    </div>
  </section>

  <section class="after" id="after" aria-label="다음 행동">
    <div class="alts-wrap">
      <div class="sec-head tight">
        <div>
          <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>NEXT WITNESS</p>
          <h2 class="sec-title">대체 1위 증인 소환</h2>
        </div>
        <p class="sec-desc">같은 카테고리의 다른 후보 제품을 법정에 세워 판결을 비교해 보세요.</p>
      </div>
      ${altLinks ? `<div class="alt-list">${altLinks}</div>` : `<p class="alts-empty">이 제품에 대한 대체 후보 데이터가 이번 스냅샷에 없습니다.</p>`}
    </div>
    <div class="next-bar">
      <a class="next-case" href="${nextCase ? "/trial/" + encodeURIComponent(nextCase.slug) : "/"}">
        <span class="next-k">다음 사건 · ${esc(nextCase ? nextCase.tag : "법정 로비")}</span>
        <strong>${esc(nextCase ? nextCase.name : "오늘의 재판 사건 보기")}</strong>
        <span class="next-go">${icon("arrowRight", 18)}</span>
      </a>
      <a class="next-lobby" href="/">법정 로비로 ${icon("arrowRight", 15)}</a>
    </div>
  </section>
</main>
${footer(meta, data)}
<script id="trial-data" type="application/json">${jsonForScript(json)}</script>
<script src="/app.js?v=${COURT_VERSION}" defer></script>`;

  const trialTitle = `${it.name} — ${tag} 재판 | AI 거품 법정`;
  const trialDesc = `${it.name}: ${charge} GenRank.com ${meta.weekLabel} 실측 증거로 직접 판결을 내려 보세요.`;
  const trialUrl = `${base}/trial/${encodeURIComponent(slug)}`;
  const trialLd = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: trialTitle,
    description: trialDesc,
    url: trialUrl,
    inLanguage: "ko",
    isPartOf: { "@type": "WebSite", name: "AI 거품 법정 — 내가 판사야?", url: base + "/" },
    about: { "@type": "Thing", name: it.name, url: (it.links && it.links[0]) || trialUrl },
    breadcrumb: {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "AI 거품 법정", item: base + "/" },
        { "@type": "ListItem", position: 2, name: `${it.name} — ${tag} 재판`, item: trialUrl },
      ],
    },
    relatedLink: (it.links || []).filter(Boolean),
  };

  return head({
    title: trialTitle,
    description: trialDesc,
    canonical: trialUrl,
    image: base + "/og.png",
    jsonLd: trialLd,
  }) + body;
}

// ======================= 실시간 GenRank API 근거 (/live) =======================
export function renderLive(data, base, slug) {
  const meta = data.meta;
  const st = data.stats;
  const it = slug ? data.items[slug] : null;
  const obs = fmtKst(meta.observedAt || meta.builtAt);
  const today = buildToday(data);
  const entityHtml = it ? `
  <section class="live-entity" id="live-entity" data-slug="${esc(slug)}">
    <div class="live-sec-head">
      <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>ENTITY CHECK · ${esc(it.name)}</p>
      <h2 class="sec-title">선택한 제품의 실시간 개요</h2>
    </div>
    <div class="live-entity-grid">
      <div class="live-entity-card">
        <p class="live-k">번들 스냅샷 (${esc(meta.weekLabel)})</p>
        <dl class="live-dl">
          <dt>제품</dt><dd>${esc(it.name)}</dd>
          <dt>카테고리</dt><dd>${esc(it.cat[1])} · ${esc(it.cat[2] ?? "-")}위 / ${esc(it.cat[3] ?? "-")}개</dd>
          <dt>AI 합의</dt><dd>${it.consensus ? esc(`${it.consensus.m}/${it.consensus.of}`) : "-"}</dd>
          <dt>인용 원문</dt><dd>${esc((it.citations || []).length)}건</dd>
          <dt>관측 · 확인</dt><dd>${esc(meta.weekStart)} · ${esc(obs)}</dd>
        </dl>
        <div class="live-links">
          ${sourceLinks(it).map(([label, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(label)} ${icon("arrowUpRight", 12)}</a>`).join("")}
          <a href="/trial/${encodeURIComponent(slug)}">재판정으로 돌아가기 ${icon("arrowRight", 12)}</a>
        </div>
      </div>
      <div class="live-entity-result" id="live-entity-result" aria-live="polite">
        <div class="live-loading"><span class="sd-spin" aria-hidden="true"></span>GenRank API v2 <code>/entities/{id}/overview</code> 호출 중…</div>
      </div>
    </div>
  </section>` : `
  <section class="live-entity-pick">
    <div class="live-sec-head">
      <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>제품별 실시간 확인</p>
      <h2 class="sec-title">오늘의 사건으로 실시간 개요 확인하기</h2>
    </div>
    <div class="alt-list">${today.slice(0, 4).map((c) => `<a class="alt-card" href="/live?slug=${encodeURIComponent(c.slug)}">
      <span class="alt-rank">${esc(c.rank ?? "-")}위</span>
      <span class="alt-body"><strong>${esc(c.name)}</strong><small>${esc(c.tag)} · ${esc(c.stat)}</small></span>
      <span class="alt-go">${icon("arrowRight", 16)}</span>
    </a>`).join("")}</div>
  </section>`;

  const body = `
${topbar(meta, "live")}
<main class="live-page">
  <nav class="crumbs" aria-label="사건 경로">
    <a class="back" href="/">${icon("arrowRight", 15, "flip")} 법정 로비</a>
    <span class="crumb-sep" aria-hidden="true">/</span>
    <span class="crumb-case">실시간 GenRank API 근거</span>
    <span class="crumb-src">출처: GenRank.com · ${esc(meta.weekLabel)}</span>
  </nav>

  <section class="live-hero">
    <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>LIVE EVIDENCE · GENRANK API v2 · RUNTIME</p>
    <h1 class="live-title">실시간 <em>GenRank API 근거</em></h1>
    <p class="live-sub">이 사이트는 번들 스냅샷(<b>${esc(meta.weekLabel)}</b> · 관측 ${esc(obs)})을 증거의 기본값으로 쓰고,<br><code>src/genrank.js</code>가 <code>${esc(meta.apiBase || "https://www.genrank.com/api/v2")}</code>를 런타임에 직접 호출해 최신 완료 주차·카테고리 순위·제품 개요를 확인합니다.</p>
    <p class="live-policy">${icon("info", 15)} 서버 사이드 Worker secret(<code>GENRANK_API_KEY</code>)로만 호출합니다. 응답은 Cache API + 메모리에 10~60분 캐시되고, 키 없음 · 한도 초과(429) · 타임아웃 · 5xx이면 번들 스냅샷으로 자동 폴백해 사이트가 멈추지 않습니다. 폴백 시에는 <code>source: "snapshot_fallback"</code>을 그대로 표시합니다.</p>
  </section>

  <section class="live-snapshot" aria-label="번들 스냅샷 관측 정보">
    <div class="live-stat"><span>관측 주차</span><strong>${esc(meta.weekLabel)}</strong><small>${esc(meta.weekStart)} ~ · 방법론 ${esc(meta.methodologyVersion)}</small></div>
    <div class="live-stat"><span>스냅샷 확인 시각</span><strong>${esc(obs)}</strong><small>원본 built_at ${esc(meta.builtAt || "-")}</small></div>
    <div class="live-stat"><span>심리 대상</span><strong>${esc(st.products)}</strong><small>제품 · 인용 ${esc(st.citations.toLocaleString("en-US"))}건</small></div>
    <div class="live-stat"><span>런타임 클라이언트</span><strong>src/genrank.js</strong><small>API Base ${esc(meta.apiBase || "https://www.genrank.com/api/v2")}</small></div>
  </section>

  <section class="live-status-sec" aria-label="실시간 API 응답 상태">
    <div class="live-sec-head">
      <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>LIVE RESPONSE</p>
      <h2 class="sec-title">지금 GenRank API v2 응답</h2>
      <p class="sec-desc">이 영역은 페이지를 열 때 브라우저가 <code>/api/genrank/live</code>를 호출해 실제 응답을 그대로 그립니다. 스냅샷 폴백이면 그 사실과 이유를 숨기지 않고 표시합니다.</p>
    </div>
    <div class="live-status-card" id="live-status" aria-live="polite">
      <div class="live-loading"><span class="sd-spin" aria-hidden="true"></span>GenRank API v2에 실시간으로 연결 중…</div>
    </div>
  </section>
${entityHtml}

  <section class="live-endpoints" aria-label="런타임 API 경로">
    <div class="live-sec-head">
      <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>ENDPOINTS · CODE MAP</p>
      <h2 class="sec-title">코드에서 바로 보이는 호출 경로</h2>
    </div>
    <div class="live-table-wrap">
      <table class="live-table">
        <thead><tr><th>이 사이트 엔드포인트</th><th>Worker 처리</th><th>GenRank.com API v2 호출</th><th>반환</th></tr></thead>
        <tbody>
          <tr><td><a href="/api/health" target="_blank" rel="noopener"><code>GET /api/health</code></a></td><td><code>src/worker.js</code></td><td>—</td><td>버전 · 주차 · 관측 시각 · API 연동 상태</td></tr>
          <tr><td><a href="/api/genrank/runs" target="_blank" rel="noopener"><code>GET /api/genrank/runs</code></a></td><td><code>getRuns()</code></td><td><code>GET /runs?language=ko&amp;weeks=4</code></td><td>최신 완료 주차 · 스냅샷 대비 갱신 필요 여부 · 쿼터</td></tr>
          <tr><td><a href="/api/genrank/live" target="_blank" rel="noopener"><code>GET /api/genrank/live</code></a></td><td><code>getLiveSummary()</code></td><td><code>GET /runs</code> + <code>GET /categories/{key}/rankings?language=ko&amp;limit=5</code></td><td>실시간 상태 · 카테고리 상위 5 · 캐시 · cron 점검 상태</td></tr>
          <tr><td><code>GET /api/genrank/entity/{slug}</code></td><td><code>getEntityLive()</code></td><td><code>GET /entities/{id}/overview?language=ko</code></td><td>제품별 실시간 순위 · 점수 · 스냅샷 일치 여부</td></tr>
          <tr><td><code>scheduled()</code> Cron Trigger</td><td><code>runScheduledCheck()</code></td><td><code>GET /runs?language=ko&amp;weeks=2</code></td><td>새 완료 주차 감지 → Cache API에 점검 상태 기록</td></tr>
        </tbody>
      </table>
    </div>
    <p class="live-doc-links">GenRank API v2 문서: <a href="${esc(meta.apiDocs || "https://www.genrank.com/api/v2/docs.md")}" target="_blank" rel="noopener">www.genrank.com/api/v2/docs.md ${icon("arrowUpRight", 12)}</a> · 데이터 출처: <a href="${esc(meta.sourceBase || "https://www.genrank.com/ko-kr")}" target="_blank" rel="noopener">GenRank.com ${esc(meta.weekLabel)} ${icon("arrowUpRight", 12)}</a></p>
  </section>

  <section class="live-cron" aria-label="주간 자동 갱신 구조">
    <div class="live-sec-head">
      <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>WEEKLY REFRESH</p>
      <h2 class="sec-title">새 측정 주 자동 갱신 구조</h2>
    </div>
    <ol class="live-steps">
      <li><b>① Worker Cron Trigger</b> <code>wrangler.toml</code> — 매일 06:00 KST(<code>0 21 * * *</code>) · 일요일 03:00 KST(<code>0 18 * * 6</code>)에 <code>scheduled()</code>가 <code>GET /runs?language=ko&amp;weeks=2</code>로 최신 완료 주차를 확인하고 Cache API에 점검 상태를 기록합니다.</li>
      <li><b>② <code>scripts/refresh_data.mjs</code></b> — 같은 <code>/runs</code> 확인 후 새 완료 주차가 있으면 새 스냅샷으로 <code>src/data.json</code>을 재빌드하고 테스트·배포까지 이어갑니다.</li>
      <li><b>③ GitHub Actions <code>.github/workflows/weekly-refresh.yml</code></b> — 매주 일요일 03:00 KST에 같은 스크립트를 예약 실행합니다(<code>workflow_dispatch</code> 수동 실행 가능).</li>
      <li><b>④ 화면 자동 갱신</b> — 새 스냅샷이 배포되면 오늘의 재판 사건 8건·모든 재판정의 "지난주 대비" 수치·관측 시각이 하드코딩 없이 자동으로 바뀝니다.</li>
    </ol>
  </section>
</main>
${footer(meta, data)}
<script src="/app.js?v=${COURT_VERSION}" defer></script>`;

  const title = it ? `${it.name} 실시간 GenRank API 근거 | AI 거품 법정` : "실시간 GenRank API 근거 | AI 거품 법정";
  const desc = `AI 거품 법정의 런타임 GenRank.com API v2 연동 상태 — 최신 완료 주차, 카테고리 순위, 제품별 개요를 실시간으로 확인하고 스냅샷 폴백·캐시·쿼터를 정직하게 표시합니다.`;
  return head({ title, description: desc, canonical: base + "/live", image: base + "/og.png" }) + body;
}

// ======================= 404 =======================
export function renderNotFound(data, base, slug) {
  const meta = data.meta;
  const today = buildToday(data);
  const cards = today.slice(0, 4).map((c) => `<a class="alt-card" href="/trial/${encodeURIComponent(c.slug)}">
      <span class="alt-rank">${esc(c.rank ?? "-")}위</span>
      <span class="alt-body"><strong>${esc(c.name)}</strong><small>${esc(c.tag)} · ${esc(c.stat)}</small></span>
      <span class="alt-go">${icon("arrowRight", 16)}</span>
    </a>`).join("");
  const body = `
${topbar(meta, "none")}
<main class="notfound">
  <p class="kicker"><span class="kicker-bar" aria-hidden="true"></span>RECORD NOT FOUND</p>
  <h1>그런 사건은<br><em>기록에 없습니다.</em></h1>
  <p class="nf-sub">${slug ? `‘${esc(slug)}’에 해당하는 제품을 ${esc(meta.weekLabel)} 스냅샷에서 찾지 못했습니다.` : "주소가 올바르지 않습니다."} 로비에서 다시 검색하거나 오늘의 사건을 골라 보세요.</p>
  <div class="hero-cta"><a class="btn btn-gold" href="/">법정 로비로 ${icon("arrowRight", 17)}</a><button type="button" class="btn btn-ghost" data-random-trial>${icon("refresh", 16)} 무작위 사건 소환</button></div>
  <div class="alt-list nf-list">${cards}</div>
</main>
${footer(meta, data)}
<script src="/app.js?v=${COURT_VERSION}" defer></script>`;
  return head({ title: "사건을 찾을 수 없습니다 | AI 거품 법정", description: "요청하신 제품 사건이 GenRank 스냅샷에 없습니다.", canonical: base + "/", image: base + "/og.png" }) + body;
}
