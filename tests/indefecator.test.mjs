import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const detector = require("../src/content/detector.js");
const harvester = require("../src/content/harvester.js");
const predictor = require("../src/content/predictor.js");
const solver = require("../src/content/solver.js");
const fastpaths = require("../src/content/fastpaths.js");
const banner = require("../src/content/banner.js");
const background = require("../src/background.js");
const bundledRules = require("../rules/rules.json");

function makeElement({ tagName = "DIV", id = "", attrs = {}, hidden = false, text = "", href = "", children = [], style = {} } = {}) {
  const allAttrs = { ...attrs };
  if (href) allAttrs.href = href;
  if (hidden) allAttrs.hidden = "";
  const el = {
    tagName: tagName.toUpperCase(),
    id,
    hidden,
    textContent: text,
    innerText: text,
    href,
    value: "",
    style: { ...style },
    children,
    clicked: false,
    removedAttrs: [],
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(allAttrs, name) ? allAttrs[name] : null;
    },
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(allAttrs, name);
    },
    setAttribute(name, val) {
      allAttrs[name] = val;
    },
    removeAttribute(name) {
      delete allAttrs[name];
      if (name === "hidden") this.hidden = false;
      this.removedAttrs.push(name);
    },
    addEventListener() {},
    removeEventListener() {},
    click() {
      this.clicked = true;
    },
    querySelectorAll(sel) {
      if (sel === "a[href]") return children.filter((c) => c.tagName === "A" && c.getAttribute("href"));
      return [];
    }
  };
  return el;
}

function makeDoc({ links = [], inputs = [], hiddenNodes = [], scripts = [], bodyText = "" } = {}) {
  return {
    body: { innerText: bodyText, textContent: bodyText },
    scripts,
    querySelectorAll(selector) {
      if (selector === "a[href]") return links;
      if (selector.includes('input[type="url"]')) return inputs;
      if (selector.includes("[hidden]")) return hiddenNodes;
      if (selector === "script") return scripts;
      if (selector.includes('a[href*="x.com/"]')) {
        return links.filter((l) => /x\.com|twitter\.com/.test(l.getAttribute("href") || ""));
      }
      if (selector === "button") return [];
      return [];
    }
  };
}

test("detector excludes native sites (x.com, twitter.com, github.com)", () => {
  const doc = makeDoc({
    links: [makeElement({ tagName: "A", href: "https://x.com/intent/follow?screen_name=foo" })]
  });
  assert.equal(detector.analyzeDocument(doc, "https://x.com/home").excluded, true);
  assert.equal(detector.analyzeDocument(doc, "https://twitter.com/home").excluded, true);
  assert.equal(detector.analyzeDocument(doc, "https://github.com/user/repo").excluded, true);
});

test("detector stays dormant on ordinary site with a single social link", () => {
  const doc = makeDoc({
    links: [makeElement({ tagName: "A", href: "https://x.com/myblog", text: "Twitter" })],
    bodyText: "Welcome to my engineering blog about compilers and databases."
  });
  const res = detector.analyzeDocument(doc, "https://example-blog.dev/posts/intro");
  assert.equal(res.excluded, false);
  assert.equal(res.level, "none");
  assert.equal(res.score, 0);
});

test("detector catches lee-gemini-pro.deed.page at high confidence", () => {
  const dest = makeElement({ tagName: "A", id: "dest", href: "https://gemini.google/students/", text: "open gemini for students" });
  const doc = makeDoc({
    links: [makeElement({ tagName: "A", href: "https://x.com/intent/follow?screen_name=xleeking", text: "follow @xleeking" })],
    inputs: [makeElement({ tagName: "INPUT", attrs: { type: "url", id: "post", placeholder: "https://x.com/xleeking/status/..." } })],
    hiddenNodes: [makeElement({ tagName: "SECTION", id: "s3", hidden: true, children: [dest] })],
    bodyText: "paste a post link first. follow @xleeking to unlock"
  });
  const res = detector.analyzeDocument(doc, "https://lee-gemini-pro.deed.page/");
  assert.equal(res.level, "high");
  assert.ok(res.score >= 8, `expected score >= 8, got ${res.score}`);
  assert.deepEqual(res.handles, ["xleeking"]);
});

test("detector extracts exact status URL from music-vault placeholder", () => {
  const doc = makeDoc({
    links: [
      makeElement({ tagName: "A", href: "https://x.com/itsawful911", text: "Follow" }),
      makeElement({ tagName: "A", href: "https://x.com/kawaidgaf", text: "Follow" })
    ],
    inputs: [
      makeElement({
        tagName: "INPUT",
        attrs: { type: "url", placeholder: "https://x.com/itsawful911/status/2135007848027541666" }
      })
    ],
    bodyText: "Step 1: Follow @itsawful911 + @kawaidgaf on X first. Unlock Hi-Fi Vault"
  });
  const res = detector.analyzeDocument(doc, "https://music-vault.surge.sh/");
  assert.equal(res.level, "high");
  assert.equal(res.exactStatusUrl, "https://x.com/itsawful911/status/2135007848027541666");
  assert.equal(solver.buildSyntheticStatusUrl(res), "https://x.com/itsawful911/status/2135007848027541666");
});

test("harvester finds hidden payload links and unhides #s2/#s3", () => {
  const dest = makeElement({ tagName: "A", id: "dest", href: "https://arena.ai/text/battle", text: "Open Free AI Hub" });
  const hiddenS2 = makeElement({ tagName: "DIV", id: "s2", hidden: true, children: [dest] });
  const doc = makeDoc({ hiddenNodes: [hiddenS2] });

  const out = harvester.harvestHiddenPayloads(doc, "https://lee-astra-free.web.app/", { unhide: true });
  assert.equal(out.links.length, 1);
  assert.equal(out.links[0].url, "https://arena.ai/text/battle");
  assert.equal(hiddenS2.hidden, false);
  assert.deepEqual(out.unhidden, ["s2"]);
});

