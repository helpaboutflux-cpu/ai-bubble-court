#!/usr/bin/env python3
"""AI 거품 법정 — 라이브 QA + 스크린샷 3장.

  shots/lobby-desktop.png        1440×900  로비 첫 화면
  shots/trial-verdict-desktop.png 1440×900 재판정 — 보류 판결 후 판결 공개
  shots/trial-mobile.png         390×844  모바일 재판정 — 판결 공개

검증: 콘솔 오류 0 · 페이지 오류 0 · 가로 오버플로 0(로비/재판/판결 공개 후, 데스크톱·모바일)
      · 검색 → 재판 이동 · 판결 저장(localStorage) · 새로고침 후 판결 유지 · PNG 다운로드 · 링크 복사
      · 8개 오늘의 사건 + 샘플 한국어 슬러그 200 응답 · 깨진 이미지 0
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from playwright.sync_api import sync_playwright

BASE = os.environ.get("E2E_BASE", "https://ai-bubble-court.helpaboutflux.workers.dev").rstrip("/")
ROOT = "/workspace/work/bubble-court"
OUT = os.path.join(ROOT, "shots")
os.makedirs(OUT, exist_ok=True)
QA_JSON = os.path.join(OUT, "qa-report.json")
CHROME = "/workspace/.cache/chrome/chrome-linux64/chrome"
ENV = dict(os.environ)
ENV["LD_LIBRARY_PATH"] = "/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu:/workspace/.cache/chromedeps/usr/lib/x86_64-linux-gnu:/workspace/work/.libs/usr/lib/x86_64-linux-gnu"
ENV["FONTCONFIG_FILE"] = "/workspace/.fonts/fonts.conf"
os.environ.update(ENV)

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append({"name": name, "ok": ok, "detail": str(detail)[:500]})
    print(("PASS " if ok else "FAIL ") + name + ((" — " + str(detail)[:300]) if detail else ""), flush=True)
    return ok


def new_page(browser, w, h, mobile=False, grant_clipboard=False):
    ctx = browser.new_context(
        viewport={"width": w, "height": h},
        locale="ko-KR",
        is_mobile=mobile,
        has_touch=mobile,
        device_scale_factor=1,
        user_agent="Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" if mobile else "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    )
    if grant_clipboard:
        try:
            ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE)
        except Exception:
            pass
    page = ctx.new_page()
    st = {"console": [], "pageerror": [], "failed": [], "http_err": []}
    page.on("console", lambda m: st["console"].append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: st["pageerror"].append(str(e)))
    page.on("requestfailed", lambda r: st["failed"].append(r.url + " :: " + str(r.failure)))
    page.on("response", lambda r: st["http_err"].append(f"{r.status} {r.url}") if r.status >= 400 and "favicon" not in r.url else None)
    return ctx, page, st


def overflow(page):
    return page.evaluate("() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)")


def broken_images(page):
    return page.evaluate("""() => Array.from(document.images)
        .filter(i => i.complete && i.naturalWidth === 0)
        .map(i => i.currentSrc || i.src)""")


def settle(page, ms=900):
    try:
        page.wait_for_function("document.fonts && document.fonts.status === 'loaded'", timeout=6000)
    except Exception:
        pass
    page.wait_for_timeout(ms)


def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, headless=True, args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])

        # ---------- A. 로비 데스크톱 1440×900 ----------
        ctx, page, st = new_page(browser, 1440, 900)
        page.goto(BASE + "/", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector("#cases .case-card", timeout=15000)
        settle(page, 1200)
        cards = page.locator("#cases .case-card").count()
        check("lobby: today case cards = 8", cards == 8, cards)
        check("lobby: hero title", "내가" in page.locator("h1.hero-title").inner_text() and "판사야" in page.locator("h1.hero-title").inner_text())
        check("lobby: source tag", "GenRank.com" in page.locator(".src-tag").inner_text() and "2026-53 주" in page.locator(".src-tag").inner_text())
        check("lobby desktop: overflow 0", overflow(page) == 0, f"{overflow(page)}px")
        check("lobby desktop: console errors 0", len(st["console"]) == 0, st["console"][:3])
        check("lobby desktop: page errors 0", len(st["pageerror"]) == 0, st["pageerror"][:3])
        bimg = broken_images(page)
        check("lobby desktop: broken images 0", len(bimg) == 0, bimg[:2])
        page.screenshot(path=os.path.join(OUT, "lobby-desktop.png"))
        page.screenshot(path=os.path.join(OUT, "lobby-desktop-full.png"), full_page=True)

        # 검색 → 재판
        page.fill("#case-search", "에어팟")
        page.wait_for_selector("#search-drop:not([hidden]) .sd-item", timeout=5000)
        first = page.locator("#search-drop .sd-item").first.inner_text()
        check("search: finds 에어팟", "에어팟" in first, first.replace("\n", " / ")[:80])
        page.screenshot(path=os.path.join(OUT, "lobby-search.png"))
        page.press("#case-search", "Enter")
        page.wait_for_url("**/trial/airpods-pro-3", timeout=10000)
        check("search: Enter navigates to trial", "/trial/airpods-pro-3" in page.url, page.url)
        page.wait_for_selector(".accused-name", timeout=10000)
        check("trial: airpods name shown", "애플 에어팟 프로 3" in page.locator(".accused-name").inner_text(), page.locator(".accused-name").inner_text())
        ctx.close()

        # ---------- B. 재판정 데스크톱 1440×900 ----------
        ctx, page, st = new_page(browser, 1440, 900, grant_clipboard=True)
        page.goto(BASE + "/trial/airpods-pro-3", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector(".accused-name", timeout=10000)
        settle(page, 1200)
        check("trial desktop: overflow 0 (before)", overflow(page) == 0, f"{overflow(page)}px")
        check("trial desktop: console errors 0 (before)", len(st["console"]) == 0, st["console"][:3])
        check("trial desktop: page errors 0 (before)", len(st["pageerror"]) == 0, st["pageerror"][:3])
        check("trial: prosecution evidence >= 3", page.locator("#panel-p .ev-card").count() >= 3, page.locator("#panel-p .ev-card").count())
        check("trial: defense evidence >= 3", page.locator("#panel-d .ev-card").count() >= 3, page.locator("#panel-d .ev-card").count())
        ev_links = page.evaluate("""() => Array.from(document.querySelectorAll('.ev-link')).map(a => a.href)""")
        check("trial: evidence links to genrank.com present", any("genrank.com/ko-kr" in u for u in ev_links), f"{len(ev_links)} links")
        check("trial: evidence links to real citations present", any(("genrank.com" not in u and u.startswith("http")) for u in ev_links), f"{len(ev_links)} links")
        page.screenshot(path=os.path.join(OUT, "trial-desktop-top.png"))

        # 판결 버튼 클릭 (보류)
        page.click('.vbtn[data-verdict="hold"]')
        page.wait_for_selector("#reveal:not(.is-hidden)", timeout=5000)
        page.wait_for_timeout(1300)
        check("verdict: reveal visible", page.locator("#reveal").is_visible())
        check("verdict: my stamp = hold", page.locator("#my-stamp").get_attribute("data-verdict") == "hold", page.locator("#my-stamp").get_attribute("data-verdict"))
        check("verdict: data verdict label", "보류" in page.locator("#data-verdict-label").inner_text(), page.locator("#data-verdict-label").inner_text())
        check("verdict: match class for hold (data=hold)", "is-match" in (page.locator("#match-line").get_attribute("class") or ""), page.locator("#match-line").inner_text())
        check("verdict: score number 22", page.locator("#score-num").inner_text().strip() == "22", page.locator("#score-num").inner_text())
        vtext = page.locator("#vote-bars").inner_text()
        check("verdict: localStorage vote recorded (1표)", "1표" in vtext, vtext.replace("\n", " ")[:120])
        stored = page.evaluate("""() => localStorage.getItem('bubblecourt.v1.votes')""")
        check("verdict: localStorage key written", bool(stored) and "airpods-pro-3" in (stored or ""), (stored or "")[:160])
        canvas_len = page.evaluate("""() => { const c = document.getElementById('verdict-card'); return c ? c.toDataURL('image/png').length : 0; }""")
        check("verdict: share canvas drawn", canvas_len > 8000, str(canvas_len))
        check("trial desktop: overflow 0 (reveal)", overflow(page) == 0, f"{overflow(page)}px")
        check("trial desktop: console errors 0 (reveal)", len(st["console"]) == 0, st["console"][:3])
        check("trial desktop: page errors 0 (reveal)", len(st["pageerror"]) == 0, st["pageerror"][:3])

        # 판결 공개 화면으로 스크롤 후 스크린샷
        page.evaluate("""() => { document.documentElement.style.scrollBehavior = 'auto'; const r = document.getElementById('reveal'); const y = r.getBoundingClientRect().top + window.scrollY - 86; window.scrollTo(0, y); }""")
        page.wait_for_timeout(700)
        page.screenshot(path=os.path.join(OUT, "trial-verdict-desktop.png"))
        page.screenshot(path=os.path.join(OUT, "trial-verdict-desktop-full.png"), full_page=True)

        # PNG 다운로드
        try:
            with page.expect_download(timeout=8000) as dl:
                page.click("#btn-png")
            dl.value.save_as(os.path.join(OUT, "verdict-card-airpods.png"))
            sz = os.path.getsize(os.path.join(OUT, "verdict-card-airpods.png"))
            check("share: PNG download works", sz > 20000, f"{sz} bytes")
        except Exception as e:
            check("share: PNG download works", False, str(e)[:200])

        # 링크 복사
        page.click("#btn-copy")
        page.wait_for_timeout(500)
        status = page.locator("#share-status").inner_text()
        check("share: copy link status", ("복사" in status), status)

        # 판결 바꾸기 → 투표 수 유지(1표) & 불일치 표시
        page.click('.vbtn[data-verdict="guilty"]')
        page.wait_for_timeout(700)
        vtext2 = page.locator("#vote-bars").inner_text()
        check("verdict switch: still 1표 total", vtext2.count("1표") == 1 and "0표" in vtext2.replace("\n", " "), vtext2.replace("\n", " ")[:160])
        check("verdict switch: mismatch shown", "is-miss" in (page.locator("#match-line").get_attribute("class") or ""), page.locator("#match-line").inner_text())
        page.click('.vbtn[data-verdict="hold"]')
        page.wait_for_timeout(500)

        # 새로고침 후에도 판결 유지
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector(".accused-name", timeout=10000)
        page.wait_for_timeout(1200)
        check("reload: previous verdict auto-revealed", page.locator("#reveal").is_visible() and page.locator("#my-stamp").get_attribute("data-verdict") == "hold")
        ctx.close()

        # ---------- C. 필립스 아벤트(유죄) 데스크톱 보너스 확인 ----------
        ctx, page, st = new_page(browser, 1440, 900)
        phil = BASE + "/trial/" + urllib.parse.quote("필립스-아벤트-스팀-건조-일체형-소독기")
        page.goto(phil, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector(".accused-name", timeout=10000)
        settle(page, 900)
        page.click('.vbtn[data-verdict="guilty"]')
        page.wait_for_selector("#reveal:not(.is-hidden)", timeout=5000)
        page.wait_for_timeout(1300)
        check("philips: data verdict guilty & match", "유죄" in page.locator("#data-verdict-label").inner_text() and "is-match" in (page.locator("#match-line").get_attribute("class") or ""), page.locator("#data-verdict-label").inner_text())
        check("philips: score 49", page.locator("#score-num").inner_text().strip() == "49", page.locator("#score-num").inner_text())
        page.evaluate("""() => { document.documentElement.style.scrollBehavior = 'auto'; const r = document.getElementById('reveal'); window.scrollTo(0, r.getBoundingClientRect().top + window.scrollY - 86); }""")
        page.wait_for_timeout(600)
        page.screenshot(path=os.path.join(OUT, "trial-verdict-guilty-desktop.png"))
        check("philips: overflow 0", overflow(page) == 0, f"{overflow(page)}px")
        ctx.close()

        # ---------- D. 모바일 390×844 ----------
        ctx, page, st = new_page(browser, 390, 844, mobile=True)
        page.goto(BASE + "/", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector("#cases .case-card", timeout=15000)
        settle(page, 1200)
        check("lobby mobile: overflow 0", overflow(page) == 0, f"{overflow(page)}px")
        check("lobby mobile: console errors 0", len(st["console"]) == 0, st["console"][:3])
        page.screenshot(path=os.path.join(OUT, "lobby-mobile.png"))
        page.screenshot(path=os.path.join(OUT, "lobby-mobile-full.png"), full_page=True)

        page.goto(BASE + "/trial/airpods-pro-3", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector(".accused-name", timeout=10000)
        settle(page, 1200)
        check("trial mobile: overflow 0 (before)", overflow(page) == 0, f"{overflow(page)}px")
        check("trial mobile: console errors 0 (before)", len(st["console"]) == 0, st["console"][:3])
        check("trial mobile: tab p active by default", page.locator("#panel-p").is_visible() and not page.locator("#panel-d").is_visible())
        page.click('.arena-tab[data-side="d"]')
        page.wait_for_timeout(300)
        check("trial mobile: tab d switches panels", page.locator("#panel-d").is_visible() and not page.locator("#panel-p").is_visible())
        page.screenshot(path=os.path.join(OUT, "trial-mobile-defense.png"))
        page.click('.arena-tab[data-side="p"]')
        page.wait_for_timeout(200)

        page.click('.vbtn[data-verdict="hold"]')
        page.wait_for_selector("#reveal:not(.is-hidden)", timeout=5000)
        page.wait_for_timeout(1400)
        check("trial mobile: reveal visible", page.locator("#reveal").is_visible())
        check("trial mobile: overflow 0 (reveal)", overflow(page) == 0, f"{overflow(page)}px")
        check("trial mobile: console errors 0 (reveal)", len(st["console"]) == 0, st["console"][:3])
        check("trial mobile: page errors 0", len(st["pageerror"]) == 0, st["pageerror"][:3])
        page.evaluate("""() => { document.documentElement.style.scrollBehavior = 'auto'; const r = document.getElementById('reveal'); window.scrollTo(0, r.getBoundingClientRect().top + window.scrollY - 70); }""")
        page.wait_for_timeout(700)
        page.screenshot(path=os.path.join(OUT, "trial-mobile.png"))
        page.screenshot(path=os.path.join(OUT, "trial-mobile-full.png"), full_page=True)
        ctx.close()

        # ---------- E. 404 + API + 페이지 표본 ----------
        ctx, page, st = new_page(browser, 1440, 900)
        resp = page.goto(BASE + "/trial/no-such-product", wait_until="domcontentloaded", timeout=20000)
        settle(page, 400)
        check("404: status 404 & styled page", resp.status == 404 and "기록에 없습니다" in page.locator("main").inner_text(), resp.status)
        check("404: overflow 0", overflow(page) == 0, f"{overflow(page)}px")
        ctx.close()

        # 8개 사건 + 한국어 슬러그 표본 HTTP 확인
        def http_get(url):
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"})
            return urllib.request.urlopen(req, timeout=15)
        health = json.loads(http_get(BASE + "/api/health").read().decode("utf-8"))
        slugs = [c["slug"] for c in health["todayCases"]] + ["다이슨-에어랩-코안다2x", "빈츠", "메로나", "vetriscience-2", "logitech-mx-keys-s-2", "루메나-무드등-space-s", "laneige-neo-cushion"]
        okc = 0
        bad = []
        for s in slugs:
            u = BASE + "/trial/" + urllib.parse.quote(s)
            try:
                r = http_get(u)
                body = r.read().decode("utf-8")
                if r.status == 200 and "출처: GenRank.com" in body and "genrank.com/ko-kr" in body and 'class="ev-card' in body:
                    okc += 1
                else:
                    bad.append((s, r.status, len(body)))
            except Exception as e:
                bad.append((s, str(e)))
        check("sample trials HTTP 200 with evidence", okc == len(slugs), f"{okc}/{len(slugs)} bad={bad[:3]}")

        browser.close()

    passed = sum(1 for r in results if r["ok"])
    failed = [r for r in results if not r["ok"]]
    report = {"base": BASE, "passed": passed, "failed": len(failed), "total": len(results), "results": results}
    with open(QA_JSON, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(f"\nQA: {passed}/{len(results)} passed, {len(failed)} failed -> {QA_JSON}")
    return 0 if not failed else 1


if __name__ == "__main__":
    sys.exit(run())
