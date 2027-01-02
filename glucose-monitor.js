/* Glucose Overlay - bookmarklet-loaded helper
 * Reads visible glucose-like values from the current page. It is an aid only,
 * not a medical device and not a substitute for CGM alarms or clinical advice.
 */
(() => {
  try {
    document.getElementById("gBox")?.remove();
    document.getElementById("gBtnBox")?.remove();
    document.getElementById("gDiagBox")?.remove();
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
    // 모바일 웨일에서는 alert가 표시되지 않을 수 있어 화면 안에 진단 내용을 표시한다.
    arrow.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      const anchor = window.__gReadingElement;
      const parts = [];
      if (!anchor) {
        parts.push("혈당 숫자 요소를 아직 찾지 못했습니다.");
      } else {
        let node = anchor;
        for (let i = 0; i < 6 && node; i++, node = node.parentElement) {
          const attrs = Array.from(node.attributes || []).map(a => a.name + "=" + a.value).join(" ");
          parts.push("LEVEL " + i + " " + node.tagName + " " + attrs + "\\n" + (node.outerHTML || "").slice(0, 1600));
        }
        const rect = anchor.getBoundingClientRect();
        const nearby = document.elementsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        parts.push("POINT NODES: " + nearby.slice(0, 8).map(el => el.tagName + "#" + el.id + "." + String(el.className || "").slice(0, 100) + " " + (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("title") || "")).join(" | "));
        const cell = anchor.closest('[col-id="recentGlucose"]') || anchor.closest('[role="gridcell"]');
        const path = (cell && cell.querySelector("svg path")) || anchor.querySelector?.("svg path") || anchor.parentElement?.querySelector?.("svg path");
        const rawD = path && path.getAttribute("d") || "";
        const d = rawD.toLowerCase().replace(/\s+/g, " ");
        const compact = d.replace(/\s+/g, "");
        const matchDown = /m9\s*1\.585-?\s*1\.793-?\s*1\.792/.test(d) && /l\s*13\s+8\.5\s*a\s*1\s+1\s+0\s+1\s+0\s*-?2\s+0z/.test(d);
        const matchStable = compact.includes("m11.5851-1.7921.793") && compact.includes("l3.5-3.5a110000-1.414l-3.5-3.5") && compact.includes("l1.7931.794l811.5a1101002z");
        parts.push("TREND PIPELINE");
        parts.push("anchor=" + anchor.tagName + " class=" + String(anchor.className || ""));
        parts.push("cell=" + (cell ? cell.tagName + " col-id=" + cell.getAttribute("col-id") : "NOT FOUND"));
        parts.push("svgPath=" + (path ? "FOUND" : "NOT FOUND"));
        parts.push("build=2027-01-02-pasta-actual-svg-vertical-up-v5");
        parts.push("downSignature=" + matchDown);
        parts.push("raw path d=" + (rawD || "EMPTY"));
        parts.push("rapidUpSignature=" + (
          compact.includes("m11-1.5861.7931.793") &&
          compact.includes("l1110.914v16.5")
        ));
        parts.push("stableSignature=" + matchStable);
        parts.push("detectTrend()=" + (typeof detectTrend === "function" ? detectTrend(anchor) : "UNAVAILABLE"));
        parts.push("path d=" + (d || "EMPTY"));
      }
      const report = parts.join("\n\n");
      window.__gTrendDiagnostic = report;
      let box = document.getElementById("gDiagBox");
      if (!box) {
        box = document.createElement("pre");
        box.id = "gDiagBox";
        box.style.cssText = "position:fixed;left:3vw;top:3vh;width:94vw;max-height:88vh;overflow:auto;white-space:pre-wrap;word-break:break-all;z-index:2147483647;background:#fff;color:#111;border:3px solid #1565c0;border-radius:12px;padding:12px;box-sizing:border-box;font:12px/1.35 monospace";
        const close = document.createElement("button");
        close.textContent = "진단창 닫기";
        close.style.cssText = "position:sticky;top:0;padding:10px;background:#1565c0;color:white;border:0;border-radius:8px;font-weight:bold";
        close.addEventListener("click", e => { e.stopPropagation(); box.remove(); });
        box.appendChild(close);
        const body = document.createElement("div");
        body.id = "gDiagText";
        box.appendChild(body);
        document.body.appendChild(box);
      }
      box.querySelector("#gDiagText").textContent = report;
    });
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
    // 접근성/상태 텍스트로만 추세를 판독한다. 원 테두리와 화살표가
    // 하나의 SVG path인 아이콘은 좌표 추정이 불안정해 위/아래가 뒤집힐 수 있다.
    const detectTrend = anchor => {
      if (!anchor) return null;

      // 최근 혈당 셀의 숫자와 추세 SVG는 같은 gridcell 안에 있다.
      // 주변 DOM 전체를 훑지 않고 해당 셀의 실제 path를 직접 읽는다.
      const glucoseCell = anchor.closest('[col-id="recentGlucose"]') || anchor.closest('[role="gridcell"]');
      // 숫자 요소가 셀 자체/자식 중 어느 쪽으로 선택되더라도 실제 셀의 SVG를 찾는다.
      const trendPath = (glucoseCell && glucoseCell.querySelector("svg path")) ||
        anchor.querySelector?.("svg path") ||
        anchor.parentElement?.querySelector?.("svg path");
      const pathData = (trendPath && trendPath.getAttribute("d") || "").toLowerCase().replace(/\s+/g, " ");
      const compactPath = pathData.replace(/\s+/g, "");
      // 실기기(파스타 커넥트, 2027-01-02)에서 확인한 원형 테두리 + 수직 위쪽 화살표.
      // 원 테두리 뒤의 화살촉 상대좌표와 위쪽으로 향하는 세로축을 함께 확인한다.
      // 같은 SVG 안의 원형 테두리만으로 방향을 오인하지 않도록 두 시그니처가 모두 있어야 한다.
      const isRapidUpArrow =
        compactPath.includes("m11-1.5861.7931.793") &&
        compactPath.includes("l1110.914v16.5");
      if (isRapidUpArrow) return "급상승 중입니다.";
      if (pathData.includes("m12-.586v14.5") && pathData.includes("l-4.293 4.293")) {
        return "상승 중입니다.";
      }
      // 실기기 진단에서 확인된 원형 아이콘 내부의 아래쪽 수직 화살표.
      // SVG 경로의 절대/상대 명령 문자는 브라우저 직렬화에 따라 달라질 수 있어
      // 소문자로 정규화한 pathData에서 좌표 패턴을 판독한다.
      // 모바일 웨일에서 실제 확인한 원형 + 수직 하강 아이콘.
      // SVG 공백, 줄바꿈, 대소문자 정규화 차이에도 대응한다.
      // 화살촉 직전의 상대 이동(l 13 8.5)과 끝부분 arc가 함께 있어야
      // 일반 하락(45도)이나 안정(수평) 아이콘으로 오인하지 않는다.
      const isRapidDownArrow =
        /m9\s*1\.585-?\s*1\.793-?\s*1\.792/.test(pathData) &&
        /l\s*13\s+8\.5\s*a\s*1\s+1\s+0\s+1\s+0\s*-?2\s+0z/.test(pathData);
      if (isRapidDownArrow) return "급하락 중입니다.";

      // Pasta Connect 실제 진단에서 확인된 원형 테두리 + 오른쪽 화살표 SVG.
      // 경로의 고유한 소수 좌표와 화살촉 구조를 함께 확인해 안정(→)으로 판독한다.
      if (
        (compactPath.includes("m11.5851-1.7921.793") &&
         compactPath.includes("l3.5-3.5a110000-1.414l-3.5-3.5") &&
         compactPath.includes("l1.7931.794l811.5a1101002z")) ||
        (/m\s*5\s+12\s*h\s*14/.test(pathData) && /m\s*12\s+5\s+7\s+7\s*-?7\s+7/.test(pathData)) ||
        (/m\s*4\s+12\s*h\s*16/.test(pathData) && /l\s*-?7\s*-?7/.test(pathData) && /l\s*7\s*7/.test(pathData)) ||
        (/m\s*17\s+8\s*l\s*4\s+4/.test(pathData) && /h\s*-?18/.test(pathData))
      ) {
        return "안정적으로 유지 중입니다.";
      }

      const nodes = [];
      let root = anchor;
      for (let i = 0; i < 5 && root; i++, root = root.parentElement) {
        nodes.push(root);
        if (root.parentElement) {
          nodes.push(root.parentElement);
          for (const sibling of root.parentElement.children) if (sibling !== root) nodes.push(sibling);
        }
      }
      const seen = new Set(), hints = [];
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
          const attrs = ["aria-label","aria-roledescription","title","alt","data-testid","data-direction","data-trend","data-state","class","id","name","role","style"]
            .map(name=>el.getAttribute && el.getAttribute(name)).filter(Boolean);
          if (el.tagName && /^(svg|path|use|img|i)$/i.test(el.tagName)) attrs.push(el.outerHTML || "");
          if (el.textContent && el.textContent.trim().length<100) attrs.push(el.textContent.trim());
          if (attrs.length) hints.push(attrs.join(" "));
        }
      }
      const text = hints.join(" ").toLowerCase().replace(/[_-]+/g," ");
      // Pasta Connect의 최근 혈당 아이콘: 원형 테두리와 우상향 화살표가 하나의 SVG path에 결합됨.
      // 진단에서 확인된 실제 path 시그니처를 우선 판독한다.
      if (/m12-?\.586v14\.5/.test(text) && /l-4\.293\s*4\.293/.test(text)) return "상승 중입니다.";
      if (/↑|⬆|⇧|double.?up|rapid.?ly.?rising|rising.?quick|급상승|수직.?상승|빠르게.?상승|arrow up 2/.test(text)) return "급상승 중입니다.";
      if (/↓|⬇|⇩|double.?down|rapid.?ly.?falling|falling.?quick|급하락|수직.?하락|빠르게.?하락|arrow down 2/.test(text)) return "급하락 중입니다.";
      if (/↗|45.?degree.?up|slow.?ly.?rising|rising|up.?right|arrow.?up|trend.?up|상승|우상향/.test(text)) return "상승 중입니다.";
      if (/↘|45.?degree.?down|slow.?ly.?falling|falling|down.?right|arrow.?down|trend.?down|하락|우하향/.test(text)) return "하락 중입니다.";
      if (/→|➡|⟶|steady|stable|horizontal|flat|right.?arrow|arrow.?right|trend.?flat|유지|안정|수평/.test(text)) return "안정적으로 유지 중입니다.";
      return null;
    };

    const inNightWindow = () => {
      const h = new Date().getHours();
      return CFG.nightStart > CFG.nightEnd ? h >= CFG.nightStart || h < CFG.nightEnd : h >= CFG.nightStart && h < CFG.nightEnd;
    };
    const check = force => {
      const reading = readGlucose();
      if (!reading) { num.textContent = "--"; status.textContent = "혈당값을 찾을 수 없습니다"; if (isDesktopBrowser) { window.__gDesiredTitle = originalPageTitle; document.title = originalPageTitle; } syncButton(); return; }
      window.__gReadingElement = reading.element;
      num.textContent = reading.label === "LOW" ? "낮음" : reading.label;
      const level = LEVELS.find(x => reading.value < x.max) || LEVELS[LEVELS.length - 1];
      panel.style.background = level.bg;
      panel.style.color = level.fg;
      status.textContent = level.key === "normal" ? "현재 표시값 기준 정상 범위" : level.msg;
      const now = Date.now();
      const trendMessage = detectTrend(reading.element);
      const trendKey = trendMessage || "";
      const arrowGlyph = trendMessage === "급상승 중입니다." ? "↑" : trendMessage === "상승 중입니다." ? "↗" : trendMessage === "급하락 중입니다." ? "↓" : trendMessage === "하락 중입니다." ? "↘" : trendMessage === "안정적으로 유지 중입니다." ? "→" : "？";
      arrow.textContent = arrowGlyph;
      arrow.title = trendMessage || "원본 추세 방향 판독 불가";
      // 접근성 진단에서도 실제 표시 화살표와 판독 결과가 함께 읽히도록 갱신한다.
      arrow.setAttribute("aria-label", "혈당 추세 화살표 " + arrowGlyph + " " + (trendMessage || "방향 판독 불가"));
      arrow.setAttribute("data-trend", trendMessage || "unknown");
      updateDesktopTitle(reading.label === "LOW" ? "낮음" : reading.label, arrowGlyph);
      const changed = lastLabel === null || reading.label !== lastLabel || level.key !== lastKey || trendKey !== lastTrend;
      const nightAlertAllowed = CFG.allowLowAtNight && (reading.value <= 90 || (reading.value <= 100 && trendMessage === "급하락 중입니다."));
      const nightMuted = inNightWindow() && !nightAlertAllowed;
      const muted = remaining() > 0 || nightMuted;
      if (force || (!muted && changed)) {
        const numberSpeech = reading.label === "낮음" ? "지금 혈당은 낮음이고" : reading.label === "400+" ? "지금 혈당은 400 이상이고" : "지금 혈당은 " + reading.label + "이고";
        const trendSpeech = trendMessage === "안정적으로 유지 중입니다."
          ? " 유지 중입니다."
          : trendMessage ? " " + trendMessage : " 추세 확인이 필요합니다.";
        speak(numberSpeech + trendSpeech);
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