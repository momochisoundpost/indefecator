/* Indefecator — Minimal dark top bar & Drop Picker modal. Pure sans-serif.
 * Hardened: no static DOM id/class on the host element and closed Shadow DOM
 * so page scripts cannot fingerprint or query the UI.
 */
(() => {
  let hostEl = null;
  let shadowRoot = null;
  let pickerHostEl = null;
  let pickerShadow = null;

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
    const { drops = [], onSelectDrop = null } = options;
    if (!document.body || (!links?.length && !statusText && !drops.length)) return;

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

  const api = { showBanner, showDropPicker };
  globalThis.__INDEFECATOR__ = globalThis.__INDEFECATOR__ || {};
  globalThis.__INDEFECATOR__.banner = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