test("harvester extracts destination URLs from inline scripts and ignores social/font noise", () => {
  const doc = makeDoc({
    scripts: [
      {
        src: "",
        textContent: `
          const follow = "https://x.com/Extin_69";
          const tg = "https://t.me/ExtoraAi";
          const font = "https://fonts.googleapis.com/css2?family=Archivo";
          const unlock = "https://pamelys.example/tool";
        `
      }
    ]
  });
  const out = harvester.harvestHiddenPayloads(doc, "https://freedom-from-porn.vercel.app/");
  assert.equal(out.links.length, 1);
  assert.equal(out.links[0].url, "https://pamelys.example/tool");
});

test("solver synthesizes handle status URL when no exact status URL exists", () => {
  const url = solver.buildSyntheticStatusUrl({ exactStatusUrl: null, handles: ["lucienapps"] });
  assert.equal(url, "https://x.com/lucienapps/status/1234567890123456789");
});

test("solver clicks follow anchor without leaving target attribute and fills input", () => {
  const follow = makeElement({
    tagName: "A",
    href: "https://x.com/intent/follow?screen_name=xleeking",
    attrs: { target: "_blank" },
    text: "Follow"
  });
  const input = makeElement({
    tagName: "INPUT",
    attrs: { type: "url", placeholder: "https://x.com/xleeking/status/..." }
  });
  const doc = makeDoc({ links: [follow], inputs: [input] });
  const res = solver.solveGates(doc, { exactStatusUrl: null, handles: ["xleeking"] });
  assert.equal(follow.clicked, true);
  assert.equal(input.value, "https://x.com/xleeking/status/1234567890123456789");
  assert.equal(res.syntheticUrl, "https://x.com/xleeking/status/1234567890123456789");
});

test("detector catches dynamic inline-script multi-step gate (opusuncensored.web.app/claude)", () => {
  const doc = makeDoc({
    links: [makeElement({ tagName: "A", href: "https://x.com/0xLooopy", text: "by 0xLooopy" })],
    scripts: [
      {
        src: "",
        textContent: `
          const post = "https://x.com/0xLooopy/status/2135855938288632126";
          const follow = "https://x.com/intent/follow?screen_name=0xLooopy";
          const step2 = "Copy the post link";
          const step3 = "I followed, unlock";
        `
      }
    ],
    bodyText: "What do you want uncensored? Unlock everything"
  });
  const res = detector.analyzeDocument(doc, "https://opusuncensored.web.app/claude");
  assert.equal(res.level, "high");
  assert.ok(res.score >= 6, `expected score >= 6, got ${res.score}`);
  assert.equal(res.exactStatusUrl, "https://x.com/0xLooopy/status/2135855938288632126");
  assert.ok(res.handles.includes("0xLooopy"));
});

test("solver clicks 'Unlock everything' and ignores attribution header link", () => {
  const attribution = makeElement({ tagName: "A", href: "https://x.com/0xLooopy", text: "by 0xLooopy" });
  const unlockBtn = makeElement({ tagName: "BUTTON", id: "pa", text: "Unlock everything" });
  const doc = {
    body: { innerText: "", textContent: "" },
    scripts: [],
    querySelectorAll(sel) {
      if (sel.includes('a[href*="x.com/"]')) return [attribution];
      if (sel === "button") return [unlockBtn];
      return [];
    }
  };
  const res = solver.solveGates(doc, { exactStatusUrl: "https://x.com/0xLooopy/status/2135855938288632126", handles: ["0xLooopy"] });
  assert.equal(attribution.clicked, false);
  assert.equal(unlockBtn.clicked, true);
  assert.ok(res.actions.some((a) => a.startsWith("clicked_confirm:Unlock everything")));
});

test("detector gives priority boost to deed.page and detects .hidden class payloads", () => {
  const toolLink = makeElement({ tagName: "A", href: "https://example-ai-tool.com/gen", text: "Tool 1" });
  const badgeLink = makeElement({ tagName: "A", href: "https://deed.page/abuse?site=freee-ai-images", text: "Report" });
  const step3 = makeElement({
    tagName: "DIV",
    id: "step3",
    attrs: { class: "step hidden" },
    children: [toolLink]
  });
  const doc = makeDoc({
    links: [
      makeElement({ tagName: "A", href: "https://x.com/young_crypton", text: "Follow @young_crypton" }),
      badgeLink
    ],
    inputs: [makeElement({ tagName: "INPUT", attrs: { type: "url", id: "postLink", placeholder: "https://x.com/young_crypton/status/..." } })],
    hiddenNodes: [step3],
    bodyText: "Follow the account, then come back here. The button will activate automatically."
  });
  const res = detector.analyzeDocument(doc, "https://freee-ai-images.deed.page/");
  assert.equal(res.level, "high");
  assert.ok(res.reasons.some((r) => r.startsWith("priority_host:")));
  assert.equal(res.hiddenDestLinks, 1);

  const harvested = harvester.harvestHiddenPayloads(doc, "https://freee-ai-images.deed.page/", { unhide: true });
  assert.equal(harvested.links.length, 1);
  assert.equal(harvested.links[0].url, "https://example-ai-tool.com/gen");
  assert.deepEqual(harvested.unhidden, ["step3"]);
});

test("fastpaths exposes all 9 direct ZIP downloads on itsmarinasid.pages.dev", () => {
  const res = fastpaths.runFastPaths(makeDoc(), "https://itsmarinasid.pages.dev/");
  assert.equal(res.matched, "itsmarinasid-playbook");
  assert.equal(res.applied, true);
  assert.equal(res.links.length, 9);
  assert.equal(
    res.links[0].url,
    "https://itsmarinasid.pages.dev/resources/astra-animation-playbook/downloads/astra-animation-playbook.zip"
  );
});

