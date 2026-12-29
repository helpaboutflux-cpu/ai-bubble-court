#!/usr/bin/env node
// AI 거품 법정 — 규칙/데이터 단위 검증 (외부 의존성 0)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildToday, buildEvidence, buildCharge, computeVerdict, summarize,
  VERDICTS, THRESHOLDS, ARCHETYPES, classifyDomain,
} from "../src/rules.js";
import { renderLobby, renderTrial, renderNotFound, renderLive } from "../src/render.js";

const BASE = "https://ai-bubble-court.helpaboutflux.workers.dev";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(fs.readFileSync(path.join(HERE, "..", "src", "data.json"), "utf8"));

let pass = 0, fail = 0;
function check(name, cond, detail = "") {
  if (cond) { pass++; console.log("PASS " + name + (detail ? " — " + detail : "")); }
  else { fail++; console.log("FAIL " + name + (detail ? " — " + detail : "")); }
}

// 1) 데이터 메타
const m = data.meta;
check("data week", m.weekLabel === "2026-53 주", m.weekLabel);
check("data methodology", m.methodologyVersion === "7.3", m.methodologyVersion);
check("data counts products=981", data.stats.products === 981, String(data.stats.products));
check("data counts citations=1417", data.stats.citations === 1417, String(data.stats.citations));
check("data ugc pct computed", data.stats.ugcPct > 0 && data.stats.ugcPct < 100, `${data.stats.ugcPct}% (${data.stats.ugcCount}/${data.stats.citations})`);
check("data engine ratio computed", data.stats.engineRatio > 1, `${data.stats.engineRatio}x (${data.stats.globalOnly} vs ${data.stats.naverOnly})`);
check("data search size = products", data.search.length === 981, String(data.search.length));

