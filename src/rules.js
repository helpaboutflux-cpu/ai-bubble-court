// AI 거품 법정 — 법리(규칙) 모듈. 순수 함수만 사용하며, 모든 수치는 data.json(GenRank.com 2026-53 주 스냅샷)의
// 실제 필드에서만 계산합니다. LLM 호출 0 · 외부 요청 0 · 하드코딩된 제품 수치 0.
//
// 구성:
//   1) 인용 도메인 분류 (블로그·커뮤니티 / 쇼핑·리뷰 플랫폼 / 영상 / 공식몰·언론 등)
//   2) AI 엔진 국적 분류 (네이버 2곳 vs 글로벌 4곳)
//   3) 거품 의심 지수(0~100) + 데이터 기준 판결(무죄 / 보류 / 유죄) — 검사·변호인 가중치 공개
//   4) 오늘의 재판 사건 8건 자동 선정 (8가지 반전 원형)
//   5) 검사 측 / 변호인 측 증거 목록 생성 (모두 GenRank 원문·실제 인용 URL 연결)

export const COURT_VERSION = "1.1.0";

export const VERDICTS = {
  innocent: { key: "innocent", label: "구매 승인", sub: "무죄", en: "NOT GUILTY", line: "사도 된다 — 근거가 충분하다", stamp: "무죄" },
  hold: { key: "hold", label: "보류", sub: "관망", en: "HOLD", line: "조금 더 지켜보자 — 증거가 갈린다", stamp: "보류" },
  guilty: { key: "guilty", label: "거품 기각", sub: "유죄", en: "GUILTY", line: "지금은 사지 마라 — 거품이 의심된다", stamp: "유죄" },
};

export const THRESHOLDS = { innocentMax: 14, guiltyMin: 45 };

// ---------- 도메인 분류 ----------
export const UGC_RE = /(?:^|\.)(?:blog\.naver\.com|cafe\.naver\.com|tistory\.com|velog\.io|note\.com|reddit\.com|namu\.wiki|a-ha\.io|tilnote\.io|dcinside\.com|theqoo\.net|instagram\.com|threads\.net|brunch\.co\.kr|medium\.com|slrclub\.win|blogspot\.com|wordpress\.com|clien\.net|ppomppu\.co\.kr|ruliweb\.com|todayhumor\.co\.kr|dogdrip\.net|fmkorea\.com|instiz\.net)$/i;
export const SHOP_RE = /(?:^|\.)(?:product\.shopping\.naver\.com|shopping\.naver\.com|shopping\.google\.com|brand\.naver\.com|smartstore\.naver\.com|coupang\.com|prod\.danawa\.com|danawa\.com|oliveyoung\.co\.kr|musinsa\.com|ohou\.se|glowpick\.com|hwahae\.co\.kr|chicpap\.com|picku\.io|nosearch\.com|gmarket\.co\.kr|auction\.co\.kr|11st\.co\.kr|ssg\.com|emart\.ssg\.com|kurly\.com|costco\.co\.kr|ably\.kr|zigzag\.me|29cm\.co\.kr|wconcept\.co\.kr|ssfshop\.com|lfmall\.co\.kr|hmall\.com|uniqlo\.com|lotteon\.com|wemakeprice\.com|tmon\.co\.kr|interpark\.com|aliexpress\.com|amazon\.com|iherb\.com|kyobobook\.co\.kr|yes24\.com|aladin\.co\.kr|homeplus\.co\.kr|kolonmall\.com)$/i;
export const VIDEO_RE = /(?:^|\.)(?:youtube\.com|youtu\.be|tiktok\.com|twitch\.tv)$/i;

export const BUCKET_LABEL = {
  ugc: "블로그·커뮤니티",
  shop: "쇼핑·리뷰 플랫폼",
  video: "영상(YouTube 등)",
  other: "공식몰·언론 등",
};

export function classifyDomain(domain) {
  const d = String(domain || "").toLowerCase().replace(/^www\./, "");
  if (!d) return "other";
  if (UGC_RE.test(d)) return "ugc";
  if (SHOP_RE.test(d)) return "shop";
  if (VIDEO_RE.test(d)) return "video";
  return "other";
}

// 모델 튜플 [name, provider, rank, mentioned] 기준의 네이버 판별 (provider가 정확한 근거)
export function modelIsNaver(tuple) {
  return /naver/i.test(String(tuple?.[1] || ""));
}

export function round1(n) { return Math.round(Number(n) * 10) / 10; }
export function pct(part, total) { return total > 0 ? Math.round((part / total) * 1000) / 10 : 0; }