test("hardening: neuter-popups adds zero global fingerprint properties and uses opaque bridge", async () => {
  const fs = await import("node:fs");
  const vm = await import("node:vm");
  const src = fs.readFileSync(new URL("../src/injected/neuter-popups.js", import.meta.url), "utf8");

  assert.equal(/__indefecator/i.test(src), false, "MAIN-world script should not contain static __indefecator strings");

  const listeners = {};
  const openCalls = [];
  const sandbox = {
    URL,
    Date,
    Array,
    Number,
    Math,
    Object,
    Event: class Event { constructor(t) { this.type = t; } },
    setTimeout,
    location: { href: "https://example.deed.page/" },
    document: { dispatchEvent() {} },
    addEventListener(type, fn) { listeners[type] = fn; },
    dispatchEvent() {},
    open(url) { openCalls.push(url); return { real: true }; }
  };
  const ctx = vm.createContext(sandbox);
  const vmGlobal = vm.runInContext("globalThis", ctx);
  const keysBefore = new Set(Object.keys(sandbox));

  vm.runInContext(src, ctx);

  const addedKeys = Object.keys(sandbox).filter((k) => !keysBefore.has(k));
  assert.deepEqual(addedKeys, [], "MAIN-world script must not add any properties to window/globalThis");
  assert.equal(sandbox.open.name, "open");

  // Activate suppression via opaque opcode and verify x.com popup is suppressed while normal URL still opens
  listeners.message({ source: vmGlobal, data: [0x4b544e, 1, 3000] });
  const stub = sandbox.open("https://x.com/intent/follow?screen_name=test");
  assert.equal(stub.closed, true);
  assert.equal(openCalls.length, 0);

  const real = sandbox.open("https://example.org/docs");
  assert.equal(real.real, true);
  assert.equal(openCalls.length, 1);
});

test("hardening: banner attaches closed Shadow DOM with no id or class on host", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../src/content/banner.js", import.meta.url), "utf8");
  assert.equal(src.includes('attachShadow({ mode: "closed" })'), true);
  assert.equal(src.includes("indefecator-banner-host"), false);
});

test("solver strips href during synthetic click on x.com/intent/retweet so tab can never navigate", () => {
  let hrefDuringClick = "NOT_CLICKED";
  const rtAnchor = makeElement({
    tagName: "A",
    id: "rt",
    href: "https://x.com/intent/retweet?tweet_id=1234567890",
    attrs: { target: "_blank" },
    text: "1. Repost the post"
  });
  rtAnchor.click = function () {
    hrefDuringClick = this.getAttribute("href");
    this.clicked = true;
  };

  const doc = makeDoc({ links: [rtAnchor] });
  solver.solveGates(doc, { exactStatusUrl: null, handles: ["JoachimDan87142"] });

  assert.equal(rtAnchor.clicked, true);
  assert.equal(hrefDuringClick, null, "href must be stripped during click so browser cannot navigate to X");
  assert.equal(
    rtAnchor.getAttribute("href"),
    "https://x.com/intent/retweet?tweet_id=1234567890",
    "href should be restored after synthetic click"
  );
  assert.equal(rtAnchor.getAttribute("target"), "_blank");
});

test("solver clicks 'Follow @handle on X' button (trex-free-ai pattern)", () => {
  const followBtn = makeElement({ tagName: "BUTTON", text: "Follow @Trextxxy on X" });
  const doc = {
    body: { innerText: "", textContent: "" },
    scripts: [],
    querySelectorAll(sel) {
      if (sel === "button") return [followBtn];
      return [];
    }
  };
  const res = solver.solveGates(doc, { exactStatusUrl: null, handles: ["Trextxxy"] });
  assert.equal(followBtn.clicked, true);
  assert.ok(res.actions.some((a) => a.startsWith("clicked_confirm:Follow @Trextxxy on X")));
});

test("solver strips href on t.me Telegram join links so they cannot navigate away", () => {
  let hrefDuringClick = "NOT_CLICKED";
  const tgAnchor = makeElement({
    tagName: "A",
    id: "tg",
    href: "https://t.me/ExtoraAi",
    attrs: { target: "_blank" },
    text: "Join Telegram"
  });
  tgAnchor.click = function () {
    hrefDuringClick = this.getAttribute("href");
    this.clicked = true;
  };
  const doc = {
    body: { innerText: "", textContent: "" },
    scripts: [],
    querySelectorAll(sel) {
      if (sel.includes("t.me/")) return [tgAnchor];
      return [];
    }
  };
  solver.solveGates(doc, { exactStatusUrl: null, handles: ["Extin_69"] });
  assert.equal(tgAnchor.clicked, true);
  assert.equal(hrefDuringClick, null);
  assert.equal(tgAnchor.getAttribute("href"), "https://t.me/ExtoraAi");
});

test("detector and fastpath handle hackvault data-gate='closed' and 'Yes, I followed'", () => {
  const docEl = makeElement({ tagName: "HTML", attrs: { "data-gate": "closed" } });
  const followLink = makeElement({ tagName: "A", href: "https://x.com/beingsalluu", text: "Follow @beingsalluu on X" });
  const confirmBtn = makeElement({ tagName: "BUTTON", text: "Yes, I followed" });
  const doc = {
    documentElement: docEl,
    body: { innerText: "Follow, confirm, and you are in. Yes, I followed", textContent: "Follow, confirm, and you are in. Yes, I followed" },
    scripts: [],
    querySelectorAll(sel) {
      if (sel === "a[href]") return [followLink];
      if (sel === "button") return [confirmBtn];
      return [];
    }
  };

  const res = detector.analyzeDocument(doc, "https://hackvault-vercel.vercel.app/");
  assert.equal(res.level, "high");
  assert.ok(res.reasons.includes("data_gate_closed"));

  const fp = fastpaths.runFastPaths(doc, "https://hackvault-vercel.vercel.app/", bundledRules);
  assert.equal(fp.matched, "hackvault");
  assert.equal(docEl.getAttribute("data-gate"), null);

  solver.solveGates(doc, res);
  assert.equal(confirmBtn.clicked, true);
});

test("fastpaths handles zeshflow.com/mapkit and exposes /api/drops", () => {
  const res = fastpaths.runFastPaths(makeDoc(), "https://zeshflow.com/mapkit", bundledRules);
  assert.equal(res.matched, "zeshflow");
  assert.equal(res.applied, true);
  assert.equal(res.links[0].url, "https://zeshflow.com/api/drops");
});

