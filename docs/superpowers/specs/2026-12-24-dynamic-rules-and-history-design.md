# Indefecator v0.3.0 — Dynamic Rules Engine & Local Swept History Design

## 1. Intent
Allow Indefecator's detection heuristics and site-specific bypass recipes to be updated on the fly via a GitHub-hosted declarative JSON file (`rules/rules.json`) without rebuilding or re-uploading Chrome/Firefox extension packages, while adding a local-only **Swept History** viewer and fixing dynamic server-timer gates (`444-motion-studio.pages.dev`, `senyo-labs.xyz/anime-studio`).

---

## 2. Approach Chosen
**GitHub Raw JSON Rule Feed + Bundled Fallback (MV3-Compliant Declarative Engine)**
- *Why this fits:* Manifest V3 forbids remote code execution (`eval` / remote `<script>`). Declarative JSON rules fetched into `storage.local` (uBlock Origin–style) let us push instant fixes to `main/rules/rules.json` while staying 100% MV3-compliant and working offline via the bundled copy.
- *Rejected alternatives:* Manual import only (misses automatic fixes), hardcoded-only (requires zip rebuilds for every new site).

---

## 3. Declarative Rule Schema (`rules/rules.json`)

```json
{
  "schemaVersion": 1,
  "rulesVersion": "2026.12.24.1",
  "priorityHosts": [".deed.page", ".pages.dev", ".vercel.app", ".netlify.app", ".surge.sh", ".web.app"],
  "confirmButtonRegex": "...",
  "socialClickRegex": "...",
  "sites": [
    {
      "id": "444-motion-studio",
      "host": "444-motion-studio.pages.dev",
      "postLinkSelector": "#open-post-link",
      "confirmRetryMs": 5200
    },
    {
      "id": "senyo-anime-studio",
      "host": "senyo-labs.xyz",
      "matchSubdomains": true,
      "pathPrefix": "/anime-studio",
      "postLinkSelector": "#post",
      "awayDelayMs": 5400,
      "links": [{ "url": "https://github.com/seeconever/anime-studio", "label": "Direct GitHub repo (SKILL.md)" }]
    }
  ]
}
```

Supported declarative site actions (pure data, zero `eval`):
- `host`, `matchSubdomains`, `pathPrefix`
- `localStorage`: `{ key: value }` (supports `$NOW` and `$SLUG` placeholders)
- `sessionStorage`: `{ key: value }`
- `removeRootAttrs`: `["data-gate"]`
- `dispatchEvents`: `["hv-follow-change"]`
- `postLinkSelector`: CSS selector prioritized for extracting the exact required X post URL
- `confirmRetryMs`: retry clicking visible confirm/unlock buttons after `N` ms (beats 4.5s server-timestamp gates like `444-motion-studio.pages.dev`)
- `awayDelayMs`: delay before dispatching synthetic tab-return `visibilitychange`/`focus` (beats 5s `STAY` timers like `senyo-labs.xyz/anime-studio`)
- `reloadOn`: `"changed"` | `"locked"` | `"never"`
- `links`: static or `$ORIGIN`/`$SLUG`-templated direct links surfaced in the banner & popup

All existing site fast-paths (`music-vault`, `lucienapps`, `firstuser`, `trex-free-ai`, `hackvault`, `zeshflow`, `itsmarinasid-playbook`) migrate cleanly into `rules/rules.json` (with `firstuser` keeping its dynamic dialog-handle fallback in `fastpaths.js`).

---

## 4. Rule Sync Architecture (`background.js`)
- **Feed URL**: `https://raw.githubusercontent.com/momochisoundpost/indefecator/main/rules/rules.json`
- **Permissions added** to `manifest.json` & `manifest.firefox.json`: `"alarms"` and `host_permissions: ["https://raw.githubusercontent.com/*"]`, plus `"rules/rules.json"` in `web_accessible_resources`.
- **Sync lifecycle**:
  - On install/startup: load bundled `rules/rules.json` as baseline, then fetch remote rules if cached rules are older than 6 hours.
  - Periodic `chrome.alarms` check every 360 minutes (6h).
  - Strict validation: must be valid JSON with `schemaVersion === 1` and an array `sites` before replacing cached rules. If fetch fails or schema is invalid, keep existing cached/bundled rules silently.
  - Manual **Update rules now** button in the History / Rules page (and popup toolbar status) triggers `UPDATE_RULES_NOW`.

---

## 5. Generic Engine Upgrades (Fixes Both Broken Sites Even Without Per-Site Rules)
1. **`detector.js`**: Prioritize `/status/` links located inside gate containers (`#gate`, `form`, `[role="dialog"]`, `#open-post-link`, `#post`) ahead of hero/footer credit links (fixes `444-motion-studio.pages.dev` grabbing `Leo_Elory` instead of `m4lkxx`).
2. **`solver.js`**:
   - Accept optional rule hints (`postLinkSelector`, `confirmRetryMs`, `awayDelayMs`).
   - Instead of permanently blacklisting a confirm button after one early click, allow retrying a still-visible confirm/unlock button after `confirmRetryMs` (default `5200ms`) so server-side `FOLLOW_MIN_SECONDS: 4.5` gates succeed automatically.
   - Support dynamic post links populated via `fetch` after page load (e.g., `senyo-labs.xyz`'s `GET /api/anime-studio-unlock` updating `#post.href`) by re-reading `postLinkSelector` before filling inputs!
   - Add `"check the link"` and `"i follow, unlock it"` to `CONFIRM_BTN_RE`.

---

## 6. Local Swept-Link History (`src/history/`)
- Stored strictly locally in `chrome.storage.local` under `sweepHistory` (array capped at 200 most recent entries, deduplicated per URL within 60s).
- Entry shape: `{ id, ts, host, pageUrl, mode, score, links: [{ url, label }], actions }`.
- **History & Rules Page** (`src/history/history.html`, `history.css`, `history.js` — dark uBlock Origin sans-serif style, zero monospace):
  - Top bar: Rules version + last sync timestamp + **Update rules now** button.
  - Search/filter input (by host, page URL, or extracted link) + **Export JSON** + **Clear history** buttons.
  - Chronological list of swept pages with clickable extracted links and relative timestamps.
- Accessible from a new **History** clock icon in `popup.html`'s toolbar right next to the existing **Links** and **About** icons.

---

## 7. Verification Plan
- Unit tests (`node --test tests/*.test.mjs`):
  - Declarative rule schema validation + merging bundled/remote rules.
  - Gate-scoped `exactStatusUrl` extraction (proving `444-motion-studio.pages.dev` picks `#open-post-link` over hero credit link).
  - Confirm-button retry after server-timer delay (`444-motion-studio.pages.dev`).
  - Dynamic `#post` link extraction + `5400ms` away timer (`senyo-labs.xyz/anime-studio`).
  - History append, 200-entry cap, and deduplication.
- Syntax check all JS files, validate both manifests, stage Firefox build, and test cleanly.
