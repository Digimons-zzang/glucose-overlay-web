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
    panel.innerHTML = '<div style="font-size:25px;margin-bottom:10px">혈당 모니터</div><div id="gNum" style="font-size:clamp(100px,28vw,190px);line-height:1.05">--</div><div id="gStatus" style="font-size:20px;margin-top:8px">화면에서 혈당값을 찾는 중</div><div id="gTrend" style="font-size:23px;margin-top:10px">변화 방향 확인 중</div>';

    const buttonWrap = document.createElement("div");
    buttonWrap.id = "gBtnBox";
    buttonWrap.style.cssText = "position:fixed;top:calc(42% + 150px);left:50%;transform:translateX(-50%);z-index:2147483647;width:94vw;max-width:720px";
    buttonWrap.innerHTML = '<button id="gBtn" type="button" style="width:100%;padding:18px;border:0;border-radius:22px;background:#90caf9;color:#0d2538;font-size:25px;font-weight:800;box-shadow:0 8px 22px #0006">소리 잠시 끄기 (30분)</button>';
    (document.body || document.documentElement).append(panel, buttonWrap);

    const num = document.getElementById("gNum");
    const status = document.getElementById("gStatus");
    const trendBox = document.getElementById("gTrend");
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
          if (n >= 40 && n <= 400) candidates.push({ value: n, label: String(n) });
        } else if (value === "HIGH" || value === "높음") {
          candidates.push({ value: 400, label: "400+" });
        } else if (value.toUpperCase() === "LOW" || value === "낮음") {
          candidates.push({ value: 40, label: "낮음" });
        }
      }
      return candidates.length ? candidates[0] : null;
    };
    const readTrend = () => {
      // Find the icon next to the latest glucose number, rather than unrelated arrows on the page.
      const numberNodes = [...document.querySelectorAll("td, [role='gridcell'], span, div")]
        .filter(el => !panel.contains(el) && !buttonWrap.contains(el) && el.children.length <= 2)
        .filter(el => {
          const raw = (el.innerText || el.textContent || "").trim();
          return raw.length >= 2 && raw.length <= 3 && [...raw].every(ch => ch >= "0" && ch <= "9");
        });
      const numberNode = numberNodes.find(el => {
        const n = Number((el.innerText || el.textContent || "").trim());
        return n >= 40 && n <= 400;
      });
      if (!numberNode) return null;

      const sources = [];
      let cur = numberNode;
      for (let depth = 0; cur && depth < 5; depth++, cur = cur.parentElement) {
        if (panel.contains(cur) || buttonWrap.contains(cur)) break;
        const siblings = cur.parentElement ? [...cur.parentElement.children] : [];
        for (const sib of [cur, ...siblings]) {
          if (sib === numberNode || sib.contains(numberNode)) continue;
          if (sib.matches?.("svg,img,[role='img'],i,[class*='arrow'],[class*='trend'],[class*='direction']") ||
              sib.querySelector?.("svg,img,[role='img'],i,[class*='arrow'],[class*='trend'],[class*='direction']")) {
            sources.push(sib);
          }
        }
      }

      const classify = raw => {
        const s = String(raw || "").toLowerCase();
        if (!s) return null;
        if (/double.?up|rapid.?up|up.?2|strong.?up|rise.?fast|급상승|상승화살표2/.test(s)) return { key:"rapid-up", arrow:"↑", msg:"혈당 급상승 중입니다." };
        if (/double.?down|rapid.?down|down.?2|strong.?down|fall.?fast|급하락|하락화살표2/.test(s)) return { key:"rapid-down", arrow:"↓", msg:"혈당 급하락 중입니다." };
        if (/arrow.?up|trend.?up|direction.?up|rising|increase|상승|올라/.test(s)) return { key:"up", arrow:"↗", msg:"혈당 상승 중입니다." };
        if (/arrow.?down|trend.?down|direction.?down|falling|decrease|하락|내려/.test(s)) return { key:"down", arrow:"↘", msg:"혈당 하락 중입니다." };
        if (/arrow.?right|trend.?flat|steady|stable|constant|유지|안정/.test(s)) return { key:"steady", arrow:"→", msg:"혈당 유지 중입니다." };
        const rotate = s.match(new RegExp("rotate\\\\(\\\\s*(-?\\\\d+(?:\\\\.\\\\d+)?)deg"));
        if (rotate) {
          const a = ((Number(rotate[1]) % 360) + 360) % 360;
          if (a >= 45 && a < 135) return { key:"down", arrow:"↓", msg:"혈당 하락 중입니다." };
          if (a >= 135 && a < 225) return { key:"left", arrow:"←", msg:"화살표가 왼쪽을 향하고 있습니다." };
          if (a >= 225 && a < 315) return { key:"up", arrow:"↑", msg:"혈당 상승 중입니다." };
          return { key:"steady", arrow:"→", msg:"혈당 유지 중입니다." };
        }
        return null;
      };

      for (const el of sources) {
        const nodes = [el, ...(el.querySelectorAll ? [...el.querySelectorAll("svg,img,[role='img'],i,*")] : [])].slice(0, 30);
        for (const node of nodes) {
          const attrs = ["aria-label","title","alt","class","id","data-direction","data-trend","name","transform","style"]
            .map(k => node.getAttribute?.(k) || "").join(" ");
          const pathData = [...(node.querySelectorAll?.("path") || [])].map(p => p.getAttribute("d") || "").join(" ");
          const info = [attrs, pathData].join(" ");
          const result = classify(info);
          if (result) return result;
          const computed = window.getComputedStyle?.(node);
          const transformed = computed ? classify(computed.transform + " " + computed.rotate) : null;
          if (transformed) return transformed;
        }
      }
      return null;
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
      const trend = readTrend();
      trendBox.textContent = trend ? trend.arrow + " " + trend.msg : "변화 방향을 읽을 수 없습니다";
      const changed = lastLabel === null || reading.label !== lastLabel || level.key !== lastKey || (trend && trend.key !== lastTrend);
      const nightMuted = inNightWindow() && !(CFG.allowLowAtNight && (level.key === "very-low" || level.key === "low"));
      const muted = remaining() > 0 || nightMuted;
      if (force || (!muted && changed)) {
        const numberSpeech = reading.label === "낮음" ? "혈당은 낮음입니다." : "현재 혈당은 " + reading.label + "입니다.";
        const alertSpeech = level.msg ? " " + level.msg : "";
        const trendSpeech = trend ? " " + trend.msg : "";
        speak(numberSpeech + alertSpeech + trendSpeech);
      }
      lastKey = level.key;
      lastLabel = reading.label;
      lastTrend = trend ? trend.key : "";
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