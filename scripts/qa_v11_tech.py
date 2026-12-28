#!/usr/bin/env python3
"""AI 거품 법정 v1.1.0 — 기술 감점 차단 항목 라이브 QA.

검증:
  1) / 와 /trial/{slug}: 고유 <title>·meta description·canonical·og:title/description/url/image·JSON-LD
  2) /trial/airpods-pro-3: 근거 원문(항목·질문·카테고리) 직접 링크 + 출처: GenRank.com · 2026-53 주
  3) 로비 검색: 즉시 결과 0건이면 /api/search 호출 → 2.5초 넘게 느리면
     "응답이 지연되고 있어요 — 잠시만 기다려 주세요" 안내 + [다시 시도] · [취소]
  4) /api/search 응답이 오면 결과가 드롭다운에 표시되고 Enter로 입정
"""
import json
import os
import sys
import time
import urllib.request
from playwright.sync_api import sync_playwright

BASE = os.environ.get("E2E_BASE", "https://ai-bubble-court.helpaboutflux.workers.dev").rstrip("/")
ROOT = "/workspace/work/bubble-court"
OUT = os.path.join(ROOT, "shots")
os.makedirs(OUT, exist_ok=True)
JSON_OUT = os.path.join(OUT, "qa-v11-tech.json")
CHROME = "/workspace/.cache/chrome/chrome-linux64/chrome"
ENV = dict(os.environ)
ENV["LD_LIBRARY_PATH"] = "/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu:/workspace/.cache/chromedeps/usr/lib/x86_64-linux-gnu:/workspace/work/.libs/usr/lib/x86_64-linux-gnu"
ENV["FONTCONFIG_FILE"] = "/workspace/.fonts/fonts.conf"
os.environ.update(ENV)

SLOW_MSG = "응답이 지연되고 있어요 — 잠시만 기다려 주세요"
results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append({"name": name, "ok": ok, "detail": str(detail)[:400]})
    print(("PASS " if ok else "FAIL ") + name + ((" — " + str(detail)[:200]) if detail else ""), flush=True)
    return ok


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0 Safari/537.36"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.status, r.read()


def get_text(url):
    st, body = get(url)
    return st, body.decode("utf-8")


def meta(html, attr, key):
    import re
    m = re.search(r'<meta %s="%s" content="([^"]*)"' % (attr, re.escape(key)), html)
    return m.group(1) if m else ""


