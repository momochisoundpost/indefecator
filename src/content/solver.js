/* Indefecator — Stage 2: Tabless Gate Solver
 * Synthesizes valid X status URLs from page hints, triggers React-safe input
 * fills, suppresses X/Twitter anchor navigation while running click handlers,
 * and watches briefly for delayed confirm/unlock buttons.
 */
(() => {
  const DEFAULT_FAKE_STATUS_ID = "1234567890123456789";
  const TWITTER_EPOCH_MS = 1288834974657n;

  function generateRecentSnowflake(nowMs = Date.now()) {
    const ms = BigInt(Math.max(Math.floor(Number(nowMs) || Date.now()), 1700000000000));
    const delta = ms - TWITTER_EPOCH_MS - 60000n;
    const lower = BigInt(Number(ms % 4194304n) & 0x3fffff);
    return ((delta << 22n) | lower).toString();
  }

  const CONFIRM_BTN_RE =
    /^(?:unlock(?:\s+everything|\s+now|\s+free|\s+resource)?|verify(?:\s*&\s*unlock|\s+tools)?|check\s+the\s+link|follow\s+@?[a-z0-9_]+|continue|next(?:\s+step)?|done|confirm|get\s+(?:resources|prompts?|link|drop|kit|files?|tools?|access)|(?:yes,?\s*)?(?:i(?:['’]ve|['’]m|\s+have|\s+am|\s+already)?\s+follow(?:ed|ing)?|already\s+following))/i;
  const SOCIAL_CLICK_RE = /(?:follow|visit|join\s+telegram|open\s+(?:post|profile|@[a-z0-9_]+))/i;
  const SUBMIT_BTN_RE =
    /(?:unlock|verify|continue|get\s+(?:resources|prompts?|link|drop|kit|files?|tools?)|submit|next|download)/i;

  function buildSyntheticStatusUrl(analysis) {
    if (analysis && analysis.exactStatusUrl) return analysis.exactStatusUrl;
    const handle = (analysis && analysis.handles && analysis.handles[0]) || "x";
    return `https://x.com/${handle}/status/${DEFAULT_FAKE_STATUS_ID}`;
  }

  function setNativeInputValue(input, value) {
    const isTextarea = input && String(input.tagName || "").toUpperCase() === "TEXTAREA";
    const proto = isTextarea
      ? (globalThis.HTMLTextAreaElement && globalThis.HTMLTextAreaElement.prototype)
      : (globalThis.HTMLInputElement && globalThis.HTMLInputElement.prototype);
    const setter = proto && Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) {
      setter.call(input, value);
    } else {
      input.value = value;
    }
    if (typeof Event === "function" && typeof input.dispatchEvent === "function") {
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function isElementVisible(el) {
    if (!el || el.hidden) return false;
    if (typeof el.hasAttribute === "function" && el.hasAttribute("hidden")) return false;
    if (el.disabled) return false;
    if (typeof el.closest === "function" && el.closest('[hidden], .hidden, [inert]')) return false;
    if (typeof globalThis.getComputedStyle === "function" && typeof Element !== "undefined" && el instanceof Element) {
      const cs = globalThis.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
    }
    return true;
  }

  const BRIDGE_MAGIC = 0x4b544e;
  const OP_SUPPRESS = 1;
  const OP_TAB_RETURN = 2;

  function requestPopupSuppression(ms = 4000) {
    try {
      globalThis.postMessage([BRIDGE_MAGIC, OP_SUPPRESS, ms], "*");
    } catch {
      // Ignore in non-browser test environments.
    }
  }

  function simulateTabReturn(delayMs = 180) {
    const wait = Math.min(Math.max(Number(delayMs) || 180, 50), 10000);
    try {
      globalThis.postMessage([BRIDGE_MAGIC, OP_TAB_RETURN, wait], "*");
      if (typeof Event === "function" && typeof globalThis.dispatchEvent === "function") {
        globalThis.dispatchEvent(new Event("blur"));
      }
      if (typeof Event === "function" && typeof document !== "undefined" && typeof document.dispatchEvent === "function") {
        document.dispatchEvent(new Event("visibilitychange"));
      }
      setTimeout(() => {
        try {
          if (typeof Event === "function" && typeof document !== "undefined" && typeof document.dispatchEvent === "function") {
            document.dispatchEvent(new Event("visibilitychange"));
          }
          if (typeof Event === "function" && typeof globalThis.dispatchEvent === "function") {
            globalThis.dispatchEvent(new Event("focus"));
          }
        } catch {
          // ignore
        }
      }, wait);
    } catch {
      // ignore in non-browser test environments
    }
  }

  function clickSocialLinkWithoutNavigating(anchor) {
    const origTarget = anchor.getAttribute("target");
    const origHref = anchor.getAttribute("href");
    if (origTarget) anchor.removeAttribute("target");
    // Strip href during the synthetic click so the browser literally cannot
    // navigate the current tab or spawn an X repost/follow intent popup.
    if (origHref !== null) anchor.removeAttribute("href");

    const preventNav = (e) => {
      e.preventDefault();
    };
    const win = typeof globalThis.addEventListener === "function" ? globalThis : null;
    if (win) win.addEventListener("click", preventNav, { capture: true, once: true });
    anchor.addEventListener("click", preventNav, { capture: true, once: true });
    try {
      anchor.click();
    } finally {
      if (win) win.removeEventListener("click", preventNav, { capture: true });
      anchor.removeEventListener("click", preventNav, { capture: true });
      if (origHref !== null) anchor.setAttribute("href", origHref);
      if (origTarget) anchor.setAttribute("target", origTarget);
    }
  }

  function findGateInputs(doc) {
    const inputs = Array.from(
      doc.querySelectorAll('input[type="url"], input[inputmode="url"], input[type="text"], input:not([type]), textarea')
    );
    return inputs.filter((inp) => {
      if (!isElementVisible(inp)) return false;
      const meta = [
        inp.getAttribute("placeholder") || "",
        inp.getAttribute("aria-label") || "",
        inp.getAttribute("name") || "",
        inp.getAttribute("id") || "",
        inp.getAttribute("inputmode") || ""
      ].join(" ");
      return /(?:x\.com|twitter\.com|status|postlink|unlock-link|post\s+link|paste|url|^gi$|^link$)/i.test(meta);
    });
  }

  function findUsernameInputs(doc) {
    const inputs = Array.from(
      doc.querySelectorAll('input[type="text"], input:not([type])')
    );
    return inputs.filter((inp) => {
      if (!isElementVisible(inp)) return false;
      const meta = [
        inp.getAttribute("placeholder") || "",
        inp.getAttribute("aria-label") || "",
        inp.getAttribute("name") || "",
        inp.getAttribute("id") || ""
      ].join(" ");
      return /(?:@?your\s*username|x\s*username|twitter\s*username|twitter\s*handle|@handle|\busername\b)/i.test(meta)
        && !/(?:http|x\.com|twitter\.com|status|url|email|password|search)/i.test(meta);
    });
  }

  function checkConfirmCheckboxes(doc) {
    const boxes = Array.from(doc.querySelectorAll('input[type="checkbox"]'));
    let checked = 0;
    for (const box of boxes) {
      if (!isElementVisible(box) || box.checked) continue;
      const meta = [
        box.getAttribute("id") || "",
        box.getAttribute("name") || "",
        (box.parentElement && (box.parentElement.textContent || "")) || ""
      ].join(" ");
      if (/(?:confirm|follow|followed|repost|subscribe|join)/i.test(meta)) {
        box.checked = true;
        if (typeof box.click === "function") {
          box.checked = false; // let click() toggle it cleanly & fire change/click handlers
          box.click();
          if (!box.checked) box.checked = true;
        }
        checked += 1;
      }
    }
    return checked;
  }

  function submitAroundInput(input, doc) {
    const form = input.closest && input.closest("form");
    if (form) {
      const btn = form.querySelector('button[type="submit"], input[type="submit"], button');
      if (btn && isElementVisible(btn)) {
        btn.click();
        return true;
      }
      if (typeof form.requestSubmit === "function") {
        form.requestSubmit();
        return true;
      }
    }
    // Look in the enclosing section/card for a matching submit/verify button
    const container = input.closest && input.closest("section, [role='dialog'], .card, main") || doc;
    const btns = Array.from(container.querySelectorAll("button"));
    for (const btn of btns) {
      if (!isElementVisible(btn)) continue;
      if (SUBMIT_BTN_RE.test((btn.textContent || "").trim())) {
        btn.click();
        return true;
      }
    }
    return false;
  }

  function resolveLiveStatusUrl(doc, analysis, siteRule) {
    if (siteRule) {
      if (siteRule.fixedPostUrl) return siteRule.fixedPostUrl;
      if (siteRule.postUrlsBySlug && typeof location !== "undefined" && location.pathname) {
        const slug = location.pathname.replace(/^\/+|\/+$/g, "").split("/")[0].toLowerCase();
        if (slug && siteRule.postUrlsBySlug[slug]) return siteRule.postUrlsBySlug[slug];
      }
      if (siteRule.freshSnowflake) {
        const handle = siteRule.handle || (analysis && analysis.handles && analysis.handles[0]) || "x";
        return `https://x.com/${handle}/status/${generateRecentSnowflake()}`;
      }
    }
    const selectors = [];
    if (siteRule && siteRule.postLinkSelector) selectors.push(siteRule.postLinkSelector);
    selectors.push("#open-post-link", "a#post");
    if (typeof doc.querySelector === "function") {
      for (const sel of selectors) {
        try {
          const el = doc.querySelector(sel);
          const href = el && ((typeof el.getAttribute === "function" ? el.getAttribute("href") : null) || el.href || "");
          const m = href && href.match(/https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{5,25})/i);
          if (m) return `https://x.com/${m[1]}/status/${m[2]}`;
        } catch {
          // ignore
        }
      }
    }
    return buildSyntheticStatusUrl(analysis);
  }

  function solveGates(doc, analysis, siteRule = null) {
    const actions = [];
    let syntheticUrl = resolveLiveStatusUrl(doc, analysis, siteRule);
    const awayDelayMs = (siteRule && Number(siteRule.awayDelayMs)) || 3700;
    const confirmRetryMs = (siteRule && Number(siteRule.confirmRetryMs)) || 5200;
    const followRetryMs = (siteRule && Number(siteRule.followRetryMs)) || 0;
    requestPopupSuppression(Math.max(awayDelayMs + 2500, followRetryMs + 3500, 6500));

    const clickedAnchors = new Map(); // anchor -> lastClickTs (supports followRetryMs for fake-first-fail gates)
    const clickSocialAnchors = () => {
      const now = Date.now();
      const socialAnchors = Array.from(
        doc.querySelectorAll('a[href*="x.com/"], a[href*="twitter.com/"], a[href*="t.me/"], a[href*="telegram.me/"]')
      ).filter((a) => {
        if (!isElementVisible(a)) return false;
        const lastTs = clickedAnchors.get(a) || 0;
        if (lastTs && (!followRetryMs || now - lastTs < followRetryMs)) return false;
        const href = a.getAttribute("href") || "";
        const text = (a.textContent || "").trim();
        // Click intent/follow links always; profile/telegram links if labeled follow/visit/join; skip header attribution
        if (/\/intent\/|[?&]_intent=follow/i.test(href)) return true;
        if (/\/status\//i.test(href)) return false;
        if (SOCIAL_CLICK_RE.test(text)) return true;
        // Also catch bare "@handle" links inside a "Follow @handle on X" paragraph
        const parentText = (a.parentElement && (a.parentElement.textContent || "")) || "";
        return /^@[A-Za-z0-9_]{1,15}$/.test(text) && SOCIAL_CLICK_RE.test(parentText);
      });

      for (const a of socialAnchors) {
        clickedAnchors.set(a, now);
        clickSocialLinkWithoutNavigating(a);
        // If siteRule enforces a minimum away duration (e.g. 5s on doomai/senyo-labs),
        // wait that full duration between blur and focus so the server doesn't reject "early".
        simulateTabReturn(siteRule && siteRule.awayDelayMs ? siteRule.awayDelayMs : 180);
        actions.push(`clicked_follow:${a.getAttribute("href")}`);
      }
    };

    // 1. Click X/Twitter follow/visit links without navigating or spawning tabs
    clickSocialAnchors();

    // 2. Fill status-URL inputs with synthetic (or exact placeholder) URL and submit
    const gateInputs = findGateInputs(doc);
    for (const inp of gateInputs) {
      setNativeInputValue(inp, syntheticUrl);
      actions.push(`filled_input:${syntheticUrl}`);
      if (submitAroundInput(inp, doc)) {
        actions.push("submitted_form");
      }
    }

    // 3. Watch briefly for dynamic multi-step gates (opusuncensored, 444-motion-studio, senyo-labs, etc.)
    const clickedButtons = new Map(); // btn -> lastClickTs (allows retry after confirmRetryMs)
    let scheduled = false;
    const sweepVisibleControls = () => {
      scheduled = false;
      syntheticUrl = resolveLiveStatusUrl(doc, analysis, siteRule);
      clickSocialAnchors();

      const lateInputs = findGateInputs(doc);
      for (const inp of lateInputs) {
        if (!inp.value || inp.value !== syntheticUrl) {
          setNativeInputValue(inp, syntheticUrl);
          actions.push(`filled_late_input:${syntheticUrl}`);
          submitAroundInput(inp, doc);
        }
      }

      const userInputs = findUsernameInputs(doc);
      for (const inp of userInputs) {
        if (!inp.value) {
          setNativeInputValue(inp, "@indefecator");
          actions.push("filled_username:@indefecator");
        }
      }

      const checkedBoxes = checkConfirmCheckboxes(doc);
      if (checkedBoxes > 0) {
        actions.push(`checked_confirm:${checkedBoxes}`);
      }

      const now = Date.now();
      const btns = Array.from(doc.querySelectorAll("button"));
      for (const btn of btns) {
        if (!isElementVisible(btn)) continue;
        const lastTs = clickedButtons.get(btn) || 0;
        if (lastTs && now - lastTs < confirmRetryMs) continue;
        const text = (btn.textContent || "").trim();
        if (CONFIRM_BTN_RE.test(text) && !/copy|back|paste|pause|play|previous|next\s+episode/i.test(text)) {
          clickedButtons.set(btn, now);
          btn.click();
          if (/^follow\b/i.test(text)) simulateTabReturn();
          actions.push(`clicked_confirm:${text.slice(0, 40)}`);
        }
      }
    };

    // Run an immediate pass for Step 1 CTAs like "Unlock everything"
    sweepVisibleControls();

    // Immediate pass + delayed observation (for reveal gates, server-timestamp waits, and dynamic wizards)
    if (typeof globalThis.MutationObserver === "function" && doc.body) {
      const observer = new MutationObserver(() => {
        if (scheduled) return;
        scheduled = true;
        setTimeout(sweepVisibleControls, 40);
      });
      observer.observe(doc.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "disabled", "style", "class", "inert", "data-step"]
      });
      setTimeout(sweepVisibleControls, 250);
      setTimeout(sweepVisibleControls, 1100);
      setTimeout(sweepVisibleControls, 2200);
      setTimeout(sweepVisibleControls, 3200);
      if (!(siteRule && siteRule.awayDelayMs)) {
        setTimeout(() => simulateTabReturn(180), awayDelayMs);
      }
      setTimeout(sweepVisibleControls, confirmRetryMs + 250);
      if (followRetryMs > 0) {
        setTimeout(sweepVisibleControls, followRetryMs + 250);
      }
      setTimeout(sweepVisibleControls, 7400);
      setTimeout(() => observer.disconnect(), Math.max(11000, followRetryMs + 3500));
    }

    return {
      syntheticUrl,
      actions
    };
  }

  const api = {
    buildSyntheticStatusUrl,
    generateRecentSnowflake,
    setNativeInputValue,
    simulateTabReturn,
    solveGates
  };

  globalThis.__INDEFECATOR__ = globalThis.__INDEFECATOR__ || {};
  globalThis.__INDEFECATOR__.solver = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