// ---------- 제품 요약 ----------
export function summarize(item) {
  const cs = item.consensus || null;
  const models = cs ? (cs.models || []) : [];
  const m = cs ? (cs.m ?? 0) : 0;
  const of = cs ? (cs.of ?? 6) : 6;
  const glModels = models.filter((x) => x[3] && !modelIsNaver(x));
  const nvModels = models.filter((x) => x[3] && modelIsNaver(x));
  const cites = item.citations || [];
  const buckets = { ugc: 0, shop: 0, video: 0, other: 0 };
  for (const c of cites) buckets[classifyDomain(c[1])] += 1;
  const trend = (item.trend || []).filter((t) => Number(t[1]) > 0);
  const first = trend.length ? trend[0][1] : null;
  const last = trend.length ? trend[trend.length - 1][1] : null;
  const swing = first != null && last != null ? first - last : 0; // +면 순위 상승(숫자 감소)
  const prevM = item.prev ? item.prev[0] : null;
  const prevOf = item.prev ? item.prev[1] : of;
  const rank = item.cat?.[2] ?? null;
  const total = item.cat?.[3] ?? null;
  return {
    m, of, prevM, prevOf, rank, total,
    prevRank: item.prevRank ?? null,
    gl: glModels.length, nv: nvModels.length,
    glNames: glModels.map((x) => x[0]), nvNames: nvModels.map((x) => x[0]),
    meanRank: cs?.mean ?? null, bestRank: cs?.best ?? null, rank1: cs?.r1 ?? 0,
    cites: cites.length, buckets, nc: cites.length,
    ugcShare: cites.length ? buckets.ugc / cites.length : 0,
    first, last, swing,
    drop: prevM != null ? prevM - m : 0,
    rise: prevM != null ? m - prevM : 0,
    rankDelta4w: swing,
  };
}

function verdictOfScore(score) {
  if (score >= THRESHOLDS.guiltyMin) return "guilty";
  if (score <= THRESHOLDS.innocentMax) return "innocent";
  return "hold";
}

