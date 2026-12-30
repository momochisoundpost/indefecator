/* Indefecator — Minimal dark top bar & Drop Picker modal. Pure sans-serif.
 * Hardened: no static DOM id/class on the host element and closed Shadow DOM
 * so page scripts cannot fingerprint or query the UI.
 */
(() => {
  let hostEl = null;
  let shadowRoot = null;
  let pickerHostEl = null;
  let pickerShadow = null;
  let confirmHostEl = null;
  let confirmShadow = null;
  let activeConfirmCleanup = null;

  function formatDisplayUrl(rawUrl) {
    try {
      const u = new URL(rawUrl);
      const path = (u.pathname === "/" ? "" : u.pathname) + u.search;
      return `${u.hostname.replace(/^www\./i, "")}${path}`;
    } catch {
      return String(rawUrl || "");
    }
  }

  /**
   * Pure countdown + real-user-interaction cancellation controller.
   * Testable in Node without a browser DOM.
   */
  function createSkipTimerController(config, callbacks = {}) {
    const totalSec = Math.max(1, Math.round(Number(config?.countdownSec) || 4));
    const cancelOnInteraction = config?.cancelOnInteraction !== false;
    const setIntervalFn = callbacks.setIntervalFn || globalThis.setInterval;
    const clearIntervalFn = callbacks.clearIntervalFn || globalThis.clearInterval;
    const onTick = callbacks.onTick || (() => {});
    const onNavigate = callbacks.onNavigate || (() => {});
    const onPause = callbacks.onPause || (() => {});

    let remaining = totalSec;
    let status = "running"; // "running" | "paused" | "cancelled" | "navigated"
    let timerId = null;

    function stopTimer() {
      if (timerId != null) {
        clearIntervalFn(timerId);
        timerId = null;
      }
    }

    function go(targetUrl) {
      if (status === "navigated") return;
      stopTimer();
      status = "navigated";
      onNavigate(targetUrl || config.url);
    }

    function pauseByInteraction(event, ignoredHosts = []) {
      if (!cancelOnInteraction || status !== "running") return false;
      if (event && event.isTrusted === false) return false;
      if (event) {
        const target = event.target;
        if (target && ignoredHosts.includes(target)) return false;
        if (typeof event.composedPath === "function") {
          const path = event.composedPath();
          if (Array.isArray(path) && ignoredHosts.some((h) => h && path.includes(h))) return false;
        }
      }
      stopTimer();
      status = "paused";
      onPause();
      return true;
    }

    function cancel() {
      if (status === "cancelled" || status === "navigated") return;
      stopTimer();
      status = "cancelled";
    }

    function start() {
      onTick(remaining, totalSec);
      timerId = setIntervalFn(() => {
        if (status !== "running") {
          stopTimer();
          return;
        }
        remaining -= 1;
        if (remaining <= 0) {
          remaining = 0;
          onTick(0, totalSec);
          go(config.url);
        } else {
          onTick(remaining, totalSec);
        }
      }, 1000);
    }

    return {
      start,
      go,
      pauseByInteraction,
      cancel,
      getState: () => ({ status, remaining, totalSec })
    };
  }

  function showSkipConfirm(config, options = {}) {
    const isActionMode = typeof options.onConfirm === "function";
    if (!document.body || !config || (!config.url && !isActionMode)) return null;

    if (typeof activeConfirmCleanup === "function") {
      activeConfirmCleanup();
      activeConfirmCleanup = null;
    }

    if (!confirmHostEl || !confirmHostEl.isConnected) {
      confirmHostEl = document.createElement("div");
      confirmHostEl.style.cssText = "all:initial;position:fixed;top:44px;right:16px;z-index:2147483647;";
      confirmShadow = confirmHostEl.attachShadow({ mode: "closed" });
      document.body.appendChild(confirmHostEl);
    }

    const root = confirmShadow;
    if (!root) return null;
    root.innerHTML = "";

    const style = document.createElement("style");
    style.textContent = `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      .card {
        width: 360px;
        max-width: calc(100vw - 32px);
        background: #1c1c23;
        color: #e6e6ec;
        border: 1px solid #383846;
        border-radius: 6px;
        font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        font-size: 12.5px;
        line-height: 1.4;
        overflow: hidden;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      }
      .hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 12px;
        background: #30303a;
        border-bottom: 1px solid #3c3c48;
      }
      .title { font-weight: 600; color: #f2f2f7; font-size: 13px; }
      .sub { font-size: 11px; color: #a8a8b6; margin-top: 1px; }
      .close {
        background: transparent;
        border: none;
        color: #c8c8d4;
        font-size: 18px;
        line-height: 1;
        padding: 2px 6px;
        cursor: pointer;
        border-radius: 3px;
      }
      .close:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
      .body { padding: 12px; display: flex; flex-direction: column; gap: 9px; }
      .reason { color: #d6d6e0; }
      .dest {
        padding: 6px 8px;
        background: #15151b;
        border: 1px solid #2f2f3b;
        border-radius: 4px;
        color: #8ab4ff;
        font-size: 11.5px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .timer-row { display: flex; flex-direction: column; gap: 5px; }
      .timer-text { font-size: 12px; color: #b8b8c6; }
      .timer-text.paused { color: #fbbf24; }
      .hint { font-size: 11px; color: #8c8c9c; }
      .bar-track {
        height: 3px;
        width: 100%;
        background: #2b2b36;
        border-radius: 2px;
        overflow: hidden;
      }
      .bar-fill {
        height: 100%;
        width: 100%;
        background: #22c55e;
        transition: width 0.25s linear;
      }
      .bar-fill.paused { background: #6b7280; }
      .actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        padding: 9px 12px;
        background: #22222b;
        border-top: 1px solid #2b2b35;
      }
      button.btn {
        padding: 5px 10px;
        border-radius: 3px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        border: 1px solid transparent;
      }
      button.primary { background: #15803d; color: #ffffff; }
      button.primary:hover { background: #166534; }
      button.secondary { background: #2d2d39; color: #dce4f7; border-color: #404052; }
      button.secondary:hover { background: #383847; }
      button.stay { background: transparent; color: #b8b8c4; border-color: #3a3a48; margin-left: auto; }
      button.stay:hover { background: rgba(255, 255, 255, 0.06); color: #ffffff; }
    `;

    const card = document.createElement("div");
    card.className = "card";

    const hdr = document.createElement("div");
    hdr.className = "hdr";
    const hdrText = document.createElement("div");
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = config.label || "Skip funnel";
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = options.siteLabel || location.hostname;
    hdrText.appendChild(title);
    hdrText.appendChild(sub);

    const closeBtn = document.createElement("button");
    closeBtn.className = "close";
    closeBtn.type = "button";
    closeBtn.textContent = "×";
    closeBtn.title = "Cancel & close";
    hdr.appendChild(hdrText);
    hdr.appendChild(closeBtn);
    card.appendChild(hdr);

    const body = document.createElement("div");
    body.className = "body";

    if (config.reason) {
      const reasonEl = document.createElement("div");
      reasonEl.className = "reason";
      reasonEl.textContent = config.reason;
      body.appendChild(reasonEl);
    }

    if (config.url) {
      const destEl = document.createElement("div");
      destEl.className = "dest";
      destEl.title = config.url;
      destEl.textContent = `→ ${formatDisplayUrl(config.url)}`;
      body.appendChild(destEl);
    }

    const timerRow = document.createElement("div");
    timerRow.className = "timer-row";
    const timerText = document.createElement("div");
    timerText.className = "timer-text";
    const barTrack = document.createElement("div");
    barTrack.className = "bar-track";
    const barFill = document.createElement("div");
    barFill.className = "bar-fill";
    barTrack.appendChild(barFill);
    timerRow.appendChild(timerText);
    timerRow.appendChild(barTrack);

    if (config.cancelOnInteraction !== false) {
      const hint = document.createElement("div");
      hint.className = "hint";
      hint.textContent = "Click or type on the page to cancel auto-skip.";
      timerRow.appendChild(hint);
    }
    body.appendChild(timerRow);
    card.appendChild(body);

    const actions = document.createElement("div");
    actions.className = "actions";

    const skipBtn = document.createElement("button");
    skipBtn.className = "btn primary";
    skipBtn.type = "button";
    actions.appendChild(skipBtn);

    let secondaryBtn = null;
    if (config.secondaryUrl) {
      secondaryBtn = document.createElement("button");
      secondaryBtn.className = "btn secondary";
      secondaryBtn.type = "button";
      secondaryBtn.textContent = config.secondaryLabel || "Skip all";
      actions.appendChild(secondaryBtn);
    }

    const stayBtn = document.createElement("button");
    stayBtn.className = "btn stay";
    stayBtn.type = "button";
    stayBtn.textContent = config.stayLabel || "Stay";
    actions.appendChild(stayBtn);

    card.appendChild(actions);
    root.appendChild(style);
    root.appendChild(card);

    const interactionEvents = ["pointerdown", "keydown", "input", "paste"];
    const navigateFn = isActionMode
      ? () => {
          dismiss();
          options.onConfirm();
        }
      : (options.onNavigate || ((url) => location.assign(url)));
    const actionBase = config.actionLabel || (isActionMode ? "Sweep now" : "Skip now");

    let detachListeners = () => {};

    const controller = createSkipTimerController(config, {
      onTick: (remaining, total) => {
        timerText.textContent = remaining > 0
          ? `${isActionMode ? "Running automatically" : "Skipping automatically"} in ${remaining}s…`
          : (isActionMode ? "Running now…" : "Skipping now…");
        skipBtn.textContent = remaining > 0 ? `${actionBase} (${remaining}s)` : `${actionBase}…`;
        barFill.style.width = `${Math.max(0, Math.round((remaining / total) * 100))}%`;
      },
      onPause: () => {
        detachListeners();
        timerText.textContent = isActionMode
          ? "Auto-sweep paused (page interaction detected)."
          : "Auto-skip paused (page interaction detected).";
        timerText.classList.add("paused");
        barFill.classList.add("paused");
        skipBtn.textContent = actionBase;
      },
      onNavigate: (targetUrl) => {
        detachListeners();
        navigateFn(targetUrl);
      }
    });

    const handleInteraction = (e) => {
      controller.pauseByInteraction(e, [confirmHostEl, hostEl]);
    };

    if (config.cancelOnInteraction !== false) {
      for (const evt of interactionEvents) {
        document.addEventListener(evt, handleInteraction, { capture: true, passive: true });
      }
      detachListeners = () => {
        for (const evt of interactionEvents) {
          document.removeEventListener(evt, handleInteraction, { capture: true });
        }
      };
    }

    const dismiss = () => {
      controller.cancel();
      detachListeners();
      if (confirmHostEl) confirmHostEl.remove();
      confirmHostEl = null;
      confirmShadow = null;
      activeConfirmCleanup = null;
    };

    activeConfirmCleanup = () => {
      controller.cancel();
      detachListeners();
    };

    skipBtn.addEventListener("click", () => controller.go(config.url));
    if (secondaryBtn) {
      secondaryBtn.addEventListener("click", () => controller.go(config.secondaryUrl));
    }
    stayBtn.addEventListener("click", dismiss);
    closeBtn.addEventListener("click", dismiss);

    controller.start();
    return controller;
  }

  function showDropPicker(drops, siteLabel, onSelectDrop = null) {
    if (!document.body || !Array.isArray(drops) || drops.length === 0) return;

    if (!pickerHostEl || !pickerHostEl.isConnected) {
      pickerHostEl = document.createElement("div");
      pickerHostEl.style.cssText = "all:initial;position:fixed;top:44px;right:16px;z-index:2147483647;";
      pickerShadow = pickerHostEl.attachShadow({ mode: "closed" });
      document.body.appendChild(pickerHostEl);
    }

    const root = pickerShadow;
    if (!root) return;
    root.innerHTML = "";

    const style = document.createElement("style");
    style.textContent = `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      .card {
        width: 340px;
        max-width: calc(100vw - 32px);
        background: #1c1c23;
        color: #e6e6ec;
        border: 1px solid #383846;
        border-radius: 6px;
        font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        font-size: 12.5px;
        line-height: 1.35;
        overflow: hidden;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      }
      .hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 12px;
        background: #30303a;
        border-bottom: 1px solid #3c3c48;
      }
      .title { font-weight: 600; color: #f2f2f7; font-size: 13px; }
      .sub { font-size: 11px; color: #a8a8b6; margin-top: 1px; }
      .close {
        background: transparent;
        border: none;
        color: #c8c8d4;
        font-size: 18px;
        line-height: 1;
        padding: 2px 6px;
        cursor: pointer;
        border-radius: 3px;
      }
      .close:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
      .search-wrap { padding: 8px 10px; border-bottom: 1px solid #2b2b35; background: #22222b; }
      .search {
        width: 100%;
        padding: 6px 8px;
        background: #18181e;
        color: #f0f0f5;
        border: 1px solid #343442;
        border-radius: 4px;
        font-family: inherit;
        font-size: 12px;
      }
      .search:focus { outline: none; border-color: #4f8df7; }
      .list {
        max-height: 320px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
      }
      .row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 12px;
        border-bottom: 1px solid #272731;
      }
      .row:last-child { border-bottom: none; }
      .row:hover { background: #23232d; }
      .name { color: #ececf2; font-weight: 500; flex: 1; min-width: 0; }
      .btns { display: flex; gap: 5px; flex-shrink: 0; }
      a.dl {
        display: inline-block;
        padding: 4px 8px;
        background: #2563eb;
        color: #ffffff;
        text-decoration: none;
        border-radius: 3px;
        font-size: 11.5px;
        font-weight: 600;
      }
      a.dl:hover { background: #1d4ed8; }
      a.dl.alt { background: #2d2d39; color: #dce4f7; border: 1px solid #404052; }
      a.dl.alt:hover { background: #383847; }
      button.unlock-drop {
        padding: 4px 8px;
        background: #15803d;
        color: #ffffff;
        border: none;
        border-radius: 3px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
      }
      button.unlock-drop:hover { background: #166534; }
      .empty { padding: 16px; text-align: center; color: #90909e; }
    `;

    const card = document.createElement("div");
    card.className = "card";

    const hdr = document.createElement("div");
    hdr.className = "hdr";
    const hdrText = document.createElement("div");
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = `Pick a drop (${drops.length})`;
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = siteLabel || location.hostname;
    hdrText.appendChild(title);
    hdrText.appendChild(sub);

    const closeBtn = document.createElement("button");
    closeBtn.className = "close";
    closeBtn.type = "button";
    closeBtn.textContent = "×";
    closeBtn.title = "Close";
    closeBtn.addEventListener("click", () => {
      if (pickerHostEl) pickerHostEl.remove();
      pickerHostEl = null;
      pickerShadow = null;
    });
    hdr.appendChild(hdrText);
    hdr.appendChild(closeBtn);
    card.appendChild(hdr);

    const searchWrap = document.createElement("div");
    searchWrap.className = "search-wrap";
    const search = document.createElement("input");
    search.className = "search";
    search.type = "search";
    search.placeholder = "Filter drops...";
    searchWrap.appendChild(search);
    card.appendChild(searchWrap);

    const listEl = document.createElement("div");
    listEl.className = "list";
    card.appendChild(listEl);

    const renderRows = (q = "") => {
      const needle = q.trim().toLowerCase();
      const filtered = needle
        ? drops.filter((d) => (d.title || "").toLowerCase().includes(needle))
        : drops;
      listEl.innerHTML = "";
      if (!filtered.length) {
        const empty = document.createElement("div");
        empty.className = "empty";
        empty.textContent = "No matching drops.";
        listEl.appendChild(empty);
        return;
      }
      for (const drop of filtered) {
        const row = document.createElement("div");
        row.className = "row";
        const name = document.createElement("span");
        name.className = "name";
        name.textContent = drop.title;
        row.appendChild(name);

        const btns = document.createElement("div");
        btns.className = "btns";
        if (drop.unlockValue && typeof onSelectDrop === "function") {
          const uBtn = document.createElement("button");
          uBtn.className = "unlock-drop";
          uBtn.type = "button";
          uBtn.textContent = "Unlock";
          uBtn.title = "Unlock this drop in-page to view its setup instructions";
          uBtn.addEventListener("click", () => onSelectDrop(drop));
          btns.appendChild(uBtn);
        }
        (drop.links || []).forEach((item, idx) => {
          const a = document.createElement("a");
          a.className = (!drop.unlockValue && idx === 0) ? "dl" : "dl alt";
          a.href = item.url;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = item.label || "Open";
          btns.appendChild(a);
        });
        row.appendChild(btns);
        listEl.appendChild(row);
      }
    };

    search.addEventListener("input", () => renderRows(search.value));
    renderRows("");

    root.appendChild(style);
    root.appendChild(card);
  }

  function showBanner(links, statusText, options = {}) {
    const { drops = [], onSelectDrop = null, skipRedirect = null, onReopenSkip = null } = options;
    if (!document.body || (!links?.length && !statusText && !drops.length && !skipRedirect)) return;

    if (!hostEl || !hostEl.isConnected) {
      hostEl = document.createElement("div");
      hostEl.style.cssText = "all:initial;position:fixed;top:0;left:0;right:0;z-index:2147483647;";
      shadowRoot = hostEl.attachShadow({ mode: "closed" });
      document.body.prepend(hostEl);
    }

    const root = shadowRoot;
    if (!root) return;
    root.innerHTML = "";

    const style = document.createElement("style");
    style.textContent = `
      .bar {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        padding: 7px 12px;
        background: #1c1c23;
        color: #e6e6ec;
        border-bottom: 1px solid #30303a;
        font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        font-size: 12.5px;
        line-height: 1.3;
      }
      .tag { font-weight: 600; color: #f2f2f7; }
      .status { color: #b8b8c4; }
      .links { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
      a {
        color: #7ab0ff;
        text-decoration: none;
        max-width: 360px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      a:hover { text-decoration: underline; }
      .spacer { flex: 1; }
      .pick-btn {
        background: #2563eb;
        color: #ffffff;
        border: none;
        padding: 3px 10px;
        border-radius: 3px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .pick-btn:hover { background: #1d4ed8; }
      .close-btn {
        background: transparent;
        color: #c8c8d4;
        border: none;
        padding: 2px 6px;
        font-family: inherit;
        font-size: 16px;
        line-height: 1;
        cursor: pointer;
        border-radius: 3px;
      }
      .close-btn:hover { background: rgba(255, 255, 255, 0.08); color: #ffffff; }
    `;

    const bar = document.createElement("div");
    bar.className = "bar";

    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = "Indefecator";
    bar.appendChild(tag);

    if (statusText) {
      const msg = document.createElement("span");
      msg.className = "status";
      msg.textContent = statusText;
      bar.appendChild(msg);
    }

    if (skipRedirect && typeof onReopenSkip === "function") {
      const skipBarBtn = document.createElement("button");
      skipBarBtn.className = "pick-btn";
      skipBarBtn.type = "button";
      skipBarBtn.textContent = skipRedirect.label || "Skip funnel";
      skipBarBtn.addEventListener("click", () => onReopenSkip());
      bar.appendChild(skipBarBtn);
    }

    if (drops.length > 0) {
      const pickBtn = document.createElement("button");
      pickBtn.className = "pick-btn";
      pickBtn.type = "button";
      pickBtn.textContent = `Pick a drop (${drops.length})`;
      pickBtn.addEventListener("click", () => showDropPicker(drops, location.hostname, onSelectDrop));
      bar.appendChild(pickBtn);
    } else if (links && links.length) {
      const wrap = document.createElement("div");
      wrap.className = "links";
      for (const item of links.slice(0, 10)) {
        const a = document.createElement("a");
        a.href = item.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = item.label || item.url;
        wrap.appendChild(a);
      }
      if (links.length > 10) {
        const more = document.createElement("span");
        more.className = "status";
        more.textContent = `+${links.length - 10} more in popup`;
        wrap.appendChild(more);
      }
      bar.appendChild(wrap);
    }

    const spacer = document.createElement("span");
    spacer.className = "spacer";
    bar.appendChild(spacer);

    const closeBtn = document.createElement("button");
    closeBtn.className = "close-btn";
    closeBtn.type = "button";
    closeBtn.textContent = "×";
    closeBtn.title = "Dismiss";
    closeBtn.addEventListener("click", () => {
      if (hostEl) hostEl.remove();
      hostEl = null;
      shadowRoot = null;
    });
    bar.appendChild(closeBtn);

    root.appendChild(style);
    root.appendChild(bar);
  }

  function showWarningPopup(config, options = {}) {
    if (!document.body || !config) return;

    if (typeof activeConfirmCleanup === "function") {
      activeConfirmCleanup();
      activeConfirmCleanup = null;
    }

    if (!confirmHostEl || !confirmHostEl.isConnected) {
      confirmHostEl = document.createElement("div");
      confirmHostEl.style.cssText = "all:initial;position:fixed;top:44px;right:16px;z-index:2147483647;";
      confirmShadow = confirmHostEl.attachShadow({ mode: "closed" });
      document.body.appendChild(confirmHostEl);
    }

    const root = confirmShadow;
    if (!root) return;
    root.innerHTML = "";

    const style = document.createElement("style");
    style.textContent = `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      .card {
        width: 360px;
        max-width: calc(100vw - 32px);
        background: #1c1c23;
        color: #e6e6ec;
        border: 1px solid #7f1d1d;
        border-radius: 6px;
        font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        font-size: 12.5px;
        line-height: 1.45;
        overflow: hidden;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
      }
      .hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 12px;
        background: #45151a;
        border-bottom: 1px solid #7f1d1d;
      }
      .title { font-weight: 600; color: #fecaca; font-size: 13px; }
      .sub { font-size: 11px; color: #fca5a5; opacity: 0.85; margin-top: 1px; }
      .close {
        background: transparent;
        border: none;
        color: #fecaca;
        font-size: 18px;
        line-height: 1;
        padding: 2px 6px;
        cursor: pointer;
        border-radius: 3px;
      }
      .close:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
      .body { padding: 12px; display: flex; flex-direction: column; gap: 8px; }
      .msg { color: #f8f8fb; font-size: 13px; font-weight: 600; }
      .detail { color: #b8b8c6; font-size: 12px; }
      .actions {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 9px 12px;
        background: #22222b;
        border-top: 1px solid #2b2b35;
      }
      button.btn {
        padding: 5px 11px;
        border-radius: 3px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        border: 1px solid transparent;
      }
      button.danger { background: #b91c1c; color: #ffffff; }
      button.danger:hover { background: #991b1b; }
      button.dismiss { background: transparent; color: #b8b8c4; border-color: #3a3a48; margin-left: auto; }
      button.dismiss:hover { background: rgba(255, 255, 255, 0.06); color: #ffffff; }
    `;

    const card = document.createElement("div");
    card.className = "card";

    const hdr = document.createElement("div");
    hdr.className = "hdr";
    const hdrText = document.createElement("div");
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = config.title || "Dead-end clickbait detected";
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = options.siteLabel || location.hostname;
    hdrText.appendChild(title);
    hdrText.appendChild(sub);

    const closeBtn = document.createElement("button");
    closeBtn.className = "close";
    closeBtn.type = "button";
    closeBtn.textContent = "×";
    closeBtn.title = "Dismiss";
    hdr.appendChild(hdrText);
    hdr.appendChild(closeBtn);
    card.appendChild(hdr);

    const body = document.createElement("div");
    body.className = "body";
    const msg = document.createElement("div");
    msg.className = "msg";
    msg.textContent = config.message || "This link leads to nowhere, close this tab and report the tweet as spam";
    body.appendChild(msg);
    if (config.detail) {
      const det = document.createElement("div");
      det.className = "detail";
      det.textContent = config.detail;
      body.appendChild(det);
    }
    card.appendChild(body);

    const actions = document.createElement("div");
    actions.className = "actions";
    if (typeof options.onCloseTab === "function") {
      const closeTabBtn = document.createElement("button");
      closeTabBtn.className = "btn danger";
      closeTabBtn.type = "button";
      closeTabBtn.textContent = "Close tab";
      closeTabBtn.addEventListener("click", () => options.onCloseTab());
      actions.appendChild(closeTabBtn);
    }
    const dismissBtn = document.createElement("button");
    dismissBtn.className = "btn dismiss";
    dismissBtn.type = "button";
    dismissBtn.textContent = "Dismiss";
    actions.appendChild(dismissBtn);
    card.appendChild(actions);

    const dismiss = () => {
      if (confirmHostEl) confirmHostEl.remove();
      confirmHostEl = null;
      confirmShadow = null;
      activeConfirmCleanup = null;
    };
    dismissBtn.addEventListener("click", dismiss);
    closeBtn.addEventListener("click", dismiss);

    root.appendChild(style);
    root.appendChild(card);
  }

  const api = { showBanner, showDropPicker, showSkipConfirm, showWarningPopup, createSkipTimerController };
  globalThis.__INDEFECATOR__ = globalThis.__INDEFECATOR__ || {};
  globalThis.__INDEFECATOR__.banner = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