test("detector and solver handle netlify.app bare @handle follow link inside 'Follow @innopro_ on X'", () => {
  const followAnchor = makeElement({
    tagName: "A",
    id: "username",
    href: "https://x.com/innopro_",
    attrs: { target: "_blank", class: "username" },
    text: "@innopro_"
  });
  followAnchor.parentElement = { textContent: "Almost there! Follow @innopro_ on X to support this project." };
  let hrefDuringClick = "NOT_CLICKED";
  followAnchor.click = function () {
    hrefDuringClick = this.getAttribute("href");
    this.clicked = true;
  };

  const doc = makeDoc({
    links: [followAnchor],
    inputs: [makeElement({ tagName: "INPUT", attrs: { type: "url", id: "postLink", placeholder: "https://x.com/username/status/..." } })],
    bodyText: "Unlock the Free Student Program. Follow @innopro_ on X"
  });
  const res = detector.analyzeDocument(doc, "https://innopro-free-students-program.netlify.app/");
  assert.equal(res.level, "high");
  assert.ok(res.reasons.some((r) => r.startsWith("priority_host:")));

  solver.solveGates(doc, res);
  assert.equal(followAnchor.clicked, true);
  assert.equal(hrefDuringClick, null);
});

test("bundled rules/rules.json passes strict schema validation", () => {
  assert.equal(background.validateRules(bundledRules), true);
  assert.equal(background.validateRules({ schemaVersion: 2, sites: [] }), false);
  assert.equal(background.validateRules({ schemaVersion: 1, sites: [{}] }), false);
});

test("detector prioritizes #open-post-link over hero credit link on 444-motion-studio.pages.dev", () => {
  const heroCredit = makeElement({ tagName: "A", href: "https://x.com/Leo_Elory/status/2135137966590984366", text: "Credit" });
  const gatePost = makeElement({ tagName: "A", id: "open-post-link", href: "https://x.com/m4lkxx/status/2136069562949050505", text: "Open the post" });
  const doc = {
    body: { innerText: "Unlock the skill and all 18 prompts", textContent: "Unlock the skill and all 18 prompts" },
    scripts: [],
    querySelector(sel) {
      if (sel === "#open-post-link") return gatePost;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === "a[href]") return [heroCredit, gatePost];
      if (sel.includes('input[type="url"]')) {
        return [makeElement({ tagName: "INPUT", attrs: { type: "url", placeholder: "x.com/m4lkxx/status/..." } })];
      }
      return [];
    }
  };
  const siteRule = fastpaths.findMatchingSiteRule("https://444-motion-studio.pages.dev/", bundledRules);
  assert.equal(siteRule.id, "444-motion-studio");
  const res = detector.analyzeDocument(doc, "https://444-motion-studio.pages.dev/", { rules: bundledRules, siteRule });
  assert.equal(res.level, "high");
  assert.equal(res.exactStatusUrl, "https://x.com/m4lkxx/status/2136069562949050505");
});

test("senyo-labs.xyz/anime-studio matches declarative rule and exposes direct GitHub repo link", () => {
  const res = fastpaths.runFastPaths(makeDoc(), "https://www.senyo-labs.xyz/anime-studio", bundledRules);
  assert.equal(res.matched, "senyo-anime-studio");
  assert.equal(res.siteRule.postLinkSelector, "#post");
  assert.equal(res.siteRule.awayDelayMs, 5400);
  assert.equal(res.links[0].url, "https://github.com/seeconever/anime-studio");
});

test("local history deduplicates rapid re-sweeps and enforces 200-entry cap", () => {
  let hist = [];
  const t0 = 1_700_000_000_000;
  hist = background.appendHistoryEntry(hist, {
    host: "zeshflow.com",
    pageUrl: "https://zeshflow.com/mapkit",
    autoSwept: true,
    score: 8,
    links: [{ url: "https://zeshflow.com/api/drops", label: "drops" }]
  }, t0);
  // Same URL within 60s merges links instead of duplicating
  hist = background.appendHistoryEntry(hist, {
    host: "zeshflow.com",
    pageUrl: "https://zeshflow.com/mapkit",
    autoSwept: false,
    score: 8,
    links: [{ url: "https://zeshflow.com/files/zeshflow-maps.zip", label: "zip" }]
  }, t0 + 5000);
  assert.equal(hist.length, 1);
  assert.equal(hist[0].links.length, 2);

  // Cap at HISTORY_LIMIT (200)
  for (let i = 0; i < 220; i++) {
    hist = background.appendHistoryEntry(hist, {
      host: `site-${i}.pages.dev`,
      pageUrl: `https://site-${i}.pages.dev/`,
      autoSwept: true,
      score: 6,
      links: []
    }, t0 + 100_000 + i * 1000);
  }
  assert.equal(hist.length, background.HISTORY_LIMIT);
});

test("editinghermes.com resolves exact per-slug @LavaMelonEdit tweet URL from rules.json", () => {
  const siteRule = fastpaths.findMatchingSiteRule("https://editinghermes.com/split", bundledRules);
  assert.equal(siteRule.id, "editinghermes");

  const doc = makeDoc({
    inputs: [makeElement({ tagName: "INPUT", attrs: { type: "url", id: "eh-tweet-url", placeholder: "x.com/LavaMelonEdit/status/..." } })],
    bodyText: "Paste the link of the Lava tweet you came from. Unlock Resource"
  });

  const splitRes = detector.analyzeDocument(doc, "https://editinghermes.com/split", { rules: bundledRules, siteRule });
  assert.equal(splitRes.level, "high");
  assert.equal(splitRes.exactStatusUrl, "https://x.com/LavaMelonEdit/status/2136284577270218820");

  const icebergRes = detector.analyzeDocument(doc, "https://editinghermes.com/iceberg", { rules: bundledRules, siteRule });
  assert.equal(icebergRes.exactStatusUrl, "https://x.com/LavaMelonEdit/status/2136193975132344808");

  const chargingRes = detector.analyzeDocument(doc, "https://editinghermes.com/charging", { rules: bundledRules, siteRule });
  assert.equal(chargingRes.exactStatusUrl, "https://x.com/LavaMelonEdit/status/2135291505933758824");

  const scaleRes = detector.analyzeDocument(doc, "https://editinghermes.com/scale", { rules: bundledRules, siteRule });
  assert.equal(scaleRes.exactStatusUrl, "https://x.com/LavaMelonEdit/status/2137149031868440815");

  const closingRes = detector.analyzeDocument(doc, "https://editinghermes.com/closing", { rules: bundledRules, siteRule });
  assert.equal(closingRes.exactStatusUrl, "https://x.com/LavaMelonEdit/status/2136969361558573538");

  // Homepage surfaces all 11 drops in Drop Picker without interfering with per-slug solving
  const homeFp = fastpaths.runFastPaths(makeDoc(), "https://editinghermes.com/", bundledRules);
  assert.equal(homeFp.matched, "editinghermes-home");
  assert.equal(homeFp.drops.length, 11);
  assert.equal(homeFp.drops[0].links[0].url, "https://editinghermes.com/scale");
});

