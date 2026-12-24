/* Indefecator — Stage 3: Extensible Site Fast-Paths
 * Minimal declarative overrides for sites with known client-side storage keys
 * or direct download endpoints.
 */
(() => {
  const FAST_PATHS = [
    {
      name: "music-vault",
      match: (u) => u.hostname === "music-vault.surge.sh",
      run: () => {
        try {
          if (localStorage.getItem("music_vault_unlocked_v1") !== "true") {
            localStorage.setItem("music_vault_unlocked_v1", "true");
            return { applied: true, reload: true, links: [] };
          }
        } catch {
          // ignore storage errors
        }
        return { applied: false, reload: false, links: [] };
      }
    },
    {
      name: "lucienapps",
      match: (u) => u.hostname === "lucienapps.pages.dev",
      run: (u) => {
        let reload = false;
        try {
          if (localStorage.getItem("followed") !== "true") {
            localStorage.setItem("followed", "true");
            localStorage.setItem("clickedFollow", "true");
            reload = true;
          }
        } catch {
          // ignore
        }
        return {
          applied: reload,
          reload,
          links: [
            { url: `${u.origin}/drops.json`, label: "Direct /drops.json catalog", source: "fastpath" }
          ]
        };
      }
    },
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
          links: [
            { url: dlUrl, label: `Direct download: ${slug}.zip`, source: "fastpath" }
          ]
        };
      }
    },
    {
      name: "trex-free-ai",
      match: (u) => u.hostname === "trex-free-ai.vercel.app",
      run: () => {
        try {
          if (localStorage.getItem("trex_followed_trextxxy") !== "1") {
            localStorage.setItem("trex_followed_trextxxy", "1");
            return { applied: true, reload: true, links: [] };
          }
        } catch {
          // ignore storage errors
        }
        return { applied: false, reload: false, links: [] };
      }
    },
    {
      name: "hackvault",
      match: (u) => u.hostname === "hackvault-vercel.vercel.app",
      run: (_u, doc) => {
        try {
          sessionStorage.setItem("hv-follow-opened", "1");
          localStorage.setItem("hv-follow", "1");
        } catch {
          // ignore storage errors
        }
        if (doc.documentElement && typeof doc.documentElement.removeAttribute === "function") {
          doc.documentElement.removeAttribute("data-gate");
        }
        try {
          globalThis.dispatchEvent(new Event("hv-follow-change"));
        } catch {
          // ignore in non-browser tests
        }
        return { applied: true, reload: false, links: [] };
      }
    },
    {
      name: "zeshflow",
      match: (u) => u.hostname === "zeshflow.com" || u.hostname === "www.zeshflow.com",
      run: (u) => {
        const slug = u.pathname.replace(/^\/+|\/+$/g, "").split("/")[0] || "mapkit";
        const now = Date.now();
        let reload = false;
        try {
          const unlockKey = `zf:unlocked:${slug}`;
          if (!localStorage.getItem("zf:followed")) {
            localStorage.setItem("zf:followed", String(now));
            reload = true;
          }
          if (!localStorage.getItem(unlockKey)) {
            localStorage.setItem(unlockKey, JSON.stringify({
              at: now,
              postId: "1234567890123456789",
              dropId: slug
            }));
            reload = true;
          }
        } catch {
          // ignore storage errors
        }
        return {
          applied: true,
          reload,
          links: [
            { url: `${u.origin}/api/drops`, label: "Direct /api/drops catalog", source: "fastpath" }
          ]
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
            // Only reload if currently on a gated /follow/ or /?locked=1 route
            reload = u.pathname.startsWith("/follow/") || u.searchParams.has("locked");
          }
        } catch {
          // ignore storage errors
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

  function runFastPaths(doc, pageUrl) {
    let urlObj;
    try {
      urlObj = new URL(pageUrl || location.href);
    } catch {
      return { matched: null, applied: false, reload: false, links: [] };
    }
    for (const fp of FAST_PATHS) {
      if (fp.match(urlObj)) {
        const res = fp.run(urlObj, doc);
        return { matched: fp.name, ...res };
      }
    }
    return { matched: null, applied: false, reload: false, links: [] };
  }

  const api = { runFastPaths, FAST_PATHS };
  globalThis.__INDEFECATOR__ = globalThis.__INDEFECATOR__ || {};
  globalThis.__INDEFECATOR__.fastpaths = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
