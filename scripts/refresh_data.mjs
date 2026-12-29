#!/usr/bin/env node
// AI 거품 법정 — 주간 데이터 확인·갱신 스크립트 (v1.2.0)
//
// GenRank.com API v2 `GET https://www.genrank.com/api/v2/runs?language=ko&weeks=3` 로
// 최신 "완료(completed)" 측정 주차를 확인하고, 번들 스냅샷(src/data.json · 2026-53 주)보다
// 새 주차가 있으면 새 스냅샷으로 src/data.json을 재빌드합니다.
//
// 사용법:
//   GENRANK_API_KEY=... node scripts/refresh_data.mjs            # 확인만 (기본, 파일 변경 없음)
//   GENRANK_API_KEY=... node scripts/refresh_data.mjs --apply    # 새 주차면 스냅샷 교체 → data.json 재빌드 → 테스트
//   GENRANK_API_KEY=... node scripts/refresh_data.mjs --apply --deploy   # + wrangler deploy (CLOUDFLARE_API_TOKEN 필요)
//
// 새 주차 스냅샷 소스(같은 GenRank API v2 수집 파이프라인):
//   fact-shopping 저장소 main 의 src/snapshot.json · src/prevweek.json (GenRank API v2로 수집된 같은 주 스냅샷)
//   → scripts/source-snapshot.json · scripts/source-prevweek.json 으로 교체
//   → node scripts/build_data.mjs → src/data.json
//   → node scripts/test_rules.mjs && node scripts/test_genrank.mjs
//
// 이 스크립트와 같은 점검을 Worker Cron Trigger(wrangler.toml [triggers] → src/worker.js scheduled)와
// .github/workflows/weekly-refresh.yml 이 매일/매주 예약 실행합니다.
// 키 값은 절대 출력하지 않습니다(응답 헤더의 쿼터만 표시).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const SRC_SNAPSHOT = path.join(HERE, "source-snapshot.json");
const SRC_PREV = path.join(HERE, "source-prevweek.json");
const OUT_DATA = path.join(ROOT, "src", "data.json");

const API_BASE = process.env.GENRANK_API_BASE || "https://www.genrank.com/api/v2";
const KEY = process.env.GENRANK_API_KEY || "";
const APPLY = process.argv.includes("--apply");
const DEPLOY = process.argv.includes("--deploy");
const UPSTREAM_RAW = process.env.FACT_SHOPPING_RAW_BASE
  || "https://raw.githubusercontent.com/helpaboutflux-cpu/fact-shopping/main/src";

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

async function apiGet(pathname) {
  const url = `${API_BASE}${pathname}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Number(process.env.GENRANK_API_TIMEOUT_MS || 8000));
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${KEY}`, Accept: "application/json" },
      signal: ctrl.signal,
    });
    const quota = {
      perMinute: res.headers.get("x-ratelimit-limit"),
      minuteRemaining: res.headers.get("x-ratelimit-remaining"),
      dayLimit: res.headers.get("x-quota-limit"),
      dayRemaining: res.headers.get("x-quota-remaining"),
      monthLimit: res.headers.get("x-quota-month-limit"),
      monthRemaining: res.headers.get("x-quota-month-remaining"),
    };
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (_) {}
    return { ok: res.ok, status: res.status, url, quota, data };
  } finally {
    clearTimeout(timer);
  }
}

function latestCompletedRun(runsData) {
  const runs = (runsData && runsData.runs) || [];
  return runs
    .filter((r) => r.status === "completed" && r.scope !== "regional")
    .sort((a, b) => String(b.week_start).localeCompare(String(a.week_start))
      || (Number(b.questions_completed) || 0) - (Number(a.questions_completed) || 0)
      || String(b.completed_at || "").localeCompare(String(a.completed_at || "")))[0] || null;
}

async function fetchUpstreamSnapshot(latestWeekStart) {
  const out = {};
  for (const [name, file] of [["snapshot", "snapshot.json"], ["prevweek", "prevweek.json"]]) {
    const url = `${UPSTREAM_RAW}/${file}`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
    const json = await res.json();
    out[name] = json;
  }
  const snapWeek = out.snapshot?.meta?.week_start || null;
  const prevWeek = out.prevweek?.week_start || null;
  if (snapWeek !== latestWeekStart) {
    throw new Error(`fact-shopping 스냅샷 주차(${snapWeek})가 GenRank 최신 완료 주차(${latestWeekStart})와 아직 같지 않습니다.`);
  }
  return { snap: out.snapshot, prev: out.prevweek, prevWeek };
}