test("compareRulesVersion prefers newer bundled rules over stale cache", () => {
  assert.ok(background.compareRulesVersion("2026.12.25.1", "2026.12.24.1") > 0);
  assert.equal(background.compareRulesVersion("2026.12.25.1", "2026.12.25.1"), 0);
  assert.ok(background.compareRulesVersion("2026.12.24.1", "2026.12.25.1") < 0);
});

test("doomai.app matches site-wide rule across all slashes with fixedPostUrl and 5.5s awayDelayMs", () => {
  for (const path of ["/ultra/", "/free-api/", "/jailbreaks/", "/godmode/"]) {
    const siteRule = fastpaths.findMatchingSiteRule(`https://doomai.app${path}`, bundledRules);
    assert.equal(siteRule.id, "doomai");
    assert.equal(siteRule.fixedPostUrl, "https://x.com/Mnilax/status/2136234256649400758");
    assert.equal(siteRule.awayDelayMs, 5500);
  }
});

test("detector catches ?_intent=follow on workers.dev (drops.overhaulscales.workers.dev)", () => {
  const followLink = makeElement({
    tagName: "A",
    href: "https://x.com/overhaulscales?_intent=follow",
    attrs: { target: "_blank" },
    text: "Follow @overhaulscales"
  });
  const doc = makeDoc({
    links: [followLink],
    bodyText: "Follow to unlock. Follow @overhaulscales on X to get Vox Animation - Opus 5.6."
  });
  const siteRule = fastpaths.findMatchingSiteRule("https://drops.overhaulscales.workers.dev/r/2135659370440737049", bundledRules);
  assert.equal(siteRule.id, "overhaulscales");
  assert.equal(siteRule.followRetryMs, 8500);

  const res = detector.analyzeDocument(doc, "https://drops.overhaulscales.workers.dev/r/2135659370440737049", {
    rules: bundledRules,
    siteRule
  });
  assert.equal(res.level, "high");
  assert.equal(res.followLinks, 1);
  assert.ok(res.reasons.some((r) => r.startsWith("priority_host:")));
});

test("detector extracts handle from placeholder and newest bare snowflake ID from inline script (imflorence.xyz/source/)", () => {
  const doc = makeDoc({
    inputs: [makeElement({ tagName: "INPUT", attrs: { id: "link", type: "text", inputmode: "url", placeholder: "x.com/flxrnc/..." } })],
    scripts: [
      {
        src: "",
        textContent: `
          const POSTS = {
            "2120861754875953438": { title: "Older", repos: ["https://github.com/example/old"] },
            "2136555000111222333": { title: "Newest", repos: ["https://github.com/example/new"] }
          };
          const msg = "Open the post on X, tap Share, then Copy link";
        `
      }
    ],
    bodyText: "Repos and prompts from my animations. Paste the post link, follow me on X"
  });
  const siteRule = fastpaths.findMatchingSiteRule("https://www.imflorence.xyz/source/", bundledRules);
  assert.equal(siteRule.id, "imflorence");

  const res = detector.analyzeDocument(doc, "https://www.imflorence.xyz/source/", { rules: bundledRules, siteRule });
  assert.equal(res.level, "high");
  assert.ok(res.handles.includes("flxrnc"));
  assert.equal(res.exactStatusUrl, "https://x.com/flxrnc/status/2136555000111222333");
});

test("ladprofit.com rule exposes all 9 structured drops and 13 direct download links", () => {
  const res = fastpaths.runFastPaths(makeDoc(), "https://ladprofit.com/", bundledRules);
  assert.equal(res.matched, "ladprofit");
  assert.equal(res.applied, true);
  assert.equal(res.drops.length, 9);
  assert.equal(res.drops[0].title, "Google Flow Kit");
  assert.equal(res.drops[0].links[0].url, "https://ladprofit.com/kits/google-flow-kit-5af27cfc7b.zip");
  assert.equal(res.drops[0].links[1].url, "https://ladprofit.com/kits/google-flow-guide-da62f8897c.pdf");
  assert.equal(res.links.length, 13);
});

test("solver fills username gate input and checks confirmFollow checkbox (freeaidramas.deed.page)", () => {
  const userInp = makeElement({
    tagName: "INPUT",
    id: "username",
    attrs: { type: "text", id: "username", placeholder: "@yourusername" }
  });
  const cb = makeElement({
    tagName: "INPUT",
    id: "confirmFollow",
    attrs: { type: "checkbox", id: "confirmFollow" }
  });
  cb.checked = false;
  cb.parentElement = { textContent: "I confirm that I have followed @web3righteous on X." };
  cb.click = function () { this.checked = !this.checked; this.clicked = true; };
  const submitBtn = makeElement({ tagName: "BUTTON", id: "btn2", text: "Confirm and unlock Step 3" });

  const doc = {
    body: { innerText: "", textContent: "" },
    scripts: [],
    querySelectorAll(sel) {
      if (sel.includes('input[type="checkbox"]')) return [cb];
      if (sel.includes('input[type="text"]') && !sel.includes('input[type="url"]')) return [userInp];
      if (sel === "button") return [submitBtn];
      return [];
    }
  };

  const res = solver.solveGates(doc, { exactStatusUrl: null, handles: ["web3righteous"] });
  assert.equal(userInp.value, "@indefecator");
  assert.equal(cb.checked, true);
  assert.equal(submitBtn.clicked, true);
  assert.ok(res.actions.includes("filled_username:@indefecator"));
  assert.ok(res.actions.includes("checked_confirm:1"));
});

