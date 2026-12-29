/* AI 거품 법정 — 클라이언트 스크립트 (외부 라이브러리 0) */
(function () {
  "use strict";

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const enc = (s) => encodeURIComponent(s);
  const escHtml = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const goTrial = (slug) => { window.location.href = "/trial/" + enc(slug); };
  const iconArrow = () => "↗";

  const normKo = (s) => String(s || "").normalize("NFKC").toLowerCase().replace(/[^0-9a-z\uac00-\ud7a3]+/g, "");

  /* ============================================================
     1. 로비 — 제품 검색 (981개 인덱스 즉시 필터)
     ============================================================ */
  function initSearch() {
    const dataEl = $("#search-data");
    if (!dataEl) return;
    let rows;
    try { rows = JSON.parse(dataEl.textContent || "[]"); } catch (_) { return; }
    const input = $("#case-search");
    const drop = $("#search-drop");
    const goBtn = $("#search-go");
    if (!input || !drop) return;

    const index = rows.map((r) => {
      const slug = r[0], name = r[1] || "", aliasText = r[2] || "", catName = r[3] || "", rank = r[4], total = r[5], mentioned = r[6], group = r[7] || "";
      const aliases = aliasText.split("|").filter(Boolean);
      const hay = [name, ...aliases, catName, group].join(" ").toLowerCase();
      return {
        slug, name, catName, rank, total, mentioned,
        hay, hayN: normKo(hay),
        nameL: name.toLowerCase(), nameN: normKo(name),
        aliasL: aliases.join(" ").toLowerCase(),
      };
    });

    let results = [];
    let active = -1;

    /* ── 즉시 결과가 없을 때 /api/search 서버 검색 · 2.5초 넘으면 느린 응답 안내 + 다시 시도/취소 ── */
    const SLOW_MS = 2500;
    const SLOW_MSG = "응답이 지연되고 있어요 — 잠시만 기다려 주세요";
    let srv = null; // { q, slow, error, items, ctrl, timer }

    function abortSrv() {
      if (!srv) return;
      if (srv.timer) clearTimeout(srv.timer);
      if (srv.ctrl) { try { srv.ctrl.abort(); } catch (_) {} }
      srv = null;
    }

    function showDrop(html) {
      drop.innerHTML = html;
      drop.hidden = false;
      input.setAttribute("aria-expanded", "true");
      input.removeAttribute("aria-activedescendant");
    }

    function renderSrv() {
      if (!srv) return false;
      active = -1;
      if (srv.error) {
        showDrop(`<li class="sd-state sd-error" role="presentation"><span>검색 서버에 연결하지 못했어요 — 잠시 후 다시 시도해 주세요.</span><button type="button" class="sd-retry" data-search-retry>다시 시도</button><button type="button" class="sd-cancel" data-search-cancel>취소</button></li>`);
        return true;
      }
      if (srv.items) {
        if (!srv.items.length) {
          showDrop(`<li class="sd-empty" role="presentation">‘${escHtml(input.value.trim())}’에 해당하는 제품을 찾지 못했습니다. 이름을 조금 줄이거나 다른 키워드로 검색해 보세요.</li>`);
          return true;
        }
        results = srv.items.map((r) => ({
          slug: r.slug, name: r.name, catName: r.category || "", rank: r.rank, total: r.total, mentioned: r.mentioned,
        }));
        active = 0;
        render();
        return true;
      }
      // 응답 대기 중 — 2.5초를 넘기면 지연 안내와 다시 시도/취소를 띄웁니다.
      showDrop(`<li class="sd-state sd-loading" role="presentation"><span class="sd-spin" aria-hidden="true"></span><span>법정 서버에서 ‘${escHtml(srv.q)}’를 찾는 중…</span>${srv.slow ? `<span class="sd-slow" role="status">${SLOW_MSG}</span><button type="button" class="sd-retry" data-search-retry>다시 시도</button><button type="button" class="sd-cancel" data-search-cancel>취소</button>` : ""}</li>`);
      return true;
    }

    function serverSearch(qRaw) {
      const q = String(qRaw || "").trim();
      abortSrv();
      if (!q) { close(); return; }
      const cur = { q, slow: false, error: false, items: null, ctrl: new AbortController(), timer: null };
      srv = cur;
      cur.timer = setTimeout(() => {
        if (srv !== cur) return;
        cur.slow = true;
        renderSrv();
      }, SLOW_MS);
      renderSrv();
      fetch("/api/search?q=" + enc(q), { signal: cur.ctrl.signal, headers: { Accept: "application/json" } })
        .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then((j) => {
          if (srv !== cur) return;
          if (cur.timer) clearTimeout(cur.timer);
          cur.timer = null;
          cur.items = (j && Array.isArray(j.results)) ? j.results : [];
          renderSrv();
        })
        .catch((err) => {
          if (srv !== cur) return;
          if (err && err.name === "AbortError") return;
          if (cur.timer) clearTimeout(cur.timer);
          cur.timer = null;
          cur.error = true;
          renderSrv();
        });
    }

    function close() {
      abortSrv();
      drop.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      active = -1;
    }

    function render() {
      if (!results.length) {
        drop.innerHTML = `<li class="sd-empty" role="presentation">‘${escHtml(input.value.trim())}’에 해당하는 제품을 찾지 못했습니다. 이름을 조금 줄이거나 다른 키워드로 검색해 보세요.</li>`;
        drop.hidden = false;
        input.setAttribute("aria-expanded", "true");
        return;
      }
      drop.innerHTML = results.map((r, i) => {
        const cons = r.mentioned == null ? "AI 기록 없음" : "AI " + r.mentioned + "/6";
        return `<li class="sd-item${i === active ? " is-active" : ""}" id="sd-opt-${i}" role="option" aria-selected="${i === active}" data-i="${i}">
          <span class="sd-body"><span class="sd-name">${escHtml(r.name)}</span><span class="sd-meta">${escHtml(r.catName)} · ${r.rank != null ? r.rank + "위" : "-"} / ${r.total != null ? r.total + "개" : "-"}</span></span>
          <span class="sd-cons">${escHtml(cons)}</span>
        </li>`;
      }).join("");
      drop.hidden = false;
      input.setAttribute("aria-expanded", "true");
      if (active >= 0) input.setAttribute("aria-activedescendant", "sd-opt-" + active);
      else input.removeAttribute("aria-activedescendant");
    }

    function search(qRaw) {
      const q = String(qRaw || "").trim().toLowerCase();
      if (!q) { results = []; close(); return; }
      abortSrv();
      const tokens = q.split(/\s+/).filter(Boolean);
      const nq = normKo(q);
      const hits = [];
      for (const r of index) {
        const ok = tokens.every((t) => r.hay.includes(t) || r.hayN.includes(normKo(t))) || (nq && r.hayN.includes(nq));
        if (!ok) continue;
        let score = 3;
        if (r.nameL.startsWith(q) || (nq && r.nameN.startsWith(nq))) score = 0;
        else if (r.nameL.includes(q) || (nq && r.nameN.includes(nq))) score = 1;
        else if (r.aliasL.includes(q)) score = 2;
        hits.push({ r, score });
      }
      hits.sort((a, b) => a.score - b.score || ((a.r.rank == null ? 9999 : a.r.rank) - (b.r.rank == null ? 9999 : b.r.rank)) || a.r.name.length - b.r.name.length || a.r.name.localeCompare(b.r.name, "ko"));
      results = hits.slice(0, 8).map((h) => h.r);
      if (results.length) {
        active = 0;
        render();
      } else {
        // 로컬 인덱스에 없으면 서버 검색(/api/search)으로 한 번 더 찾습니다.
        active = -1;
        serverSearch(input.value.trim());
      }
    }

    function pick(i) {
      const r = results[i];
      if (r) goTrial(r.slug);
    }

    input.addEventListener("input", () => search(input.value));
    input.addEventListener("focus", () => { if (input.value.trim()) search(input.value); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        if (drop.hidden) search(input.value);
        if (results.length) { e.preventDefault(); active = Math.min(results.length - 1, active + 1); render(); }
      } else if (e.key === "ArrowUp") {
        if (results.length) { e.preventDefault(); active = Math.max(0, active - 1); render(); }
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (!input.value.trim()) { input.focus(); return; }
        if (drop.hidden || !results.length) search(input.value);
        if (results.length) pick(active >= 0 ? active : 0);
      } else if (e.key === "Escape") {
        close();
      } else if (e.key === "Tab") {
        close();
      }
    });
    drop.addEventListener("mousedown", (e) => {
      const li = e.target.closest(".sd-item");
      if (!li) return;
      e.preventDefault();
      pick(Number(li.dataset.i));
    });
    drop.addEventListener("click", (e) => {
      if (e.target.closest("[data-search-retry]")) {
        e.preventDefault();
        serverSearch(input.value.trim());
        input.focus();
      } else if (e.target.closest("[data-search-cancel]")) {
        e.preventDefault();
        close();
      }
    });
    if (goBtn) {
      goBtn.addEventListener("click", () => {
        if (!input.value.trim()) { input.focus(); return; }
        if (drop.hidden || !results.length) search(input.value);
        if (results.length) pick(active >= 0 ? active : 0);
      });
    }
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-box")) close();
    });
  }

  /* ============================================================
     2. 공통 — 검색 포커스, 무작위 사건
     ============================================================ */
  function initCommon() {
    $$("[data-focus-search]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const strip = $("#search");
        const input = $("#case-search");
        if (strip) strip.scrollIntoView({ behavior: "smooth", block: "center" });
        if (input) setTimeout(() => { try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); } }, 260);
      });
    });

    let randomPool = null;
    $$("[data-random-trial]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const jump = (list) => {
          if (!list || !list.length) return;
          const pick = list[Math.floor(Math.random() * list.length)];
          goTrial(typeof pick === "string" ? pick : pick.slug);
        };
        if (randomPool) return jump(randomPool);
        fetch("/api/cases")
          .then((r) => r.json())
          .then((j) => { randomPool = (j.cases || []).map((c) => c.slug); jump(randomPool); })
          .catch(() => { window.location.href = "/"; });
      });
    });
  }

  /* ============================================================
     3. 재판정 — 탭 · 판결 · 판결 기록 · 공유 판결문 카드
     ============================================================ */
  const VERD = {
    innocent: { label: "구매 승인", sub: "무죄", stamp: "무죄", line: "사도 된다 — 근거가 충분하다", color: "#e7c87e" },
    hold: { label: "보류", sub: "관망", stamp: "보류", line: "조금 더 지켜보자 — 증거가 갈린다", color: "#f4eddf" },
    guilty: { label: "거품 기각", sub: "유죄", stamp: "유죄", line: "지금은 사지 마라 — 거품이 의심된다", color: "#f05a4a" },
  };
  const LS_KEY = "bubblecourt.v1.votes";
  const REC_KEY = "bubblecourt.v1.records";
  const PREFERS_REDUCED = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  /* ---- 판결 링크 복사 도우미 ---- */
  function fallbackCopy(text) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const done = document.execCommand("copy");
      ta.remove();
      return !!done;
    } catch (_) { return false; }
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
  }

  /* ---- 내 판결 기록 (localStorage, 이 브라우저 전용) ---- */
  function loadRecords() {
    try {
      const raw = JSON.parse(localStorage.getItem(REC_KEY) || "[]");
      return Array.isArray(raw) ? raw.filter((r) => r && r.slug) : [];
    } catch (_) { return []; }
  }
  function saveRecord(D, userV) {
    const info = VERD[userV] || VERD.hold;
    const list = loadRecords().filter((r) => r.slug !== D.slug);
    list.unshift({
      slug: D.slug,
      name: D.name,
      user: userV,
      userLabel: `${info.label} (${info.sub})`,
      data: D.verdict.verdict,
      dataLabel: D.dataVerdictLabel || (VERD[D.verdict.verdict] ? `${VERD[D.verdict.verdict].label} (${VERD[D.verdict.verdict].sub})` : String(D.verdict.verdict)),
      score: D.verdict.score,
      weekLabel: D.weekLabel,
      ts: new Date().toISOString(),
    });
    try { localStorage.setItem(REC_KEY, JSON.stringify(list.slice(0, 100))); } catch (_) {}
    return list;
  }

  function sealSVG(text) {
    return `<svg class="seal-svg" viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r="55" fill="none" stroke="currentColor" stroke-width="4"/>
      <circle cx="60" cy="60" r="47" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 4"/>
      <text x="60" y="54" text-anchor="middle" class="seal-big">${escHtml(text.slice(0, 2))}</text>
      <text x="60" y="78" text-anchor="middle" class="seal-small">AI 거품 법정</text>
      <text x="60" y="94" text-anchor="middle" class="seal-small">2026-53</text>
    </svg>`;
  }

  function loadVotes() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; } catch (_) { return {}; }
  }
  function saveVotes(map) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(map)); } catch (_) {}
  }
  function castVote(slug, verdict) {
    const map = loadVotes();
    const entry = map[slug] || { innocent: 0, hold: 0, guilty: 0, last: null };
    if (entry.last !== verdict) {
      if (entry.last && entry[entry.last] > 0) entry[entry.last] -= 1;
      entry[verdict] = (entry[verdict] || 0) + 1;
      entry.last = verdict;
      map[slug] = entry;
      saveVotes(map);
    }
    return { entry, map };
  }
  function tally(map, slug) {
    const total = { innocent: 0, hold: 0, guilty: 0 };
    let cases = 0;
    for (const k in map) {
      const e = map[k];
      if (!e) continue;
      total.innocent += e.innocent || 0;
      total.hold += e.hold || 0;
      total.guilty += e.guilty || 0;
      if (e.last) cases++;
    }
    return { total, cases, entry: map[slug] || null };
  }
  function renderVotes(entry, tallyRes) {
    const bars = $("#vote-bars");
    const totalEl = $("#vote-total");
    if (!bars) return;
    const e = entry || { innocent: 0, hold: 0, guilty: 0 };
    const sum = (e.innocent || 0) + (e.hold || 0) + (e.guilty || 0);
    const labels = { innocent: "구매 승인 (무죄)", hold: "보류 (관망)", guilty: "거품 기각 (유죄)" };
    bars.innerHTML = ["innocent", "hold", "guilty"].map((k) => {
      const n = e[k] || 0;
      const pct = sum ? Math.round((n / sum) * 100) : 0;
      return `<div class="vrow v-${k}"><span>${labels[k]}</span><span class="vtrack"><span class="vfill" style="width:${pct}%"></span></span><span class="vnum">${n}표 · ${pct}%</span></div>`;
    }).join("");
    if (!totalEl) return;
    const t = tallyRes || { total: { innocent: 0, hold: 0, guilty: 0 }, cases: 0 };
    if (sum === 0) {
      totalEl.innerHTML = "이 사건에 대한 이 브라우저 기록이 아직 없습니다 — <strong>당신이 첫 판사</strong>입니다.";
    } else {
      totalEl.innerHTML = `이 사건에 이 브라우저에서 기록된 판결은 <strong>${sum}표</strong>입니다. · 이 브라우저 전체 판결 기록: <strong>${t.cases}건</strong> — 구매 승인 ${t.total.innocent} · 보류 ${t.total.hold} · 거품 기각 ${t.total.guilty}`;
    }
  }

  function initTrial() {
    const dataEl = $("#trial-data");
    if (!dataEl) return;
    let D;
    try { D = JSON.parse(dataEl.textContent || "{}"); } catch (_) { return; }
    if (!D || !D.slug) return;

    /* ---- 모바일 증거 탭 ---- */
    const tabs = $$(".arena-tab");
    const panels = $$(".side[data-panel]");
    function setSide(side) {
      tabs.forEach((t) => {
        const on = t.dataset.side === side;
        t.classList.toggle("is-on", on);
        t.setAttribute("aria-selected", on ? "true" : "false");
      });
      panels.forEach((p) => p.classList.toggle("is-active", p.dataset.panel === side));
    }
    tabs.forEach((t) => t.addEventListener("click", () => setSide(t.dataset.side)));
    if (panels.length) setSide("p");

    /* ---- DOM refs ---- */
    const btns = $$(".vbtn[data-verdict]");
    const revealEl = $("#reveal");
    const myStamp = $("#my-stamp");
    const myLabel = $("#my-verdict-label");
    const myLine = $("#my-verdict-line");
    const matchLine = $("#match-line");
    const scoreNum = $("#score-num");
    const scoreMarker = $("#score-marker");
    const gavelStage = $("#gavel-stage");
    const statusEl = $("#share-status");
    const canvas = $("#verdict-card");
    const btnPng = $("#btn-png");
    const btnCopy = $("#btn-copy");
    const btnShare = $("#btn-share");
    const naCopy = $("#na-copy");
    const naRecords = $("#na-records");
    const recordsPanel = $("#records-panel");
    const recordsTable = $("#records-table");
    const liveBtn = $("#btn-live-check");
    const liveStatus = $("#live-check-status");

    const dv = VERD[D.verdict.verdict] || VERD.hold;
    let currentVerdict = null;
    let hasRevealed = false;
    let gavelTimer = null;

    function setStatus(msg) { if (statusEl) statusEl.textContent = msg || ""; }

    function animateScore(target) {
      if (!scoreNum) return;
      if (PREFERS_REDUCED) { scoreNum.textContent = String(target); return; }
      const start = performance.now(); const dur = 720;
      const from = 0;
      function step(now) {
        const p = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - p, 3);
        scoreNum.textContent = String(Math.round(from + (target - from) * eased));
        if (p < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    }

    function fireGavel() {
      if (!gavelStage || PREFERS_REDUCED) return;
      gavelStage.classList.remove("is-on");
      void gavelStage.offsetWidth;
      gavelStage.classList.add("is-on");
      clearTimeout(gavelTimer);
      gavelTimer = setTimeout(() => gavelStage.classList.remove("is-on"), 900);
    }

    function reveal(userV, opts) {
      const animate = !opts || opts.animate !== false;
      const info = VERD[userV] || VERD.hold;
      const isMatch = userV === D.verdict.verdict;

      btns.forEach((b) => {
        const on = b.dataset.verdict === userV;
        b.classList.toggle("is-chosen", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });

      if (myStamp) {
        myStamp.dataset.verdict = userV;
        myStamp.innerHTML = sealSVG(info.stamp);
      }
      if (myLabel) myLabel.textContent = `${info.label} (${info.sub})`;
      if (myLine) myLine.textContent = info.line;
      if (matchLine) {
        matchLine.classList.toggle("is-match", isMatch);
        matchLine.classList.toggle("is-miss", !isMatch);
        matchLine.textContent = isMatch
          ? "판사님 판결이 데이터 기준 판결과 일치합니다."
          : `데이터 기준 판결은 ‘${dv.label} (${dv.sub})’입니다 — 근거를 다시 확인해 보세요.`;
      }

      if (revealEl) {
        revealEl.classList.remove("is-hidden");
        if (animate) {
          revealEl.classList.remove("is-in");
          void revealEl.offsetWidth;
          revealEl.classList.add("is-in");
        }
      }

      const target = Number(D.verdict.score) || 0;
      if (!hasRevealed) {
        if (scoreMarker) {
          scoreMarker.style.left = animate && !PREFERS_REDUCED ? "0%" : target + "%";
          if (animate && !PREFERS_REDUCED) {
            requestAnimationFrame(() => requestAnimationFrame(() => { scoreMarker.style.left = target + "%"; }));
          }
        }
        animateScore(target);
      } else {
        if (scoreNum) scoreNum.textContent = String(target);
        if (scoreMarker) scoreMarker.style.left = target + "%";
      }

      if (myStamp && animate) {
        myStamp.classList.remove("is-stamped");
        void myStamp.offsetWidth;
        myStamp.classList.add("is-stamped");
      }

      if (animate) {
        fireGavel();
        if (!hasRevealed && revealEl) setTimeout(() => {
          try { revealEl.scrollIntoView({ behavior: PREFERS_REDUCED ? "auto" : "smooth", block: "nearest" }); } catch (_) {}
        }, 320);
      }

      hasRevealed = true;
      drawCard(userV);
      if (revealEl && animate) setTimeout(() => { drawCard(userV); }, 400); // 폰트 로드 후 한 번 더
    }

    btns.forEach((btn) => {
      btn.setAttribute("aria-pressed", "false");
      btn.addEventListener("click", () => {
        const userV = btn.dataset.verdict;
        if (!VERD[userV]) return;
        if (userV === currentVerdict && revealEl && !revealEl.classList.contains("is-hidden")) return;
        currentVerdict = userV;
        const res = castVote(D.slug, userV);
        saveRecord(D, userV);
        const t = tally(res.map, D.slug);
        renderVotes(res.entry, t);
        reveal(userV, { animate: true });
        if (recordsPanel && !recordsPanel.classList.contains("is-hidden")) renderRecordsTable();
      });
    });

    /* ---- 판결 후 다음 행동 ③: 전체 판결 기록표 (내 판결 vs AI 쏠림·데이터 기준 판결) ---- */
    function renderRecordsTable() {
      if (!recordsTable) return;
      let list = loadRecords();
      if (currentVerdict && !list.some((r) => r.slug === D.slug)) {
        const info = VERD[currentVerdict] || VERD.hold;
        list = [{ slug: D.slug, name: D.name, user: currentVerdict, userLabel: `${info.label} (${info.sub})`, data: D.verdict.verdict, dataLabel: D.dataVerdictLabel || `${dv.label} (${dv.sub})`, score: D.verdict.score, weekLabel: D.weekLabel, ts: new Date().toISOString() }, ...list];
      }
      if (!list.length) {
        recordsTable.innerHTML = `<p class="records-empty">아직 기록된 판결이 없습니다 — 위에서 판결봉을 내리면 이 표에 쌓입니다.</p>`;
        return;
      }
      const win = { innocent: 0, hold: 0, guilty: 0 };
      list.forEach((r) => { if (win[r.user] != null) win[r.user]++ });
      const rows = list.map((r) => {
        const match = r.user === r.data;
        const cls = r.user === "innocent" ? "v-innocent" : r.user === "guilty" ? "v-guilty" : "v-hold";
        const when = String(r.ts || "").slice(0, 10);
        return `<tr class="${cls}">
          <td><a href="/trial/${enc(r.slug)}">${escHtml(r.name || r.slug)}</a></td>
          <td><span class="rec-pill rec-${escHtml(r.user)}">${escHtml(r.userLabel || r.user)}</span></td>
          <td>${escHtml(r.dataLabel || r.data)}</td>
          <td>${r.score != null ? escHtml(r.score) + " / 100" : "-"}</td>
          <td>${match ? `<span class="rec-match">일치</span>` : `<span class="rec-miss">불일치</span>`}</td>
          <td>${escHtml(when)}</td>
        </tr>`;
      }).join("");
      recordsTable.innerHTML = `<p class="records-sum">이 브라우저의 기록 <b>${list.length}건</b> — 구매 승인 ${win.innocent} · 보류 ${win.hold} · 거품 기각 ${win.guilty}</p>
        <table class="records-table">
          <thead><tr><th>사건(제품)</th><th>나의 판결</th><th>AI 쏠림 기준 판결</th><th>거품 의심 지수</th><th>일치</th><th>날짜</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>`;
    }

    if (naRecords && recordsPanel) {
      naRecords.addEventListener("click", () => {
        const open = recordsPanel.classList.toggle("is-hidden") === false;
        naRecords.setAttribute("aria-expanded", open ? "true" : "false");
        if (open) {
          renderRecordsTable();
          try { recordsPanel.scrollIntoView({ behavior: PREFERS_REDUCED ? "auto" : "smooth", block: "nearest" }); } catch (_) {}
        }
      });
    }

    /* ---- 판결 후 다음 행동 ②: 내 판결 결과 링크 공유·복사 ---- */
    if (naCopy) {
      naCopy.addEventListener("click", () => {
        if (!currentVerdict) { setStatus("먼저 위에서 판결봉을 내려 주세요."); return; }
        const info = VERD[currentVerdict] || VERD.hold;
        const text = `AI 거품 법정 — ${D.name}\n나의 판결: ${info.label} (${info.sub})\nAI 쏠림 기준 판결: ${dv.label} (${dv.sub}) · 거품 의심 지수 ${D.verdict.score}/100\n${D.url}`;
        copyText(text).then((ok) => {
          setStatus(ok ? "내 판결 결과와 링크를 복사했습니다." : "복사 권한이 없습니다. 주소창의 링크를 직접 복사해 주세요.");
        });
      });
    }

    /* ---- 실시간 GenRank API v2 제품 개요 확인 (버튼 클릭 시에만 호출 — 호출 한도 보호) ---- */
    if (liveBtn && liveStatus) {
      liveBtn.addEventListener("click", () => {
        liveBtn.disabled = true;
        liveStatus.dataset.state = "loading";
        liveStatus.textContent = "GenRank API v2 /entities/{id}/overview 호출 중…";
        fetch(`/api/genrank/entity/${enc(D.slug)}`, { headers: { Accept: "application/json" } })
          .then((r) => r.json())
          .then((j) => {
            liveBtn.disabled = false;
            if (j && j.ok && j.live) {
              const rankTxt = j.live.rank != null ? `${j.live.category || ""} ${j.live.rank}위 / ${j.live.total != null ? j.live.total + "개" : "-"}` : "순위 정보 없음";
              liveStatus.dataset.state = "live";
              liveStatus.innerHTML = `<b class="lc-live">LIVE</b> ${escHtml(j.live.weekStart || "-")} 주 · ${escHtml(rankTxt)}${j.live.rankMatchesSnapshot ? " · 스냅샷 순위와 일치" : " · 스냅샷과 차이 있음"} · ${j.cached ? "캐시" : "라이브"} ${escHtml(j.tookMs)}ms · <a href="/live?slug=${enc(D.slug)}">자세히 ${iconArrow()}</a>`;
            } else {
              const code = (j && j.fallback && (j.fallback.code || j.fallback.reason)) || (j && j.error) || "unavailable";
              liveStatus.dataset.state = "fallback";
              liveStatus.innerHTML = `<b class="lc-fb">SNAPSHOT FALLBACK</b> ${escHtml(code)} — 번들 스냅샷 ${escHtml(D.weekLabel)} 기준으로 표시 중 · <a href="/live?slug=${enc(D.slug)}">자세히 ${iconArrow()}</a>`;
            }
          })
          .catch(() => {
            liveBtn.disabled = false;
            liveStatus.dataset.state = "fallback";
            liveStatus.innerHTML = `<b class="lc-fb">SNAPSHOT FALLBACK</b> GenRank API v2에 연결하지 못했습니다 — 번들 스냅샷 ${escHtml(D.weekLabel)} 기준으로 표시 중입니다.`;
          });
      });
    }

    /* ---- 공유 판결문 캔버스 ---- */
    const C = {
      ink: "#12100d", ink2: "#1a1713", paper: "#f4eddf", cream: "#f4eddf",
      muted: "#a79e8b", muted2: "#7e7666", red: "#d5352a", red2: "#f05a4a", gold: "#c9a24b", gold2: "#e7c87e",
    };
    const FONT = '"Pretendard Variable", Pretendard, sans-serif';

    function buildLines(ctx, text, maxWidth) {
      const chars = Array.from(String(text || ""));
      const lines = [];
      let line = "";
      for (const ch of chars) {
        if (ch === "\n") { lines.push(line); line = ""; continue; }
        const test = line + ch;
        if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = ch; } else { line = test; }
      }
      if (line !== "") lines.push(line);
      return lines;
    }
    function fitLines(ctx, text, maxWidth, maxLines) {
      let lines = buildLines(ctx, text, maxWidth);
      if (lines.length > maxLines) {
        lines = lines.slice(0, maxLines);
        let last = lines[maxLines - 1];
        while (last.length > 1 && ctx.measureText(last + "…").width > maxWidth) last = last.slice(0, -1);
        lines[maxLines - 1] = last + "…";
      }
      return lines;
    }
    function fitText(ctx, text, maxWidth) {
      let s = String(text || "");
      if (ctx.measureText(s).width <= maxWidth) return s;
      while (s.length > 1 && ctx.measureText(s + "…").width > maxWidth) s = s.slice(0, -1);
      return s + "…";
    }
    function drawScales(ctx, cx, cy, size, color) {
      ctx.save();
      ctx.translate(cx, cy);
      const s = size / 24;
      ctx.scale(s, s);
      ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.lineCap = "round"; ctx.lineJoin = "round";
      const p = new Path2D("M12 3v18M8 21h8M4 7h16M6 7l-3 6a3 3 0 0 0 6 0L6 7Zm12 0-3 6a3 3 0 0 0 6 0l-3-6Z");
      ctx.translate(-12, -12);
      ctx.stroke(p);
      ctx.restore();
    }
    function drawCard(userV) {
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const W = 1080, H = 1350;
      const info = VERD[userV] || VERD.hold;
      const isMatch = userV === D.verdict.verdict;
      const band = D.verdict.score >= 45 ? "거품 의심" : D.verdict.score <= 14 ? "근거 충분" : "판단 보류";

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = C.ink; ctx.fillRect(0, 0, W, H);

      let g = ctx.createRadialGradient(120, 110, 20, 120, 110, 860);
      g.addColorStop(0, "rgba(213,53,42,0.24)"); g.addColorStop(1, "rgba(213,53,42,0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      g = ctx.createRadialGradient(960, 160, 20, 960, 160, 720);
      g.addColorStop(0, "rgba(201,162,75,0.18)"); g.addColorStop(1, "rgba(201,162,75,0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = "rgba(244,237,223,0.22)"; ctx.lineWidth = 2; ctx.strokeRect(44, 44, W - 88, H - 88);
      ctx.strokeStyle = "rgba(201,162,75,0.55)"; ctx.lineWidth = 2; ctx.strokeRect(54, 54, W - 108, H - 108);

      // header
      drawScales(ctx, 104, 104, 36, C.gold);
      ctx.textBaseline = "middle"; ctx.textAlign = "left";
      ctx.fillStyle = C.cream; ctx.font = "900 34px " + FONT;
      ctx.fillText("AI 거품 법정", 154, 105);
      ctx.fillStyle = C.gold2; ctx.font = "800 22px " + FONT; ctx.textAlign = "right";
      ctx.fillText("CASE #" + D.caseNo, W - 92, 105);
      ctx.strokeStyle = "rgba(244,237,223,0.2)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(92, 152); ctx.lineTo(W - 92, 152); ctx.stroke();

      // accused
      ctx.textAlign = "left";
      ctx.fillStyle = C.gold2; ctx.font = "900 21px " + FONT;
      if ("letterSpacing" in ctx) ctx.letterSpacing = "5px";
      ctx.fillText("피고인", 96, 204);
      if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
      ctx.fillStyle = C.cream; ctx.font = "900 62px " + FONT;
      const nameLines = fitLines(ctx, D.name, 888, 2);
      let y = 272;
      for (const ln of nameLines) { ctx.fillText(ln, 96, y); y += 72; }
      const catY = nameLines.length >= 2 ? 424 : 352;
      ctx.fillStyle = C.muted; ctx.font = "600 26px " + FONT;
      ctx.fillText(fitText(ctx, `${D.catName} · GenRank ${D.rank != null ? D.rank + "위" : "-"} / ${D.total != null ? D.total + "개" : "-"}`, 888), 96, catY);

      // my verdict stamp (circle, rotated)
      const stampCx = 244, stampCy = 650, stampColor = info.color;
      ctx.save();
      ctx.translate(stampCx, stampCy); ctx.rotate(-8 * Math.PI / 180);
      ctx.strokeStyle = stampColor; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(0, 0, 128, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 3; ctx.strokeStyle = stampColor; ctx.setLineDash([4, 8]);
      ctx.beginPath(); ctx.arc(0, 0, 110, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = stampColor; ctx.textAlign = "center";
      ctx.font = "900 82px " + FONT; ctx.fillText(info.stamp, 0, 2);
      ctx.font = "800 20px " + FONT; ctx.fillText("AI 거품 법정", 0, 56);
      ctx.font = "700 16px " + FONT; ctx.fillText("2026-53", 0, 82);
      ctx.restore();

      // my verdict text
      ctx.textAlign = "left";
      ctx.fillStyle = C.muted; ctx.font = "800 23px " + FONT;
      ctx.fillText("나의 판결", 428, 572);
      ctx.fillStyle = C.cream; ctx.font = "900 58px " + FONT;
      ctx.fillText(fitText(ctx, `${info.label} (${info.sub})`, 560), 424, 634);
      ctx.fillStyle = "#c4bba8"; ctx.font = "550 27px " + FONT;
      const lineLines = fitLines(ctx, info.line, 560, 2);
      let ly = 692;
      for (const ln of lineLines) { ctx.fillText(ln, 428, ly); ly += 38; }

      // data verdict box
      ctx.fillStyle = "rgba(244,237,223,0.06)";
      ctx.fillRect(92, 812, 896, 212);
      ctx.strokeStyle = "rgba(244,237,223,0.2)"; ctx.lineWidth = 2; ctx.strokeRect(92, 812, 896, 212);
      ctx.fillStyle = C.gold; ctx.fillRect(92, 812, 6, 212);
      ctx.fillStyle = C.gold2; ctx.font = "800 21px " + FONT;
      ctx.fillText(`데이터 기준 판결 · ${D.source} ${D.weekLabel}`, 124, 850);
      ctx.fillStyle = C.cream; ctx.font = "900 42px " + FONT;
      ctx.fillText(`${dv.label} (${dv.sub})`, 122, 904);
      ctx.fillStyle = "#c4bba8"; ctx.font = "700 26px " + FONT;
      ctx.fillText(`거품 의심 지수 ${D.verdict.score} / 100 · ${band}`, 124, 952);
      ctx.fillStyle = isMatch ? C.gold2 : C.red2; ctx.font = "800 24px " + FONT;
      ctx.fillText(isMatch ? "판사님 판결과 데이터 판결 일치" : "판사님 판결과 데이터 판결 불일치", 124, 992);

      // evidence lines
      const pTitle = (D.evidences && D.evidences.p && D.evidences.p[0]) || "";
      const dTitle = (D.evidences && D.evidences.d && D.evidences.d[0]) || "";
      ctx.font = "900 22px " + FONT; ctx.fillStyle = C.red2; ctx.fillText("검사 측", 96, 1076);
      ctx.font = "600 24px " + FONT; ctx.fillStyle = "#d6cdba"; ctx.fillText(fitText(ctx, pTitle, 760), 196, 1076);
      ctx.font = "900 22px " + FONT; ctx.fillStyle = C.gold2; ctx.fillText("변호인 측", 96, 1120);
      ctx.font = "600 24px " + FONT; ctx.fillStyle = "#d6cdba"; ctx.fillText(fitText(ctx, dTitle, 760), 196, 1120);

      // footer
      ctx.strokeStyle = "rgba(244,237,223,0.2)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(92, 1172); ctx.lineTo(W - 92, 1172); ctx.stroke();
      ctx.fillStyle = C.muted; ctx.font = "700 21px " + FONT;
      ctx.fillText(`출처: ${D.source} · ${D.weekLabel} · 방법론 7.3`, 96, 1214);
      ctx.fillStyle = C.gold2; ctx.font = "550 20px " + FONT;
      const urlText = D.base.replace(/^https?:\/\//, "") + "/trial/" + D.slug;
      ctx.fillText(fitText(ctx, urlText, 700), 96, 1252);
      drawScales(ctx, W - 220, 1268, 34, C.gold);
      ctx.fillStyle = C.cream; ctx.font = "900 34px " + FONT; ctx.textAlign = "right";
      ctx.fillText("내가 판사야?", W - 92, 1268);
    }

    /* ---- 공유 동작 ---- */
    function ensureFontsThen(fn) {
      if (document.fonts && document.fonts.load) {
        Promise.all([
          document.fonts.load('900 60px "Pretendard Variable"', "내가 판사야?"),
          document.fonts.load('700 26px "Pretendard Variable"', "거품 의심 지수"),
          document.fonts.load('550 26px "Pretendard Variable"', "판사님 판결"),
        ]).then(fn).catch(fn);
      } else fn();
    }
    const redraw = () => { if (currentVerdict) drawCard(currentVerdict); };
    ensureFontsThen(redraw);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw).catch(() => {});

    if (btnPng) {
      btnPng.addEventListener("click", () => {
        if (!currentVerdict) return;
        drawCard(currentVerdict);
        const finish = (blob) => {
          if (!blob) { setStatus("PNG 저장을 지원하지 않는 브라우저입니다. 길게 눌러 이미지를 저장해 주세요."); return; }
          const a = document.createElement("a");
          const url = URL.createObjectURL(blob);
          a.href = url; a.download = `판결문-${D.slug}.png`;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          setStatus("판결문 PNG를 저장했습니다.");
        };
        if (canvas.toBlob) canvas.toBlob(finish, "image/png");
        else setStatus("PNG 저장을 지원하지 않는 브라우저입니다.");
      });
    }
    if (btnCopy) {
      btnCopy.addEventListener("click", () => {
        copyText(D.url).then((ok) => setStatus(ok ? "판결 링크를 복사했습니다." : "복사 권한이 없습니다. 주소창의 링크를 직접 복사해 주세요."));
      });
    }
    if (btnShare && navigator.share) {
      btnShare.hidden = false;
      btnShare.addEventListener("click", () => {
        if (!currentVerdict) return;
        const info = VERD[currentVerdict];
        navigator.share({
          title: `AI 거품 법정 — ${D.name}`,
          text: `나의 판결: ${info.label} (${info.sub}) · 데이터 판결: ${dv.label} (${dv.sub}) · 거품 의심 지수 ${D.verdict.score}/100`,
          url: D.url,
        }).catch(() => {});
      });
    }

    /* ---- 초기 상태: 이 브라우저에 저장된 판결이 있으면 바로 선고문을 보여 줍니다 ---- */
    const initialMap = loadVotes();
    const t0 = tally(initialMap, D.slug);
    if (t0.entry && t0.entry.last && VERD[t0.entry.last]) {
      currentVerdict = t0.entry.last;
      renderVotes(t0.entry, t0);
      reveal(currentVerdict, { animate: false });
    } else {
      renderVotes(null, t0);
    }
  }

  /* ============================================================
     4. /live — 실시간 GenRank API v2 근거 페이지
     ============================================================ */
  function fmtNum(n) { return n == null ? "-" : String(n); }

  function renderLiveSummary(j) {
    const live = j && j.source === "live";
    const badge = live
      ? `<span class="live-badge is-live">LIVE · 실시간 응답</span>`
      : `<span class="live-badge is-fb">SNAPSHOT FALLBACK · 스냅샷 폴백</span>`;
    const lc = j && j.latestCompleted;
    const q = (j && j.quota) || null;
    const cr = j && j.cron;
    const crText = cr ? `마지막 점검 ${escHtml(cr.checkedAt || "-")} · cron ${escHtml(cr.cron || "-")} · ${cr.ok ? (cr.updateAvailable ? "새 주차 감지" : "최신 주차") : "점검 실패(폴백)"}` : "Cron 점검 기록 없음 — 첫 예약 실행(매일 06:00 KST · 일 03:00 KST) 후 기록됩니다";
    const cat = (j && j.categoryRankings) || null;
    let catHtml = "";
    if (cat && cat.rankings && cat.rankings.length) {
      const rows = cat.rankings.map((r) => `<tr>
          <td>${escHtml(fmtNum(r.rank))}</td>
          <td>${escHtml(r.name || r.slug || "-")}</td>
          <td>${r.score != null ? escHtml(r.score) : "-"}</td>
          <td>${escHtml(fmtNum(r.previous_rank))}</td>
        </tr>`).join("");
      catHtml = `<div class="live-cat">
        <p class="live-k">${cat.ok ? "실시간 카테고리 순위" : "스냅샷 카테고리 순위 (폴백)"} · ${escHtml(cat.categoryName || cat.categoryKey || "")} · ${escHtml(cat.weekStart || "-")} 주${cat.total != null ? " · 전체 " + escHtml(cat.total) + "개" : ""}</p>
        <table class="live-rank-table"><thead><tr><th>순위</th><th>제품</th><th>점수</th><th>지난주</th></tr></thead><tbody>${rows}</tbody></table>
        ${cat.fallback ? `<p class="live-fb-reason">폴백 이유: ${escHtml(cat.fallback.code || cat.fallback.reason || "error")} — ${escHtml(cat.fallback.message || "")}</p>` : ""}
      </div>`;
    }
    const err = j && j.runs && j.runs.fallback ? j.runs.fallback : null;
    return `<div class="live-status-head">
        ${badge}
        <span class="live-meta">API 키 ${j && j.apiKeyConfigured ? "설정됨" : "미설정"} · 기준 <code>${escHtml((j && j.apiBase) || "https://www.genrank.com/api/v2")}</code></span>
      </div>
      <div class="live-status-grid">
        <div class="live-cell"><span>최신 완료 주차 (live /runs)</span><strong>${escHtml(lc && lc.week_start ? lc.week_start : "-")}</strong><small>${lc && lc.completed_at ? "완료 " + escHtml(String(lc.completed_at).slice(0, 16).replace("T", " ")) + " UTC" : ""}${lc && lc.questions_completed != null ? " · " + escHtml(lc.questions_completed) + "문항" : ""}</small></div>
        <div class="live-cell"><span>번들 스냅샷 주차</span><strong>${escHtml((j && j.snapshot && j.snapshot.weekStart) || "-")}</strong><small>${j && j.updateAvailable ? "새 주차 있음 — 갱신 필요" : "최신 주차와 일치"} · 관측 ${escHtml((j && j.snapshot && j.snapshot.observedAt) || "-")}</small></div>
        <div class="live-cell"><span>쿼터 (실시간 헤더)</span><strong>${q ? `일 ${escHtml(fmtNum(q.dayRemaining))} / ${escHtml(fmtNum(q.dayLimit))}` : "-"}</strong><small>${q ? `분 ${escHtml(fmtNum(q.minuteRemaining))} / ${escHtml(fmtNum(q.perMinute))} · 월 ${escHtml(fmtNum(q.monthRemaining))} / ${escHtml(fmtNum(q.monthLimit))}` : "쿼터 헤더 없음(폴백)"}</small></div>
        <div class="live-cell"><span>Cron 점검</span><strong>${cr ? (cr.ok ? (cr.updateAvailable ? "새 주차 감지" : "최신 주차") : "점검 실패 · 폴백") : "기록 없음"}</strong><small>${escHtml(crText)}</small></div>
      </div>
      ${catHtml}
      ${err ? `<p class="live-fb-reason">runs 폴백 이유: ${escHtml(err.code || err.reason || "error")} — ${escHtml(err.message || "")}</p>` : ""}
      <p class="live-note">${escHtml((j && j.note) || "")} · 응답 ${escHtml((j && j.fetchedAt) || "-")} · <a href="/api/genrank/live" target="_blank" rel="noopener">원본 JSON 보기 ↗</a></p>`;
  }

  function initLive() {
    const statusEl = $("#live-status");
    if (statusEl) {
      fetch("/api/genrank/live", { headers: { Accept: "application/json" } })
        .then((r) => r.json())
        .then((j) => { statusEl.innerHTML = renderLiveSummary(j); })
        .catch(() => {
          statusEl.innerHTML = `<div class="live-fb-reason">실시간 상태를 불러오지 못했습니다 — <a href="/api/genrank/live" target="_blank" rel="noopener">/api/genrank/live</a>에서 직접 확인하세요. 사이트와 판결은 번들 스냅샷으로 정상 동작합니다.</div>`;
        });
    }

    const ent = $("#live-entity");
    const entRes = $("#live-entity-result");
    if (ent && entRes) {
      const slug = ent.dataset.slug;
      fetch(`/api/genrank/entity/${enc(slug)}`, { headers: { Accept: "application/json" } })
        .then((r) => r.json())
        .then((j) => {
          if (j && j.ok && j.live) {
            const L = j.live;
            entRes.innerHTML = `<p class="live-k"><span class="live-badge is-live">LIVE</span> GenRank API v2 · ${escHtml(L.weekStart || "-")} 주 · 생성 ${escHtml(String(L.generatedAt || "").slice(0, 16).replace("T", " "))} UTC</p>
              <dl class="live-dl">
                <dt>제품</dt><dd>${escHtml(L.name || j.name)}</dd>
                <dt>실시간 순위</dt><dd>${escHtml(L.category || "-")} · ${escHtml(fmtNum(L.rank))}위 / ${escHtml(fmtNum(L.total))}개</dd>
                <dt>점수</dt><dd>${L.score != null ? escHtml(L.score) : "-"}</dd>
                <dt>스냅샷 일치</dt><dd>${L.rankMatchesSnapshot ? "순위 일치 (" + escHtml(fmtNum(L.rank)) + "위)" : "순위 차이 있음 — 스냅샷 " + escHtml(fmtNum(j.snapshot.rank)) + "위"}</dd>
                <dt>질문 · 출처</dt><dd>질문 ${escHtml(fmtNum(L.questions))} · 출처 ${escHtml(fmtNum(L.sources))}</dd>
              </dl>
              <p class="live-note">${j.cached ? "캐시 응답" : "라이브 응답"} · ${escHtml(j.tookMs)}ms · 엔드포인트 <code>${escHtml(j.endpoint || "")}</code> · <a href="/api/genrank/entity/${enc(slug)}" target="_blank" rel="noopener">원본 JSON ↗</a></p>`;
          } else {
            const fb = (j && j.fallback) || {};
            entRes.innerHTML = `<p class="live-k"><span class="live-badge is-fb">SNAPSHOT FALLBACK</span> ${escHtml(fb.code || fb.reason || (j && j.error) || "unavailable")}</p>
              <p class="live-fb-reason">${escHtml(fb.message || "GenRank API v2 호출에 실패해 번들 스냅샷 기준으로 표시합니다.")}</p>
              <dl class="live-dl"><dt>스냅샷 순위</dt><dd>${escHtml(j && j.snapshot ? j.snapshot.category + " · " + fmtNum(j.snapshot.rank) + "위 / " + fmtNum(j.snapshot.total) + "개" : "-")}</dd></dl>`;
          }
        })
        .catch(() => {
          entRes.innerHTML = `<p class="live-fb-reason">실시간 개요를 불러오지 못했습니다 — 번들 스냅샷 기준으로 표시합니다.</p>`;
        });
    }
  }

  function init() {
    initSearch();
    initCommon();
    initTrial();
    initLive();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
