#!/usr/bin/env node
// AI 거품 법정 v1.2.0 — GenRank API v2 런타임 클라이언트(src/genrank.js) · Worker 라우트 검증
// 네트워크 0 — globalThis.fetch 를 모의(mock)해 실제 호출 URL·헤더·캐시·에러 폴백·Cron 점검을 검사합니다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  GENRANK_API_BASE, GENRANK_API_DOCS, hasApiKey, buildApiUrl, genrankGet, clearMemoryCache,
  getRuns, getLiveSummary, getEntityLive, runScheduledCheck, normalizeRuns, quotaFromHeaders,
} from "../src/genrank.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const data = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data.json"), "utf8"));

let pass = 0, fail = 0;
function check(name, cond, detail = "") {
  if (cond) { pass++; console.log("PASS " + name + (detail ? " — " + detail : "")); }
  else { fail++; console.log("FAIL " + name + (detail ? " — " + detail : "")); }
}

const realFetch = globalThis.fetch;
let fetchLog = [];
function mockFetch(handler) {
  fetchLog = [];
  globalThis.fetch = async (url, init = {}) => {
    fetchLog.push({ url: String(url), headers: init.headers || {}, method: init.method || "GET" });
    return handler(String(url), init);
  };
}
function jsonRes(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}
const ENV = { GENRANK_API_KEY: "test-key-not-real", SITE_BASE: "https://ai-bubble-court.helpaboutflux.workers.dev", GENRANK_API_BASE };
const CTX = { waitUntil() {} };

const SAMPLE_RUNS = {
  meta: { api_version: "v2", methodology_version: "7.3", generated_at: "2026-12-29T22:00:00.000Z" },
  runs: [
    { id: "a2", week_start: "2026-12-27", scope: "national", language: "ko", trigger_type: "manual", status: "completed", questions_total: 500, questions_completed: 500, started_at: "2026-12-27T13:00:00Z", completed_at: "2026-12-27T13:15:17Z" },
    { id: "a", week_start: "2026-12-27", scope: "national", language: "ko", trigger_type: "scheduled", status: "completed", questions_total: 2939, questions_completed: 2939, started_at: "2026-12-26T15:10:00Z", completed_at: "2026-12-26T16:29:18Z" },
    { id: "b", week_start: "2026-12-20", scope: "national", language: "ko", trigger_type: "scheduled", status: "failed", questions_total: 10, questions_completed: 0 },
  ],
};
const QUOTA_HEADERS = {
  "x-ratelimit-limit": "30", "x-ratelimit-remaining": "29", "x-ratelimit-reset": "1798584240",
  "x-quota-limit": "1000", "x-quota-remaining": "998",
  "x-quota-month-limit": "10000", "x-quota-month-remaining": "9295",
};
const SAMPLE_RANKINGS = {
  meta: { api_version: "v2" },
  category: { key: "products-food-snacks", name_ko: "스낵 및 과자", level: 3 },
  week_start: "2026-12-27", previous_week: "2026-12-20", methodology_version: "7.3", total: 712,
  rankings: [
    { id: "e1", slug: "빈츠", name: "빈츠", rank: 1, score: 77.9247, previous_rank: 1 },
    { id: "e2", slug: "새우깡", name: "새우깡", rank: 2, score: 67.5, previous_rank: 2 },
  ],
};
const SAMPLE_OVERVIEW = {
  meta: { api_version: "v2", week_start: "2026-12-27", methodology_version: "7.3", generated_at: "2026-12-29T22:46:40.230Z" },
  entity: { id: "e1", slug: "빈츠", name: "빈츠", categories: [] },
  categories: [{ key: "products-food-snacks", name_ko: "스낵 및 과자", rank: 1, total: 712, score: 77.9247 }],
  questions: [{ slug: "q1" }, { slug: "q2" }],
  sources: [{ domain: "a.com" }, { domain: "b.com" }, { domain: "c.com" }],
};