// ---------- 거품 의심 지수 + 데이터 기준 판결 ----------
// 반환: { score(0~100), verdict, factors:[{side:'prosecution'|'defense'|'note', label, detail, points}] }
export function computeVerdict(item) {
  if (!item.consensus) {
    return {
      score: 0,
      verdict: "hold",
      insufficient: true,
      factors: [{ side: "note", label: "합의 데이터 없음", detail: "AI 6곳의 응답 기록이 이번 주 스냅샷에 없어 유·무죄를 단정하지 않고 보류로 둡니다.", points: 0 }],
    };
  }
  const s = summarize(item);
  const factors = [];
  let raw = 0;
  const add = (side, label, detail, points) => {
    if (!points) return;
    factors.push({ side, label, detail, points });
    raw += points;
  };

  // ===== 검사 측 (거품 의심 가중) =====
  if (s.prevM != null && s.drop > 0) {
    const d = s.drop;
    const pts = d >= 4 ? 40 : d === 3 ? 30 : d === 2 ? 20 : 10;
    add("prosecution", `주간 합의 이탈 ${s.prevM}/${s.prevOf} → ${s.m}/${s.of}`, `한 주 사이 ${d}곳이 이 제품을 추천에서 빼거나 순위를 낮췄습니다.`, pts);
    if (s.prevM === 6) add("prosecution", "직전 만장일치 붕괴", "지난주에는 AI 6곳 모두가 꼽았지만 이번 주에는 만장일치가 깨졌습니다.", 6);
  }
  if (s.nv === 0 && s.gl >= 1) {
    const pts = s.gl >= 3 ? 18 : s.gl === 2 ? 14 : 8;
    add("prosecution", `국내 AI 0/2 누락 · 글로벌 AI ${s.gl}/4만 추천`, `네이버 AI 2곳은 이 제품을 꼽지 않았습니다. 한국어 AI 추천에서는 보이지 않는 제품입니다.`, pts);
  } else if (s.gl === 0 && s.nv >= 1) {
    const pts = s.nv >= 2 ? 12 : 8;
    add("prosecution", `글로벌 AI 0/4 누락 · 국내 AI ${s.nv}/2만 추천`, `Claude·Gemini·GPT·Google AI Overviews 4곳은 언급하지 않았습니다.`, pts);
  }
  if (s.nc >= 1 && s.buckets.ugc >= 1) {
    const share = s.ugcShare;
    const pts = share >= 0.99 && s.nc >= 2 ? 28 : share >= 0.99 ? 10 : share >= 0.5 ? 14 : share >= 0.34 ? 7 : 0;
    add("prosecution", `블로그·커뮤니티 인용 ${s.buckets.ugc}/${s.nc}건 (${Math.round(share * 100)}%)`,
      `AI가 근거로 든 인용 ${s.nc}건 가운데 ${s.buckets.ugc}건이 개인 블로그·커뮤니티 글입니다.`, pts);
  }
  if (s.rank != null && s.rank <= 10 && s.m === 0) {
    add("prosecution", `카테고리 ${s.rank}위인데 AI 0/6`, `GenRank 카테고리 ${s.total}개 중 ${s.rank}위지만 AI 6곳 어디도 이 제품을 답에 넣지 않았습니다.`, s.rank <= 3 ? 34 : 18);
  } else if (s.rank != null && s.rank <= 3 && s.m >= 1 && s.m <= 2) {
    add("prosecution", `카테고리 ${s.rank}위인데 합의 ${s.m}/6`, `상위권 순위와 달리 AI 6곳 중 ${s.m}곳만 언급했습니다.`, s.m === 1 ? 22 : 12);
  }
  if (s.nc === 0) {
    add("prosecution", "인용 원문 0건", "GenRank에 기록된 이 제품의 AI 인용 원문이 하나도 없습니다.", 14);
  }
  if (item.ss && item.ss.ir != null) {
    const ir = item.ss.ir;
    if (ir < 0.35) {
      add("prosecution", `4주 포함률 ${Math.round(ir * 100)}%`, `최근 4주 ${item.ss.t ?? "?"}번의 질문·모델 응답 중 ${item.ss.m ?? "?"}번만 등장했습니다.`, ir < 0.2 ? 8 : 4);
    }
  }
  if (s.m === 1 || s.m === 2) {
    add("prosecution", `약한 합의 ${s.m}/${s.of}`, `6곳 가운데 ${s.m}곳만 언급해 '합의'라고 부르기에는 근거가 얇습니다.`, s.m === 2 ? 10 : 4);
  }
  if (s.first != null && s.last != null && s.swing <= -20) {
    add("prosecution", `4주 순위 하락 ${s.first}위 → ${s.last}위`, `최근 4주 사이 GenRank 카테고리 순위가 ${Math.abs(s.swing)}계단 내려갔습니다.`, s.swing <= -50 ? 14 : 8);
  }

  // ===== 변호인 측 (진짜 가치 가중, 음수) =====
  if (s.m >= 6) add("defense", `합의 ${s.m}/${s.of} (만장일치)`, "AI 6곳 모두가 이 제품을 추천했습니다.", -30);
  else if (s.m === 5) add("defense", `합의 ${s.m}/${s.of}`, "AI 6곳 중 5곳이 추천했습니다.", -24);
  else if (s.m === 4) add("defense", `합의 ${s.m}/${s.of}`, "AI 6곳 중 4곳이 추천했습니다.", -14);
  else if (s.m === 3) add("defense", `합의 ${s.m}/${s.of}`, "AI 6곳 중 3곳이 추천했습니다.", -6);

  if (s.m >= 4 && s.gl >= 1 && s.nv >= 1) {
    add("defense", "글로벌·국내 AI 교차 추천", `글로벌 AI ${s.gl}/4와 네이버 AI ${s.nv}/2가 모두 꼽았습니다.`, -8);
  }
  if (s.prevM != null && s.rise > 0) {
    const r = s.rise;
    add("defense", `주간 합의 상승 ${s.prevM} → ${s.m}`, `한 주 사이 ${r}곳이 새로 추천에 넣었습니다.`, r >= 3 ? -22 : r === 2 ? -12 : -5);
  }
  if (s.swing >= 50) add("defense", `4주 순위 상승 +${s.swing}계단`, `최근 4주 사이 GenRank 카테고리 순위가 ${s.first}위에서 ${s.last}위로 올랐습니다.`, -8);
  else if (s.swing >= 20) add("defense", `4주 순위 상승 +${s.swing}계단`, `최근 4주 사이 순위가 ${s.first}위에서 ${s.last}위로 올랐습니다.`, -6);
  else if (s.swing >= 8) add("defense", `4주 순위 상승 +${s.swing}계단`, `최근 4주 사이 순위가 ${s.first}위에서 ${s.last}위로 올랐습니다.`, -3);
  if (s.m >= 3 && s.buckets.other >= 2) {
    add("defense", `공식몰·언론 등 신뢰 출처 ${s.buckets.other}건`, "블로그가 아닌 공식몰·언론·전문 매체 인용이 근거로 붙어 있습니다.", -8);
  } else if (s.m >= 3 && s.buckets.other === 1) {
    add("defense", "공식몰·언론 등 신뢰 출처 1건", "블로그가 아닌 공식몰·언론·전문 매체 인용이 1건 있습니다.", -4);
  }

  const score = Math.max(0, Math.min(100, raw));
  return { score, raw, verdict: verdictOfScore(score), factors };
}

