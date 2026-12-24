/* Indefecator — Background Service Worker / Script (Chrome + Firefox MV3) */
const ext = globalThis.browser ?? globalThis.chrome;

const STORAGE_KEYS = {
  disabledHosts: "disabledHosts",
  totalSwept: "totalSwept",
  siteCounts: "siteCounts"
};

const tabStates = new Map();

async function getConfig() {
  const data = await ext.storage.local.get([
    STORAGE_KEYS.disabledHosts,
    STORAGE_KEYS.totalSwept,
    STORAGE_KEYS.siteCounts
  ]);
  return {
    disabledHosts: data[STORAGE_KEYS.disabledHosts] || {},
    totalSwept: Number(data[STORAGE_KEYS.totalSwept] || 0),
    siteCounts: data[STORAGE_KEYS.siteCounts] || {}
  };
}

function setBadge(tabId, text, color) {
  if (tabId == null) return;
  try {
    ext.action.setBadgeText({ tabId, text });
    if (color) ext.action.setBadgeBackgroundColor({ tabId, color });
  } catch {
    // ignore closed tabs
  }
}

function updateBadgeFromState(tabId, state, enabled) {
  if (!enabled) {
    setBadge(tabId, "OFF", "#6b7280");
    return;
  }
  if (!state) {
    setBadge(tabId, "", "#1b1e23");
    return;
  }
  if (state.swept) {
    const n = (state.links && state.links.length) || 1;
    setBadge(tabId, String(n), "#b91c1c");
  } else if (state.level === "medium" || state.level === "high") {
    setBadge(tabId, "?", "#d97706");
  } else {
    setBadge(tabId, "", "#1b1e23");
  }
}

ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;

  if (msg.type === "GET_SITE_STATE") {
    (async () => {
      const cfg = await getConfig();
      const host = String(msg.host || "").toLowerCase();
      sendResponse({
        enabled: !cfg.disabledHosts[host],
        totalSwept: cfg.totalSwept,
        siteCount: Number(cfg.siteCounts[host] || 0)
      });
    })();
    return true;
  }

  if (msg.type === "TOGGLE_SITE") {
    (async () => {
      const cfg = await getConfig();
      const host = String(msg.host || "").toLowerCase();
      const nextEnabled = Boolean(msg.enabled);
      if (nextEnabled) {
        delete cfg.disabledHosts[host];
      } else {
        cfg.disabledHosts[host] = true;
      }
      await ext.storage.local.set({ [STORAGE_KEYS.disabledHosts]: cfg.disabledHosts });
      if (msg.tabId != null) {
        updateBadgeFromState(msg.tabId, tabStates.get(msg.tabId), nextEnabled);
      }
      sendResponse({ enabled: nextEnabled });
    })();
    return true;
  }

  if (msg.type === "REPORT_PAGE_STATE") {
    (async () => {
      const tabId = sender.tab && sender.tab.id;
      const state = msg.state || {};
      const host = String(state.host || "").toLowerCase();
      const cfg = await getConfig();
      const enabled = !cfg.disabledHosts[host];

      if (tabId != null) {
        const prev = tabStates.get(tabId);
        tabStates.set(tabId, state);
        updateBadgeFromState(tabId, state, enabled);

        if (state.swept && !(prev && prev.swept)) {
          cfg.totalSwept += 1;
          if (host) cfg.siteCounts[host] = Number(cfg.siteCounts[host] || 0) + 1;
          await ext.storage.local.set({
            [STORAGE_KEYS.totalSwept]: cfg.totalSwept,
            [STORAGE_KEYS.siteCounts]: cfg.siteCounts
          });
        }
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "GET_POPUP_DATA") {
    (async () => {
      const cfg = await getConfig();
      const host = String(msg.host || "").toLowerCase();
      const tabState = msg.tabId != null ? tabStates.get(msg.tabId) || null : null;
      sendResponse({
        host,
        enabled: !cfg.disabledHosts[host],
        totalSwept: cfg.totalSwept,
        siteCount: Number(cfg.siteCounts[host] || 0),
        state: tabState
      });
    })();
    return true;
  }
});

if (ext.tabs && ext.tabs.onRemoved) {
  ext.tabs.onRemoved.addListener((tabId) => {
    tabStates.delete(tabId);
  });
}
