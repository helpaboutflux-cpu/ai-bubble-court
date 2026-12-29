// AI 거품 법정 — GenRank.com API v2 런타임 클라이언트 (Cloudflare Worker, v1.2.0)
//
// 이 파일이 사이트가 런타임에 실제로 호출하는 GenRank.com API v2 경로입니다.
//   Base URL : https://www.genrank.com/api/v2   (공식 문서 https://www.genrank.com/api/v2/docs.md)
//   인증     : Authorization: Bearer <env.GENRANK_API_KEY>  — Worker secret, 값은 응답·로그·오류문에 절대 싣지 않음
//   호출     : GET /runs?language=ko&weeks=4
//              GET /categories/{key}/rankings?language=ko&limit=5
//              GET /entities/{id}/overview?language=ko
//   에러     : 키 없음 · 타임아웃 · 429(분/일/월 한도) · 5xx → 던지지 않고 { ok:false } 반환
//   캐시     : Cloudflare Cache API(caches.default) + 아이솔레이트 메모리 캐시(2중) → 같은 응답은 호출 한도 소비 0
//   폴백     : 어떤 실패에서도 번들 스냅샷(src/data.json · 2026-53 주)으로 안전하게 답하고 source:"snapshot_fallback"을 정직하게 표기
//
// GenRank API v2 한도(2027-01-19까지 개발 트랙 키): 분 30 · 일 1,000 · 월 10,000 (응답 헤더 X-RateLimit-* / X-Quota-* 그대로 전달)

export const GENRANK_API_BASE = "https://www.genrank.com/api/v2";
export const GENRANK_API_DOCS = "https://www.genrank.com/api/v2/docs.md";
export const GENRANK_CLIENT_VERSION = "1.2.0";
export const GENRANK_DEFAULT_TIMEOUT_MS = 4500;

// Worker 아이솔레이트 메모리 캐시 (Cache API가 없는 환경 — 단위 테스트 포함 — 에서도 캐시 동작)
const MEM = new Map();
const MEM_MAX = 64;

export function hasApiKey(env) {
  return !!(env && typeof env.GENRANK_API_KEY === "string" && env.GENRANK_API_KEY.trim().length > 0);
}

export function apiBase(env) {
  return String((env && env.GENRANK_API_BASE) || GENRANK_API_BASE).replace(/\/+$/, "");
}

export function cacheOrigin(env) {
  return String((env && env.SITE_BASE) || "https://ai-bubble-court.helpaboutflux.workers.dev").replace(/\/+$/, "");
}

export function buildApiUrl(env, path, params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  }
  const q = qs.toString();
  return `${apiBase(env)}${path}${q ? "?" + q : ""}`;
}

function cacheKeyUrl(env, apiUrl) {
  return `${cacheOrigin(env)}/__genrank_cache/${encodeURIComponent(apiUrl)}`;
}

function memGet(key) {
  const hit = MEM.get(key);
  if (!hit) return null;
  if (hit.exp <= Date.now()) { MEM.delete(key); return null; }
  return hit.value;
}

function memSet(key, value, ttlMs) {
  if (ttlMs <= 0) return;
  if (MEM.size >= MEM_MAX) {
    const first = MEM.keys().next().value;
    if (first !== undefined) MEM.delete(first);
  }
  MEM.set(key, { exp: Date.now() + ttlMs, value });
}

export function clearMemoryCache() { MEM.clear(); }