// ---------- 오늘의 재판 사건 자동 선정 ----------
// 8가지 반전 원형을 실제 스냅샷에서 규칙으로 뽑는다. 브랜드 항목(단일 제품 아님)은 제외.
export const ARCHETYPES = [
  { key: "collapse", tag: "합의 붕괴", order: 1 },
  { key: "global-only", tag: "국내 AI 사각지대", order: 2 },
  { key: "ugc", tag: "커뮤니티 인용", order: 3 },
  { key: "rank1-zero", tag: "1위인데 0/6", order: 4 },
  { key: "surge", tag: "역주행 상승", order: 5 },
  { key: "rise-4w", tag: "4주 급등", order: 6 },
  { key: "naver-only", tag: "국내 AI만", order: 7 },
  { key: "drop-4w", tag: "4주 급락", order: 8 },
];

export function buildToday(data) {
  const items = data.items;
  const slugs = Object.keys(items);
  const rows = [];
  for (const slug of slugs) {
    const it = items[slug];
    if (it.brand) continue;
    if (!it.consensus) continue;
    const s = summarize(it);
    rows.push({ slug, it, s });
  }

  const picks = [];
  const used = new Set();
  const take = (archetype, list, statFn) => {
    const hit = list.find((r) => !used.has(r.slug));
    if (!hit) return;
    used.add(hit.slug);
    const tagDef = ARCHETYPES.find((a) => a.key === archetype);
    picks.push({ slug: hit.slug, archetype, tag: tagDef ? tagDef.tag : archetype, stat: statFn(hit), row: hit });
  };
  const cmp = (fn) => (a, b) => fn(a, b) || String(a.slug).localeCompare(String(b.slug));

  // 1) 합의 붕괴 — 지난주 5곳 이상 → 이번주 2곳 이하
  take("collapse",
    rows.filter((r) => r.s.prevM != null && r.s.prevM >= 5 && r.s.m <= 2 && r.s.drop >= 3)
      .sort(cmp((a, b) => b.s.drop - a.s.drop || a.s.m - b.s.m)),
    (r) => `${r.s.prevM}/${r.s.prevOf} → ${r.s.m}/${r.s.of}`);

  // 2) 국내 AI 사각지대 — 글로벌 3곳 이상, 네이버 0곳, 합의 3곳 이상
  take("global-only",
    rows.filter((r) => r.s.nv === 0 && r.s.gl >= 3 && r.s.m >= 3)
      .sort(cmp((a, b) => b.s.m - a.s.m || (b.s.drop - a.s.drop) || ((a.s.rank ?? 999) - (b.s.rank ?? 999)))),
    (r) => `글로벌 ${r.s.gl}/4 · 국내 0/2`);

  // 3) 커뮤니티 인용 — 인용 2건 이상 모두 블로그·커뮤니티
  take("ugc",
    rows.filter((r) => r.s.nc >= 2 && r.s.buckets.ugc === r.s.nc)
      .sort(cmp((a, b) => b.s.m - a.s.m || b.s.nc - a.s.nc || ((a.s.rank ?? 999) - (b.s.rank ?? 999)))),
    (r) => `인용 ${r.s.buckets.ugc}/${r.s.nc} 커뮤니티`);

  // 4) 1위인데 AI 0/6 — 1위 · 합의 0 · 인용 0 · 지난주도 0 · 카테고리 규모 큰 순
  take("rank1-zero",
    rows.filter((r) => r.s.rank === 1 && r.s.m === 0 && r.s.nc === 0 && r.s.prevM === 0)
      .sort(cmp((a, b) => (b.s.total ?? 0) - (a.s.total ?? 0))),
    (r) => `1위 / ${r.s.total} · AI 0/6`);

  // 5) 역주행 상승 — 지난주 대비 합의 +2곳 이상
  take("surge",
    rows.filter((r) => r.s.prevM != null && r.s.rise >= 2)
      .sort(cmp((a, b) => b.s.rise - a.s.rise || b.s.m - a.s.m || ((a.s.rank ?? 999) - (b.s.rank ?? 999)))),
    (r) => `${r.s.prevM}/${r.s.prevOf} → ${r.s.m}/${r.s.of}`);

  // 6) 4주 급등 — 4주 전 순위 대비 25계단 이상 상승
  take("rise-4w",
    rows.filter((r) => r.s.swing >= 25)
      .sort(cmp((a, b) => b.s.swing - a.s.swing)),
    (r) => `${r.s.first}위 → ${r.s.last}위 (+${r.s.swing})`);

  // 7) 국내 AI만 — 네이버만 언급, 글로벌 0곳, 합의 2곳 이상
  take("naver-only",
    rows.filter((r) => r.s.nv >= 1 && r.s.gl === 0 && r.s.m >= 2)
      .sort(cmp((a, b) => b.s.m - a.s.m || b.s.nv - a.s.nv || ((a.s.rank ?? 999) - (b.s.rank ?? 999)))),
    (r) => `국내 ${r.s.nv}/2 · 글로벌 0/4`);

  // 8) 4주 급락 — 4주 전 순위 대비 25계단 이상 하락
  take("drop-4w",
    rows.filter((r) => r.s.swing <= -25)
      .sort(cmp((a, b) => a.s.swing - b.s.swing)),
    (r) => `${r.s.first}위 → ${r.s.last}위 (-${Math.abs(r.s.swing)})`);

  return picks.map((p) => ({
    slug: p.slug,
    archetype: p.archetype,
    tag: p.tag,
    stat: p.stat,
    name: p.row.it.name,
    catName: p.row.it.cat[1],
    rank: p.row.it.cat[2],
    total: p.row.it.cat[3],
    consensus: p.row.s.m,
    of: p.row.s.of,
  }));
}

