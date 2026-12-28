// AI 거품 법정 — Cloudflare Worker 엔트리.
// 정적 자산(CSS·JS·폰트·파비콘)은 [assets] 바인딩이 먼저 서빙하고, 나머지 경로만 이 Worker가 처리합니다.
// KV 0개 · 외부 API 호출 0회 · LLM 0회. 데이터는 번들된 ./data.json (GenRank.com 2026-53 주 스냅샷) 뿐입니다.

import data from "./data.json" with { type: "json" };
import { buildToday, computeVerdict, buildEvidence, summarize, VERDICTS, COURT_VERSION } from "./rules.js";
import { renderLobby, renderTrial, renderNotFound, esc } from "./render.js";

const TODAY = buildToday(data);
const TODAY_SLUGS = new Set(TODAY.map((c) => c.slug));

function securityHeaders(extra = {}) {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "SAMEORIGIN",
    ...extra,
  };
}

function htmlResponse(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: securityHeaders({
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=60, s-maxage=300",
      ...extra,
    }),
  });
}

function jsonResponse(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: securityHeaders({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=30, s-maxage=120",
      ...extra,
    }),
  });
}

function normalizeSlug(raw) {
  let s = String(raw || "");
  try { s = decodeURIComponent(s); } catch (_) {}
  return s.normalize("NFC").replace(/\/+$/, "").trim();
}

function findSlug(raw) {
  const s = normalizeSlug(raw);
  if (data.items[s]) return s;
  // 유니코드 정규화 차이(NFC/NFD) 대비
  const nfd = s.normalize("NFD");
  for (const k of Object.keys(data.items)) {
    if (k.normalize("NFD") === nfd) return k;
  }
  return null;
}

function healthPayload(env) {
  const m = data.meta;
  return {
    ok: true,
    service: "ai-bubble-court",
    version: env?.COURT_VERSION || COURT_VERSION,
    week: m.weekLabel,
    weekStart: m.weekStart,
    edition: m.editionLabel,
    methodologyVersion: m.methodologyVersion,
    source: m.source,
    counts: m.counts,
    stats: {
      products: data.stats.products,
      citations: data.stats.citations,
      ugcPct: data.stats.ugcPct,
      globalOnly: data.stats.globalOnly,
      naverOnly: data.stats.naverOnly,
      engineRatio: data.stats.engineRatio,
    },
    todayCases: TODAY.map((c) => ({ slug: c.slug, tag: c.tag, stat: c.stat })),
    kv: 0,
    llmCalls: 0,
    dataBuiltAt: m.dataBuiltAt,
  };
}

function casesPayload() {
  return {
    week: data.meta.weekLabel,
    methodologyVersion: data.meta.methodologyVersion,
    source: data.meta.source,
    cases: TODAY.map((c) => {
      const it = data.items[c.slug];
      const v = computeVerdict(it);
      const ev = buildEvidence(it);
      return {
        ...c,
        charge: ev.charge,
        score: v.score,
        verdict: v.verdict,
        verdictLabel: `${VERDICTS[v.verdict].label} (${VERDICTS[v.verdict].sub})`,
        prosecutionCount: ev.prosecution.length,
        defenseCount: ev.defense.length,
      };
    }),
  };
}

function trialPayload(slug) {
  const it = data.items[slug];
  const s = summarize(it);
  const v = computeVerdict(it);
  const ev = buildEvidence(it);
  return {
    slug,
    name: it.name,
    category: it.cat[1],
    rank: it.cat[2],
    total: it.cat[3],
    consensus: { mentioned: s.m, of: s.of, prev: s.prevM, global: s.gl, naver: s.nv, meanRank: s.meanRank },
    citations: s.nc,
    citationBuckets: s.buckets,
    score: v.score,
    verdict: v.verdict,
    verdictLabel: `${VERDICTS[v.verdict].label} (${VERDICTS[v.verdict].sub})`,
    factors: v.factors,
    charge: ev.charge,
    evidence: {
      prosecution: ev.prosecution.map((e) => ({ title: e.title, detail: e.detail, links: e.links.map((l) => l.url) })),
      defense: ev.defense.map((e) => ({ title: e.title, detail: e.detail, links: e.links.map((l) => l.url) })),
    },
    links: { entity: it.links[0], question: it.links[1], category: it.links[2] },
    source: `${data.meta.source} · ${data.meta.weekLabel}`,
  };
}