export function quotaFromHeaders(headers) {
  if (!headers || typeof headers.get !== "function") return null;
  const num = (name) => {
    const raw = headers.get(name);
    if (raw === null || raw === undefined || raw === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  };
  const q = {
    perMinute: num("x-ratelimit-limit"),
    minuteRemaining: num("x-ratelimit-remaining"),
    resetAtUnix: num("x-ratelimit-reset"),
    dayLimit: num("x-quota-limit"),
    dayRemaining: num("x-quota-remaining"),
    monthLimit: num("x-quota-month-limit"),
    monthRemaining: num("x-quota-month-remaining"),
  };
  const any = Object.values(q).some((v) => v !== null);
  return any ? q : null;
}

function safeErrorBody(json) {
  if (!json || typeof json !== "object") return null;
  return {
    code: json.code ? String(json.code).slice(0, 60) : null,
    message: json.error ? String(json.error).slice(0, 240) : null,
    retryAfterSeconds: Number.isFinite(Number(json.retry_after_seconds)) ? Number(json.retry_after_seconds) : null,
  };
}

/**
 * 실제 GenRank.com API v2 GET 호출.
 * 절대 throw 하지 않습니다 — 실패는 { ok:false, status, code, message } 로 돌려줍니다.
 */
export async function genrankGet(env, path, {
  params = {},
  timeoutMs = Number(env && env.GENRANK_API_TIMEOUT_MS) || GENRANK_DEFAULT_TIMEOUT_MS,
  ttlSec = 600,
  useCache = true,
} = {}) {
  const url = buildApiUrl(env, path, params);
  const started = Date.now();

  if (!hasApiKey(env)) {
    return {
      ok: false, source: "snapshot_fallback", apiUrl: url, apiPath: path,
      error: "missing_api_key", status: null, code: "NO_API_KEY",
      message: "GENRANK_API_KEY Worker secret이 설정되지 않아 번들 스냅샷으로 폴백했습니다.",
      cached: false, tookMs: 0, quota: null, data: null, fetchedAt: new Date().toISOString(),
    };
  }

  const key = cacheKeyUrl(env, url);
  if (useCache && ttlSec > 0) {
    const mem = memGet(key);
    if (mem) return { ...mem, cached: true };
    try {
      if (typeof caches !== "undefined" && caches && caches.default) {
        const hit = await caches.default.match(key);
        if (hit) {
          const body = await hit.json();
          memSet(key, body, Math.min(ttlSec, 300) * 1000);
          return { ...body, cached: true };
        }
      }
    } catch (_) { /* 캐시 조회 실패는 무시하고 라이브 호출로 진행 */ }
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${env.GENRANK_API_KEY}`,
        "Accept": "application/json",
      },
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const aborted = err && (err.name === "AbortError" || err.name === "TimeoutError");
    return {
      ok: false, source: "snapshot_fallback", apiUrl: url, apiPath: path,
      error: aborted ? "timeout" : "network_error", status: null,
      code: aborted ? "TIMEOUT" : "NETWORK_ERROR",
      message: `${aborted ? `GenRank API 응답이 ${timeoutMs}ms 안에 오지 않아` : "GenRank API에 연결하지 못해"} 번들 스냅샷으로 폴백했습니다.`,
      cached: false, tookMs: Date.now() - started, quota: null, data: null, fetchedAt: new Date().toISOString(),
    };
  }
  clearTimeout(timer);

  const quota = quotaFromHeaders(res.headers);
  const stale = res.headers.get("x-genrank-stale") || null;
  const tookMs = Date.now() - started;
  const fetchedAt = new Date().toISOString();

  if (!res.ok) {
    let body = null;
    try { body = safeErrorBody(await res.json()); } catch (_) {}
    const retryAfter = res.headers.get("retry-after");
    return {
      ok: false, source: "snapshot_fallback", apiUrl: url, apiPath: path,
      error: res.status === 429 ? "rate_limited" : res.status >= 500 ? "upstream_error" : "http_error",
      status: res.status,
      code: (body && body.code) || `HTTP_${res.status}`,
      message: (body && body.message) || `GenRank API가 HTTP ${res.status}로 응답해 번들 스냅샷으로 폴백했습니다.`,
      retryAfterSeconds: Number.isFinite(Number(retryAfter)) ? Number(retryAfter) : (body && body.retryAfterSeconds) || null,
      cached: false, tookMs, quota, data: null, fetchedAt,
    };
  }

  let data;
  try {
    data = await res.json();
  } catch (_) {
    return {
      ok: false, source: "snapshot_fallback", apiUrl: url, apiPath: path,
      error: "bad_json", status: res.status, code: "BAD_JSON",
      message: "GenRank API 응답을 해석하지 못해 번들 스냅샷으로 폴백했습니다.",
      cached: false, tookMs, quota, data: null, fetchedAt,
    };
  }

  const out = {
    ok: true, source: "live", apiUrl: url, apiPath: path,
    status: res.status, code: null, error: null, message: null,
    cached: false, tookMs, quota, stale: stale || null, data, fetchedAt,
  };

  if (ttlSec > 0) {
    memSet(key, out, Math.min(ttlSec, 300) * 1000);
    try {
      if (typeof caches !== "undefined" && caches && caches.default) {
        const cacheRes = new Response(JSON.stringify(out), {
          headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${Math.floor(ttlSec)}` },
        });
        await caches.default.put(key, cacheRes);
      }
    } catch (_) { /* 캐시 저장 실패는 무시 */ }
  }
  return out;
}

