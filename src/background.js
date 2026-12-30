/* Indefecator — Background Service Worker / Script (Chrome + Firefox MV3)
 * Handles: badge state, per-site toggle, GitHub declarative rule sync, and local swept history.
 */
const ext = globalThis.browser ?? globalThis.chrome;

const REMOTE_RULES_URL =
  "https://raw.githubusercontent.com/momochisoundpost/indefecator/main/rules/rules.json";
const RULES_ALARM_NAME = "indefecator-rules-sync";
const RULES_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const HISTORY_LIMIT = 200;
const HISTORY_DEDUPE_MS = 60 * 1000;

const STORAGE_KEYS = {
  disabledHosts: "disabledHosts",
  totalSwept: "totalSwept",
  siteCounts: "siteCounts",
  cachedRules: "cachedRules",
  rulesUpdatedAt: "rulesUpdatedAt",
  rulesSource: "rulesSource",
  sweepHistory: "sweepHistory"
};

const tabStates = new Map();
let memoryRules = null;

function validateRules(data) {
  if (!data || typeof data !== "object") return false;
  if (data.schemaVersion !== 1) return false;
  if (!Array.isArray(data.sites)) return false;
  for (const s of data.sites) {
    if (!s || typeof s !== "object" || typeof s.host !== "string" || !s.host.trim()) {
      return false;
    }
  }
  return true;
}

function appendHistoryEntry(historyList, entry, now = Date.now()) {
  const list = Array.isArray(historyList) ? [...historyList] : [];
  const pageUrl = String(entry.pageUrl || "");
  const host = String(entry.host || "").toLowerCase();
  const links = Array.isArray(entry.links)
    ? entry.links.slice(0, 50).map((l) => ({ url: String(l.url || ""), label: String(l.label || l.url || "") }))
    : [];

  if (list.length > 0) {
    const top = list[0];
    if (top.pageUrl === pageUrl && now - (top.ts || 0) < HISTORY_DEDUPE_MS) {
      const merged = [...(top.links || [])];
      for (const l of links) {
        if (l.url && !merged.some((x) => x.url === l.url)) merged.push(l);
      }
      list[0] = {
        ...top,
        ts: now,
        score: entry.score ?? top.score,
        links: merged.slice(0, 50)
      };
      return list.slice(0, HISTORY_LIMIT);
    }
  }

  list.unshift({
    id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
    ts: now,
    host,
    pageUrl,
    mode: entry.autoSwept ? "auto" : "manual",
    score: Number(entry.score || 0),
    links
  });

  return list.slice(0, HISTORY_LIMIT);
}

async function loadBundledRules() {
  try {
    const url = ext.runtime.getURL("rules/rules.json");
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const json = await resp.json();
    return validateRules(json) ? json : null;
  } catch {
    return null;
  }
}

