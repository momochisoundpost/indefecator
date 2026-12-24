/* Runs in MAIN world at document_start.
 * Only suppresses window.open to X/Twitter while the content script
 * explicitly activates a short-lived sweep window via window.postMessage.
 */
(() => {
  if (globalThis.__INDEFECATOR_NEUTER_INSTALLED__) return;
  globalThis.__INDEFECATOR_NEUTER_INSTALLED__ = true;

  let suppressUntil = 0;
  const origOpen = globalThis.open;

  const isSocialUrl = (raw) => {
    if (!raw) return false;
    try {
      const u = new URL(String(raw), location.href);
      const h = u.hostname.replace(/^(www\.|mobile\.)/i, "").toLowerCase();
      return h === "x.com" || h === "twitter.com" || h === "t.co";
    } catch {
      return /(?:x\.com|twitter\.com|t\.co)/i.test(String(raw));
    }
  };

  globalThis.addEventListener("message", (event) => {
    if (event.source !== globalThis) return;
    const data = event.data;
    if (!data || !data.__indefecator) return;

    if (data.__indefecator === "suppress-popups") {
      const ms = Math.min(Math.max(Number(data.ms) || 3500, 0), 10000);
      suppressUntil = Date.now() + ms;
      return;
    }

    if (data.__indefecator === "simulate-tab-return") {
      // Fool "Follow the account, then come back here" gates that wait for
      // blur -> visibilitychange(hidden) -> visibilitychange(visible) -> focus.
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
      }, 150);
    }
  });

  if (typeof origOpen === "function") {
    globalThis.open = function (url, target, features) {
      if (Date.now() < suppressUntil && isSocialUrl(url)) {
        // Return a harmless stub so callers checking truthiness proceed.
        return { closed: true, focus() {}, close() {} };
      }
      return origOpen.call(this, url, target, features);
    };
  }
})();