// ---------- 응답 정규화 ----------

export function normalizeRuns(data) {
  const runs = (data && Array.isArray(data.runs) ? data.runs : []).map((r) => ({
    id: r.id || null,
    week_start: r.week_start || null,
    scope: r.scope || null,
    language: r.language || null,
    trigger_type: r.trigger_type || null,
    status: r.status || null,
    questions_total: r.questions_total ?? null,
    questions_completed: r.questions_completed ?? null,
    started_at: r.started_at || null,
    completed_at: r.completed_at || null,
  }));
  // 같은 주차에 완료된 실행이 여러 개면(본 측정 + 보충 실행) 문항 수가 많은 본 실행을 대표로 고른다.
  const runOrder = (a, b) => String(b.week_start || "").localeCompare(String(a.week_start || ""))
    || (Number(b.questions_completed) || 0) - (Number(a.questions_completed) || 0)
    || String(b.completed_at || "").localeCompare(String(a.completed_at || ""));
  const completed = runs
    .filter((r) => r.status === "completed" && r.scope !== "regional")
    .sort(runOrder);
  const latestCompleted = completed[0] || null;
  const latestRun = [...runs].sort(runOrder)[0] || null;
  return {
    apiVersion: (data && data.meta && data.meta.api_version) || "v2",
    methodologyVersion: (data && data.meta && data.meta.methodology_version) || null,
    generatedAt: (data && data.meta && data.meta.generated_at) || null,
    runs,
    completed,
    latestCompleted,
    latestRun,
  };
}

export function snapshotSummary(data) {
  const m = (data && data.meta) || {};
  return {
    source: m.source || "GenRank.com",
    weekLabel: m.weekLabel || "",
    weekStart: m.weekStart || "",
    observedAt: m.observedAt || m.builtAt || "",
    dataBuiltAt: m.dataBuiltAt || "",
    methodologyVersion: m.methodologyVersion || "",
    counts: m.counts || {},
  };
}

// ---------- 1) /api/genrank/runs ----------
export async function getRuns(env, ctx, data, { weeks = 4, useCache = true, ttlSec = 600 } = {}) {
  const snap = snapshotSummary(data);
  const r = await genrankGet(env, "/runs", {
    params: { language: "ko", weeks },
    ttlSec: useCache ? ttlSec : 0,
    useCache,
  });
  const base = {
    service: "ai-bubble-court",
    endpoint: "GET /runs?language=ko&weeks=" + weeks,
    apiUrl: r.apiUrl,
    apiBase: apiBase(env),
    apiKeyConfigured: hasApiKey(env),
    snapshot: snap,
    fetchedAt: r.fetchedAt,
    cached: r.cached,
    tookMs: r.tookMs,
    quota: r.quota,
  };
  if (!r.ok) {
    const synthetic = [{
      id: null, week_start: snap.weekStart, scope: "national", language: "ko", trigger_type: "bundled_snapshot",
      status: "completed", questions_total: null, questions_completed: null, started_at: null, completed_at: snap.observedAt || null,
    }];
    return {
      ...base,
      ok: false,
      source: "snapshot_fallback",
      runs: synthetic,
      completed: synthetic,
      latestCompleted: synthetic[0],
      latestRun: synthetic[0],
      updateAvailable: false,
      fallback: { reason: r.error, status: r.status, code: r.code, message: r.message, retryAfterSeconds: r.retryAfterSeconds || null },
      note: "GenRank API v2를 호출하지 못해 번들 스냅샷(src/data.json)의 주차 정보를 돌려줍니다. 화면과 판결은 정상 동작합니다.",
    };
  }
  const n = normalizeRuns(r.data);
  const latestWeek = n.latestCompleted ? n.latestCompleted.week_start : null;
  const updateAvailable = !!(latestWeek && snap.weekStart && String(latestWeek) > String(snap.weekStart));
  return {
    ...base,
    ok: true,
    source: "live",
    runs: n.runs,
    completed: n.completed,
    latestCompleted: n.latestCompleted,
    latestRun: n.latestRun,
    updateAvailable,
    snapshot: { ...snap, stale: updateAvailable },
    fallback: null,
    note: updateAvailable
      ? `실시간 최신 완료 주차(${latestWeek})가 번들 스냅샷(${snap.weekStart})보다 새롭습니다 — scripts/refresh_data.mjs 또는 주간 cron으로 스냅샷을 갱신합니다.`
      : `실시간 GenRank API v2 최신 완료 주차(${latestWeek || "?"})와 번들 스냅샷(${snap.weekStart})이 일치합니다.`,
  };
}

