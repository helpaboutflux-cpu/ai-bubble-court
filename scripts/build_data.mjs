#!/usr/bin/env node
// AI 거품 법정 — 데이터 빌드 스크립트 (읽기 전용 소스 → src/data.json)
//
// 원본: scripts/source-snapshot.json  (GenRank.com API v2 2026-53 주 스냅샷 복사본, 수정 없음)
//       scripts/source-prevweek.json  (2026-52 주 비교용 복사본)
//       scripts/source-images.json    (상품 사진 폴백 맵 복사본)
//       scripts/source-brands.json    (브랜드 항목 슬러그 목록 — 브랜드 항목 제외용)
// 이 스크립트는 모든 수치를 원본 JSON 필드에서 그대로 옮기며, 어떤 값도 지어내지 않습니다.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const SRC = path.join(HERE, "source-snapshot.json");
const PREV = path.join(HERE, "source-prevweek.json");
const IMG = path.join(HERE, "source-images.json");
const BRANDS = path.join(HERE, "source-brands.json");
const OUT = path.join(ROOT, "src", "data.json");

function norm(s) {
  return String(s || "").normalize("NFKC").toLowerCase().replace(/[^0-9a-z\uac00-\ud7a3]+/g, "");
}

function cleanUrl(u) {
  if (typeof u !== "string") return null;
  if (u.startsWith("//")) u = "https:" + u;
  else if (/^http:\/\//i.test(u)) u = "https://" + u.slice(7);
  return /^https:\/\//i.test(u) ? u : null;
}

const snap = JSON.parse(fs.readFileSync(SRC, "utf8"));
const prev = JSON.parse(fs.readFileSync(PREV, "utf8"));
const images = JSON.parse(fs.readFileSync(IMG, "utf8"));

let brandSlugs = new Set();
try {
  brandSlugs = new Set((JSON.parse(fs.readFileSync(BRANDS, "utf8")) || []).map((s) => String(s).toLowerCase()));
} catch (e) {
  console.warn("source-brands.json 읽기 실패 — 브랜드 필터 없이 진행:", e.message);
}

const meta = snap.meta || {};
const itemsIn = snap.items || {};
const prevIn = prev.items || {};

const items = {};
const search = [];
const allForStats = [];
let productCount = 0;

for (const [slug, it] of Object.entries(itemsIn)) {
  allForStats.push(it);
  if (!it || it.kind !== "product") continue;
  productCount++;

  const cs = it.consensus || null;
  const cat = it.category || {};
  const q = it.question || null;
  const ss = it.scoreSummary || null;
  const lk = it.links || {};
  const pv = prevIn[slug] ? [prevIn[slug].m ?? null, prevIn[slug].of ?? null, prevIn[slug].r ?? null] : null;

  const trend = (it.trend || [])
    .filter((t) => t && Number(t.rank) > 0)
    .map((t) => [String(t.week || ""), Number(t.rank)]);

  const cites = (it.citations || [])
    .filter((c) => c && c.url)
    .map((c) => [
      cleanUrl(c.url) || String(c.url),
      String(c.domain || ""),
      String(c.title || c.domain || "").slice(0, 180),
      String(c.model || ""),
      c.modelRank ?? null,
    ]);

  const sources = (it.sources || [])
    .filter((s) => s && s.domain)
    .slice(0, 6)
    .map((s) => [String(s.domain), s.answers ?? null, s.questions ?? null]);

  const alts = (it.alternatives || [])
    .filter((a) => a && a.name && a.slug && itemsIn[a.slug])
    .slice(0, 4)
    .map((a) => [String(a.name), String(a.slug), a.rank ?? null, a.prevRank ?? null]);

  const aliases = (it.aliases || [])
    .map((a) => String(a || "").trim())
    .filter((a) => a && a.toLowerCase() !== String(it.name || "").toLowerCase() && a.toLowerCase() !== String(it.entityName || "").toLowerCase());
  const aliasText = [...new Set(aliases)].slice(0, 6).join("|");

  const img = cleanUrl(images[norm(it.name)] || null);

  items[slug] = {
    name: String(it.name || slug),
    entityName: String(it.entityName || ""),
    // v1.2.0 — 런타임 GenRank API v2 `/entities/{id}/overview` 호출에 쓰는 실제 엔티티 ID (원본 스냅샷 필드 그대로)
    eid: String(it.entityId || ""),
    group: String(it.group || ""),
    brand: brandSlugs.has(String(slug).toLowerCase()) ? 1 : 0,
    cat: [String(cat.key || ""), String(cat.name || it.categoryLabel || ""), cat.rank ?? null, cat.total ?? null],
    prevRank: it.prevRank ?? null,
    delta: it.delta ?? null,
    trend,
    consensus: cs
      ? {
          m: cs.mentioned ?? 0,
          of: cs.of ?? 6,
          r1: cs.rank1 ?? 0,
          best: cs.bestRank ?? null,
          mean: cs.meanRank ?? null,
          models: (cs.models || [])
            .filter((m) => m && m.name)
            .map((m) => [String(m.name), String(m.provider || ""), m.rank ?? null, m.mentioned ? 1 : 0]),
        }
      : null,
    question: q
      ? { slug: String(q.slug || ""), text: String(q.text || ""), ir: q.inclusionRate4w ?? null, mr: q.meanRank ?? null }
      : null,
    ss: ss
      ? { ir: ss.inclusionRate4w ?? null, m: ss.mentions4w ?? null, t: ss.trials4w ?? null, q: ss.questions ?? null }
      : null,
    citations: cites,
    sources,
    alts,
    links: [lk.genrankEntity || null, lk.genrankQuestion || null, lk.genrankCategory || null],
    prev: pv,
    img,
  };

  search.push([
    slug,
    String(it.name || slug),
    aliasText,
    String(cat.name || it.categoryLabel || ""),
    cat.rank ?? null,
    cat.total ?? null,
    cs ? cs.mentioned ?? 0 : null,
    it.group || "",
  ]);
}

// ---------- 전체 실측 통계 (원본 필드에서만 계산) ----------
const UGC_RE = /(?:^|\.)(?:blog\.naver\.com|cafe\.naver\.com|tistory\.com|velog\.io|note\.com|reddit\.com|namu\.wiki|a-ha\.io|tilnote\.io|dcinside\.com|theqoo\.net|instagram\.com|threads\.net|brunch\.co\.kr|medium\.com|slrclub\.win|blogspot\.com|wordpress\.com|clien\.net|ppomppu\.co\.kr|ruliweb\.com|todayhumor\.co\.kr|dogdrip\.net|fmkorea\.com|instiz\.net)$/i;
function isUgc(domain) {
  const d = String(domain || "").toLowerCase().replace(/^www\./, "");
  return UGC_RE.test(d);
}
function isNaver(m) {
  return /naver/i.test(String((m && m.provider) || "")) || /naver/i.test(String((m && m.id) || ""));
}

let citeTotal = 0;
let ugcCount = 0;
let globalOnly = 0;
let naverOnly = 0;
let both = 0;
let neither = 0;
const mentionDist = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
for (const it of allForStats) {
  for (const c of it.citations || []) {
    citeTotal++;
    if (isUgc(c.domain)) ugcCount++;
  }
  const cs = it.consensus || {};
  const ms = (cs.models || []).filter(Boolean);
  const nv = ms.filter((m) => m.mentioned && isNaver(m)).length;
  const gl = ms.filter((m) => m.mentioned && !isNaver(m)).length;
  if (nv > 0 && gl === 0) naverOnly++;
  else if (nv === 0 && gl > 0) globalOnly++;
  else if (nv > 0 && gl > 0) both++;
  else neither++;
  const m = Math.max(0, Math.min(6, cs.mentioned ?? 0));
  mentionDist[m]++;
}

const stats = {
  products: productCount,
  itemsAll: allForStats.length,
  citations: citeTotal,
  ugcCount,
  ugcPct: citeTotal ? Math.round((ugcCount / citeTotal) * 1000) / 10 : 0,
  globalOnly,
  naverOnly,
  engineRatio: naverOnly ? Math.round((globalOnly / naverOnly) * 10) / 10 : null,
  both,
  neither,
  mentionDist,
  unanimous: mentionDist[6],
  zeroMention: mentionDist[0],
  categories: (meta.categories || []).length,
  groups: (meta.groups || []).length,
  trendWeeks: [...new Set(Object.values(items).flatMap((x) => x.trend.map((t) => t[0])))].sort(),
};

const prevMeta = {
  weekStart: prev.week_start || null,
  weekLabel: prev.week_label || null,
  editionLabel: prev.edition_label || null,
  methodologyVersion: prev.methodology_version || null,
  counts: prev.counts || null,
};

const out = {
  meta: {
    weekLabel: meta.week_label || "",
    editionLabel: meta.edition_label || "",
    weekStart: meta.week_start || "",
    prevWeekStart: meta.prev_week_start || "",
    builtAt: meta.built_at || "",
    methodologyVersion: meta.methodology_version || "",
    apiVersion: meta.api_version || "",
    source: meta.source || "GenRank.com",
    sourceBase: meta.source_base || "https://www.genrank.com/ko-kr",
    apiDocs: meta.api_docs || "",
    apiBase: "https://www.genrank.com/api/v2",
    // 스냅샷 관측 시각(원본 built_at) — 화면의 "관측 주차 · 확인 시각" 표기에 그대로 사용
    observedAt: meta.built_at || "",
    runtimeClient: "src/genrank.js",
    counts: meta.counts || {},
    models: (meta.models || []).map((m) => ({ id: m.id, name: m.name, provider: m.provider, weight: m.weight })),
    prev: prevMeta,
    courtVersion: "1.2.0",
    dataBuiltAt: new Date().toISOString(),
    searchCount: search.length,
  },
  stats,
  items,
  search,
};

fs.writeFileSync(OUT, JSON.stringify(out));
const bytes = fs.statSync(OUT).size;
console.log(`data.json written: ${bytes} bytes (${(bytes / 1024).toFixed(0)} KB) · products ${productCount} · search ${search.length} · cites ${citeTotal} · ugc ${stats.ugcPct}% · engine ratio ${stats.engineRatio}x`);