function searchApi(q) {
  const needle = String(q || "").trim().toLowerCase();
  if (!needle) return { q: "", results: [] };
  const norm = (s) => String(s || "").normalize("NFKC").toLowerCase().replace(/[^0-9a-z\uac00-\ud7a3]+/g, "");
  const nq = norm(needle);
  const out = [];
  for (const row of data.search) {
    const [slug, name, aliasText, catName, rank, total, mentioned, group] = row;
    const hay = `${name}|${aliasText}|${catName}`.toLowerCase();
    if (!hay.includes(needle) && !norm(hay).includes(nq)) continue;
    const direct = name.toLowerCase().includes(needle) || norm(name).includes(nq);
    out.push({ slug, name, category: catName, rank, total, mentioned, group, direct });
  }
  out.sort((a, b) => Number(b.direct) - Number(a.direct) || (a.rank ?? 999) - (b.rank ?? 999) || a.name.localeCompare(b.name, "ko"));
  return { q: needle, results: out.slice(0, 12).map(({ direct, ...rest }) => rest) };
}

function sitemap(base) {
  const urls = [`${base}/`, ...Object.keys(data.items).map((slug) => `${base}/trial/${encodeURIComponent(slug)}`)];
  const body = urls.map((u) => `<url><loc>${esc(u)}</loc></url>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const base = (env?.SITE_BASE || url.origin).replace(/\/+$/, "");

    if (request.method !== "GET" && request.method !== "HEAD") {
      return jsonResponse({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
    }

    // ---------- API ----------
    if (path === "/api/health") return jsonResponse(healthPayload(env));
    if (path === "/api/cases") return jsonResponse(casesPayload());
    if (path === "/api/search") return jsonResponse(searchApi(url.searchParams.get("q")));
    if (path.startsWith("/api/trial/")) {
      const slug = findSlug(path.slice("/api/trial/".length));
      if (!slug) return jsonResponse({ ok: false, error: "not_found", slug: normalizeSlug(path.slice("/api/trial/".length)) }, 404);
      return jsonResponse(trialPayload(slug));
    }
    if (path.startsWith("/api/")) return jsonResponse({ ok: false, error: "not_found" }, 404);

    // ---------- 크롤러 ----------
    if (path === "/robots.txt") {
      return new Response(`User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`, {
        headers: securityHeaders({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" }),
      });
    }
    if (path === "/sitemap.xml") {
      return new Response(sitemap(base), {
        headers: securityHeaders({ "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" }),
      });
    }

    // ---------- 페이지 ----------
    if (path === "/" || path === "/index.html") {
      return htmlResponse(renderLobby(data, base));
    }
    if (path === "/trial" || path === "/trial/") {
      return Response.redirect(`${base}/#cases`, 302);
    }
    if (path.startsWith("/trial/")) {
      const raw = path.slice("/trial/".length);
      const slug = findSlug(raw);
      if (!slug) return htmlResponse(renderNotFound(data, base, normalizeSlug(raw)), 404);
      return htmlResponse(renderTrial(data, slug, base, env));
    }

    // static asset이 없으면 여기로 떨어집니다.
    if (path.includes(".")) return new Response("Not found", { status: 404, headers: securityHeaders({ "Content-Type": "text/plain; charset=utf-8" }) });
    return htmlResponse(renderNotFound(data, base, ""), 404);
  },
};