// ---------- 2) /api/genrank/live (runs + category rankings 실시간 확인) ----------
export async function getCategoryRankings(env, ctx, categoryKey, data, { limit = 5, ttlSec = 3600, useCache = true } = {}) {
  const key = String(categoryKey || "").trim();
  if (!key) return { ok: false, source: "snapshot_fallback", error: "missing_category", data: null };
  const r = await genrankGet(env, `/categories/${encodeURIComponent(key)}/rankings`, {
    params: { language: "ko", limit },
    ttlSec: useCache ? ttlSec : 0,
    useCache,
  });
  const base = {
    endpoint: `GET /categories/${key}/rankings?language=ko&limit=${limit}`,
    apiUrl: r.apiUrl,
    apiKeyConfigured: hasApiKey(env),
    fetchedAt: r.fetchedAt,
    cached: r.cached,
    tookMs: r.tookMs,
    quota: r.quota,
  };
  if (!r.ok) {
    // 스냅샷 폴백: 해당 카테고리에 속한 번들 제품 상위 5개(카테고리 순위 기준)
    const snapTop = Object.entries((data && data.items) || {})
      .filter(([, it]) => it.cat && it.cat[0] === key && it.cat[2] != null)
      .sort((a, b) => a[1].cat[2] - b[1].cat[2])
      .slice(0, limit)
      .map(([slug, it]) => ({ id: it.eid || null, slug, name: it.name, rank: it.cat[2], score: null, previous_rank: it.prevRank ?? null }));
    return {
      ...base,
      ok: false,
      source: "snapshot_fallback",
      categoryKey: key,
      weekStart: data && data.meta ? data.meta.weekStart : null,
      previousWeek: null,
      methodologyVersion: data && data.meta ? data.meta.methodologyVersion : null,
      total: null,
      rankings: snapTop,
      fallback: { reason: r.error, status: r.status, code: r.code, message: r.message },
    };
  }
  const d = r.data || {};
  const cat = d.category || {};
  return {
    ...base,
    ok: true,
    source: "live",
    categoryKey: key,
    categoryName: cat.name_ko || null,
    weekStart: d.week_start || null,
    previousWeek: d.previous_week || null,
    methodologyVersion: d.methodology_version || null,
    total: d.total ?? null,
    rankings: (Array.isArray(d.rankings) ? d.rankings : []).slice(0, limit).map((x) => ({
      id: x.id || null, slug: x.slug || null, name: x.name || null,
      rank: x.rank ?? null, score: typeof x.score === "number" ? Math.round(x.score * 10) / 10 : null,
      previous_rank: x.previous_rank ?? null,
    })),
    fallback: null,
  };
}

