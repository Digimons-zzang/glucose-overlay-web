/* Glucose Overlay - bookmarklet-loaded helper
 * Reads visible glucose-like values from the current page. It is an aid only,
 * not a medical device and not a substitute for CGM alarms or clinical advice.
 */
(() => {
  try {
    document.getElementById("gBox")?.remove();
    document.getElementById("gBtnBox")?.remove();
    clearInterval(window.__gTimer);
    clearInterval(window.__gUiTimer);
    if ("speechSynthesis" in window) speechSynthesis.cancel();

    const CFG = { pollMs: 5000, muteMinutes: 30, nightStart: 23, nightEnd: 7, allowLowAtNight: true };
    const originalPageTitle = window.__gOriginalPageTitle || document.title || "Pasta";
    window.__gOriginalPageTitle = originalPageTitle;
    const isDesktopBrowser = window.matchMedia
      ? window.matchMedia("(min-width: 768px) and (pointer: fine)").matches
      : window.innerWidth >= 768;
    window.__gDesiredTitle = originalPageTitle;
    const updateDesktopTitle = (label, glyph) => {
      if (!isDesktopBrowser) return;
      window.__gDesiredTitle = "혈당 " + label + " " + glyph + " | " + originalPageTitle;
      document.title = window.__gDesiredTitle;
    };
    if (isDesktopBrowser) {
      const restoreDesktopTitle = () => {
        if (window.__gDesiredTitle && document.title !== window.__gDesiredTitle) {
          document.title = window.__gDesiredTitle;
        }
      };
      clearInterval(window.__gTitleTimer);
      window.__gTitleTimer = setInterval(restoreDesktopTitle, 700);

      // 파스타가 SPA 화면 전환 중 탭 제목을 덮어쓰면 즉시 혈당 제목으로 복구
      if (window.__gTitleObserver) window.__gTitleObserver.disconnect();
      window.__gTitleObserver = new MutationObserver(restoreDesktopTitle);
      const titleNode = document.querySelector("title");
      if (titleNode) {
        window.__gTitleObserver.observe(titleNode, {
          childList: true,
          characterData: true,
          subtree: true
        });
      }
      if (document.head) {
        window.__gTitleObserver.observe(document.head, {
          childList: true,
          subtree: true
        });
      }

      // 최소화 후 복원하거나 다른 탭에서 돌아올 때 제목 즉시 재적용
      document.removeEventListener("visibilitychange", restoreDesktopTitle);
      window.removeEventListener("pageshow", restoreDesktopTitle);
      window.removeEventListener("focus", restoreDesktopTitle);
      document.addEventListener("visibilitychange", restoreDesktopTitle);
      window.addEventListener("pageshow", restoreDesktopTitle);
      window.addEventListener("focus", restoreDesktopTitle);
    }

    const LEVELS = [
      { max: 70, key: "very-low", bg: "#b71c1c", fg: "#fff", msg: "혈당이 많이 낮아요." },
      { max: 90, key: "low", bg: "#ff5252", fg: "#fff", msg: "혈당이 낮아요." },
      { max: 110, key: "lowish", bg: "#ffd54f", fg: "#000", msg: "혈당이 낮아요." },
      { max: 180, key: "normal", bg: "#ffeb3b", fg: "#000", msg: "" },
      { max: 210, key: "high1", bg: "#ffb74d", fg: "#000", msg: "혈당이 높아요." },
      { max: 240, key: "high2", bg: "#ff9800", fg: "#fff", msg: "혈당이 높아요." },
      { max: 250, key: "high3", bg: "#f57c00", fg: "#fff", msg: "혈당이 높아요." },
      { max: Infinity, key: "very-high1", bg: "#e53935", fg: "#fff", msg: "혈당이 많이 높아요." },
    ];

    let muteUntil = 0, lastKey = "", lastLabel = null, lastTrend = "";
    const panel = document.createElement("div");
    panel.id = "gBox";
    panel.style.cssText = "position:fixed;top:42%;left:50%;transform:translate(-50%,-50%);z-index:2147483647;background:#ffeb3b;color:#000;width:94vw;max-width:720px;box-sizing:border-box;padding:22px 14px;border-radius:28px;box-shadow:0 10px 30px #0008;font-family:system-ui,sans-serif;text-align:center;font-weight:800;cursor:pointer";
    panel.innerHTML = '<div style="font-size:25px;margin-bottom:10px">혈당 모니터</div><div style="display:flex;align-items:center;justify-content:center;gap:12px;min-height:clamp(100px,28vw,190px)"><div id="gNum" style="font-size:clamp(88px,25vw,172px);line-height:1.05">--</div><div id="gArrow" aria-label="혈당 추세 화살표" style="width:clamp(76px,20vw,116px);height:clamp(76px,20vw,116px);flex:0 0 auto;border:8px solid currentColor;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:clamp(58px,15vw,88px);line-height:1;font-weight:1000;-webkit-text-stroke:4px currentColor;paint-order:stroke fill;text-shadow:0 0 3px currentColor">→</div></div><div id="gStatus" style="font-size:20px;margin-top:8px">화면에서 혈당값을 찾는 중</div>';

    const buttonWrap = document.createElement("div");
    buttonWrap.id = "gBtnBox";
    buttonWrap.style.cssText = "position:fixed;top:calc(42% + 150px);left:50%;transform:translateX(-50%);z-index:2147483647;width:94vw;max-width:720px";
    buttonWrap.innerHTML = '<button id="gBtn" type="button" style="width:100%;padding:15px 8px;border:0;border-radius:18px;background:#90caf9;color:#0d2538;font-size:19px;font-weight:800;box-shadow:0 8px 22px #0006">소리 잠시 끄기 (30분)</button>';
    (document.body || document.documentElement).append(panel, buttonWrap);

    const num = document.getElementById("gNum");
    const arrow = document.getElementById("gArrow");
    const status = document.getElementById("gStatus");
    const btn = document.getElementById("gBtn");
    const remaining = () => Math.max(0, muteUntil - Date.now());
    const syncButton = () => {
      const mins = Math.ceil(remaining() / 60000);
      btn.textContent = remaining() ? "소리 끄기 해제 (" + mins + "분 남음)" : "소리 잠시 끄기 (30분)";
      btn.style.background = remaining() ? "#fff59d" : "#90caf9";
    };
    const speak = message => {
      if (!message || !("speechSynthesis" in window)) return;
      speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(message);
      utterance.lang = "ko-KR";
      speechSynthesis.speak(utterance);
    };
    const readGlucose = () => {
      const candidates = [];
      for (const el of document.querySelectorAll("td, [role='gridcell'], .ag-cell, span, div")) {
        if (panel.contains(el) || buttonWrap.contains(el)) continue;
        if (el.children.length > 2) continue;
        const value = (el.innerText || el.textContent || "").trim();
        if (/^\d{2,3}$/.test(value)) {
          const n = Number(value);
          if (n >= 40 && n <= 400) candidates.push({ value: n, label: String(n), element: el });
        } else if (value === "HIGH" || value === "높음") {
          candidates.push({ value: 400, label: "400+", element: el });
        } else if (value.toUpperCase() === "LOW" || value === "낮음") {
          candidates.push({ value: 40, label: "낮음", element: el });
        }
      }
      return candidates.length ? candidates[0] : null;
    };
    // SVG 화살표의 선 끝점 배치를 분석하고, 보조로 접근성 이름도 확인한다.
    const svgArrowMessage = svg => {
      try {
        // 파스타 아이콘은 원 테두리와 화살표가 하나의 path로 합쳐져 있다.
        // path 전체의 시작점/끝점이 아니라 원 안쪽 화살표 끝점을 찾아 방향을 계산한다.
        const paths = Array.from(svg.querySelectorAll("path, line, polyline"));
        const vb = (svg.getAttribute("viewBox") || "0 0 24 24").trim().split(/[ ,]+/).map(Number);
        const cx = vb.length === 4 ? vb[0] + vb[2] / 2 : 12;
        const cy = vb.length === 4 ? vb[1] + vb[3] / 2 : 12;
        let tip = null, best = 0;
        for (const p of paths) {
          if (typeof p.getTotalLength !== "function" || typeof p.getPointAtLength !== "function") continue;
          const len = p.getTotalLength();
          if (!Number.isFinite(len) || len < 5) continue;
          const steps = Math.max(80, Math.ceil(len * 5));
          for (let i = 0; i <= steps; i++) {
            const q = p.getPointAtLength(len * i / steps);
            const dx = q.x - cx, dy = q.y - cy;
            const radius = Math.hypot(dx, dy);
            // 원 테두리(반지름 약 8)와 가까운 점은 제외한다.
            // 원 테두리가 화살표 끝점으로 오인되면 방향이 수직/급하락으로 잘못 판정될 수 있다.
            if (radius > 3 && radius < 6.5 && radius > best) {
              best = radius;
              tip = {x:dx, y:dy};
            }
          }
        }
        if (!tip || best < 4) return null;
        // SVG 좌표계는 아래쪽이 +Y다. 검출된 화살촉 좌표를 그대로 화면 방향으로 변환한다.
        // 이전 코드의 180도 반전은 수직 위쪽(↑)을 수직 아래쪽(↓)으로 뒤집는 오류를 만들었다.
        // SVG 좌표는 아래쪽이 +Y이므로 tip.y를 그대로 넣어야 위쪽 화살표가 -90도(급상승)로 판정된다.
        const angle = Math.atan2(tip.y, tip.x) * 180 / Math.PI;
        if (angle >= -22.5 && angle < 22.5) return "안정적으로 유지 중입니다.";
        if (angle >= -67.5 && angle < -22.5) return "상승 중입니다.";
        if (angle >= -112.5 && angle < -67.5) return "급상승 중입니다.";
        if (angle >= 22.5 && angle < 67.5) return "하락 중입니다.";
        if (angle >= 67.5 && angle < 112.5) return "급하락 중입니다.";
        if (angle >= 157.5 || angle < -157.5) return "안정적으로 유지 중입니다.";
        return null;
      } catch (_) { return null; }
    };
    const detectTrend = anchor => {
      if (!anchor) return null;
      const nodes = [];
      let root = anchor;
      for (let i = 0; i < 5 && root; i++, root = root.parentElement) {
        nodes.push(root);
        if (root.parentElement) {
          nodes.push(root.parentElement);
          for (const sibling of root.parentElement.children) if (sibling !== root) nodes.push(sibling);
        }
      }
      const seen = new Set(), hints = [], svgs = [];
      for (const base of nodes) {
        if (!base || seen.has(base)) continue;
        seen.add(base);
        const rect = anchor.getBoundingClientRect();
        const nearby = [base, ...(base.querySelectorAll ? base.querySelectorAll("*") : [])];
        for (const el of nearby) {
          if (!el || panel.contains(el) || buttonWrap.contains(el)) continue;
          const r = el.getBoundingClientRect ? el.getBoundingClientRect() : rect;
          if (el !== base && (r.width === 0 || r.height === 0 ||
              Math.abs((r.left+r.right)/2-(rect.left+rect.right)/2)>125 ||
              Math.abs((r.top+r.bottom)/2-(rect.top+rect.bottom)/2)>75)) continue;
          if (el.tagName && el.tagName.toLowerCase()==="svg") svgs.push(el);
          const attrs = ["aria-label","aria-roledescription","title","alt","data-testid","data-direction","data-trend","data-state","class","id","name","role","style"]
            .map(name=>el.getAttribute && el.getAttribute(name)).filter(Boolean);
          if (el.tagName && /^(svg|path|use|img|i)$/i.test(el.tagName)) attrs.push(el.outerHTML || "");
          if (el.textContent && el.textContent.trim().length<100) attrs.push(el.textContent.trim());
          if (attrs.length) hints.push(attrs.join(" "));
        }
      }
      for (const svg of svgs) {
        const result=svgArrowMessage(svg);
        if (result) return result;
      }
      const text=hints.join(" ").toLowerCase().replace(/[_-]+/g," ");
      if (/double.?up|rapid.?ly.?rising|rising.?quick|급상승|수직.?상승|빠르게.?상승|arrow up 2/.test(text)) return "급상승 중입니다.";
      if (/double.?down|rapid.?ly.?falling|falling.?quick|급하락|수직.?하락|빠르게.?하락|arrow down 2/.test(text)) return "급하락 중입니다.";
      if (/45.?degree.?up|slow.?ly.?rising|rising|up.?right|arrow.?up|trend.?up|상승|우상향/.test(text)) return "상승 중입니다.";
      if (/45.?degree.?down|slow.?ly.?falling|falling|down.?right|arrow.?down|trend.?down|하락|우하향/.test(text)) return "하락 중입니다.";
      if (/steady|stable|horizontal|flat|right.?arrow|arrow.?right|trend.?flat|유지|안정|수평/.test(text)) return "안정적으로 유지 중입니다.";
      if (/↑|⬆|⇧/.test(text)) return "급상승 중입니다.";
      if (/↓|⬇|⇩/.test(text)) return "급하락 중입니다.";
      if (/↗/.test(text)) return "상승 중입니다.";
      if (/↘/.test(text)) return "하락 중입니다.";
      if (/→|➡|⟶/.test(text)) return "안정적으로 유지 중입니다.";
      return null;
    };

    const inNightWindow = () => {
      const h = new Date().getHours();
      return CFG.nightStart > CFG.nightEnd ? h >= CFG.nightStart || h < CFG.nightEnd : h >= CFG.nightStart && h < CFG.nightEnd;
    };
    const check = force => {
      const reading = readGlucose();
      if (!reading) { num.textContent = "--"; status.textContent = "혈당값을 찾을 수 없습니다"; if (isDesktopBrowser) { window.__gDesiredTitle = originalPageTitle; document.title = originalPageTitle; } syncButton(); return; }
      num.textContent = reading.label === "LOW" ? "낮음" : reading.label;
      const level = LEVELS.find(x => reading.value < x.max) || LEVELS[LEVELS.length - 1];
      panel.style.background = level.bg;
      panel.style.color = level.fg;
      status.textContent = level.key === "normal" ? "현재 표시값 기준 정상 범위" : level.msg;
      const now = Date.now();
      const trendMessage = detectTrend(reading.element);
      const trendKey = trendMessage || "";
      const arrowGlyph = trendMessage === "급상승 중입니다." ? "↑" : trendMessage === "상승 중입니다." ? "↗" : trendMessage === "급하락 중입니다." ? "↓" : trendMessage === "하락 중입니다." ? "↘" : "→";
      arrow.textContent = arrowGlyph;
      arrow.title = trendMessage || "방향 확인 중";
      updateDesktopTitle(reading.label === "LOW" ? "낮음" : reading.label, arrowGlyph);
      const changed = lastLabel === null || reading.label !== lastLabel || level.key !== lastKey || trendKey !== lastTrend;
      const nightAlertAllowed = CFG.allowLowAtNight && (reading.value <= 90 || (reading.value <= 100 && trendMessage === "급하락 중입니다."));
      const nightMuted = inNightWindow() && !nightAlertAllowed;
      const muted = remaining() > 0 || nightMuted;
      if (force || (!muted && changed)) {
        const numberSpeech = reading.label === "낮음" ? "혈당은 낮음입니다." : "현재 혈당은 " + reading.label + "입니다.";
        const trendSpeech = trendMessage === "안정적으로 유지 중입니다."
          ? " 혈당은 유지 중입니다."
          : trendMessage ? " 혈당이 " + trendMessage : "";
        const alertSpeech = level.msg ? " " + level.msg : "";
        speak(numberSpeech + trendSpeech + alertSpeech);
      }
      lastKey = level.key;
      lastLabel = reading.label;
      lastTrend = trendKey;
      syncButton();
    };
    btn.addEventListener("click", event => {
      event.stopPropagation();
      if (remaining()) muteUntil = 0;
      else { muteUntil = Date.now() + CFG.muteMinutes * 60000; if ("speechSynthesis" in window) speechSynthesis.cancel(); }
      syncButton();
    });
    panel.addEventListener("click", () => check(false));
    check(true);
    window.__gTimer = setInterval(() => check(false), CFG.pollMs);
    window.__gUiTimer = setInterval(syncButton, 15000);
  } catch (error) {
    alert("혈당 모니터 오류: " + error.message);
  }
})();