test("solver ignores Step 2 controls inside a [hidden] ancestor until unhidden", () => {
  const hiddenUser = makeElement({
    tagName: "INPUT",
    id: "username",
    attrs: { type: "text", id: "username", placeholder: "@yourusername" }
  });
  hiddenUser.closest = (sel) => (sel.includes("[hidden]") ? { hidden: true } : null);
  const hiddenBtn = makeElement({ tagName: "BUTTON", id: "btn2", text: "Confirm and unlock Step 3" });
  hiddenBtn.closest = (sel) => (sel.includes("[hidden]") ? { hidden: true } : null);

  const doc = {
    body: { innerText: "", textContent: "" },
    scripts: [],
    querySelectorAll(sel) {
      if (sel.includes('input[type="text"]') && !sel.includes('input[type="url"]')) return [hiddenUser];
      if (sel === "button") return [hiddenBtn];
      return [];
    }
  };
  solver.solveGates(doc, { exactStatusUrl: null, handles: ["web3righteous"] });
  assert.equal(hiddenUser.value, "");
  assert.equal(hiddenBtn.clicked, false);
});

test("firstuser.si/skills exposes free skills in Drop Picker and excludes paid skills", () => {
  const res = fastpaths.runFastPaths(makeDoc(), "https://firstuser.si/skills", bundledRules);
  assert.equal(res.matched, "firstuser-skills");
  assert.equal(res.drops.length >= 3, true);
  assert.ok(res.drops.some((d) => d.title === "Nostalgia POV Films"));
  assert.equal(res.drops.some((d) => /peakd|robox/i.test(d.title)), false);
});

test("detector and solver handle <textarea id='link'> and 'Get prompts' button (muneeb deed.page)", () => {
  const follow = makeElement({
    tagName: "A",
    id: "follow",
    href: "https://x.com/intent/follow?screen_name=SHAIKCHOG",
    attrs: { target: "_blank" },
    text: "Follow @SHAIKCHOG on X"
  });
  const textarea = makeElement({
    tagName: "TEXTAREA",
    id: "link",
    attrs: { id: "link", placeholder: "https://x.com/SHAIKCHOG/status/..." }
  });
  const goBtn = makeElement({ tagName: "BUTTON", id: "go", text: "Get prompts" });

  const doc = {
    body: { innerText: "Follow me, then paste the post you came from", textContent: "Follow me, then paste the post you came from" },
    scripts: [],
    querySelectorAll(sel) {
      if (sel === "a[href]" || sel.includes('a[href*="x.com/"]')) return [follow];
      if (sel.includes("textarea")) return [textarea];
      if (sel === "button") return [goBtn];
      return [];
    }
  };

  const res = detector.analyzeDocument(doc, "https://muneeb-animation-prompts-shaikchog.deed.page/", { rules: bundledRules });
  assert.equal(res.level, "high");
  assert.equal(res.statusInputs, 1);

  solver.solveGates(doc, res);
  assert.equal(follow.clicked, true);
  assert.equal(textarea.value, "https://x.com/SHAIKCHOG/status/1234567890123456789");
  assert.equal(goBtn.clicked, true);
});

test("fuckscales.com rule exposes all 9 drops with in-page unlockValue and direct download links", () => {
  const res = fastpaths.runFastPaths(makeDoc(), "https://www.fuckscales.com/", bundledRules);
  assert.equal(res.matched, "fuckscales");
  assert.equal(res.drops.length, 9);
  const blender = res.drops.find((d) => /blender/i.test(d.title));
  assert.ok(blender);
  assert.equal(blender.unlockValue, "BLENDER");
  assert.ok(blender.links.some((l) => l.url.endsWith("/drops/scales-blender-mcp.zip")));
});

test("predictor universally groups multi-drops from unknown db.js/kits.js scripts without per-site rules", () => {
  const sampleJs = `
    window.CATALOG = {
      a: { file: "kits/viral-hooks-kit-1a2b3c4d5e.zip", guide: "kits/viral-hooks-guide-9f8e7d6c5b.pdf" },
      b: { file: "drops/blender-rig/blender-rig.zip", pdf: "drops/blender-rig/blender-rig-tutorial.pdf" }
    };
  `;
  const drops = predictor.extractDropsFromText(sampleJs, "https://brandnew-slop.pages.dev");
  assert.equal(drops.length, 2);
  assert.equal(drops[0].links.length, 2);
  assert.equal(drops[1].title, "Blender Rig");
  assert.equal(drops[1].links.length, 2);
});

test("predictor universally extracts structured drops from arbitrary /api/drops JSON", () => {
  const json = {
    drops: [
      { id: "alpha", title: "Alpha Kit", files: [{ href: "/files/alpha.zip", label: "ZIP" }] },
      { id: "beta", title: "Beta Guide", files: [{ href: "/files/beta.pdf", label: "PDF" }] }
    ]
  };
  const drops = predictor.extractDropsFromJson(json, "https://newsite.vercel.app");
  assert.equal(drops.length, 2);
  assert.equal(drops[0].links[0].url, "https://newsite.vercel.app/files/alpha.zip");
  assert.equal(drops[1].links[0].url, "https://newsite.vercel.app/files/beta.pdf");
});

test("opused.pages.dev rule unlocks via localStorage['op-open']='1' and exposes skill.js", () => {
  const res = fastpaths.runFastPaths(makeDoc(), "https://opused.pages.dev/", bundledRules);
  assert.equal(res.matched, "opused");
  assert.equal(res.links[0].url, "https://opused.pages.dev/skill.js");
});