export async function getLiveSummary(env, ctx, data, { categoryKey } = {}) {
  const snap = snapshotSummary(data);
  const runs = await getRuns(env, ctx, data);
  let key = categoryKey;
  if (!key) {
    // 기본 표본 카테고리: 오늘의 사건 4번(1위인데 0/6, 빈츠 — 스낵 및 과자)이 속한 카테고리. 없으면 첫 제품 카테고리.
    const sample = data && data.items && data.items["빈츠"];
    key = (sample && sample.cat && sample.cat[0]) || Object.values((data && data.items) || {}).find((it) => it.cat && it.cat[0])?.cat?.[0] || "products-food-snacks";
  }
  const rankings = await getCategoryRankings(env, ctx, key, data, { limit: 5 });
  const live = runs.ok || rankings.ok;
  return {
    ok: live,
    service: "ai-bubble-court",
    runtimeClient: "src/genrank.js",
    clientVersion: GENRANK_CLIENT_VERSION,
    source: live ? "live" : "snapshot_fallback",
    apiKeyConfigured: hasApiKey(env),
    apiBase: apiBase(env),
    apiDocs: GENRANK_API_DOCS,
    fetchedAt: new Date().toISOString(),
    snapshot: snap,
    latestCompleted: runs.latestCompleted,
    latestRun: runs.latestRun,
    updateAvailable: runs.updateAvailable,
    runs: { ok: runs.ok, source: runs.source, cached: runs.cached, tookMs: runs.tookMs, endpoint: runs.endpoint, latestCompleted: runs.latestCompleted, runs: runs.runs.slice(0, 6), fallback: runs.fallback },
    categoryRankings: rankings,
    quota: rankings.quota || runs.quota || null,
    cron: await getCronStatus(env),
    endpoints: {
      health: "/api/health",
      runs: "/api/genrank/runs",
      live: "/api/genrank/live",
      entity: "/api/genrank/entity/{slug}",
    },
    upstreamPaths: [
      "GET https://www.genrank.com/api/v2/runs?language=ko&weeks=4",
      "GET https://www.genrank.com/api/v2/categories/{key}/rankings?language=ko&limit=5",
      "GET https://www.genrank.com/api/v2/entities/{id}/overview?language=ko",
    ],
    note: live
      ? "GenRank.com API v2 실시간 응답입니다. 응답은 Cache API + 메모리에 캐시되어 같은 요청은 호출 한도를 다시 쓰지 않습니다."
      : "GenRank API v2 호출에 실패해 번들 스냅샷(2026-53 주)으로 폴백했습니다. 사이트는 정상 동작합니다.",
  };
}

// ---------- 3) /api/genrank/entity/{slug} (제품별 실시간 개요) ----------
export async function getEntityLive(env, ctx, slug, data, { useCache = true, ttlSec = 3600 } = {}) {
  const m = (data && data.meta) || {};
  const it = data && data.items ? data.items[slug] : null;
  if (!it) return { ok: false, error: "not_found", slug };
  const snap = {
    slug,
    name: it.name,
    weekLabel: m.weekLabel || "",
    weekStart: m.weekStart || "",
    observedAt: m.observedAt || m.builtAt || "",
    categoryKey: it.cat[0],
    category: it.cat[1],
    rank: it.cat[2],
    total: it.cat[3],
    consensus: it.consensus ? `${it.consensus.m}/${it.consensus.of}` : null,
    citations: (it.citations || []).length,
  };
  const base = {
    service: "ai-bubble-court",
    slug,
    name: it.name,
    entityId: it.eid || null,
    apiKeyConfigured: hasApiKey(env),
    snapshot: snap,
    links: { entity: it.links[0] || null, question: it.links[1] || null, category: it.links[2] || null },
  };
  if (!it.eid) {
    return { ...base, ok: false, source: "snapshot_fallback", endpoint: null, live: null,
      fallback: { reason: "missing_entity_id", code: "NO_ENTITY_ID", message: "스냅샷에 엔티티 ID가 없어 실시간 조회를 건너뛰었습니다." },
      fetchedAt: new Date().toISOString(), cached: false, tookMs: 0, quota: null };
  }
  const r = await genrankGet(env, `/entities/${encodeURIComponent(it.eid)}/overview`, {
    params: { language: "ko" },
    ttlSec: useCache ? ttlSec : 0,
    useCache,
  });
  const endpoint = `GET /entities/${it.eid}/overview?language=ko`;
  if (!r.ok) {
    return { ...base, ok: false, source: "snapshot_fallback", endpoint, apiUrl: r.apiUrl, live: null,
      fallback: { reason: r.error, status: r.status, code: r.code, message: r.message },
      fetchedAt: r.fetchedAt, cached: r.cached, tookMs: r.tookMs, quota: r.quota };
  }
  const d = r.data || {};
  const meta = d.meta || {};
  const cats = Array.isArray(d.categories) ? d.categories : [];
  const cat = cats.find((c) => c.key === it.cat[0]) || cats[0] || null;
  const live = {
    weekStart: meta.week_start || null,
    generatedAt: meta.generated_at || null,
    methodologyVersion: meta.methodology_version || null,
    name: (d.entity && d.entity.name) || it.name,
    categoryKey: cat ? cat.key : null,
    category: cat ? (cat.name_ko || null) : null,
    rank: cat ? (cat.rank ?? null) : null,
    total: cat ? (cat.total ?? null) : null,
    score: cat && typeof cat.score === "number" ? Math.round(cat.score * 10) / 10 : null,
    rankMatchesSnapshot: !!(cat && cat.rank === it.cat[2]),
    questions: Array.isArray(d.questions) ? d.questions.length : null,
    sources: Array.isArray(d.sources) ? d.sources.length : null,
  };
  return {
    ...base, ok: true, source: "live", endpoint, apiUrl: r.apiUrl, live, fallback: null,
    fetchedAt: r.fetchedAt, cached: r.cached, tookMs: r.tookMs, quota: r.quota, stale: r.stale || null,
  };
}

