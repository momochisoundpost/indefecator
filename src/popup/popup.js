/* Indefecator — Popup Controller (clean sans-serif, uBlock-style) */
const ext = globalThis.browser ?? globalThis.chrome;

const elHost = document.getElementById("host");
const elPowerBtn = document.getElementById("powerBtn");
const elSweepIconBtn = document.getElementById("sweepIconBtn");
const elLinksToggleBtn = document.getElementById("linksToggleBtn");
const elHistoryBtn = document.getElementById("historyBtn");
const elAboutBtn = document.getElementById("aboutBtn");
const elSweepBtn = document.getElementById("sweepBtn");
const elStatPage = document.getElementById("statPage");
const elStatScore = document.getElementById("statScore");
const elStatTotal = document.getElementById("statTotal");
const elStatSite = document.getElementById("statSite");
const elToolbarStatus = document.getElementById("toolbarStatus");
const elMoreDrawer = document.getElementById("moreDrawer");
const elMoreBtn = document.getElementById("moreBtn");
const elMoreText = document.getElementById("moreText");
const elMoreChevron = document.getElementById("moreChevron");
const elLinksSection = document.getElementById("linksSection");
const elLinksList = document.getElementById("linksList");

let currentTab = null;
let currentHost = "";
let isEnabled = true;

function setDrawerOpen(open) {
  elMoreDrawer.hidden = !open;
  elMoreBtn.setAttribute("aria-expanded", String(open));
  elMoreText.textContent = open ? "Less" : "More";
  elMoreChevron.classList.toggle("open", open);
}

function renderPower(enabled) {
  isEnabled = enabled;
  elPowerBtn.classList.toggle("on", enabled);
  elPowerBtn.setAttribute("aria-pressed", String(enabled));
  elPowerBtn.title = enabled
    ? "Click to disable Indefecator on this site"
    : "Click to enable Indefecator on this site";
}

function renderState(state, siteCount, totalSwept) {
  elStatSite.textContent = String(siteCount || 0);
  elStatTotal.textContent = String(totalSwept || 0);

  if (!state) {
    elStatPage.textContent = "0";
    elStatScore.textContent = "—";
    elToolbarStatus.textContent = "";
    elLinksSection.hidden = true;
    return;
  }

  const links = state.links || [];
  const pageCount = state.swept ? Math.max(links.length, 1) : 0;
  elStatPage.textContent = String(pageCount);

  let scoreLabel = String(state.score ?? 0);
  if (state.autoSwept) scoreLabel += " (auto-swept)";
  else if (state.swept) scoreLabel += " (swept)";
  else if (state.level === "medium") scoreLabel += " (possible gate)";
  elStatScore.textContent = scoreLabel;

  elToolbarStatus.textContent = state.swept
    ? `${links.length || 1} cleaned`
    : state.level === "medium"
      ? "Gate detected"
      : "";

  if (links.length > 0) {
    elLinksList.innerHTML = "";
    for (const item of links) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = item.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = item.label || item.url;
      li.appendChild(a);
      elLinksList.appendChild(li);
    }
    elLinksSection.hidden = false;
  } else {
    elLinksSection.hidden = true;
  }
}

async function runManualSweep() {
  if (!currentTab) return;
  elSweepBtn.disabled = true;
  elSweepIconBtn.disabled = true;
  elToolbarStatus.textContent = "Sweeping...";
  try {
    const res = await ext.tabs.sendMessage(currentTab.id, { type: "FORCE_SWEEP" });
    if (res) {
      const data = await ext.runtime.sendMessage({
        type: "GET_POPUP_DATA",
        host: currentHost,
        tabId: currentTab.id
      });
      renderState(res, data && data.siteCount, data && data.totalSwept);
    }
  } catch {
    elToolbarStatus.textContent = "Reload page first";
  } finally {
    elSweepBtn.disabled = false;
    elSweepIconBtn.disabled = false;
  }
}

async function load() {
  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  currentTab = tab || null;

  if (!tab || !tab.url || !/^https?:/i.test(tab.url)) {
    elHost.textContent = "Browser page";
    elSweepBtn.disabled = true;
    elSweepIconBtn.disabled = true;
    elPowerBtn.disabled = true;
    return;
  }

  currentHost = new URL(tab.url).hostname.toLowerCase();
  elHost.textContent = currentHost;

  const data = await ext.runtime.sendMessage({
    type: "GET_POPUP_DATA",
    host: currentHost,
    tabId: tab.id
  });

  renderPower(data ? data.enabled !== false : true);
  let pageState = data && data.state;

  try {
    const fresh = await ext.tabs.sendMessage(tab.id, { type: "GET_PAGE_STATE" });
    if (fresh) pageState = fresh;
  } catch {
    // Excluded native host or page not yet reloaded
  }

  renderState(pageState, data && data.siteCount, data && data.totalSwept);
}

elPowerBtn.addEventListener("click", async () => {
  if (!currentHost || !currentTab) return;
  const next = !isEnabled;
  await ext.runtime.sendMessage({
    type: "TOGGLE_SITE",
    host: currentHost,
    enabled: next,
    tabId: currentTab.id
  });
  renderPower(next);
});

elSweepBtn.addEventListener("click", runManualSweep);
elSweepIconBtn.addEventListener("click", runManualSweep);

elMoreBtn.addEventListener("click", () => {
  setDrawerOpen(elMoreDrawer.hidden);
});

elLinksToggleBtn.addEventListener("click", () => {
  setDrawerOpen(elMoreDrawer.hidden);
});

elHistoryBtn.addEventListener("click", () => {
  ext.tabs.create({ url: ext.runtime.getURL("src/history/history.html") });
});

elAboutBtn.addEventListener("click", () => {
  ext.tabs.create({ url: ext.runtime.getURL("src/about/about.html") });
});

load();