function runNode(script) {
  execFileSync(process.execPath, [path.join(HERE, script)], { cwd: ROOT, stdio: "inherit" });
}

async function main() {
  const local = readJson(OUT_DATA);
  const snapMeta = readJson(SRC_SNAPSHOT).meta || {};
  const localWeek = local.meta?.weekStart || snapMeta.week_start || null;
  console.log(`AI 거품 법정 refresh_data — 번들 스냅샷: ${local.meta?.weekLabel || "?"} (week_start ${localWeek})`);

  if (!KEY) {
    console.log("GENRANK_API_KEY 환경변수가 없어 /runs 확인을 건너뜁니다. (Worker Cron 점검은 Worker secret으로 동작)");
    process.exit(0);
  }

  const r = await apiGet("/runs?language=ko&weeks=3");
  console.log(`GET ${r.url} → HTTP ${r.status}`);
  if (r.quota.dayLimit) console.log(`  쿼터: 분 ${r.quota.minuteRemaining}/${r.quota.perMinute} · 일 ${r.quota.dayRemaining}/${r.quota.dayLimit} · 월 ${r.quota.monthRemaining}/${r.quota.monthLimit}`);
  if (!r.ok) {
    console.error(`GenRank API 오류 (HTTP ${r.status}) — ${r.data?.error || r.data?.code || "unknown"}`);
    process.exit(2);
  }
  const done = latestCompletedRun(r.data);
  if (!done) {
    console.error("완료된 national 주차를 찾지 못했습니다.");
    process.exit(2);
  }
  console.log(`최신 완료 주차: ${done.week_start} (completed ${done.completed_at}, ${done.questions_completed}/${done.questions_total}문항)`);

  if (!(String(done.week_start) > String(localWeek))) {
    console.log(`✓ 이미 최신 주차입니다 (${localWeek}). 갱신 불필요.`);
    process.exit(0);
  }

  console.log(`! 새 완료 주차 감지: ${localWeek} → ${done.week_start}`);
  if (!APPLY) {
    console.log("  확인 모드입니다 — 실제로 갱신하려면 --apply 를 붙이세요.");
    process.exit(0);
  }

  console.log(`새 스냅샷 수집: ${UPSTREAM_RAW}/{snapshot.json,prevweek.json} (같은 GenRank API v2 파이프라인 fact-shopping)`);
  const fresh = await fetchUpstreamSnapshot(done.week_start);
  // 원본 보존을 위해 기존 파일은 .bak 으로 남기지 않고 git 이력으로 관리합니다.
  fs.writeFileSync(SRC_SNAPSHOT, JSON.stringify(fresh.snap));
  fs.writeFileSync(SRC_PREV, JSON.stringify(fresh.prev));
  console.log(`scripts/source-snapshot.json ← ${done.week_start} · scripts/source-prevweek.json ← ${fresh.prevWeek || "?"}`);

  console.log("\n[1/3] src/data.json 재빌드");
  runNode("build_data.mjs");
  console.log("\n[2/3] 단위·SSR 검증");
  runNode("test_rules.mjs");
  runNode("test_genrank.mjs");

  console.log("\n[3/3] 완료 — 새 스냅샷으로 src/data.json을 갱신했습니다.");
  if (DEPLOY) {
    if (!process.env.CLOUDFLARE_API_TOKEN) {
      console.log("CLOUDFLARE_API_TOKEN 이 없어 배포는 건너뜁니다 — `wrangler deploy` 를 직접 실행하세요.");
    } else {
      console.log("Cloudflare Worker 배포: wrangler deploy");
      execFileSync("npx", ["--yes", "wrangler", "deploy"], { cwd: ROOT, stdio: "inherit", env: process.env });
    }
  }
}

main().catch((err) => {
  console.error("refresh_data 실패:", err && err.message ? err.message : err);
  process.exit(2);
});