// ---------- 4) Cron Trigger — 주간/일간 새 완료 주차 점검 ----------
const CRON_STATUS_CACHE_KEY = "/__internal_genrank_cron_status";

export async function runScheduledCheck(env, ctx, data, event) {
  const snap = snapshotSummary(data);
  const startedAt = new Date().toISOString();
  const r = await genrankGet(env, "/runs", {
    params: { language: "ko", weeks: 2 },
    ttlSec: 0,
    useCache: false,
  });
  let status;
  if (r.ok) {
    const n = normalizeRuns(r.data);
    const latestWeek = n.latestCompleted ? n.latestCompleted.week_start : null;
    status = {
      ok: true,
      checkedAt: startedAt,
      cron: (event && event.cron) || null,
      scheduledTime: event && event.scheduledTime ? new Date(event.scheduledTime).toISOString() : null,
      source: "live",
      apiKeyConfigured: hasApiKey(env),
      snapshotWeekStart: snap.weekStart,
      latestCompleted: n.latestCompleted,
      updateAvailable: !!(latestWeek && snap.weekStart && String(latestWeek) > String(snap.weekStart)),
      quota: r.quota,
      fallback: null,
    };
  } else {
    status = {
      ok: false,
      checkedAt: startedAt,
      cron: (event && event.cron) || null,
      scheduledTime: event && event.scheduledTime ? new Date(event.scheduledTime).toISOString() : null,
      source: "snapshot_fallback",
      apiKeyConfigured: hasApiKey(env),
      snapshotWeekStart: snap.weekStart,
      latestCompleted: null,
      updateAvailable: false,
      quota: r.quota || null,
      fallback: { reason: r.error, status: r.status, code: r.code, message: r.message },
    };
  }
  status.action = status.updateAvailable
    ? "새 완료 주차 감지 — scripts/refresh_data.mjs --apply (또는 .github/workflows/weekly-refresh.yml)로 스냅샷을 갱신합니다."
    : "번들 스냅샷이 최신 완료 주차입니다 — 갱신 불필요.";
  // Cron 상태를 Cache API에 저장 → /api/genrank/live · /api/health 로 확인 가능
  try {
    if (typeof caches !== "undefined" && caches && caches.default) {
      const key = `${cacheOrigin(env)}${CRON_STATUS_CACHE_KEY}`;
      await caches.default.put(key, new Response(JSON.stringify(status), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=518400" },
      }));
    }
  } catch (_) {}
  memSet(CRON_STATUS_CACHE_KEY, status, 6 * 24 * 3600 * 1000);
  return status;
}

export async function getCronStatus(env) {
  try {
    if (typeof caches !== "undefined" && caches && caches.default) {
      const key = `${cacheOrigin(env)}${CRON_STATUS_CACHE_KEY}`;
      const hit = await caches.default.match(key);
      if (hit) return await hit.json();
    }
  } catch (_) {}
  return memGet(CRON_STATUS_CACHE_KEY) || null;
}
