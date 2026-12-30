/* Indefecator — Content Script Orchestrator */
(() => {
  const ext = globalThis.browser ?? globalThis.chrome;
  const ns = globalThis.__INDEFECATOR__ || {};
  const { detector, harvester, predictor, solver, fastpaths, banner } = ns;
  if (!detector || !harvester || !solver || !fastpaths) return;

  const RELOAD_GUARD_KEY = "__indefecator_reloaded__";

  let activeRules = null;

  const state = {
    origin: location.origin,
    host: location.hostname,
    pageUrl: location.href,
    enabled: true,
    score: 0,
    level: "none",
    reasons: [],
    swept: false,
    autoSwept: false,
    links: [],
    actions: []
  };

  async function loadContext() {
    try {
      const [siteResp, rulesResp] = await Promise.all([
        ext.runtime.sendMessage({ type: "GET_SITE_STATE", host: state.host }),
        ext.runtime.sendMessage({ type: "GET_RULES" })
      ]);
      state.enabled = siteResp ? siteResp.enabled !== false : true;
      activeRules = rulesResp && rulesResp.rules ? rulesResp.rules : null;
    } catch {
      state.enabled = true;
    }
  }

  function reportState() {
    try {
      ext.runtime.sendMessage({
        type: "REPORT_PAGE_STATE",
        state: {
          host: state.host,
          pageUrl: location.href,
          score: state.score,
          level: state.level,
          reasons: state.reasons,
          swept: state.swept,
          autoSwept: state.autoSwept,
          links: state.links.slice(0, 50),
          actions: state.actions.slice(0, 20)
        }
      });
    } catch {
      // ignore closed port
    }
  }

  function runSweep(isAuto) {
    const siteRule = fastpaths.findMatchingSiteRule(location.href, activeRules);
    const analysis = detector.analyzeDocument(document, location.href, {
      rules: activeRules,
      siteRule
    });
    state.score = analysis.score;
    state.level = analysis.level;
    state.reasons = analysis.reasons;

    // Stage 3: Fast-paths & declarative rules first
    const fp = fastpaths.runFastPaths(document, location.href, activeRules);
    const mergedLinks = [...(fp.links || [])];
    const actions = [];
    if (fp.matched) actions.push(`fastpath:${fp.matched}`);

    const reloadKey = `${RELOAD_GUARD_KEY}:${location.pathname}`;
    if (fp.reload && !sessionStorage.getItem(reloadKey)) {
      sessionStorage.setItem(reloadKey, "1");
      state.swept = true;
      state.autoSwept = isAuto;
      state.links = mergedLinks;
      state.actions = actions;
      reportState();
      location.reload();
      return state;
    }

    const drops = Array.isArray(fp.drops) ? fp.drops : [];
    const skipRedirect = fp.skipRedirect || null;
    const confirmSweep = fp.confirmSweep || null;
    const scamWarning = fp.scamWarning
      || (typeof detector.detectPlaceholderScam === "function" ? detector.detectPlaceholderScam(document) : null);

    if (scamWarning) {
      actions.push("scam_warning");
      state.swept = true;
      state.autoSwept = isAuto;
      state.links = mergedLinks;
      state.actions = actions;
      const onCloseTab = () => {
        try {
          ext.runtime.sendMessage({ type: "CLOSE_CURRENT_TAB" });
        } catch {
          window.close();
        }
      };
      if (banner) {
        banner.showBanner([], scamWarning.message, {
          skipRedirect: { label: "Show warning" },
          onReopenSkip: () => banner.showWarningPopup(scamWarning, { siteLabel: state.host, onCloseTab })
        });
        if (typeof banner.showWarningPopup === "function") {
          banner.showWarningPopup(scamWarning, { siteLabel: state.host, onCloseTab });
        }
      }
      reportState();
      return state;
    }

    // Stage 1: Harvest hidden payloads (skip on skipRedirect/confirmSweep funnels to avoid scraping noise)
    if (!skipRedirect && !confirmSweep) {
      const harvested = harvester.harvestHiddenPayloads(document, location.href, { unhide: true });
      for (const item of harvested.links) {
        if (!mergedLinks.some((x) => x.url === item.url)) mergedLinks.push(item);
      }
      if (harvested.unhidden.length) {
        actions.push(`unhid:${harvested.unhidden.join(",")}`);
      }
    }

    // Stage 2: Tabless gate solver (skip if structured drops, skipRedirect, or confirmSweep handles the page)
    if (drops.length === 0 && !skipRedirect && !confirmSweep) {
      const solved = solver.solveGates(document, analysis, siteRule);
      actions.push(...solved.actions);
    }
    if (skipRedirect) {
      actions.push(`skip_prompt:${skipRedirect.url}`);
    }
    if (confirmSweep) {
      actions.push("confirm_sweep_prompt");
    }

    state.swept = true;
    state.autoSwept = isAuto;
    state.links = mergedLinks;
    state.actions = actions;

    const onSelectDrop = (drop) => {
      if (!drop || !drop.unlockValue) return;
      // If the page is already showing another unlocked drop, click "Use another link" first
      const resetBtns = Array.from(document.querySelectorAll("button, a"));
      for (const b of resetBtns) {
        if (/use\s+another\s+link/i.test((b.textContent || "").trim())) {
          b.click();
          break;
        }
      }
      setTimeout(() => {
        const dropRule = { ...(siteRule || {}), fixedPostUrl: drop.unlockValue };
        solver.solveGates(document, analysis, dropRule);
      }, 60);
    };

    const executeConfirmedSweep = () => {
      const solved = solver.solveGates(document, analysis, siteRule);
      state.actions.push(...solved.actions);
      if (banner) {
        banner.showBanner(mergedLinks, "Demo gate swept", { drops, onSelectDrop });
      }
      reportState();
    };

    const promptConfig = skipRedirect || confirmSweep;
    const onReopenSkip = promptConfig && banner && typeof banner.showSkipConfirm === "function"
      ? () => banner.showSkipConfirm(promptConfig, {
          siteLabel: state.host,
          onConfirm: confirmSweep ? executeConfirmedSweep : undefined
        })
      : null;

    if (banner && (drops.length > 0 || promptConfig || mergedLinks.length > 0 || actions.length > 0)) {
      const label = promptConfig
        ? (promptConfig.label || "Skip funnel")
        : drops.length > 0
          ? `Found ${drops.length} drops`
          : mergedLinks.length > 0
            ? `Swept ${mergedLinks.length} link(s)`
            : "Gate bypassed";
      banner.showBanner(mergedLinks, label, { drops, onSelectDrop, skipRedirect: promptConfig, onReopenSkip });
      if (promptConfig && typeof banner.showSkipConfirm === "function") {
        banner.showSkipConfirm(promptConfig, {
          siteLabel: state.host,
          onConfirm: confirmSweep ? executeConfirmedSweep : undefined
        });
      } else if (drops.length > 0 && typeof banner.showDropPicker === "function") {
        banner.showDropPicker(drops, state.host, onSelectDrop);
      }
    }

    reportState();

    // Stage 4: Universal multi-drop prediction for unknown sites with no curated drops[] yet
    if (drops.length === 0 && !promptConfig && predictor && typeof predictor.predictMultiDrops === "function") {
      predictor.predictMultiDrops(document, location.href).then((predicted) => {
        if (!Array.isArray(predicted) || predicted.length < 2) return;
        for (const d of predicted) {
          for (const item of d.links || []) {
            if (!state.links.some((x) => x.url === item.url)) {
              state.links.push({ url: item.url, label: `${d.title} (${item.label})`, source: "predicted" });
            }
          }
        }
        state.actions.push(`predicted_drops:${predicted.length}`);
        if (banner) {
          banner.showBanner(state.links, `Auto-detected ${predicted.length} drops`, { drops: predicted, onSelectDrop });
          if (typeof banner.showDropPicker === "function") {
            banner.showDropPicker(predicted, `${state.host} (auto-detected)`, onSelectDrop);
          }
        }
        reportState();
      }).catch(() => {});
    }

    return state;
  }

  async function init() {
    await loadContext();
    const siteRule = fastpaths.findMatchingSiteRule(location.href, activeRules);
    const analysis = detector.analyzeDocument(document, location.href, {
      rules: activeRules,
      siteRule
    });
    state.score = analysis.score;
    state.level = analysis.level;
    state.reasons = analysis.reasons;

    if (state.enabled && analysis.level === "high") {
      runSweep(true);
    } else {
      reportState();
    }
  }

  ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === "GET_PAGE_STATE") {
      sendResponse(state);
      return true;
    }
    if (msg.type === "FORCE_SWEEP") {
      const res = runSweep(false);
      sendResponse(res);
      return true;
    }
  });

  init();
})();
