/* Indefecator — Heuristic Gate Detector
 * Pure scoring engine usable in both browser content scripts and Node tests.
 */
(() => {
  const NATIVE_EXCLUDED_HOSTS = new Set([
    "x.com",
    "twitter.com",
    "t.co",
    "google.com",
    "github.com",
    "gitlab.com",
    "stackoverflow.com",
    "reddit.com",
    "youtube.com",
    "wikipedia.org",
    "localhost"
  ]);

  const PRIORITY_HOST_SUFFIXES = [
    ".deed.page",
    ".pages.dev",
    ".vercel.app",
    ".netlify.app",
    ".workers.dev",
    ".surge.sh",
    ".web.app"
  ];

  const IGNORED_HANDLES = new Set([
    "home",
    "intent",
    "share",
    "search",
    "explore",
    "notifications",
    "messages",
    "settings",
    "compose",
    "i",
    "tos",
    "privacy"
  ]);

  const STATUS_URL_RE =
    /https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{5,25})/i;
  const STATUS_HINT_RE = /(?:x\.com|twitter\.com)\/(?:[^\s"'<>]*\/status|[A-Za-z0-9_]{1,15}\/\.\.\.)/i;
  const PASTE_HINT_RE =
    /(?:paste|enter|drop|submit)[\s\S]{0,40}(?:post|tweet|x|status)[\s\S]{0,24}link|(?:post|tweet)\s+link/i;
  const FOLLOW_UNLOCK_RE =
    /(?:follow|followed)[\s\S]{0,120}(?:unlock|drop|vault|free|verify|continue|next step|resources)/i;
  const COPY_UNLOCK_RE =
    /(?:copy(?:\s+its)?\s+link|paste\s+it\s+here)[\s\S]{0,160}(?:unlock|verify|download|continue)/i;

  function normalizeHost(hostname) {
    return String(hostname || "").replace(/^www\./i, "").toLowerCase();
  }

  function isExcludedHost(hostname) {
    const h = normalizeHost(hostname);
    if (!h) return true;
    for (const ex of NATIVE_EXCLUDED_HOSTS) {
      if (h === ex || h.endsWith(`.${ex}`)) return true;
    }
    return false;
  }

  function isPriorityHost(hostname, customSuffixes) {
    const h = normalizeHost(hostname);
    const list = Array.isArray(customSuffixes) && customSuffixes.length ? customSuffixes : PRIORITY_HOST_SUFFIXES;
    return list.some((suffix) => h.endsWith(suffix));
  }

  function isSocialUrl(urlStr) {
    try {
      const u = new URL(urlStr, "https://example.invalid");
      const h = u.hostname.replace(/^(www\.|mobile\.)/i, "").toLowerCase();
      return h === "x.com" || h === "twitter.com" || h === "t.co";
    } catch {
      return false;
    }
  }

  function extractHandleFromUrl(urlStr) {
    if (!urlStr) return null;
    try {
      const u = new URL(urlStr, "https://x.com");
      const h = u.hostname.replace(/^(www\.|mobile\.)/i, "").toLowerCase();
      if (h !== "x.com" && h !== "twitter.com") return null;

      if (u.pathname.startsWith("/intent/")) {
        const sn = u.searchParams.get("screen_name");
        if (sn && /^[A-Za-z0-9_]{1,15}$/.test(sn)) return sn;
      }

      const parts = u.pathname.split("/").filter(Boolean);
      if (parts.length >= 1) {
        const candidate = parts[0];
        if (/^[A-Za-z0-9_]{1,15}$/.test(candidate) && !IGNORED_HANDLES.has(candidate.toLowerCase())) {
          return candidate;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  function isHiddenElement(el) {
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

  function extractStatusUrlFromNode(node) {
    if (!node) return null;
    const href = (typeof node.getAttribute === "function" ? node.getAttribute("href") : null) || node.href || "";
    const m = href.match(STATUS_URL_RE);
    return m ? { url: `https://x.com/${m[1]}/status/${m[2]}`, handle: m[1] } : null;
  }

  /**
   * Computes a confidence score and extracted hints from a document-like object.
   * Accepts a real DOM `Document` or a lightweight test mock.
   */
  function analyzeDocument(doc, pageUrl, options = {}) {
    const { rules = null, siteRule = null } = options;
    const urlObj = (() => {
      try {
        return new URL(pageUrl || (doc.location && doc.location.href) || "https://example.invalid");
      } catch {
        return null;
      }
    })();

    const hostname = urlObj ? urlObj.hostname : "";
    if (isExcludedHost(hostname)) {
      return {
        excluded: true,
        score: 0,
        level: "none",
        reasons: ["excluded_host"],
        exactStatusUrl: null,
        handles: [],
        followLinks: 0,
        statusInputs: 0,
        hiddenDestLinks: 0
      };
    }

    let score = 0;
    const reasons = [];
    const handles = new Set();
    let exactStatusUrl = null;
    let fallbackStatusUrl = null;
    let followLinks = 0;
    let statusInputs = 0;
    let hiddenDestLinks = 0;

    // 0. Prioritize explicit siteRule fixedPostUrl / postUrlsBySlug, then gate post link selectors
    if (siteRule) {
      let rulePostUrl = siteRule.fixedPostUrl || null;
      if (!rulePostUrl && siteRule.postUrlsBySlug && urlObj) {
        const slug = urlObj.pathname.replace(/^\/+|\/+$/g, "").split("/")[0].toLowerCase();
        if (slug && siteRule.postUrlsBySlug[slug]) {
          rulePostUrl = siteRule.postUrlsBySlug[slug];
        }
      }
      if (rulePostUrl) {
        const rm = String(rulePostUrl).match(STATUS_URL_RE);
        if (rm) {
          exactStatusUrl = `https://x.com/${rm[1]}/status/${rm[2]}`;
          handles.add(rm[1]);
        }
      }
    }

    const prioritySelectors = [];
    if (siteRule && siteRule.postLinkSelector) prioritySelectors.push(siteRule.postLinkSelector);
    prioritySelectors.push(
      '#open-post-link',
      'a#post',
      '#gate a[href*="/status/"]',
      'form a[href*="/status/"]',
      '[role="dialog"] a[href*="/status/"]'
    );
    if (!exactStatusUrl && typeof doc.querySelector === "function") {
      for (const sel of prioritySelectors) {
        try {
          const hit = extractStatusUrlFromNode(doc.querySelector(sel));
          if (hit) {
            exactStatusUrl = hit.url;
            handles.add(hit.handle);
            break;
          }
        } catch {
          // ignore invalid custom selector
        }
      }
    }

    const links = Array.from(doc.querySelectorAll("a[href]"));
    for (const a of links) {
      const href = a.getAttribute("href") || a.href || "";
      if (!href) continue;

      const statusMatch = href.match(STATUS_URL_RE);
      if (statusMatch) {
        const normalized = `https://x.com/${statusMatch[1]}/status/${statusMatch[2]}`;
        const aid = (a.id || "").toLowerCase();
        if (!exactStatusUrl && (aid === "open-post-link" || aid === "post")) {
          exactStatusUrl = normalized;
          handles.add(statusMatch[1]);
        } else if (!fallbackStatusUrl) {
          fallbackStatusUrl = normalized;
        }
        handles.add(statusMatch[1]);
      }

      if (/https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/(?:intent\/follow|[^/?#]+\?[^\s"'<>]*_intent=follow)/i.test(href)) {
        followLinks += 1;
        const h = extractHandleFromUrl(href);
        if (h) handles.add(h);
      } else if (isSocialUrl(href)) {
        const h = extractHandleFromUrl(href);
        if (h) handles.add(h);
      }
    }

    if (followLinks > 0) {
      score += 3;
      reasons.push(`x_follow_intent:${followLinks}`);
    }

    const inputs = Array.from(
      doc.querySelectorAll('input[type="url"], input[inputmode="url"], input[type="text"], input:not([type]), textarea')
    );
    for (const inp of inputs) {
      const meta = [
        inp.getAttribute("placeholder") || "",
        inp.getAttribute("aria-label") || "",
        inp.getAttribute("name") || "",
        inp.getAttribute("id") || ""
      ].join(" ");

      const phMatch = meta.match(STATUS_URL_RE);
      if (phMatch && !exactStatusUrl) {
        exactStatusUrl = `https://x.com/${phMatch[1]}/status/${phMatch[2]}`;
        handles.add(phMatch[1]);
      } else {
        const handlePlaceholder = meta.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})\//i);
        if (handlePlaceholder && !IGNORED_HANDLES.has(handlePlaceholder[1].toLowerCase())) {
          handles.add(handlePlaceholder[1]);
        }
      }

      if (STATUS_HINT_RE.test(meta) || PASTE_HINT_RE.test(meta)) {
        statusInputs += 1;
      }
    }

    if (statusInputs > 0) {
      score += 3;
      reasons.push(`status_url_input:${statusInputs}`);
    }

    const bodyText = (doc.body && (doc.body.innerText || doc.body.textContent)) || "";

    if (followLinks === 0 && handles.size > 0 && FOLLOW_UNLOCK_RE.test(bodyText)) {
      score += 2;
      reasons.push("follow_unlock_pattern");
    }

    if (COPY_UNLOCK_RE.test(bodyText)) {
      score += 1;
      reasons.push("copy_unlock_text");
    }

    // Check hidden containers holding non-social destination links
    const hiddenNodes = Array.from(
      doc.querySelectorAll('[hidden], .hidden, .step, .tools, .hub-button, [style*="display:none"], [style*="display: none"], #watch, #dest, #s2, #s3, #step2, #step3')
    );
    for (const node of hiddenNodes) {
      if (!isHiddenElement(node)) continue;
      const innerLinks = node.tagName === "A" ? [node] : Array.from(node.querySelectorAll ? node.querySelectorAll("a[href]") : []);
      for (const a of innerLinks) {
        const href = a.getAttribute("href") || a.href || "";
        if (!/^https?:\/\//i.test(href)) continue;
        if (isSocialUrl(href)) continue;
        if (/(?:^|\.)deed\.page$/i.test((() => { try { return new URL(href).hostname; } catch { return ""; } })())) continue;
        hiddenDestLinks += 1;
      }
    }

    if (hiddenDestLinks > 0 && (followLinks > 0 || statusInputs > 0 || handles.size > 0)) {
      score += 2;
      reasons.push(`hidden_dest_links:${hiddenDestLinks}`);
    }

    // Priority bump for throwaway static hosts commonly used for X slop drops
    const prioritySuffixes = rules && Array.isArray(rules.priorityHosts) ? rules.priorityHosts : PRIORITY_HOST_SUFFIXES;
    if (isPriorityHost(hostname, prioritySuffixes) && (followLinks > 0 || statusInputs > 0 || handles.size > 0 || hiddenDestLinks > 0)) {
      score += 2;
      reasons.push(`priority_host:${normalizeHost(hostname)}`);
    }

    if (siteRule) {
      score += 5;
      reasons.push(`site_rule:${siteRule.id || "matched"}`);
    }

    // Explicit data-gate="closed" attribute (e.g. CSS-hidden .site containers)
    if (
      doc.documentElement &&
      typeof doc.documentElement.getAttribute === "function" &&
      doc.documentElement.getAttribute("data-gate") === "closed"
    ) {
      score += 3;
      reasons.push("data_gate_closed");
    }

    // Dynamic multi-step gates (e.g. opusuncensored.web.app) keep Step 2/3 inside
    // inline <script> strings and only render them after clicking "Unlock everything".
    const scripts = Array.from(doc.scripts || doc.querySelectorAll("script") || []);
    let scriptHasFollowIntent = false;
    let scriptHasStatusGate = false;
    let scriptHasStepWording = false;

    for (const s of scripts) {
      if (s.src) continue;
      const text = s.textContent || "";
      if (!text || text.length > 300_000) continue;

      if (/(?:x\.com|twitter\.com)\/intent\/follow/i.test(text)) {
        scriptHasFollowIntent = true;
      }
      if (/(?:x\.com|twitter\.com)\/[A-Za-z0-9_]{1,15}\/status/i.test(text)) {
        scriptHasStatusGate = true;
      }
      if (/(?:copy\s+the\s+post\s+link|i\s+followed,?\s*unlock|visit\s+(?:my\s+|the\s+)?profile|paste\s+(?:the\s+)?(?:post|tweet)\s+link)/i.test(text)) {
        scriptHasStepWording = true;
      }

      if (!exactStatusUrl) {
        const sm = text.match(STATUS_URL_RE);
        if (sm) {
          exactStatusUrl = `https://x.com/${sm[1]}/status/${sm[2]}`;
          handles.add(sm[1]);
        }
      }
      const intentMatch = text.match(/(?:x\.com|twitter\.com)\/intent\/follow\?[^\s"'<>]*screen_name=([A-Za-z0-9_]{1,15})/i);
      if (intentMatch) handles.add(intentMatch[1]);

      // Extract bare Twitter snowflake status IDs embedded in inline script maps/arrays
      // (e.g. {"2136123456789012345": { ... }} on static single-file drop sites like imflorence.xyz/source/)
      if (!exactStatusUrl) {
        const idMatches = text.match(/["']([12]\d{17,19})["']/g);
        if (idMatches && idMatches.length) {
          const ids = idMatches
            .map((m) => m.slice(1, -1))
            .sort((a, b) => (b.length - a.length) || b.localeCompare(a));
          const handle = Array.from(handles)[0] || "i";
          exactStatusUrl = `https://x.com/${handle}/status/${ids[0]}`;
        }
      }
    }

    if (followLinks === 0 && scriptHasFollowIntent) {
      score += 3;
      reasons.push("script_x_follow_intent");
    }
    if (statusInputs === 0 && scriptHasStatusGate && scriptHasStepWording) {
      score += 3;
      reasons.push("script_status_gate");
    } else if (scriptHasStepWording) {
      score += 1;
      reasons.push("script_gate_wording");
    }

    if (!exactStatusUrl && fallbackStatusUrl) {
      exactStatusUrl = fallbackStatusUrl;
    }

    const level = score >= 5 ? "high" : score >= 2 ? "medium" : "none";

    return {
      excluded: false,
      score,
      level,
      reasons,
      exactStatusUrl,
      handles: Array.from(handles),
      followLinks,
      statusInputs,
      hiddenDestLinks
    };
  }

  const PLACEHOLDER_SCAM_RE =
    /(?:replace\s+the\s+placeholders|add\s+remaining\s+sites|your\s+(?:real\s+)?(?:site\s+)?links?\s+here|\badd\s+link\b)/i;

  function detectPlaceholderScam(doc) {
    if (!doc || typeof doc.querySelectorAll !== "function") return null;
    const containers = Array.from(
      doc.querySelectorAll('#unlocked, .unlocked, #s2, #s3, #step3, #dest, [hidden], .hidden')
    );
    for (const node of containers) {
      const text = (node.innerText || node.textContent || "").trim();
      if (!text || !PLACEHOLDER_SCAM_RE.test(text)) continue;
      const anchors = Array.from(node.querySelectorAll ? node.querySelectorAll("a[href]") : []);
      let deadLinks = 0;
      let realLinks = 0;
      for (const a of anchors) {
        const href = (a.getAttribute("href") || a.href || "").trim();
        if (!href || href === "#" || /^javascript:/i.test(href)) {
          deadLinks += 1;
        } else if (/^https?:\/\//i.test(href) && !isSocialUrl(href)) {
          realLinks += 1;
        }
      }
      if (deadLinks > 0 && realLinks === 0) {
        return {
          title: "Dead-end clickbait detected",
          message: "This link leads to nowhere, close this tab and report the tweet as spam",
          detail: "The hidden unlocked section only contains unedited placeholder links (#) and zero real destinations."
        };
      }
    }
    return null;
  }
  const api = {
    analyzeDocument,
    detectPlaceholderScam,
    extractHandleFromUrl,
    isExcludedHost,
    isPriorityHost,
    isSocialUrl,
    STATUS_URL_RE
  };

  globalThis.__INDEFECATOR__ = globalThis.__INDEFECATOR__ || {};
  globalThis.__INDEFECATOR__.detector = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
