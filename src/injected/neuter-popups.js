/* Runs in MAIN world at document_start.
 * Hardened: zero global properties added to window, opaque message opcodes,
 * and preserved window.open metadata.
 */
(() => {
  const MAGIC = 0x4b544e;
  const OP_SUPPRESS = 1;
  const OP_TAB_RETURN = 2;

  let suppressUntil = 0;
  const origOpen = globalThis.open;

  const isSocialUrl = (raw) => {
    if (!raw) return false;
    try {
      const u = new URL(String(raw), location.href);
      const h = u.hostname.replace(/^(www\.|mobile\.)/i, "").toLowerCase();
      return h === "x.com" || h === "twitter.com" || h === "t.co" || h === "t.me" || h === "telegram.me";
    } catch {
      return /(?:x\.com|twitter\.com|t\.co|t\.me|telegram\.me)/i.test(String(raw));
    }
  };

  globalThis.addEventListener("message", (event) => {
    if (event.source !== globalThis) return;
    const d = event.data;
    if (!Array.isArray(d) || d[0] !== MAGIC) return;

    if (d[1] === OP_SUPPRESS) {
      const ms = Math.min(Math.max(Number(d[2]) || 3500, 0), 10000);
      suppressUntil = Date.now() + ms;
      return;
    }

    if (d[1] === OP_TAB_RETURN) {
      const delay = Math.min(Math.max(Number(d[2]) || 150, 50), 10000);
      try {
        globalThis.dispatchEvent(new Event("blur"));
        document.dispatchEvent(new Event("visibilitychange"));
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          document.dispatchEvent(new Event("visibilitychange"));
          globalThis.dispatchEvent(new Event("focus"));
        } catch {
          // ignore
        }
      }, delay);
    }
  });

  globalThis.addEventListener("click", (event) => {
    if (Date.now() >= suppressUntil) return;
    const target = event.target && typeof event.target.closest === "function"
      ? event.target.closest("a[href]")
      : null;
    if (target && isSocialUrl(target.getAttribute("href") || target.href)) {
      event.preventDefault();
    }
  }, true);

  if (typeof origOpen === "function") {
    const wrappedOpen = function open(url, target, features) {
      if (Date.now() < suppressUntil && isSocialUrl(url)) {
        return { closed: true, focus() {}, close() {} };
      }
      return origOpen.call(this, url, target, features);
    };
    try {
      Object.defineProperty(wrappedOpen, "name", { value: "open" });
      Object.defineProperty(wrappedOpen, "length", { value: origOpen.length });
    } catch {
      // ignore non-configurable environments
    }
    globalThis.open = wrappedOpen;
  }
})();