// ---------- 기소장 한 줄 ----------
export function buildCharge(item) {
  const s = summarize(item);
  const name = item.name;
  if (s.prevM != null && s.drop >= 3) return `지난주 ${s.prevM}/${s.prevOf}이었던 AI 합의가 이번 주 ${s.m}/${s.of}으로 무너졌습니다 — 거품인가, 일시적 이탈인가.`;
  if (s.nv === 0 && s.gl >= 3 && s.m >= 3) return `글로벌 AI ${s.gl}/4는 꼽았지만 네이버 AI 2곳은 외면했습니다 — 진짜 ${s.rank ?? ""}위인가, 국내 AI 사각지대인가.`;
  if (s.nc >= 2 && s.buckets.ugc === s.nc) return `AI가 이 제품을 꼽은 근거 ${s.nc}건이 모두 블로그·커뮤니티 글입니다 — 광고 거품인가, 실사용 후기인가.`;
  if (s.rank === 1 && s.m === 0) return `카테고리 1위(${s.total}개 중)인데 AI 6곳은 한 곳도 꼽지 않았습니다 — 이름값인가, 거품인가.`;
  if (s.prevM != null && s.rise >= 2) return `지난주 ${s.prevM}/${s.prevOf}에서 이번 주 ${s.m}/${s.of}으로 급상승 — 실력인가, 반짝 유행인가.`;
  if (s.swing >= 40) return `4주 만에 ${s.first}위에서 ${s.last}위로 ${s.swing}계단 폭등 — 떠오르는 진짜인가, 반짝 거품인가.`;
  if (s.swing <= -20) return `4주 만에 ${s.first}위에서 ${s.last}위로 ${Math.abs(s.swing)}계단 폭락 — 금방 식는 인기인가, 아직 이유 있는 하락인가.`;
  if (s.nv >= 1 && s.gl === 0 && s.m <= 2) return `네이버 AI ${s.nv}/2만 꼽았고 글로벌 AI 4곳은 침묵했습니다 — 국내용 추천인가, 숨은 명품인가.`;
  if (s.m === 0) return `AI 6곳 모두가 이 제품을 언급하지 않았습니다 — GenRank ${item.cat[1]} ${s.rank}위. 근거가 있는 순위인가.`;
  return `${item.cat[1]} ${s.rank}위 ${name} — AI ${s.of}곳 중 ${s.m}곳의 추천, 믿어도 될까.`;
}

// ---------- 증거 목록 (검사 / 변호인) ----------
function citeLink(c) {
  return { label: `${c[1]} 원문`, url: c[0], external: true, title: c[2], model: c[3] };
}

