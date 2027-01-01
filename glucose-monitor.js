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
    const LEVELS = [
      { max: 70, key: "very-low", bg: "#b71c1c", fg: "#fff", msg: "지금 혈당은 낮음입니다. 즉시 확인하세요." },
      { max: 90, key: "low", bg: "#ff5252", fg: "#fff", msg: "지금 혈당은 낮음입니다. 즉시 확인하세요." },
      { max: 110, key: "lowish", bg: "#ffd54f", fg: "#000", msg: "혈당이 낮은 편입니다." },
      { max: 180, key: "normal", bg: "#ffeb3b", fg: "#000", msg: "" },
      { max: 210, key: "high1", bg: "#ffb74d", fg: "#000", msg: "혈당이 조금 높은 편입니다." },
      { max: 240, key: "high2", bg: "#ff9800", fg: "#fff", msg: "혈당이 높은 편입니다." },
      { max: 260, key: "high3", bg: "#f57c00", fg: "#fff", msg: "혈당이 많이 높은 편입니다." },
      { max: 300, key: "very-high1", bg: "#e53935", fg: "#fff", msg: "혈당이 높습니다." },
      { max: 350, key: "very-high2", bg: "#c62828", fg: "#fff", msg: "주의가 필요합니다. 혈당을 확인하세요." },
      { max: Infinity, key: "very-high3", bg: "#8e0000", fg: "#fff", msg: "혈당이 매우 높습니다. 상태를 확인하고 의료진의 지침을 따르세요." }
    ];

    let muteUntil = 0, lastKey = "", lastLabel = null, lastTrend = "";
    const panel = document.createElement("div");
    panel.id = "gBox";
    panel.style.cssText = "position:fixed;top:42%;left:50%;transform:translate(-50%,-50%);z-index:2147483647;background:#ffeb3b;color:#000;width:94vw;max-width:720px;box-sizing:border-box;padding:22px 14px;border-radius:28px;box-shadow:0 10px 30px #0008;font-family:system-ui,sans-serif;text-align:center;font-weight:800;cursor:pointer";
    panel.innerHTML = '<div style="font-size:25px;margin-bottom:10px">혈당 모니터</div><div style="display:flex;align-items:center;justify-content:center;gap:12px;min-height:clamp(100px,28vw,190px)"><div id="gNum" style="font-size:clamp(88px,25vw,172px);line-height:1.05">--</div><div id="gArrow" aria-label="혈당 추세 화살표" style="width:clamp(76px,20vw,116px);height:clamp(76px,20vw,116px);flex:0 0 auto;border:8px solid currentColor;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:clamp(58px,15vw,88px);line-height:1;font-weight:1000;-webkit-text-stroke:4px currentColor;paint-order:stroke fill;text-shadow:0 0 3px currentColor">→</div></div><div id="gStatus" style="font-size:20px;margin-top:8px">화면에서 혈당값을 찾는 중</div>';

    const buttonWrap = document.createElement("div");
    buttonWrap.id = "gBtnBox";
    buttonWrap.style.cssText = "position:fixed;top:calc(42% + 150px);left:50%;transform:translateX(-50%);z-index:2147483647;width:94vw;max-width:720px";
    buttonWrap.innerHTML = '<div style="display:flex;gap:8px"><button id="gBtn" type="button" style="flex:1;padding:15px 8px;border:0;border-radius:18px;background:#90caf9;color:#0d2538;font-size:19px;font-weight:800;box-shadow:0 8px 22px #0006">소리 잠시 끄기 (30분)</button><button id="gDiagBtn" type="button" style="flex:1;padding:15px 8px;border:0;border-radius:18px;background:#dcedc8;color:#234018;font-size:19px;font-weight:800;box-shadow:0 8px 22px #0006">화살표 진단</button></div>';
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
            // 원 테두리(반지름 약 8)는 제외하고 내부 화살표만 분석
            if (radius > 3 && radius < 7.65 && radius > best) {
              best = radius;
              tip = {x:dx, y:dy};
            }
          }
        }
        if (!tip || best < 4) return null;
        // 현재 경로 분석값은 화살촉이 아니라 반대편 꼬리(축 끝)를 잡으므로 180도 반전한다.
        const angle = Math.atan2(-tip.y, -tip.x) * 180 / Math.PI;
        if (angle >= -22.5 && angle < 22.5) return "안정적으로 유지 중입니다.";
        if (angle >= -67.5 && angle < -22.5) return "상승 중입니다.";
        if (angle >= -112.5 && angle < -67.5) return "급상승 중입니다.";
        if (angle >= 22.5 && angle < 67.5) return "하락 중입니다.";
        if (angle >= 67.5 && angle < 112.5) return "급하락 중입니다.";
        if (angle >= 157.5 || angle < -157.5) return "안정적으로 유지 중입니다.";
        if (angle >= 112.5 && angle < 157.5) return "급하락 중입니다.";
        return "상승 중입니다.";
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
      if (/↑|↗|⬆|⇧/.test(text)) return "상승 중입니다.";
      if (/↓|↘|⬇|⇩/.test(text)) return "하락 중입니다.";
      if (/→|➡|⟶/.test(text)) return "안정적으로 유지 중입니다.";
      return null;
    };

    // 화살표가 SVG가 아닌 CSS/이미지 아이콘일 경우를 위해 주변 DOM 구조를 수집한다.
    const collectArrowDiagnostics = anchor => {
      if (!anchor) return "혈당 숫자 요소를 찾지 못했습니다.";
      const found = new Set();
      let root = anchor;
      for (let i = 0; i < 5 && root; i++, root = root.parentElement) {
        found.add(root);
        if (root.parentElement) {
          found.add(root.parentElement);
          for (const sibling of root.parentElement.children) found.add(sibling);
        }
      }
      const center = anchor.getBoundingClientRect();
      const rows = [];
      for (const base of found) {
        const list = [base, ...(base.querySelectorAll ? base.querySelectorAll("*") : [])];
        for (const el of list) {
          if (!el || panel.contains(el) || buttonWrap.contains(el)) continue;
          const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
          if (!r || !r.width || !r.height) continue;
          if (Math.abs((r.left+r.right)/2-(center.left+center.right)/2)>145 ||
              Math.abs((r.top+r.bottom)/2-(center.top+center.bottom)/2)>95) continue;
          const cs = getComputedStyle(el);
          const attrs = Array.from(el.attributes || []).filter(a =>
            /^(class|id|role|aria-|data-|title|alt|style)$/i.test(a.name)
          ).map(a => a.name + "=" + a.value.slice(0,160)).join(" ");
          const pseudo = ["before","after"].map(which => {
            const p=getComputedStyle(el,"::"+which);
            return which+"{content:"+p.content+";transform:"+p.transform+";font:"+p.fontFamily+";display:"+p.display+"}";
          }).join(" ");
          let shape = "";
          if (el.tagName.toLowerCase()==="svg") shape=(el.outerHTML||"").slice(0,1200);
          rows.push({
            area: Math.round(r.width)+"x"+Math.round(r.height),
            tag: el.tagName.toLowerCase(),
            attrs,
            style: "display:"+cs.display+";position:"+cs.position+";transform:"+cs.transform+
              ";radius:"+cs.borderRadius+";font:"+cs.fontFamily+";content:"+cs.content,
            pseudo,
            shape
          });
        }
      }
      return "화살표 진단 결과 (혈당 숫자 주변 요소)\n" +
        rows.slice(0,45).map((x,i)=>"["+i+"] "+x.area+" "+x.tag+" "+x.attrs+
          "\n  "+x.style+"\n  "+x.pseudo+"\n  "+x.shape).join("\n");
    };

    const inNightWindow = () => {
      const h = new Date().getHours();
      return CFG.nightStart > CFG.nightEnd ? h >= CFG.nightStart || h < CFG.nightEnd : h >= CFG.nightStart && h < CFG.nightEnd;
    };
    const check = force => {
      const reading = readGlucose();
      if (!reading) { num.textContent = "--"; status.textContent = "혈당값을 찾을 수 없습니다"; syncButton(); return; }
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
      const changed = lastLabel === null || reading.label !== lastLabel || level.key !== lastKey || trendKey !== lastTrend;
      const nightMuted = inNightWindow() && !(CFG.allowLowAtNight && (level.key === "very-low" || level.key === "low"));
      const muted = remaining() > 0 || nightMuted;
      if (force || (!muted && changed)) {
        const numberSpeech = reading.label === "낮음" ? "혈당은 낮음입니다." : "현재 혈당은 " + reading.label + "입니다.";
        const alertSpeech = level.msg ? " " + level.msg : "";
        const trendSpeech = trendMessage ? " 화살표 방향은 " + trendMessage : "";
        speak(numberSpeech + alertSpeech + trendSpeech);
      }
      lastKey = level.key;
      lastLabel = reading.label;
      lastTrend = trendKey;
      syncButton();
    };
    const diagBtn = document.getElementById("gDiagBtn");
    diagBtn.addEventListener("click", async event => {
      event.stopPropagation();
      const reading = readGlucose();
      const report = collectArrowDiagnostics(reading && reading.element);
      try {
        await navigator.clipboard.writeText(report);
        alert("화살표 진단 정보가 복사됐어요. 이 대화창에 붙여넣어 주세요.");
      } catch (_) {
        window.prompt("아래 진단 정보를 복사해 이 대화창에 붙여넣어 주세요.", report);
      }
    });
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