function compareRulesVersion(a, b) {
  const pa = String(a || "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function getActiveRules() {
  if (memoryRules) return memoryRules;
  const [data, bundled] = await Promise.all([
    ext.storage.local.get([
      STORAGE_KEYS.cachedRules,
      STORAGE_KEYS.rulesUpdatedAt,
      STORAGE_KEYS.rulesSource
    ]),
    loadBundledRules()
  ]);
  const cached = validateRules(data[STORAGE_KEYS.cachedRules]) ? data[STORAGE_KEYS.cachedRules] : null;

  if (cached && (!bundled || compareRulesVersion(cached.rulesVersion, bundled.rulesVersion) >= 0)) {
    memoryRules = cached;
    return memoryRules;
  }
  if (bundled) {
    memoryRules = bundled;
    await ext.storage.local.set({
      [STORAGE_KEYS.cachedRules]: bundled,
      [STORAGE_KEYS.rulesUpdatedAt]: Date.now(),
      [STORAGE_KEYS.rulesSource]: "bundled"
    });
  }
  return memoryRules;
}

async function syncRemoteRules(force = false) {
  const data = await ext.storage.local.get([STORAGE_KEYS.rulesUpdatedAt, STORAGE_KEYS.cachedRules]);
  const lastUpdated = Number(data[STORAGE_KEYS.rulesUpdatedAt] || 0);
  if (!force && lastUpdated && Date.now() - lastUpdated < RULES_TTL_MS && validateRules(data[STORAGE_KEYS.cachedRules])) {
    return { ok: true, skipped: true, rules: data[STORAGE_KEYS.cachedRules], updatedAt: lastUpdated };
  }

  try {
    const resp = await fetch(`${REMOTE_RULES_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    if (!validateRules(json)) throw new Error("Invalid rules schema");
    const now = Date.now();
    memoryRules = json;
    await ext.storage.local.set({
      [STORAGE_KEYS.cachedRules]: json,
      [STORAGE_KEYS.rulesUpdatedAt]: now,
      [STORAGE_KEYS.rulesSource]: "github"
    });
    return { ok: true, skipped: false, rules: json, updatedAt: now, source: "github" };
  } catch (err) {
    const fallback = await getActiveRules();
    return { ok: false, error: String(err && err.message || err), rules: fallback };
  }
}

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

if (ext && ext.runtime && ext.runtime.onMessage) {
  ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return;

    if (msg.type === "GET_RULES") {
      (async () => {
        const rules = await getActiveRules();
        const meta = await ext.storage.local.get([STORAGE_KEYS.rulesUpdatedAt, STORAGE_KEYS.rulesSource]);
        sendResponse({
          rules,
          updatedAt: meta[STORAGE_KEYS.rulesUpdatedAt] || 0,
          source: meta[STORAGE_KEYS.rulesSource] || "bundled"
        });
      })();
      return true;
    }

    if (msg.type === "UPDATE_RULES_NOW") {
      (async () => {
        const res = await syncRemoteRules(true);
        sendResponse(res);
      })();
      return true;
    }

    if (msg.type === "GET_HISTORY") {
      (async () => {
        const data = await ext.storage.local.get([
          STORAGE_KEYS.sweepHistory,
          STORAGE_KEYS.cachedRules,
          STORAGE_KEYS.rulesUpdatedAt,
          STORAGE_KEYS.rulesSource
        ]);
        const rules = validateRules(data[STORAGE_KEYS.cachedRules])
          ? data[STORAGE_KEYS.cachedRules]
          : await getActiveRules();
        sendResponse({
          history: data[STORAGE_KEYS.sweepHistory] || [],
          rulesVersion: (rules && rules.rulesVersion) || "—",
          rulesCount: (rules && rules.sites && rules.sites.length) || 0,
          rulesUpdatedAt: data[STORAGE_KEYS.rulesUpdatedAt] || 0,
          rulesSource: data[STORAGE_KEYS.rulesSource] || "bundled"
        });
      })();
      return true;
    }

    if (msg.type === "CLEAR_HISTORY") {
      (async () => {
        await ext.storage.local.set({ [STORAGE_KEYS.sweepHistory]: [] });
        sendResponse({ ok: true });
      })();
      return true;
    }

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

          if (state.swept) {
            const updates = {};
            if (!(prev && prev.swept)) {
              cfg.totalSwept += 1;
              if (host) cfg.siteCounts[host] = Number(cfg.siteCounts[host] || 0) + 1;
              updates[STORAGE_KEYS.totalSwept] = cfg.totalSwept;
              updates[STORAGE_KEYS.siteCounts] = cfg.siteCounts;
            }
            const histData = await ext.storage.local.get([STORAGE_KEYS.sweepHistory]);
            updates[STORAGE_KEYS.sweepHistory] = appendHistoryEntry(
              histData[STORAGE_KEYS.sweepHistory],
              state
            );
            await ext.storage.local.set(updates);
          }
        }
        sendResponse({ ok: true });
      })();
      return true;
    }

    if (msg.type === "CLOSE_CURRENT_TAB") {
      const tabId = sender.tab && sender.tab.id;
      if (tabId != null && ext.tabs && ext.tabs.remove) {
        try {
          ext.tabs.remove(tabId);
        } catch {
          // ignore closed tabs
        }
      }
      sendResponse({ ok: true });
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
}

if (ext && ext.runtime && ext.runtime.onInstalled) {
  ext.runtime.onInstalled.addListener(() => {
    memoryRules = null;
    syncRemoteRules(true);
    if (ext.alarms) {
      ext.alarms.create(RULES_ALARM_NAME, { periodInMinutes: 360 });
    }
  });
}

if (ext && ext.runtime && ext.runtime.onStartup) {
  ext.runtime.onStartup.addListener(() => {
    syncRemoteRules(false);
  });
}

if (ext && ext.alarms && ext.alarms.onAlarm) {
  ext.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === RULES_ALARM_NAME) {
      syncRemoteRules(false);
    }
  });
}

if (ext && ext.tabs && ext.tabs.onRemoved) {
  ext.tabs.onRemoved.addListener((tabId) => {
    tabStates.delete(tabId);
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { validateRules, appendHistoryEntry, compareRulesVersion, HISTORY_LIMIT };
}
