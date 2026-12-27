/* Indefecator — Universal Multi-Drop Predictor
 * Automatically discovers multi-drop catalogs on unknown gate sites by inspecting
 * already-loaded same-origin catalog scripts (db.js, kits.js, data.js, etc.)
 * and common JSON catalog endpoints (/api/drops, /drops.json) without eval.
 */
(() => {
  const CATALOG_SCRIPT_RE =
    /(?:^|\/)(?:db|kits?|drops?|data|catalog|resources?|skills?|prompts?|packs?|vault)\.js(?:[?#]|$)/i;
  const DROP_FILE_RE =
    /["']((?:https?:\/\/[^\s"'<>]+|\/?(?:kits?|drops?|files?|skills?|resources?|downloads?|assets?|packs?)\/[^\s"'<>]+)\.(?:zip|pdf|md|txt))["']/gi;
  const GITHUB_REPO_RE =
    /["'](https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[^\s"'<>]*)?)["']/gi;

  function humanizeSlug(raw) {
    return String(raw || "")
      .replace(/-[a-f0-9]{8,12}$/i, "")
      .replace(/\.(?:zip|pdf|md|txt)$/i, "")
      .replace(/(?:-guide|-tutorial|-kit|-playbook|-skill)$/i, (m) => ` ${m.slice(1)}`)
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function fileLabel(url) {
    if (/\.zip(?:[?#]|$)/i.test(url)) return "ZIP";
    if (/\.pdf(?:[?#]|$)/i.test(url)) return "PDF";
    if (/\.md(?:[?#]|$)/i.test(url)) return "MD";
    if (/\.txt(?:[?#]|$)/i.test(url)) return "TXT";
    if (/github\.com/i.test(url)) return "GitHub";
    return "Open";
  }

  function resolveUrl(raw, origin) {
    try {
      return new URL(raw, origin.endsWith("/") ? origin : `${origin}/`).href;
    } catch {
      return null;
    }
  }

  function groupKeyForUrl(urlStr) {
    try {
      const u = new URL(urlStr);
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts.length >= 3 && /^(?:kits?|drops?|files?|skills?|resources?|downloads?)$/i.test(parts[0])) {
        return parts[1].toLowerCase();
      }
      const base = (parts[parts.length - 1] || "").replace(/\.[a-z0-9]+$/i, "");
      return base
        .replace(/-[a-f0-9]{8,12}$/i, "")
        .replace(/(?:-guide|-tutorial|-kit|-download)$/i, "")
        .toLowerCase();
    } catch {
      return urlStr;
    }
  }

  /**
   * Pure parser: extracts grouped drops from raw JS/HTML text (zero eval).
   */
  function extractDropsFromText(text, origin) {
    if (!text || text.length > 500_000) return [];
    const groups = new Map(); // groupKey -> { title, links: Map(url -> label) }

    const addFile = (rawUrl) => {
      if (/\b(?:demo|preview|avatar|icon|logo|poster|font|style)\b/i.test(rawUrl)) return;
      const full = resolveUrl(rawUrl, origin);
      if (!full) return;
      const key = groupKeyForUrl(full);
      if (!key) return;
      if (!groups.has(key)) {
        groups.set(key, { title: humanizeSlug(key) || "Drop", links: new Map() });
      }
      const g = groups.get(key);
      if (!g.links.has(full)) g.links.set(full, fileLabel(full));
    };

    for (const m of text.matchAll(DROP_FILE_RE)) {
      addFile(m[1]);
    }

    // If few static files found, also check for multiple distinct GitHub repo links
    if (groups.size < 2) {
      for (const m of text.matchAll(GITHUB_REPO_RE)) {
        const full = m[1];
        if (/momochisoundpost\/indefecator/i.test(full)) continue;
        const parts = new URL(full).pathname.split("/").filter(Boolean);
        if (parts.length < 2) continue;
        const key = `${parts[0]}/${parts[1]}`.toLowerCase();
        if (!groups.has(key)) {
          groups.set(key, { title: humanizeSlug(parts[1]), links: new Map() });
        }
        groups.get(key).links.set(full, "GitHub");
      }
    }

    const drops = [];
    for (const g of groups.values()) {
      const links = Array.from(g.links.entries()).map(([url, label]) => ({ url, label }));
      if (links.length > 0) drops.push({ title: g.title, links });
    }
    return drops.slice(0, 40);
  }

  /**
   * Pure parser: extracts structured drops from JSON endpoints (/api/drops, /drops.json).
   */
  function extractDropsFromJson(data, origin) {
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data?.drops)
        ? data.drops
        : Array.isArray(data?.kits)
          ? data.kits
          : Array.isArray(data?.items)
            ? data.items
            : [];

    const drops = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const slug = item.slug || item.id || "";
      const title = item.title || item.name || humanizeSlug(slug);
      const links = [];

      const pushLink = (raw, explicitLabel) => {
        if (!raw) return;
        const full = resolveUrl(raw, origin);
        if (!full || links.some((x) => x.url === full)) return;
        links.push({ url: full, label: explicitLabel || fileLabel(full) });
      };

      if (Array.isArray(item.files)) {
        for (const f of item.files) pushLink(f && (f.href || f.url), f && f.label && f.label.length <= 16 ? f.label : null);
      }
      if (Array.isArray(item.links)) {
        for (const l of item.links) pushLink(typeof l === "string" ? l : (l && (l.href || l.url)), l && l.label);
      }
      pushLink(item.zipUrl || item.zip || item.file, null);
      pushLink(item.guide || item.pdf, "PDF");
      pushLink(item.url || item.href || item.link, null);
      if (!links.length && slug && /^https?:\/\//i.test(origin)) {
        // Common static skill zip pattern (e.g. /skills/<slug>.zip)
        if (item.postId || item.setup) {
          pushLink(`/skills/${slug}.zip`, "ZIP");
        }
      }

      if (title && links.length > 0) {
        drops.push({ title: String(title).slice(0, 80), links });
      }
    }
    return drops.slice(0, 40);
  }

  /**
   * Runtime universal predictor: inspects inline scripts, same-origin catalog scripts,
   * and common same-origin JSON catalog paths on high-confidence gate pages.
   */
  async function predictMultiDrops(doc, pageUrl) {
    let origin;
    try {
      origin = new URL(pageUrl || location.href).origin;
    } catch {
      return [];
    }

    // 1. Scan inline scripts already in the DOM
    const scripts = Array.from(doc.scripts || doc.querySelectorAll("script") || []);
    for (const s of scripts) {
      if (s.src) continue;
      const found = extractDropsFromText(s.textContent || "", origin);
      if (found.length >= 2) return found;
    }

    // 2. Fetch up to 2 same-origin catalog scripts already loaded by the page (cache hit)
    const externalCatalogUrls = [];
    for (const s of scripts) {
      if (!s.src) continue;
      try {
        const u = new URL(s.src, origin);
        if (u.origin === origin && CATALOG_SCRIPT_RE.test(u.pathname)) {
          externalCatalogUrls.push(u.href);
        }
      } catch {
        // ignore
      }
    }

    for (const url of externalCatalogUrls.slice(0, 2)) {
      try {
        const resp = await fetch(url, { cache: "force-cache", credentials: "same-origin" });
        if (!resp.ok) continue;
        const text = await resp.text();
        const found = extractDropsFromText(text, origin);
        if (found.length >= 2) return found;
      } catch {
        // ignore network errors
      }
    }

    // 3. Probe common same-origin JSON catalog endpoints
    for (const ep of ["/api/drops", "/drops.json"]) {
      try {
        const resp = await fetch(`${origin}${ep}`, { credentials: "same-origin" });
        if (!resp.ok) continue;
        const ct = resp.headers.get("content-type") || "";
        if (!ct.includes("json")) continue;
        const json = await resp.json();
        const found = extractDropsFromJson(json, origin);
        if (found.length >= 2) return found;
      } catch {
        // ignore 404/network errors
      }
    }

    return [];
  }

  const api = {
    predictMultiDrops,
    extractDropsFromText,
    extractDropsFromJson
  };
  globalThis.__INDEFECATOR__ = globalThis.__INDEFECATOR__ || {};
  globalThis.__INDEFECATOR__.predictor = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
