/* Indefecator — Minimal dark top bar matching the popup. Pure sans-serif. */
(() => {
  const BANNER_ID = "indefecator-banner-host";

  function showBanner(links, statusText) {
    if (!document.body || (!links?.length && !statusText)) return;
    let host = document.getElementById(BANNER_ID);
    if (!host) {
      host = document.createElement("div");
      host.id = BANNER_ID;
      host.style.cssText = "all:initial;position:fixed;top:0;left:0;right:0;z-index:2147483647;";
      document.body.prepend(host);
    }

    const root = host.shadowRoot || host.attachShadow({ mode: "open" });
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
      .tag {
        font-weight: 600;
        color: #f2f2f7;
      }
      .status {
        color: #b8b8c4;
      }
      .links {
        display: flex;
        gap: 10px;
        flex-wrap: wrap;
        align-items: center;
      }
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
      button {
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
      button:hover {
        background: rgba(255, 255, 255, 0.08);
        color: #ffffff;
      }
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

    if (links && links.length) {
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
    closeBtn.type = "button";
    closeBtn.textContent = "×";
    closeBtn.title = "Dismiss";
    closeBtn.addEventListener("click", () => host.remove());
    bar.appendChild(closeBtn);

    root.appendChild(style);
    root.appendChild(bar);
  }

  globalThis.__INDEFECATOR__ = globalThis.__INDEFECATOR__ || {};
  globalThis.__INDEFECATOR__.banner = { showBanner };
})();