// 2) 오늘의 재판 사건 8건 (자동 선정)
const today = buildToday(data);
const expected = [
  ["collapse", "필립스-아벤트-스팀-건조-일체형-소독기", "guilty"],
  ["global-only", "airpods-pro-3", "hold"],
  ["ugc", "메로나", "hold"],
  ["rank1-zero", "빈츠", "guilty"],
  ["surge", "logitech-mx-keys-s-2", "innocent"],
  ["rise-4w", "vetriscience-2", "hold"],
  ["naver-only", "루메나-무드등-space-s", "hold"],
  ["drop-4w", "laneige-neo-cushion", "hold"],
];
check("today count = 8", today.length === 8, String(today.length));
for (let i = 0; i < expected.length; i++) {
  const [arch, slug, verdict] = expected[i];
  const c = today[i];
  check(`today[${i}] ${arch}`, c && c.archetype === arch && c.slug === slug, c ? `${c.slug} · ${c.stat}` : "missing");
  if (c) {
    const v = computeVerdict(data.items[c.slug]);
    check(`verdict ${slug}`, v.verdict === verdict, `${v.score} → ${v.verdict}`);
    const ev = buildEvidence(data.items[c.slug]);
    check(`evidence ${slug} 3+ each`, ev.prosecution.length >= 3 && ev.defense.length >= 3, `P ${ev.prosecution.length} / D ${ev.defense.length}`);
    const allLinks = [...ev.prosecution, ...ev.defense].flatMap((e) => e.links || []);
    check(`evidence links ${slug} valid`, allLinks.length >= 4 && allLinks.every((l) => /^https?:\/\//.test(l.url)), `${allLinks.length} links`);
    check(`charge ${slug}`, !!ev.charge && ev.charge.length > 10, ev.charge.slice(0, 34) + "…");
  }
}
check("today deterministic", JSON.stringify(today.map((c) => c.slug)) === JSON.stringify(buildToday(data).map((c) => c.slug)));
check("today no brand entries", today.every((c) => !data.items[c.slug].brand));
check("today unique", new Set(today.map((c) => c.slug)).size === today.length);
check("archetypes covered", ARCHETYPES.every((a) => today.some((c) => c.archetype === a.key)));

// 3) 전 제품 규칙 안정성
let minS = 101, maxS = -1;
const dist = { innocent: 0, hold: 0, guilty: 0 };
let bad = 0, emptyEv = 0;
for (const [slug, it] of Object.entries(data.items)) {
  try {
    const v = computeVerdict(it);
    if (!(v.score >= 0 && v.score <= 100)) bad++;
    minS = Math.min(minS, v.score); maxS = Math.max(maxS, v.score);
    dist[v.verdict]++;
    const ev = buildEvidence(it);
    if (ev.prosecution.length < 1 || ev.defense.length < 1) emptyEv++;
    if (!ev.charge) bad++;
    if (it.citations.some((c) => classifyDomain(c[1]) === "")) bad++;
  } catch (e) { bad++; console.log("ERR", slug, e.message); }
}
check("all 981 products scored", dist.innocent + dist.hold + dist.guilty === 981, JSON.stringify(dist));
check("scores within 0..100", bad === 0, `min ${minS} / max ${maxS} / bad ${bad}`);
check("evidence non-empty all", emptyEv === 0, String(emptyEv));
check("threshold sanity", THRESHOLDS.innocentMax < THRESHOLDS.guiltyMin && VERDICTS.innocent && VERDICTS.hold && VERDICTS.guilty);

// 4) 요약 값 sanity (에어팟 프로 3 실제 수치)
const ap = summarize(data.items["airpods-pro-3"]);
check("airpods summary", ap.m === 4 && ap.prevM === 6 && ap.nv === 0 && ap.gl === 4 && ap.rank === 1, JSON.stringify({ m: ap.m, prevM: ap.prevM, nv: ap.nv, gl: ap.gl, rank: ap.rank }));

// 5) SSR 메타 · JSON-LD · 출처 표기 (검색 노출 · GenRank.com 연결 감점 차단)
const ldOf = (html) => {
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch (_) { return null; }
};
const lobby = renderLobby(data, BASE);
const lobbyLd = ldOf(lobby);
check("ssr lobby: title + week", /<title>AI 거품 법정[^<]*2026-53 주/.test(lobby));
check("ssr lobby: meta description", /<meta name="description" content="[^"]{30,}">/.test(lobby));
check("ssr lobby: canonical", lobby.includes(`<link rel="canonical" href="${BASE}/">`));
check("ssr lobby: og:title/description/url/image", ["og:title", "og:description", "og:url", "og:image"].every((p) => lobby.includes(`property="${p}"`)));
check("ssr lobby: twitter large card", lobby.includes('name="twitter:card" content="summary_large_image"'));
check("ssr lobby: JSON-LD WebSite + ItemList(8)", Array.isArray(lobbyLd) && lobbyLd[0]["@type"] === "WebSite" && lobbyLd[1]["@type"] === "ItemList" && lobbyLd[1].itemListElement.length === 8);
check("ssr lobby: source line in first HTML", lobby.includes("출처: GenRank.com") && lobby.includes("2026-53 주"));
check("ssr lobby: genrank.com anchor in first HTML", lobby.includes('href="https://www.genrank.com/ko-kr"'));

const slugs = Object.keys(data.items);
const titles = new Set();
const escH = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
let ssrBad = 0, evGenrank = 0, ldBad = 0;
for (const slug of slugs) {
  const it = data.items[slug];
  const html = renderTrial(data, slug, BASE, {});
  const t = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
  titles.add(t);
  const url = `${BASE}/trial/${encodeURIComponent(slug)}`;
  const desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
  const ld = ldOf(html);
  const name = escH(it.name);
  const ok = t.includes(name) && t.includes("AI 거품 법정") && desc.includes(name) && html.includes(`<link rel="canonical" href="${url}">`) && html.includes(`content="${url}"`) && html.includes("출처: GenRank.com") && html.includes("2026-53 주") && html.includes('property="og:image"') && html.includes('class="accused-src"');
  if (!ok) ssrBad++;
  if (html.includes('href="https://www.genrank.com/ko-kr/e/')) evGenrank++;
  if (!ld || ld["@type"] !== "WebPage" || ld.url !== url || !ld.about || !ld.breadcrumb) ldBad++;
}
check("ssr trials: all 981 unique titles", titles.size === 981, String(titles.size));
check("ssr trials: all 981 title/desc/canonical/og/source", ssrBad === 0, String(ssrBad));
check("ssr trials: all 981 JSON-LD WebPage valid", ldBad === 0, String(ldBad));
check("ssr trials: all 981 GenRank entity link in first HTML", evGenrank === 981, String(evGenrank));
const nf = renderNotFound(data, BASE, "nope");
check("ssr 404: noindex-free canonical + title", nf.includes("<title>사건을 찾을 수 없습니다") && nf.includes(`<link rel="canonical" href="${BASE}/">`));

// 6) v1.2.0 — GenRank API v2 런타임 연동 · 원문 링크/관측 시각 · 판결 후 다음 행동 · 스타일 구조
const pkg = JSON.parse(fs.readFileSync(path.join(HERE, "..", "package.json"), "utf8"));
check("v1.2.0 version in package/rules/wrangler", pkg.version === "1.2.0" && m.courtVersion === "1.2.0" && fs.readFileSync(path.join(HERE, "..", "wrangler.toml"), "utf8").includes('COURT_VERSION = "1.2.0"'));
check("data meta eid for all 981 items", Object.values(data.items).every((it) => typeof it.eid === "string" && it.eid.length > 10));
check("data meta observedAt + apiBase", m.observedAt === "2026-12-28T07:59:38+09:00" && m.apiBase === "https://www.genrank.com/api/v2");

const cssSrc = fs.readFileSync(path.join(HERE, "..", "src", "styles.css"), "utf8");
const cssPub = fs.readFileSync(path.join(HERE, "..", "public", "styles.css"), "utf8");
check("src/styles.css canonical equals public/styles.css", cssSrc === cssPub && cssSrc.length > 40000, `${cssSrc.length} chars`);
check("styles tokens + v1.2 components documented", cssSrc.includes("DESIGN TOKENS") && cssSrc.includes("--ink: #12100d") && cssSrc.includes(".next-actions") && cssSrc.includes(".records-panel") && cssSrc.includes(".live-page"));

// 로비: 사건 카드마다 원문 링크(항목·질문·카테고리) + 관측 주차·확인 시각
const entityLinksLobby = (lobby.match(/href="https:\/\/www\.genrank\.com\/ko-kr\/e\//g) || []).length;
const questionLinksLobby = (lobby.match(/href="https:\/\/www\.genrank\.com\/ko-kr\/q\//g) || []).length;
const categoryLinksLobby = (lobby.match(/href="https:\/\/www\.genrank\.com\/ko-kr\/c\//g) || []).length;
check("ssr lobby: case cards carry entity/question/category source links", entityLinksLobby >= 8 && questionLinksLobby >= 8 && categoryLinksLobby >= 8, `e${entityLinksLobby}/q${questionLinksLobby}/c${categoryLinksLobby}`);
check("ssr lobby: observation week + checked time shown", lobby.includes("관측 2026-53 주 (2026-12-27)") && lobby.includes("확인 2026-12-28 07:59 KST"));
check("ssr lobby: api-strip with runtime endpoints", lobby.includes('id="api"') && lobby.includes("/api/genrank/runs") && lobby.includes("/api/genrank/live") && lobby.includes("/api/genrank/entity/"));

// 재판정: 판결 후 다음 행동 4가지 + 기록표 + 실시간 API 확인 버튼 + 관측 시각 (전 981개)
let actBad = 0, liveBad = 0;
for (const slug of slugs) {
  const html = renderTrial(data, slug, BASE, {});
  const okAct = html.includes('class="next-actions"') && html.includes('id="na-next"') && html.includes('id="na-copy"') && html.includes('id="na-records"') && html.includes('id="na-live"') && html.includes('id="records-panel"');
  const okLive = html.includes('id="btn-live-check"') && html.includes(`data-slug="${escH(slug)}"`) && html.includes("/live?slug=") && html.includes("확인 2026-12-28 07:59 KST");
  if (!okAct) actBad++;
  if (!okLive) liveBad++;
}
check("ssr trials: all 981 post-verdict action flow (4 actions + records table)", actBad === 0, String(actBad));
check("ssr trials: all 981 live API check + observation time", liveBad === 0, String(liveBad));

const liveHtml = renderLive(data, BASE, "빈츠");
check("ssr /live: runtime endpoints + upstream paths + cron structure", liveHtml.includes("/api/genrank/runs") && liveHtml.includes("/api/genrank/live") && liveHtml.includes("/api/genrank/entity/{slug}") && liveHtml.includes("https://www.genrank.com/api/v2") && liveHtml.includes("scripts/refresh_data.mjs") && liveHtml.includes("wrangler.toml"));
check("ssr /live: snapshot observations + entity live container", liveHtml.includes("관측 ") && liveHtml.includes("2026-12-28 07:59 KST") && liveHtml.includes('id="live-status"') && liveHtml.includes('id="live-entity-result"'));

// 주간 갱신 스크립트 · GitHub Actions 워크플로 · genrank 클라이언트 파일 존재
check("scripts/refresh_data.mjs calls GenRank API v2 /runs", /api\/v2|API_BASE/.test(fs.readFileSync(path.join(HERE, "refresh_data.mjs"), "utf8")) && fs.readFileSync(path.join(HERE, "refresh_data.mjs"), "utf8").includes("/runs?language=ko&weeks=3"));
check("weekly refresh workflow template present (scripts/github-workflow-weekly-refresh.yml)", fs.readFileSync(path.join(HERE, "github-workflow-weekly-refresh.yml"), "utf8").includes("cron:") && fs.readFileSync(path.join(HERE, "github-workflow-weekly-refresh.yml"), "utf8").includes("refresh_data.mjs"));
const genrankSrc = fs.readFileSync(path.join(HERE, "..", "src", "genrank.js"), "utf8");
check("src/genrank.js contains real runtime fetch + Authorization + fallback", genrankSrc.includes("fetch(url") && genrankSrc.includes("Authorization") && genrankSrc.includes("snapshot_fallback") && genrankSrc.includes("https://www.genrank.com/api/v2"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
