/* Indefecator — History & Dynamic Rules Page Controller */
const ext = globalThis.browser ?? globalThis.chrome;

const elRulesVersion = document.getElementById("rulesVersion");
const elRulesUpdated = document.getElementById("rulesUpdated");
const elUpdateRulesBtn = document.getElementById("updateRulesBtn");
const elSearch = document.getElementById("searchInput");
const elExportBtn = document.getElementById("exportBtn");
const elClearBtn = document.getElementById("clearBtn");
const elStatusMsg = document.getElementById("statusMsg");
const elList = document.getElementById("list");

let fullHistory = [];

function formatTime(ts) {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return "—";
  }
}

function showStatus(text) {
  elStatusMsg.textContent = text;
  elStatusMsg.hidden = !text;
}

function renderList(query = "") {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? fullHistory.filter((item) => {
        if ((item.host || "").toLowerCase().includes(q)) return true;
        if ((item.pageUrl || "").toLowerCase().includes(q)) return true;
        return (item.links || []).some(
          (l) => (l.url || "").toLowerCase().includes(q) || (l.label || "").toLowerCase().includes(q)
        );
      })
    : fullHistory;

  elList.innerHTML = "";
  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = q
      ? "No matching swept entries."
      : "No swept pages recorded yet. Visit a gated site or click Sweep in the popup.";
    elList.appendChild(empty);
    return;
  }

  for (const item of filtered) {
    const card = document.createElement("article");
    card.className = "entry";

    const top = document.createElement("div");
    top.className = "entry-top";

    const host = document.createElement("span");
    host.className = "entry-host";
    host.textContent = item.host || "Unknown host";
    top.appendChild(host);

    const meta = document.createElement("div");
    meta.className = "entry-meta";

    const mode = document.createElement("span");
    mode.className = "pill";
    mode.textContent = `${item.mode || "auto"} · score ${item.score ?? 0}`;
    meta.appendChild(mode);

    const time = document.createElement("span");
    time.textContent = formatTime(item.ts);
    meta.appendChild(time);

    top.appendChild(meta);
    card.appendChild(top);

    if (item.pageUrl) {
      const pageLink = document.createElement("a");
      pageLink.className = "entry-page";
      pageLink.href = item.pageUrl;
      pageLink.target = "_blank";
      pageLink.rel = "noopener noreferrer";
      pageLink.textContent = item.pageUrl;
      card.appendChild(pageLink);
    }

    if (item.links && item.links.length > 0) {
      const ul = document.createElement("ul");
      ul.className = "entry-links";
      for (const l of item.links) {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = l.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = l.label && l.label !== l.url ? `${l.label} — ${l.url}` : l.url;
        li.appendChild(a);
        ul.appendChild(li);
      }
      card.appendChild(ul);
    }

    elList.appendChild(card);
  }
}

async function load() {
  const data = await ext.runtime.sendMessage({ type: "GET_HISTORY" });
  fullHistory = (data && data.history) || [];
  elRulesVersion.textContent = `Rules v${(data && data.rulesVersion) || "—"} (${(data && data.rulesCount) || 0} sites · ${(data && data.rulesSource) || "bundled"})`;
  elRulesUpdated.textContent = data && data.rulesUpdatedAt
    ? `Updated ${formatTime(data.rulesUpdatedAt)}`
    : "Using bundled rules";
  renderList(elSearch.value);
}

elSearch.addEventListener("input", () => renderList(elSearch.value));

elUpdateRulesBtn.addEventListener("click", async () => {
  elUpdateRulesBtn.disabled = true;
  elUpdateRulesBtn.textContent = "Updating...";
  showStatus("");
  try {
    const res = await ext.runtime.sendMessage({ type: "UPDATE_RULES_NOW" });
    if (res && res.ok) {
      showStatus(`Rules synced from GitHub (v${res.rules && res.rules.rulesVersion || "—"}).`);
      await load();
    } else {
      showStatus(`Could not reach GitHub rules feed (${(res && res.error) || "offline"}). Keeping cached rules.`);
    }
  } finally {
    elUpdateRulesBtn.disabled = false;
    elUpdateRulesBtn.textContent = "Update rules now";
  }
});

elExportBtn.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(fullHistory, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `indefecator-history-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

elClearBtn.addEventListener("click", async () => {
  await ext.runtime.sendMessage({ type: "CLEAR_HISTORY" });
  fullHistory = [];
  renderList("");
  showStatus("Local swept history cleared.");
});

load();
