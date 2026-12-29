#!/usr/bin/env node
// AI 거품 법정 — 스타일 원본 동기화
//   원본(source of truth): src/styles.css  (디자인 토큰 + 컴포넌트 규칙)
//   서빙 사본:             public/styles.css (Cloudflare [assets] 정적 자산)
// `node scripts/sync_styles.mjs` → src/styles.css 를 public/styles.css 로 그대로 복사합니다.
// `node scripts/sync_styles.mjs --check` → 두 파일이 다르면 exit 1 (단위 테스트에서 사용).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const SRC = path.join(ROOT, "src", "styles.css");
const OUT = path.join(ROOT, "public", "styles.css");

const src = fs.readFileSync(SRC, "utf8");
const check = process.argv.includes("--check");
let cur = "";
try { cur = fs.readFileSync(OUT, "utf8"); } catch (_) {}

if (check) {
  if (src !== cur) {
    console.error("public/styles.css is out of sync with src/styles.css — run `node scripts/sync_styles.mjs`");
    process.exit(1);
  }
  console.log(`styles in sync: ${src.length} chars`);
  process.exit(0);
}

fs.writeFileSync(OUT, src);
console.log(`public/styles.css synced from src/styles.css: ${src.length} chars`);
