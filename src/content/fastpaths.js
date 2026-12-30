/* Indefecator — Stage 3: Dynamic Declarative Rules + Extensible Site Fast-Paths
 * Executes declarative site entries from rules/rules.json (synced from GitHub)
 * with built-in fallbacks for sites needing custom storage merging.
 */
(() => {
  function expandTemplate(str, ctx) {
    return String(str)
      .replace(/\$ORIGIN/g, ctx.origin)
      .replace(/\$SLUG/g, ctx.slug)
      .replace(/\$NOW/g, String(ctx.now));
  }

  function normalizePath(pathname) {
    return String(pathname || "/").replace(/\/+$/, "") || "/";
  }

  function matchSiteRule(urlObj, site) {
    if (!site || !site.host) return false;
    const host = urlObj.hostname.toLowerCase();
    const target = String(site.host).toLowerCase();
    const hostMatches = site.matchSubdomains
      ? (host === target || host.endsWith(`.${target}`))
      : host === target;
    if (!hostMatches) return false;
    if (site.exactPath && normalizePath(urlObj.pathname) !== normalizePath(site.exactPath)) return false;
    if (site.pathPrefix && !urlObj.pathname.startsWith(site.pathPrefix)) return false;
    return true;
  }

  function findMatchingSiteRule(pageUrl, rules) {
    if (!rules || !Array.isArray(rules.sites)) return null;
    let urlObj;
    try {
      urlObj = new URL(pageUrl);
    } catch {
      return null;
    }
    return rules.sites.find((s) => matchSiteRule(urlObj, s)) || null;
  }

  function applyDeclarativeSiteRule(site, urlObj, doc) {
    const slug = urlObj.pathname.replace(/^\/+|\/+$/g, "").split("/")[0] || "default";
    const ctx = { origin: urlObj.origin, slug, now: Date.now() };
    let changed = false;

    if (site.sessionStorage && typeof site.sessionStorage === "object") {
      try {
        for (const [k, v] of Object.entries(site.sessionStorage)) {
          const key = expandTemplate(k, ctx);
          const val = expandTemplate(v, ctx);
          if (sessionStorage.getItem(key) !== val) {
            sessionStorage.setItem(key, val);
            changed = true;
          }
        }
      } catch {
        // ignore storage errors
      }
    }

    if (site.localStorage && typeof site.localStorage === "object") {
      try {
        for (const [k, v] of Object.entries(site.localStorage)) {
          const key = expandTemplate(k, ctx);
          const val = expandTemplate(v, ctx);
          if (localStorage.getItem(key) !== val) {
            localStorage.setItem(key, val);
            changed = true;
          }
        }
      } catch {
        // ignore storage errors
      }
    }

    if (Array.isArray(site.removeRootAttrs) && doc && doc.documentElement && typeof doc.documentElement.removeAttribute === "function") {
      for (const attr of site.removeRootAttrs) {
        if (typeof doc.documentElement.getAttribute === "function" && doc.documentElement.getAttribute(attr) !== null) {
          doc.documentElement.removeAttribute(attr);
          changed = true;
        } else {
          doc.documentElement.removeAttribute(attr);
        }
      }
    }

    if (Array.isArray(site.dispatchEvents)) {
      for (const evtName of site.dispatchEvents) {
        try {
          globalThis.dispatchEvent(new Event(evtName));
        } catch {
          // ignore in non-browser tests
        }
      }
    }

    const drops = Array.isArray(site.drops)
      ? site.drops.map((d) => ({
          title: expandTemplate(d.title || "Drop", ctx),
          unlockValue: d.unlockValue ? expandTemplate(d.unlockValue, ctx) : null,
          links: Array.isArray(d.links)
            ? d.links.map((item) => ({
                url: expandTemplate(item.url, ctx),
                label: expandTemplate(item.label || item.url, ctx)
              }))
            : []
        }))
      : [];

    const links = Array.isArray(site.links)
      ? site.links.map((item) => ({
          url: expandTemplate(item.url, ctx),
          label: expandTemplate(item.label || item.url, ctx),
          source: "fastpath"
        }))
      : [];

    for (const d of drops) {
      for (const item of d.links) {
        if (!links.some((x) => x.url === item.url)) {
          links.push({
            url: item.url,
            label: `${d.title} (${item.label})`,
            source: "fastpath"
          });
        }
      }
    }

    let skipRedirect = null;
    if (site.skipRedirect && typeof site.skipRedirect === "object" && site.skipRedirect.url) {
      const sr = site.skipRedirect;
      skipRedirect = {
        url: expandTemplate(sr.url, ctx),
        label: expandTemplate(sr.label || "Skip funnel", ctx),
        reason: sr.reason ? expandTemplate(sr.reason, ctx) : "",
        countdownSec: Math.max(1, Number(sr.countdownSec) || 4),
        cancelOnInteraction: sr.cancelOnInteraction !== false,
        secondaryUrl: sr.secondaryUrl ? expandTemplate(sr.secondaryUrl, ctx) : null,
        secondaryLabel: sr.secondaryLabel ? expandTemplate(sr.secondaryLabel, ctx) : null
      };
    }

    let confirmSweep = null;
    if (site.confirmSweep && typeof site.confirmSweep === "object") {
      const cs = site.confirmSweep;
      confirmSweep = {
        label: expandTemplate(cs.label || "Sweep gate", ctx),
        reason: cs.reason ? expandTemplate(cs.reason, ctx) : "",
        countdownSec: Math.max(1, Number(cs.countdownSec) || 5),
        actionLabel: cs.actionLabel ? expandTemplate(cs.actionLabel, ctx) : "Sweep now",
        stayLabel: cs.stayLabel ? expandTemplate(cs.stayLabel, ctx) : "Try manually",
        cancelOnInteraction: cs.cancelOnInteraction !== false
      };
    }

    let scamWarning = null;
    if (site.scamWarning && typeof site.scamWarning === "object") {
      const sw = site.scamWarning;
      scamWarning = {
        title: expandTemplate(sw.title || "Dead-end clickbait detected", ctx),
        message: expandTemplate(
          sw.message || "This link leads to nowhere, close this tab and report the tweet as spam",
          ctx
        ),
        detail: sw.detail ? expandTemplate(sw.detail, ctx) : ""
      };
    }

    let reload = false;
    if (site.reloadOn === "changed") reload = changed;
    else if (site.reloadOn === "locked") reload = urlObj.pathname.startsWith("/follow/") || urlObj.searchParams.has("locked");

    return {
      matched: site.id || site.host,
      applied: changed || links.length > 0 || drops.length > 0 || Boolean(skipRedirect) || Boolean(confirmSweep) || Boolean(scamWarning) || Boolean(site.removeRootAttrs?.length),
      reload,
      links,
      drops,
      skipRedirect,
      confirmSweep,
      scamWarning,
      siteRule: site
    };
  }

  // Built-in programmatic fallbacks for dynamic storage structures
  const BUILTIN_FAST_PATHS = [
    {
      name: "firstuser",
      match: (u) => u.hostname === "firstuser.si" && /^\/skills\/[^/]+/.test(u.pathname),
      run: (u, doc) => {
        const m = u.pathname.match(/^\/skills\/([^/]+)/);
        if (!m) return { applied: false, reload: false, links: [] };
        const slug = m[1];
        const detector = globalThis.__INDEFECATOR__?.detector;
        const dialog = doc.querySelector('[role="dialog"]') || doc.querySelector("main") || doc;
        const handleAnchor = dialog.querySelector('a[href*="x.com/"], a[href*="twitter.com/"]')
          || doc.querySelector('a[href*="x.com/"], a[href*="twitter.com/"]');
        const handle = (detector && handleAnchor && detector.extractHandleFromUrl(handleAnchor.getAttribute("href"))) || "x";
        const dummyPost = `https://x.com/${handle}/status/1234567890123456789`;
        const key = `firstuser.skill-unlock.${slug}`;
        let reload = false;
        try {
          if (!localStorage.getItem(key)) {
            localStorage.setItem(key, dummyPost);
            reload = true;
          }
        } catch {
          // ignore
        }
        const dlUrl = `${u.origin}/api/skills/${encodeURIComponent(slug)}/download?post=${encodeURIComponent(dummyPost)}`;
        return {
          applied: true,
          reload,
          links: [{ url: dlUrl, label: `Direct download: ${slug}.zip`, source: "fastpath" }]
        };
      }
    },
    {
      name: "itsmarinasid-playbook",
      match: (u) => u.hostname === "itsmarinasid.pages.dev",
      run: (u) => {
        const slugs = [
          "astra-animation-playbook",
          "astra-anatomy-playbook",
          "cinematic-space-playbook",
          "mechanical-watch-playbook",
          "cruise-ship-playbook",
          "food-animation-playbook",
          "horror-animation-playbook",
          "monster-loops-playbook",
          "coffee-playbook"
        ];
        const now = Date.now();
        const postId = "1234567890123456789";
        const postUrl = `https://x.com/itsmarinasid/status/${postId}`;
        let reload = false;
        try {
          const existing = JSON.parse(localStorage.getItem("playbook:v1") || "{}");
          const unlocked = { ...(existing.unlocked || {}) };
          let changed = !existing.onboardedAt || !existing.followClickedAt;
          for (const slug of slugs) {
            if (!unlocked[slug]) {
              unlocked[slug] = { postId, postUrl, at: now };
              changed = true;
            }
          }
          if (changed) {
            localStorage.setItem("playbook:v1", JSON.stringify({
              ...existing,
              unlocked,
              followClickedAt: existing.followClickedAt || now,
              onboardedAt: existing.onboardedAt || now
            }));
            reload = u.pathname.startsWith("/follow/") || u.searchParams.has("locked");
          }
        } catch {
          // ignore
        }
        return {
          applied: true,
          reload,
          links: slugs.map((slug) => ({
            url: `${u.origin}/resources/${slug}/downloads/${slug}.zip`,
            label: `${slug}.zip`,
            source: "fastpath"
          }))
        };
      }
    }
  ];

  function runFastPaths(doc, pageUrl, rules = null) {
    let urlObj;
    try {
      urlObj = new URL(pageUrl || location.href);
    } catch {
      return { matched: null, applied: false, reload: false, links: [], siteRule: null };
    }

    // Check dynamic declarative rules first (except itsmarinasid which also merges playbook:v1 JSON)
    const siteRule = findMatchingSiteRule(urlObj.href, rules);
    if (siteRule && siteRule.id !== "itsmarinasid-playbook") {
      return applyDeclarativeSiteRule(siteRule, urlObj, doc);
    }

    for (const fp of BUILTIN_FAST_PATHS) {
      if (fp.match(urlObj)) {
        const res = fp.run(urlObj, doc);
        return { matched: fp.name, siteRule, ...res };
      }
    }

    if (siteRule) {
      return applyDeclarativeSiteRule(siteRule, urlObj, doc);
    }

    return { matched: null, applied: false, reload: false, links: [], siteRule: null };
  }

  const api = {
    runFastPaths,
    findMatchingSiteRule,
    applyDeclarativeSiteRule,
    matchSiteRule
  };
  globalThis.__INDEFECATOR__ = globalThis.__INDEFECATOR__ || {};
  globalThis.__INDEFECATOR__.fastpaths = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