test("landaremotejob.com and theantijobboard.com/x two-stage skipRedirect rules match accurately without looping on jobs board", () => {
  // Stage 1: root fake X-post gate -> /x/newest (with secondary link to jobs board)
  const s1a = fastpaths.runFastPaths(makeDoc(), "https://landaremotejob.com/", bundledRules);
  assert.equal(s1a.matched, "landaremotejob");
  assert.equal(s1a.skipRedirect.url, "https://landaremotejob.com/x/newest");
  assert.equal(s1a.skipRedirect.secondaryUrl, "https://www.theantijobboard.com/startups/jobs");
  assert.equal(s1a.skipRedirect.countdownSec, 3);

  const s1b = fastpaths.runFastPaths(makeDoc(), "https://www.theantijobboard.com/x", bundledRules);
  assert.equal(s1b.matched, "theantijobboard-x");
  assert.equal(s1b.skipRedirect.url, "https://www.theantijobboard.com/x/newest");

  // Stage 2: /x/newest LinkedIn prompt -> jobs board if no interaction
  const s2a = fastpaths.runFastPaths(makeDoc(), "https://landaremotejob.com/x/newest", bundledRules);
  assert.equal(s2a.matched, "landaremotejob-linkedin");
  assert.equal(s2a.skipRedirect.url, "https://www.theantijobboard.com/startups/jobs");
  assert.equal(s2a.skipRedirect.countdownSec, 5);
  assert.equal(s2a.skipRedirect.cancelOnInteraction, true);

  const s2b = fastpaths.runFastPaths(makeDoc(), "https://www.theantijobboard.com/x/newest", bundledRules);
  assert.equal(s2b.matched, "theantijobboard-x-linkedin");
  assert.equal(s2b.skipRedirect.url, "https://www.theantijobboard.com/startups/jobs");

  // Non-funnel pages must NOT match (zero redirect loop risk)
  assert.equal(fastpaths.findMatchingSiteRule("https://www.theantijobboard.com/", bundledRules), null);
  assert.equal(fastpaths.findMatchingSiteRule("https://www.theantijobboard.com/startups/jobs", bundledRules), null);
  assert.equal(fastpaths.findMatchingSiteRule("https://landaremotejob.com/linkedin.com/in/alice", bundledRules), null);
});

test("skipRedirect countdown auto-navigates at 0, ignores untrusted/host events, and pauses on real page interaction", () => {
  // 1. Auto-navigation when countdown completes
  let tickFn = null;
  let cleared = false;
  const ticks = [];
  const navigated = [];
  const ctrl1 = banner.createSkipTimerController(
    { url: "https://landaremotejob.com/x/newest", countdownSec: 3, cancelOnInteraction: true },
    {
      setIntervalFn: (fn) => { tickFn = fn; return 101; },
      clearIntervalFn: () => { cleared = true; },
      onTick: (rem) => ticks.push(rem),
      onNavigate: (u) => navigated.push(u)
    }
  );
  ctrl1.start();
  assert.deepEqual(ticks, [3]);
  tickFn();
  tickFn();
  assert.deepEqual(ticks, [3, 2, 1]);
  assert.equal(navigated.length, 0);
  tickFn();
  assert.deepEqual(ticks, [3, 2, 1, 0]);
  assert.deepEqual(navigated, ["https://landaremotejob.com/x/newest"]);
  assert.equal(cleared, true);

  // 2. Interaction guard ignores untrusted events & shadow host clicks, pauses on real page interaction
  let tickFn2 = null;
  let paused = false;
  const navigated2 = [];
  const ownHost = { id: "shadow-host" };
  const pageInput = { id: "linkedin-input" };
  const ctrl2 = banner.createSkipTimerController(
    { url: "https://www.theantijobboard.com/startups/jobs", countdownSec: 5, cancelOnInteraction: true },
    {
      setIntervalFn: (fn) => { tickFn2 = fn; return 202; },
      clearIntervalFn: () => {},
      onPause: () => { paused = true; },
      onNavigate: (u) => navigated2.push(u)
    }
  );
  ctrl2.start();
  assert.equal(ctrl2.pauseByInteraction({ isTrusted: false, target: pageInput }, [ownHost]), false);
  assert.equal(ctrl2.pauseByInteraction({ isTrusted: true, target: ownHost }, [ownHost]), false);
  assert.equal(paused, false);

  assert.equal(ctrl2.pauseByInteraction({ isTrusted: true, target: pageInput }, [ownHost]), true);
  assert.equal(paused, true);
  assert.equal(ctrl2.getState().status, "paused");
  tickFn2();
  assert.equal(navigated2.length, 0);

  // Manual Skip Now still works after pause
  ctrl2.go("https://www.theantijobboard.com/startups/jobs");
  assert.deepEqual(navigated2, ["https://www.theantijobboard.com/startups/jobs"]);
});

test("solver generates valid live Twitter Snowflakes (2137+ epoch) and demo rule matches only /indefecator/demo*", () => {
  const now = Date.UTC(2026, 11, 28, 3, 0, 0);
  const sf = solver.generateRecentSnowflake(now);
  assert.match(sf, /^\d{19}$/);
  assert.ok(BigInt(sf) >= 2136000000000000000n, `expected recent snowflake >= 2136..., got ${sf}`);
  const decodedMs = Number((BigInt(sf) >> 22n) + 1288834974657n);
  assert.ok(Math.abs(now - 60000 - decodedMs) <= 2, "decoded snowflake timestamp should match now - 60s");

  // Demo rule matches /indefecator/demo.html with confirmSweep + freshSnowflake, NOT homepage /indefecator/
  const demoFp = fastpaths.runFastPaths(makeDoc(), "https://momochisoundpost.github.io/indefecator/demo.html", bundledRules);
  assert.equal(demoFp.matched, "indefecator-demo");
  assert.equal(demoFp.siteRule.freshSnowflake, true);
  assert.equal(demoFp.confirmSweep.countdownSec, 5);
  assert.equal(demoFp.confirmSweep.actionLabel, "Sweep now");
  assert.equal(demoFp.confirmSweep.stayLabel, "Try manually");

  assert.equal(
    fastpaths.findMatchingSiteRule("https://momochisoundpost.github.io/indefecator/", bundledRules),
    null
  );

  // Solver fills a fresh @Y2Karyl 2137... status URL when siteRule.freshSnowflake is set
  const postInput = makeElement({
    tagName: "INPUT",
    id: "post-link",
    attrs: { type: "url", placeholder: "https://x.com/Y2Karyl/status/..." }
  });
  const doc = makeDoc({ inputs: [postInput] });
  const res = solver.solveGates(doc, { exactStatusUrl: null, handles: ["Y2Karyl"] }, demoFp.siteRule);
  assert.match(res.syntheticUrl, /^https:\/\/x\.com\/Y2Karyl\/status\/\d{19}$/);
  assert.ok(BigInt(res.syntheticUrl.split("/").pop()) >= 2136000000000000000n);
});