export function buildEvidence(item) {
  const s = summarize(item);
  const links = item.links || [];
  const entityLink = links[0] ? { label: "GenRank 항목 원문", url: links[0] } : null;
  const questionLink = links[1] ? { label: "GenRank 질문 원문", url: links[1] } : null;
  const categoryLink = links[2] ? { label: "GenRank 카테고리 원문", url: links[2] } : null;
  const cites = item.citations || [];

  const prosecution = [];
  const defense = [];

  // ===== 검사 측 =====
  if (s.prevM != null && s.drop > 0) {
    prosecution.push({
      title: `지난주 ${s.prevM}/${s.prevOf} → 이번 주 ${s.m}/${s.of} · ${s.drop}곳 이탈`,
      detail: s.prevM === 6
        ? "지난주 만장일치(6/6)가 이번 주에 깨졌습니다. 빠진 곳은 이번 주 응답에서 이 제품을 더 이상 추천하지 않았습니다."
        : `한 주 사이 ${s.drop}곳이 이 제품을 추천에서 빼거나 순위를 낮췄습니다.`,
      strength: s.drop >= 3 ? "strong" : s.drop === 2 ? "mid" : "weak",
      links: [entityLink].filter(Boolean),
      tag: "주간 합의",
    });
  }
  if (s.nv === 0 && s.gl >= 1) {
    prosecution.push({
      title: `국내 AI 0/2 · 글로벌 AI ${s.gl}/4만 추천`,
      detail: `네이버 AI Tab과 Naver AI Briefing은 이 제품을 꼽지 않았습니다. 추천한 곳은 ${s.glNames.join(" · ")}입니다.`,
      strength: s.gl >= 3 ? "mid" : "weak",
      links: [questionLink, entityLink].filter(Boolean),
      tag: "AI 엔진 불일치",
    });
  } else if (s.gl === 0 && s.nv >= 1) {
    prosecution.push({
      title: `글로벌 AI 0/4 · 국내 AI ${s.nv}/2만 추천`,
      detail: `Claude·Gemini·GPT·Google AI Overviews 4곳은 언급하지 않았고 ${s.nvNames.join(" · ")}만 꼽았습니다.`,
      strength: s.nv >= 2 ? "mid" : "weak",
      links: [questionLink, entityLink].filter(Boolean),
      tag: "AI 엔진 불일치",
    });
  }
  if (s.buckets.ugc >= 1) {
    const ugcCites = cites.filter((c) => classifyDomain(c[1]) === "ugc");
    const p = Math.round(s.ugcShare * 100);
    prosecution.push({
      title: `인용 ${s.nc}건 중 ${s.buckets.ugc}건(${p}%)이 블로그·커뮤니티`,
      detail: ugcCites.slice(0, 2).map((c) => `‘${(c[2] || c[1]).slice(0, 70)}’ (${c[1]})`).join(" · "),
      strength: s.ugcShare >= 0.99 && s.nc >= 2 ? "strong" : s.ugcShare >= 0.5 ? "mid" : "weak",
      links: ugcCites.slice(0, 2).map(citeLink).concat(entityLink ? [entityLink] : []),
      tag: "인용 출처",
    });
  }
  if (s.rank != null && s.m === 0) {
    prosecution.push({
      title: `카테고리 ${s.rank}위인데 AI 6곳 모두 누락`,
      detail: `GenRank ‘${item.cat[1]}’ 카테고리 ${s.total}개 중 ${s.rank}위지만, AI 6곳(글로벌 4 · 네이버 2) 어느 곳도 답에 넣지 않았습니다.`,
      strength: s.rank <= 3 ? "strong" : "mid",
      links: [categoryLink].filter(Boolean),
      tag: "고순위·저합의",
    });
  } else if (s.rank != null && s.rank <= 3 && s.m <= 2) {
    prosecution.push({
      title: `카테고리 ${s.rank}위인데 AI 합의는 ${s.m}/${s.of}`,
      detail: `순위는 최상위권이지만 AI 6곳 중 ${s.m}곳만 이 제품을 언급했습니다.`,
      strength: s.m <= 1 ? "strong" : "mid",
      links: [categoryLink, entityLink].filter(Boolean),
      tag: "고순위·저합의",
    });
  }
  if (s.nc === 0) {
    prosecution.push({
      title: "인용 원문 0건",
      detail: "GenRank가 기록한 이 제품의 AI 인용 원문이 하나도 없습니다. 어떤 글을 근거로 추천됐는지 확인할 수 없습니다.",
      strength: "mid",
      links: [entityLink].filter(Boolean),
      tag: "근거 부재",
    });
  }
  if (item.ss && item.ss.ir != null && item.ss.ir < 0.35) {
    prosecution.push({
      title: `4주 포함률 ${Math.round(item.ss.ir * 100)}%`,
      detail: `최근 4주 ${item.ss.t ?? "?"}번의 질문·모델 응답 가운데 ${item.ss.m ?? "?"}번만 등장했습니다.`,
      strength: item.ss.ir < 0.2 ? "mid" : "weak",
      links: [questionLink].filter(Boolean),
      tag: "포함률",
    });
  }
  if (s.first != null && s.last != null && s.swing <= -20) {
    prosecution.push({
      title: `4주 순위 하락 ${s.first}위 → ${s.last}위 (-${Math.abs(s.swing)}계단)`,
      detail: "최근 4주 동안 GenRank 카테고리 순위가 계속 내려가고 있습니다.",
      strength: s.swing <= -50 ? "strong" : "mid",
      links: [categoryLink].filter(Boolean),
      tag: "순위 추이",
    });
  }
  if (s.m >= 1 && s.m <= 2) {
    prosecution.push({
      title: `약한 합의 · AI 6곳 중 ${s.m}곳만 언급`,
      detail: "언급한 곳이 한두 곳뿐이라 'AI 합의'라고 부르기에는 근거가 얇습니다.",
      strength: "weak",
      links: [questionLink, entityLink].filter(Boolean),
      tag: "합의 강도",
    });
  }
  if (prosecution.length < 3 && s.rank1 <= 1 && s.m >= 3) {
    prosecution.push({
      title: `1위로 꼽은 곳은 ${s.rank1}곳뿐 · 평균 ${s.meanRank ?? "-"}위`,
      detail: `AI 6곳 중 이 제품을 1순위로 꼽은 곳은 ${s.rank1}곳이고, 언급한 모델들의 평균 추천 순위는 ${s.meanRank ?? "-"}위입니다.`,
      strength: "weak",
      links: [entityLink].filter(Boolean),
      tag: "추천 순위",
    });
  }
  if (prosecution.length < 3 && s.nc >= 1 && s.nc <= 2) {
    prosecution.push({
      title: `AI 인용 근거가 ${s.nc}건뿐`,
      detail: `AI가 이 제품을 추천하며 근거로 든 원문이 ${s.nc}건에 불과합니다. 근거가 넓게 뒷받침되는지 확인이 필요합니다.`,
      strength: "weak",
      links: [entityLink].filter(Boolean),
      tag: "근거 부재",
    });
  }
  if (prosecution.length < 3 && s.prevRank != null && s.rank != null && s.rank > s.prevRank) {
    prosecution.push({
      title: `지난주 ${s.prevRank}위 → 이번 주 ${s.rank}위`,
      detail: `GenRank 카테고리 순위가 지난주보다 한 계단 내려갔습니다.`,
      strength: "weak",
      links: [categoryLink].filter(Boolean),
      tag: "순위 추이",
    });
  }
  if (prosecution.length < 3 && s.nv >= 1 && s.nv < 2 && s.gl >= 1) {
    prosecution.push({
      title: `네이버 AI 2곳 중 ${s.nv}곳만 추천`,
      detail: "같은 네이버 AI 안에서도 답이 갈렸습니다. 추천한 곳은 " + (s.nvNames.join(" · ") || "네이버 AI") + "입니다.",
      strength: "weak",
      links: [questionLink].filter(Boolean),
      tag: "AI 엔진 불일치",
    });
  }
  if (prosecution.length < 3 && s.prevM === 0 && s.m === 0) {
    prosecution.push({
      title: "지난주에도 AI 0/6",
      detail: "한 주 만의 일시적 누락이 아닙니다. 지난주 스냅샷에서도 AI 6곳 모두 이 제품을 언급하지 않았습니다.",
      strength: "weak",
      links: [entityLink].filter(Boolean),
      tag: "주간 합의",
    });
  }
  if (prosecution.length === 0) {
    prosecution.push({
      title: "검사 측, 뚜렷한 거품 증거 없음",
      detail: `AI ${s.m}/${s.of} 합의와 신뢰 출처 인용이 모두 확인돼 반대할 근거를 찾지 못했습니다.`,
      strength: "weak",
      links: [entityLink].filter(Boolean),
      tag: "반대 증거 없음",
    });
  }
  if (prosecution.length < 3) {
    prosecution.push({
      title: "뚜렷한 거품 증거 없음",
      detail: `AI ${s.m}/${s.of} 합의와 ${s.buckets.other >= 1 ? "공식몰·언론 등 신뢰 출처 " + s.buckets.other + "건" : "인용 근거"}이 버티고 있어, 남은 반대 근거는 약합니다.`,
      strength: "weak",
      links: [entityLink].filter(Boolean),
      tag: "반대 증거 없음",
    });
  }

  // ===== 변호인 측 =====
  if (s.rank != null) {
    defense.push({
      title: `카테고리 ${s.rank}위 / ${s.total}개`,
      detail: `GenRank ‘${item.cat[1]}’ 카테고리 ${s.total}개 가운데 ${s.rank}위입니다.${item.prevRank != null ? ` 지난주 ${item.prevRank}위${item.delta ? ` (${item.delta > 0 ? "▲" + item.delta : "▼" + Math.abs(item.delta)})` : " (변동 없음)"}.` : ""}`,
      strength: s.rank <= 3 ? "strong" : s.rank <= 10 ? "mid" : "weak",
      links: [categoryLink].filter(Boolean),
      tag: "카테고리 순위",
    });
  }
  if (s.m >= 1) {
    defense.push({
      title: `AI ${s.of}곳 중 ${s.m}곳이 추천`,
      detail: `글로벌 AI ${s.gl}/4 · 네이버 AI ${s.nv}/2가 언급했습니다.${s.meanRank != null ? ` 언급한 모델들의 평균 추천 순위는 ${s.meanRank}위.` : ""}`,
      strength: s.m >= 4 ? "strong" : s.m >= 2 ? "mid" : "weak",
      links: [entityLink, questionLink].filter(Boolean),
      tag: "AI 합의",
    });
  } else {
    defense.push({
      title: "AI 추천 증거 없음",
      detail: "AI 6곳 모두 이 제품을 언급하지 않았습니다. 변호인이 내세울 추천 증거가 없습니다.",
      strength: "weak",
      links: [entityLink].filter(Boolean),
      tag: "AI 합의",
    });
  }
  if (s.gl >= 1 && s.nv >= 1) {
    defense.push({
      title: `글로벌 ${s.gl}/4 · 국내 ${s.nv}/2 모두 추천`,
      detail: `글로벌(${s.glNames.join(" · ")})과 네이버(${s.nvNames.join(" · ")}) 양쪽 진영이 모두 꼽았습니다.`,
      strength: s.m >= 4 ? "strong" : "mid",
      links: [questionLink].filter(Boolean),
      tag: "교차 추천",
    });
  }
  if (s.prevM != null && s.rise > 0) {
    defense.push({
      title: `지난주 ${s.prevM}/${s.prevOf} → 이번 주 ${s.m}/${s.of} · +${s.rise}곳`,
      detail: `한 주 사이 ${s.rise}곳이 새로 이 제품을 추천에 넣었습니다.`,
      strength: s.rise >= 2 ? "strong" : "mid",
      links: [entityLink].filter(Boolean),
      tag: "주간 합의",
    });
  }
  if (s.first != null && s.last != null && s.swing >= 5) {
    defense.push({
      title: `4주 순위 상승 ${s.first}위 → ${s.last}위 (+${s.swing}계단)`,
      detail: "최근 4주 동안 GenRank 카테고리 순위가 꾸준히 올랐습니다.",
      strength: s.swing >= 40 ? "strong" : "mid",
      links: [categoryLink].filter(Boolean),
      tag: "순위 추이",
    });
  }
  const trust = cites.filter((c) => classifyDomain(c[1]) === "other");
  if (trust.length >= 1) {
    defense.push({
      title: `공식몰·언론 등 신뢰 출처 ${trust.length}건`,
      detail: trust.slice(0, 2).map((c) => `‘${(c[2] || c[1]).slice(0, 70)}’ (${c[1]})`).join(" · "),
      strength: trust.length >= 2 ? "strong" : "mid",
      links: trust.slice(0, 2).map(citeLink).concat(entityLink ? [entityLink] : []),
      tag: "신뢰 출처",
    });
  }
  const shop = cites.filter((c) => classifyDomain(c[1]) === "shop");
  if (shop.length >= 1) {
    defense.push({
      title: `쇼핑·리뷰 플랫폼 인용 ${shop.length}건`,
      detail: shop.slice(0, 2).map((c) => `${c[1]}`).join(" · ") + " 등 구매·가격 비교 플랫폼이 근거로 붙었습니다.",
      strength: "mid",
      links: shop.slice(0, 2).map(citeLink).concat(entityLink ? [entityLink] : []),
      tag: "신뢰 출처",
    });
  }
  const video = cites.filter((c) => classifyDomain(c[1]) === "video");
  if (video.length >= 1) {
    defense.push({
      title: `영상 리뷰 인용 ${video.length}건`,
      detail: "YouTube 등 영상 리뷰가 AI 답변의 근거로 인용됐습니다.",
      strength: "weak",
      links: video.slice(0, 2).map(citeLink),
      tag: "신뢰 출처",
    });
  }
  if (item.question && item.question.text) {
    const q = item.question;
    defense.push({
      title: `질문: “${q.text}”`,
      detail: q.ir != null || q.mr != null
        ? `이 질문의 4주 포함률 ${q.ir != null ? Math.round(q.ir * 1000) / 10 + "%" : "-"} · 평균 순위 ${q.mr != null ? q.mr + "위" : "-"}.`
        : "이 제품이 답변에 등장하는 GenRank 질문입니다.",
      strength: "weak",
      links: [questionLink].filter(Boolean),
      tag: "질문 맥락",
    });
  }
  if (item.ss && item.ss.ir != null && item.ss.ir >= 0.5) {
    defense.push({
      title: `4주 포함률 ${Math.round(item.ss.ir * 100)}%`,
      detail: `최근 4주 ${item.ss.t ?? "?"}번의 질문·모델 응답 중 ${item.ss.m ?? "?"}번 등장했습니다.`,
      strength: "mid",
      links: [questionLink].filter(Boolean),
      tag: "포함률",
    });
  }

  // 강한 순 → 최대 4개
  const rankStrength = { strong: 0, mid: 1, weak: 2 };
  const trim = (arr, n) => [...arr].sort((a, b) => rankStrength[a.strength] - rankStrength[b.strength]).slice(0, n);
  return {
    charge: buildCharge(item),
    prosecution: trim(prosecution, 4),
    defense: trim(defense, 4),
  };
}

// ---------- API/공유용 요약 ----------
export function scoreBand(score) {
  if (score >= THRESHOLDS.guiltyMin) return "거품 의심";
  if (score <= THRESHOLDS.innocentMax) return "근거 충분";
  return "판단 보류";
}
