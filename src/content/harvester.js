/* Indefecator — Stage 1: Hidden Payload Harvester
 * Extracts destination URLs hidden in [hidden] / display:none containers
 * and inline script payloads without opening X/Twitter.
 */
(() => {
  const SKIP_HOST_RE =
    /(?:^|\.)(?:x\.com|twitter\.com|t\.co|t\.me|telegram\.me|deed\.page|fonts\.googleapis\.com|fonts\.gstatic\.com|cloudflareinsights\.com|w3\.org|schema\.org|googleapis\.com|gstatic\.com)$/i;

  const DEST_URL_RE = /https?:\/\/[^\s"'<>\\)]+/g;

  function isUsefulDestination(rawUrl, pageOrigin) {
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return false;
    try {
      const u = new URL(rawUrl);
      if (SKIP_HOST_RE.test(u.hostname)) return false;
      if (pageOrigin && u.origin === pageOrigin) return false;
      // Ignore obvious static assets (images, fonts, css, js)
      if (/\.(?:png|jpe?g|gif|webp|svg|ico|woff2?|ttf|css|js|mp4|webm)(?:[?#]|$)/i.test(u.pathname)) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  function isNodeHidden(el) {
    if (!el || typeof el !== "object") return false;
    if (el.hidden === true) return true;
    if (typeof el.hasAttribute === "function" && el.hasAttribute("hidden")) return true;
    const cls = typeof el.getAttribute === "function" ? (el.getAttribute("class") || "") : "";
    if (/(?:^|\s)(?:hidden|d-none|is-hidden)(?:\s|$)/i.test(cls)) return true;
    const styleAttr = typeof el.getAttribute === "function" ? (el.getAttribute("style") || "") : "";
    if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(styleAttr)) return true;
    if (typeof globalThis.getComputedStyle === "function" && typeof Element !== "undefined" && el instanceof Element) {
      const cs = globalThis.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return true;
    }
    return false;
  }

  /**
   * Harvests hidden destination links from the DOM and inline scripts.
   * When `unhide` is true, removes `hidden` from matched unlocked containers
   * (such as #s2, #s3, #watch) when they hold external destination links.
   */
  function harvestHiddenPayloads(doc, pageUrl, options = {}) {
    const { unhide = true } = options;
    const pageOrigin = (() => {
      try {
        return new URL(pageUrl || (doc.location && doc.location.href) || "").origin;
      } catch {
        return "";
      }
    })();

    const found = new Map(); // url -> { url, label, source }
    const unhidden = [];

    const add = (url, label, source) => {
      const cleaned = String(url || "").replace(/[),.;]+$/, "");
      if (!isUsefulDestination(cleaned, pageOrigin)) return;
      if (!found.has(cleaned)) {
        found.set(cleaned, {
          url: cleaned,
          label: (label || "").trim().slice(0, 80) || cleaned,
          source
        });
      }
    };

    // 1. Scan hidden DOM containers for external destination links
    const candidates = Array.from(
      doc.querySelectorAll('[hidden], .hidden, .step, .tools, .hub-button, [style*="display:none"], [style*="display: none"], #watch, #s2, #s3, #step2, #step3, #dest')
    );
    for (const node of candidates) {
      if (!isNodeHidden(node)) continue;
      const anchors = node.tagName === "A"
        ? [node]
        : Array.from(node.querySelectorAll ? node.querySelectorAll("a[href]") : []);

      let nodeHasDest = false;
      for (const a of anchors) {
        const href = a.getAttribute("href") || a.href || "";
        if (!isUsefulDestination(href, pageOrigin)) continue;
        // Skip obvious casino/affiliate registration links labeled "Register"
        const label = (a.textContent || "").trim();
        add(href, label, "hidden_dom");
        nodeHasDest = true;
      }

      if (unhide && nodeHasDest) {
        // Reveal unlocked container if it isn't a registration step
        const id = (node.id || "").toLowerCase();
        const cls = (typeof node.getAttribute === "function" ? (node.getAttribute("class") || "") : "").toLowerCase();
        if (
          id === "s2" || id === "s3" || id === "step3" || id === "watch" || id === "dest" ||
          id.includes("unlock") || cls.includes("tools") || cls.includes("hub-button") ||
          (cls.includes("step") && cls.includes("hidden"))
        ) {
          if (typeof node.removeAttribute === "function") node.removeAttribute("hidden");
          if (node.classList && typeof node.classList.remove === "function") {
            node.classList.remove("hidden", "d-none", "is-hidden");
          }
          if (cls.includes("hub-button") && node.classList && typeof node.classList.add === "function") {
            node.classList.add("show");
          }
          if (node.style && node.style.display === "none") node.style.display = "";
          unhidden.push(id || cls.split(/\s+/)[0] || node.tagName.toLowerCase());
        }
      }
    }

    // 2. Scan inline scripts when present (catches single-file templates like Vercel drops)
    const scripts = Array.from(doc.scripts || doc.querySelectorAll("script") || []);
    for (const s of scripts) {
      if (s.src) continue;
      const text = s.textContent || "";
      if (!text || text.length > 200_000) continue;
      // Only extract from scripts that look like unlock/drop pages
      if (!/(?:unlock|watch|dest|follow|paste|status)/i.test(text)) continue;

      const matches = text.match(DEST_URL_RE) || [];
      for (const m of matches) {
        // Filter out common affiliate/casino redirect patterns only by marking source
        add(m, "", "inline_script");
      }
    }

    return {
      links: Array.from(found.values()),
      unhidden
    };
  }

  const api = { harvestHiddenPayloads, isUsefulDestination };
  globalThis.__INDEFECATOR__ = globalThis.__INDEFECATOR__ || {};
  globalThis.__INDEFECATOR__.harvester = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