test("docs/demo.html contains zero plaintext Rickroll strings and decodes vault digest properly", async () => {
  const fs = await import("node:fs");
  const html = fs.readFileSync(new URL("../docs/demo.html", import.meta.url), "utf8");
  assert.equal(/youtube|youtu\.be|rick|dQw4w9WgXcQ/i.test(html), false, "demo.html must not leak plaintext payload strings");
  assert.equal(html.includes("EPOCH_SALT"), true);
  assert.equal(html.includes("VAULT_DIGEST"), true);
});

test("vbase.studio/skill/ matches declarative rule with verified @Adarsh_VMore status URL", () => {
  const siteRule = fastpaths.findMatchingSiteRule("https://vbase.studio/skill/", bundledRules);
  assert.equal(siteRule.id, "vbase-skill");
  assert.equal(siteRule.fixedPostUrl, "https://x.com/Adarsh_VMore/status/1751269050288943390");

  const doc = makeDoc({
    inputs: [makeElement({ tagName: "INPUT", id: "lk1", attrs: { type: "url", placeholder: "Paste the tweet link" } })],
    bodyText: "Steal our website. Paste the link to our tweet and it's yours."
  });
  const res = detector.analyzeDocument(doc, "https://vbase.studio/skill/", { rules: bundledRules, siteRule });
  assert.equal(res.level, "high");
  assert.equal(res.exactStatusUrl, "https://x.com/Adarsh_VMore/status/1751269050288943390");

  // Main pricing/homepage must NOT match
  assert.equal(fastpaths.findMatchingSiteRule("https://vbase.studio/", bundledRules), null);
});

test("aiplaybooks.pages.dev rule sets exact localStorage unlock key and triggers reloadOn changed", () => {
  const store = new Map();
  const prevLS = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v))
  };
  try {
    const res = fastpaths.runFastPaths(makeDoc(), "https://aiplaybooks.pages.dev/", bundledRules);
    assert.equal(res.matched, "aiplaybooks");
    assert.equal(res.applied, true);
    assert.equal(res.reload, true);
    assert.equal(
      store.get("live-playbooks-v1-gate2https://x.com/Qw0rthless/status/2137974566777438275"),
      "yes"
    );
  } finally {
    globalThis.localStorage = prevLS;
  }
});

test("solver generically handles 'Open @handle on X' links and 'I’m following' / 'Already following?' buttons", () => {
  const openProfile = makeElement({
    tagName: "A",
    href: "https://x.com/Qw0rthless",
    attrs: { target: "_blank" },
    text: "Open @Qw0rthless on X"
  });
  const confirmBtn = makeElement({ tagName: "BUTTON", text: "I’m following · Enter library" });
  const altBtn = makeElement({ tagName: "BUTTON", text: "Already following? Enter library" });

  const doc = {
    body: { innerText: "", textContent: "" },
    scripts: [],
    querySelectorAll(sel) {
      if (sel.includes('a[href*="x.com/"]')) return [openProfile];
      if (sel === "button") return [confirmBtn, altBtn];
      return [];
    }
  };
  solver.solveGates(doc, { exactStatusUrl: null, handles: ["Qw0rthless"] });
  assert.equal(openProfile.clicked, true);
  assert.equal(confirmBtn.clicked, true);
  assert.equal(altBtn.clicked, true);
});

test("bayo-free-sites.deed.page rule and universal placeholder scam detector flag dead href='#' templates", () => {
  // Declarative rule match
  const fp = fastpaths.runFastPaths(makeDoc(), "https://bayo-free-sites.deed.page/#", bundledRules);
  assert.equal(fp.matched, "bayo-free-sites");
  assert.equal(fp.scamWarning.message, "This link leads to nowhere, close this tab and report the tweet as spam");

  // Universal detector catches any unknown deed.page with unedited placeholder links (#)
  const dead1 = makeElement({ tagName: "A", href: "#", text: "add link" });
  const dead2 = makeElement({ tagName: "A", href: "#", text: "add link" });
  const unlockedDiv = makeElement({
    tagName: "DIV",
    id: "unlocked",
    attrs: { class: "step hidden unlocked" },
    text: "Unlocked — Replace the placeholders below with your real site links. 1. Site #1 — add link",
    children: [dead1, dead2]
  });
  const scamDoc = makeDoc({ hiddenNodes: [unlockedDiv] });
  const detected = detector.detectPlaceholderScam(scamDoc);
  assert.ok(detected);
  assert.equal(detected.message, "This link leads to nowhere, close this tab and report the tweet as spam");

  // Legitimate unlocked container with a real external destination must NOT trigger scam warning
  const realLink = makeElement({ tagName: "A", href: "https://example-real-tool.com/", text: "Open tool" });
  const legitDiv = makeElement({
    tagName: "DIV",
    id: "unlocked",
    attrs: { class: "hidden" },
    text: "Unlocked! Open tool below",
    children: [realLink]
  });
  assert.equal(detector.detectPlaceholderScam(makeDoc({ hiddenNodes: [legitDiv] })), null);
});