def run():
    # ---------- 1) SSR 메타 (HTTP) ----------
    st, lobby = get_text(BASE + "/")
    st2, trial = get_text(BASE + "/trial/airpods-pro-3")
    check("http lobby 200", st == 200)
    check("http trial 200", st2 == 200)
    lt = lobby.split("<title>")[1].split("</title>")[0] if "<title>" in lobby else ""
    tt = trial.split("<title>")[1].split("</title>")[0] if "<title>" in trial else ""
    check("lobby/trial unique <title>", lt and tt and lt != tt and "2026-53 주" in lt and "에어팟 프로 3" in tt, f"{lt[:40]} / {tt[:40]}")
    check("lobby meta description", len(meta(lobby, "name", "description")) >= 30)
    check("trial meta description", "에어팟 프로 3" in meta(trial, "name", "description"))
    check("lobby canonical", f'<link rel="canonical" href="{BASE}/">' in lobby)
    check("trial canonical", f'<link rel="canonical" href="{BASE}/trial/airpods-pro-3">' in trial)
    check("lobby og:title/desc/url/image", all(meta(lobby, "property", k) for k in ["og:title", "og:description", "og:url", "og:image"]))
    check("trial og:title/desc/url/image", all(meta(trial, "property", k) for k in ["og:title", "og:description", "og:url", "og:image"]) and meta(trial, "property", "og:url") == f"{BASE}/trial/airpods-pro-3")
    check("lobby JSON-LD", '"@type":"WebSite"' in lobby and '"@type":"ItemList"' in lobby)
    check("trial JSON-LD", '"@type":"WebPage"' in trial and '"@type":"BreadcrumbList"' in trial)
    check("trial 근거 원문 링크 3종 (항목·질문·카테고리)", all(x in trial for x in ["항목 원문", "질문 원문", "카테고리 원문", "https://www.genrank.com/ko-kr/e/", "https://www.genrank.com/ko-kr/q/", "https://www.genrank.com/ko-kr/c/"]))
    check("trial 출처 표기", "출처: GenRank.com" in trial and "2026-53 주" in trial)
    ost, obytes = get(BASE + "/og.png")
    check("og.png 200 (PNG 1200x630)", ost == 200 and obytes[:8] == b"\x89PNG\r\n\x1a\n" and len(obytes) > 20000, f"{len(obytes)} bytes")

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, headless=True, args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="ko-KR")
        page = ctx.new_page()
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))

        # /api/search 응답을 페이지 안에서 지연·대체해 '느린 응답 2.5초 안내'를 결정론적으로 재현
        ctx.add_init_script("""
          (() => {
            const orig = window.fetch.bind(window);
            window.__searchDelay = 0;
            window.__searchFake = null;
            window.fetch = (input, init) => {
              const url = typeof input === "string" ? input : (input && input.url) || "";
              if (!url.includes("/api/search")) return orig(input, init);
              const delay = Number(window.__searchDelay) || 0;
              const fake = window.__searchFake;
              return new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                  if (fake) {
                    resolve(new Response(JSON.stringify(fake), { status: 200, headers: { "Content-Type": "application/json" } }));
                  } else {
                    orig(input, init).then(resolve, reject);
                  }
                }, delay);
                if (init && init.signal) {
                  init.signal.addEventListener("abort", () => {
                    clearTimeout(timer);
                    reject(new DOMException("Aborted", "AbortError"));
                  });
                }
              });
            };
          })();
        """)

        # ---------- 2) 근거 원문 줄 시각 확인 ----------
        page.goto(BASE + "/trial/airpods-pro-3", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector(".accused-src", timeout=10000)
        page.wait_for_timeout(700)
        src_text = page.locator(".accused-src").inner_text()
        check("accused-src visible & links", all(x in src_text for x in ["항목 원문", "질문 원문", "카테고리 원문", "출처: GenRank.com", "2026-53 주"]), src_text.replace("\n", " ")[:160])
        links = page.eval_on_selector_all(".accused-src a", "els => els.map(a => a.href)")
        check("accused-src 3 genrank links", len(links) == 3 and all("genrank.com/ko-kr" in u for u in links), str(links))
        check("trial: no overflow after accused-src", page.evaluate("() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)") == 0)
        page.screenshot(path=os.path.join(OUT, "trial-desktop-top.png"))

        # ---------- 3) 느린 /api/search → 2.5초 후 지연 안내 + 다시 시도/취소 ----------
        page.goto(BASE + "/", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector("#cases .case-card", timeout=15000)
        page.wait_for_timeout(600)

        page.evaluate("window.__searchDelay = 4000; window.__searchFake = null;")
        t0 = time.time()
        page.fill("#case-search", "zzzqqq없는제품")
        page.wait_for_selector("#search-drop .sd-state.sd-loading", timeout=3000)
        early = page.locator("#search-drop").inner_text()
        check("slow search: loading state shown immediately, no premature slow msg", "찾는 중" in early and SLOW_MSG not in early, early.replace("\n", " ")[:120])
        page.wait_for_function("(msg) => { const d = document.getElementById('search-drop'); return d && d.innerText.includes(msg); }", arg=SLOW_MSG, timeout=4000)
        dt = time.time() - t0
        check("slow search: 지연 안내 appears after ~2.5s", 2.3 <= dt <= 3.6, f"{dt:.2f}s")
        slow_text = page.locator("#search-drop").inner_text()
        check("slow search: 지연 안내 + 다시 시도 + 취소", SLOW_MSG in slow_text and "다시 시도" in slow_text and "취소" in slow_text, slow_text.replace("\n", " ")[:140])
        slow_el = page.locator("#search-drop .sd-slow")
        check("slow search: role=status on slow msg", slow_el.get_attribute("role") == "status")
        page.screenshot(path=os.path.join(OUT, "search-slow-notice.png"))

        # 취소 → 드롭다운 닫힘
        page.click("#search-drop [data-search-cancel]")
        page.wait_for_timeout(200)
        check("slow search: 취소 closes drop", page.locator("#search-drop").is_hidden())

        # 다시 시도: 서버가 빠르게 응답하도록 바꾸면 → 결과 표시 → Enter 입정
        page.evaluate("""() => {
          window.__searchDelay = 0;
          window.__searchFake = { q: "zzzqqq없는제품2", results: [{ slug: "airpods-pro-3", name: "애플 에어팟 프로 3", category: "오디오 및 헤드폰", rank: 1, total: 302, mentioned: 4, group: "electronics" }] };
        }""")
        page.fill("#case-search", "zzzqqq없는제품2")
        page.wait_for_selector("#search-drop .sd-item", timeout=4000)
        item_text = page.locator("#search-drop .sd-item").first.inner_text()
        check("server search: /api/search 결과가 드롭다운에 표시", "애플 에어팟 프로 3" in item_text and "AI 4/6" in item_text, item_text.replace("\n", " ")[:100])
        page.press("#case-search", "Enter")
        page.wait_for_url("**/trial/airpods-pro-3", timeout=8000)
        check("server search: Enter로 입정", "/trial/airpods-pro-3" in page.url, page.url)

        # 로컬 검색은 즉시 (서버 호출 없음)
        api_hits = []
        page.on("request", lambda r: api_hits.append(r.url) if "/api/search" in r.url else None)
        page.goto(BASE + "/", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector("#cases .case-card", timeout=15000)
        page.evaluate("window.__searchFake = null; window.__searchDelay = 0;")
        page.fill("#case-search", "에어팟")
        page.wait_for_selector("#search-drop .sd-item", timeout=4000)
        check("local search still instant without /api/search call", len(api_hits) == 0 and "애플 에어팟 프로 3" in page.locator("#search-drop .sd-item").first.inner_text(), f"{len(api_hits)} api calls")

        check("console errors 0 (all flows)", len(errors) == 0, errors[:2])
        ctx.close()
        browser.close()

    passed = sum(1 for r in results if r["ok"])
    failed = [r for r in results if not r["ok"]]
    report = {"base": BASE, "passed": passed, "failed": len(failed), "total": len(results), "results": results}
    with open(JSON_OUT, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(f"\nV1.1 TECH QA: {passed}/{len(results)} passed, {len(failed)} failed -> {JSON_OUT}")
    return 0 if not failed else 1


if __name__ == "__main__":
    sys.exit(run())