try {
  // 1) 기본 유틸
  check("api base is official GenRank API v2", GENRANK_API_BASE === "https://www.genrank.com/api/v2", GENRANK_API_BASE);
  check("api docs url", GENRANK_API_DOCS === "https://www.genrank.com/api/v2/docs.md");
  check("hasApiKey false without key", hasApiKey({}) === false && hasApiKey({ GENRANK_API_KEY: "  " }) === false);
  check("hasApiKey true with key", hasApiKey(ENV) === true);
  check("buildApiUrl runs", buildApiUrl(ENV, "/runs", { language: "ko", weeks: 4 }) === "https://www.genrank.com/api/v2/runs?language=ko&weeks=4");
  check("quotaFromHeaders parses", (() => { const q = quotaFromHeaders(new Headers(QUOTA_HEADERS)); return q && q.dayLimit === 1000 && q.dayRemaining === 998 && q.monthRemaining === 9295; })());
  check("normalizeRuns latest completed (main run with most questions)", (() => { const n = normalizeRuns(SAMPLE_RUNS); return n.latestCompleted && n.latestCompleted.week_start === "2026-12-27" && n.latestCompleted.id === "a" && n.completed.length === 2; })());

  // 2) 키 없음 → fetch 0회 · 스냅샷 폴백
  clearMemoryCache();
  mockFetch(() => { throw new Error("fetch must not be called without key"); });
  const noKey = await genrankGet({}, "/runs", { params: { language: "ko", weeks: 4 } });
  check("missing key: no fetch, snapshot_fallback", noKey.ok === false && noKey.error === "missing_api_key" && noKey.source === "snapshot_fallback" && fetchLog.length === 0);

  // 3) 실제 호출 URL · Authorization 헤더 · 쿼터 파싱
  clearMemoryCache();
  mockFetch((url) => url.includes("/runs?") ? jsonRes(SAMPLE_RUNS, 200, QUOTA_HEADERS) : jsonRes({ error: "not found", code: "NOT_FOUND" }, 404));
  const live = await genrankGet(ENV, "/runs", { params: { language: "ko", weeks: 4 }, ttlSec: 600 });
  check("live GET calls official base url", live.ok === true && fetchLog[0].url === "https://www.genrank.com/api/v2/runs?language=ko&weeks=4", fetchLog[0] && fetchLog[0].url);
  check("live GET sends Bearer key header (not in body)", fetchLog[0].headers.Authorization === "Bearer test-key-not-real" && !JSON.stringify(live).includes("test-key-not-real"));
  check("live GET parses quota headers", live.quota && live.quota.dayRemaining === 998 && live.quota.perMinute === 30);
  check("live GET source=live cached=false", live.source === "live" && live.cached === false);

  // 4) 메모리 캐시 — 두 번째 호출은 fetch 0회
  const cached = await genrankGet(ENV, "/runs", { params: { language: "ko", weeks: 4 }, ttlSec: 600 });
  check("second call served from memory cache (no extra fetch)", cached.ok === true && cached.cached === true && fetchLog.length === 1);

  // 5) 429 한도 초과 → 던지지 않고 폴백
  clearMemoryCache();
  mockFetch(() => jsonRes({ error: "Too many requests", code: "QUOTA_EXCEEDED", retry_after_seconds: 600 }, 429, { "Retry-After": "600", ...QUOTA_HEADERS }));
  const limited = await genrankGet(ENV, "/runs", { params: { language: "ko", weeks: 4 }, ttlSec: 600 });
  check("429 returns snapshot_fallback (no throw)", limited.ok === false && limited.status === 429 && limited.code === "QUOTA_EXCEEDED" && limited.source === "snapshot_fallback" && limited.retryAfterSeconds === 600);

  // 6) 타임아웃 → snapshot_fallback
  clearMemoryCache();
  mockFetch((url, init) => new Promise((_, reject) => {
    init.signal.addEventListener("abort", () => { const e = new Error("aborted"); e.name = "AbortError"; reject(e); });
  }));
  const timedOut = await genrankGet(ENV, "/runs", { params: { language: "ko" }, timeoutMs: 15, ttlSec: 600 });
  check("timeout returns snapshot_fallback", timedOut.ok === false && timedOut.error === "timeout" && timedOut.code === "TIMEOUT");

  // 7) getRuns — 라이브 · 최신 주차 일치/새 주차 감지
  clearMemoryCache();
  mockFetch(() => jsonRes(SAMPLE_RUNS, 200, QUOTA_HEADERS));
  const runsSame = await getRuns(ENV, CTX, data);
  check("getRuns live: latest completed 2026-12-27, up to date", runsSame.ok === true && runsSame.source === "live" && runsSame.latestCompleted.week_start === "2026-12-27" && runsSame.updateAvailable === false);

  clearMemoryCache();
  const newer = JSON.parse(JSON.stringify(SAMPLE_RUNS));
  newer.runs.unshift({ id: "c", week_start: "2027-01-03", scope: "national", language: "ko", trigger_type: "scheduled", status: "completed", questions_total: 3000, questions_completed: 3000, completed_at: "2027-01-02T16:20:00Z" });
  mockFetch(() => jsonRes(newer, 200, QUOTA_HEADERS));
  const runsNew = await getRuns(ENV, CTX, data);
  check("getRuns detects newer completed week (updateAvailable)", runsNew.ok === true && runsNew.updateAvailable === true && runsNew.latestCompleted.week_start === "2027-01-03");

  // 8) getRuns 키 없음 → 스냅샷 폴백
  clearMemoryCache();
  const runsFb = await getRuns({}, CTX, data);
  check("getRuns no key → snapshot_fallback with snapshot week", runsFb.ok === false && runsFb.source === "snapshot_fallback" && runsFb.latestCompleted.week_start === data.meta.weekStart && runsFb.fallback.code === "NO_API_KEY");

  // 9) getLiveSummary — /runs + /categories/{key}/rankings 두 경로
  clearMemoryCache();
  mockFetch((url) => {
    if (url.includes("/runs?")) return jsonRes(SAMPLE_RUNS, 200, QUOTA_HEADERS);
    if (url.includes("/categories/products-food-snacks/rankings")) return jsonRes(SAMPLE_RANKINGS, 200, QUOTA_HEADERS);
    return jsonRes({ error: "not found", code: "NOT_FOUND" }, 404);
  });
  const summary = await getLiveSummary(ENV, CTX, data);
  check("getLiveSummary live: runs + rankings", summary.ok === true && summary.source === "live" && summary.runs.ok === true && summary.categoryRankings.ok === true && summary.categoryRankings.rankings.length === 2);
  check("getLiveSummary rankings URL is official API path", fetchLog.some((f) => f.url.includes("/api/v2/categories/products-food-snacks/rankings?language=ko&limit=5")));
  check("getLiveSummary exposes upstream paths + endpoints", summary.upstreamPaths.some((p) => p.includes("/runs?language=ko&weeks=4")) && summary.endpoints.live === "/api/genrank/live");

  // 10) getEntityLive — /entities/{id}/overview
  clearMemoryCache();
  mockFetch((url) => url.includes("/entities/") ? jsonRes(SAMPLE_OVERVIEW, 200, QUOTA_HEADERS) : jsonRes({}, 404));
  const bintz = data.items["빈츠"];
  const ent = await getEntityLive(ENV, CTX, "빈츠", data);
  check("getEntityLive live call to /entities/{id}/overview", ent.ok === true && ent.source === "live" && fetchLog[0].url === `https://www.genrank.com/api/v2/entities/${bintz.eid}/overview?language=ko`);
  check("getEntityLive compares live rank with snapshot (1위 일치)", ent.live.rank === 1 && ent.live.total === 712 && ent.live.rankMatchesSnapshot === true && ent.live.weekStart === "2026-12-27");

  clearMemoryCache();
  mockFetch(() => jsonRes({ error: "Too many requests", code: "RATE_LIMITED" }, 429));
  const entFb = await getEntityLive(ENV, CTX, "빈츠", data);
  check("getEntityLive 429 → snapshot_fallback with snapshot rank", entFb.ok === false && entFb.source === "snapshot_fallback" && entFb.snapshot.rank === 1 && entFb.fallback.code === "RATE_LIMITED");

  // 11) runScheduledCheck — Cron 핸들러
  clearMemoryCache();
  mockFetch(() => jsonRes(newer, 200, QUOTA_HEADERS));
  const cron = await runScheduledCheck(ENV, CTX, data, { cron: "0 18 * * 6", scheduledTime: Date.UTC(2027, 0, 2, 18, 0, 0) });
  check("scheduled check detects new week + action", cron.ok === true && cron.updateAvailable === true && cron.source === "live" && /refresh_data\.mjs/.test(cron.action) && cron.cron === "0 18 * * 6");

  // 12) Worker 라우트 (src/worker.js) — 키 없는 환경에서 전부 200/폴백/SSR
  const workerMod = await import("../src/worker.js");
  const worker = workerMod.default;
  const BASE = "https://ai-bubble-court.helpaboutflux.workers.dev";
  const call = async (p, env = { SITE_BASE: BASE, COURT_VERSION: "1.2.0" }) => worker.fetch(new Request(BASE + p), env, CTX);

  const health = await call("/api/health");
  const hj = await health.json();
  check("worker /api/health 200 + v1.2.0 + api block", health.status === 200 && hj.version === "1.2.0" && hj.api && hj.api.genrankV2 && hj.api.genrankV2.runtimeClient === "src/genrank.js" && hj.api.genrankV2.keyConfigured === false);
  check("worker /api/health lists runtime endpoints + upstream paths", hj.api.genrankV2.endpoints.includes("/api/genrank/live") && hj.api.genrankV2.upstream.some((u) => u.includes("https://www.genrank.com/api/v2/runs")));

  const wr = await call("/api/genrank/runs");
  const wrj = await wr.json();
  check("worker /api/genrank/runs no key → 200 snapshot_fallback", wr.status === 200 && wrj.source === "snapshot_fallback" && wrj.latestCompleted.week_start === data.meta.weekStart);

  const wl = await call("/api/genrank/live");
  const wlj = await wl.json();
  check("worker /api/genrank/live no key → 200 snapshot_fallback", wl.status === 200 && wlj.source === "snapshot_fallback" && wlj.snapshot.weekStart === data.meta.weekStart && Array.isArray(wlj.upstreamPaths));

  const we = await call("/api/genrank/entity/" + encodeURIComponent("빈츠"));
  const wej = await we.json();
  check("worker /api/genrank/entity/빈츠 no key → 200 snapshot_fallback", we.status === 200 && wej.source === "snapshot_fallback" && wej.snapshot.rank === 1 && wej.entityId === bintz.eid);

  const we404 = await call("/api/genrank/entity/__no_such_product__");
  check("worker /api/genrank/entity unknown → 404 JSON", we404.status === 404 && (await we404.json()).error === "not_found");

  const livePage = await call("/live");
  const liveHtml = await livePage.text();
  check("worker /live renders SSR page", livePage.status === 200 && liveHtml.includes("실시간") && liveHtml.includes("GenRank API v2") && liveHtml.includes("id=\"live-status\"") && liveHtml.includes("/api/genrank/runs"));

  const liveSlug = await call("/live?slug=" + encodeURIComponent("빈츠"));
  const liveSlugHtml = await liveSlug.text();
  check("worker /live?slug=빈츠 renders entity check", liveSlug.status === 200 && liveSlugHtml.includes("live-entity-result") && liveSlugHtml.includes("빈츠"));

  // 13) Cron 트리거 설정 (wrangler.toml + scheduled 핸들러)
  const toml = fs.readFileSync(path.join(ROOT, "wrangler.toml"), "utf8");
  check("wrangler.toml has triggers.crons + GENRANK_API_BASE", /\[triggers\]/.test(toml) && /crons\s*=\s*\[/.test(toml) && toml.includes("https://www.genrank.com/api/v2"));
  check("worker exports scheduled handler", typeof worker.scheduled === "function");
  const sched = await worker.scheduled({ cron: "0 18 * * 6", scheduledTime: 0 }, { SITE_BASE: BASE }, CTX);
  check("worker.scheduled runs without key and returns honest status", sched && sched.ok === false && sched.source === "snapshot_fallback" && sched.snapshotWeekStart === data.meta.weekStart);
} finally {
  globalThis.fetch = realFetch;
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
