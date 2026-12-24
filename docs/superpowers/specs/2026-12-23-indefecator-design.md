# Indefecator — Design Specification

## 1. Intent & Manifesto

> The internet is an information superhighway, highway is basically a big ass street. In the age of AI, especially in countries with laughable job market and social media platforms can monetize based on engagement metrics. They are willing to optimize and exploit the algorithm to survive, but it defecates the information superhighway with generic slop that actually takes a google search away. But where's the janitor to clean this shit up? nobody, and this extension will hopefully clean and bypass this littered street.

**Indefecator** is an open-source, zero-dependency, Manifest V3 browser extension (Chrome/Chromium + Firefox) that detects and bypasses X/Twitter engagement-bait "free drop" gates ("follow @handle + copy/paste tweet link to unlock") without ever opening X, touching the user's account, or fighting slop with bloated UI slop.

*(Tagline / footer credit: Powered by The Burger King Paper Crown™ — Patented KTNBOTP ("Can I have a glass of water?") Technology.)*

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Generic detection & bypass** that works on throwaway domains (`*.vercel.app`, `*.pages.dev`, `*.surge.sh`, `*.web.app`, `*.deed.page`, and any future host) without requiring domain-by-domain updates.
- **Hybrid intervention**:
  - **Auto-sweep** when a page crosses a high-confidence gate threshold.
  - **Manual "Sweep now"** trigger in the popup for unusual/new variants, plus a **per-site power toggle** (uBlock Origin style) to disable on any origin.
- **Zero-tab-spam bypass**: Never actually open `x.com` / `twitter.com` tabs or trigger X engagement events.
- **Utilitarian, anti-slop UI**: Flat, crisp, high-contrast popup inspired by uBlock Origin — no gradients, no animations, no frameworks, instant load.
- **Zero-build open-source repo**: Contributors can clone and `Load unpacked` directly in Chrome or `Load Temporary Add-on` in Firefox.

### Non-Goals
- Logging into X/Twitter, interacting with X's API, or automating actions on `x.com` itself.
- Bypassing CAPTCHAs, real server-side authentication, or paywalls.
- Bundling heavy frameworks (React, Tailwind, Vite) into the extension runtime.

### Anti-Goals
- **False positives on real sites**: Never auto-click buttons or tamper with forms on `x.com`, `twitter.com`, GitHub, docs, or normal login/social-share pages.
- **Slop UI**: No marketing fluff, no dark-glass cards, no telemetry, no remote config fetches.

---

## 3. Approaches Considered

1. **Heuristic Detector + Modular Generic Bypass Pipeline *(Chosen)***
   - Scores pages for slop-gate signals and runs a 3-stage generic bypass pipeline (Hidden Payload Harvester → Tabless Gate Solver → Optional Site Fast-Paths).
   - *Trade-off*: Requires careful scoring thresholds to avoid false positives, but defeats brand-new throwaway domains on day zero.
2. **Domain/Selector Filter List Only *(Rejected)***
   - Breaks immediately whenever a slop farm redeploys to a new subdomain.
3. **DeclarativeNetRequest + CSS Unhiding *(Rejected)***
   - Fails on React/Next.js SPAs (`music-vault.surge.sh`, `lucienapps.pages.dev`, `firstuser.si`) where unlocked content only mounts after JS state updates.

---

## 4. Architecture

### 4.1 Repository & Cross-Browser MV3 Layout
```text
indefecator/
├── README.md                  # Manifesto + install + how it works
├── LICENSE                    # MIT
├── manifest.json              # Chrome/Chromium MV3 manifest (load unpacked directly)
├── manifest.firefox.json      # Firefox MV3 manifest (browser_specific_settings.gecko + scripts)
├── src/
│   ├── background.js          # Badge state, per-site enabled map, MAIN-world injection helper
│   ├── content/
│   │   ├── detector.js        # Pure scoring engine (DOM signals -> score + extracted metadata)
│   │   ├── harvester.js       # Stage 1: hidden DOM & inline-script payload extractor
│   │   ├── solver.js          # Stage 2: tabless clicker, React-safe input filler, MutationObserver
│   │   ├── fastpaths.js       # Stage 3: tiny extensible overrides (firstuser, lucienapps, music-vault)
│   │   ├── banner.js          # Minimal flat top bar when hidden/extracted links are surfaced
│   │   └── main.js            # Orchestrator (auto-sweep on high confidence + message listener)
│   ├── injected/
│   │   └── neuter-popups.js   # Tiny MAIN-world window.open guard during synthetic clicks
│   └── popup/
│       ├── popup.html         # uBlock Origin–style utilitarian popup
│       ├── popup.css
│       └── popup.js
├── icons/                     # Simple crisp SVG/PNG janitor/broom icons (16, 48, 128)
├── tests/                     # Node built-in test runner (node --test) for detector/harvester/solver
└── scripts/
    └── build-firefox.mjs      # Optional helper to stage a Firefox-ready zip/folder
```

*(Browser API compatibility: a tiny 10-line `const ext = globalThis.browser ?? globalThis.chrome` shim so every script works identically in Chrome and Firefox MV3.)*

### 4.2 Heuristic Detector (`detector.js`)
Never runs auto-sweep on allowlisted/native origins (`x.com`, `twitter.com`, `google.com`, `github.com`, etc.). Computes a weighted score from observable signals:
- **+3**: An `input[type="url"]` or `input[type="text"]` whose `placeholder`, `aria-label`, `name`, `id`, or nearby label matches `x.com/.../status` or `twitter.com/.../status` or "paste ... post link".
- **+3**: An `a[href*="x.com/intent/follow"]` or `a[href*="twitter.com/intent/follow"]`.
- **+2**: An `a[href]` pointing to an `x.com/<handle>` profile alongside text containing `follow` + (`unlock` | `drop` | `vault` | `free` | `verify`).
- **+2**: A `[hidden]` or `display:none` container holding a non-X external `a[href]` or `#dest` / `#watch` / `#unlocked` ID.
- **+1**: Page text mentions `copy link` / `paste` + `unlock` / `verify`.

**Thresholds**:
- `score >= 5`: High confidence → **auto-sweep** immediately (unless site is disabled via popup power toggle).
- `score 2–4`: Medium confidence → set extension badge (`?`) so user can click **Sweep now** in popup.
- `score < 2`: Dormant (zero DOM mutations).

### 4.3 Three-Stage Bypass Pipeline
1. **Stage 1 — Hidden Payload Harvester (`harvester.js`)**
   - Inspects `[hidden]` and `display:none` sections (`#s2`, `#s3`, `#watch`, `a#dest`, etc.) for non-X, non-Telegram, non-affiliate destination links.
   - Extracts candidate URLs and unhides unlocked sections where safe, surfacing discovered links in a flat dismissible top bar (`banner.js`).
   - Also scans inline `<script>` text for explicit destination URLs when `#watch`/`#go` patterns are present (e.g. `freedom-from-porn.vercel.app`).
2. **Stage 2 — Tabless Gate Solver (`solver.js`)**
   - **Target extraction**:
     - If any `input[placeholder]` or page `a[href]` contains a full `https://x.com/<handle>/status/<digits>` URL, use it verbatim (`music-vault.surge.sh`).
     - Else extract `<handle>` from `x.com/intent/follow?screen_name=<handle>` or `x.com/<handle>` and synthesize `https://x.com/<handle>/status/1234567890123456789`.
   - **Popup neutering**: Temporarily intercepts `click` on X/Twitter links (preventing default navigation while still letting React/vanilla `onClick` handlers execute) and suppresses `window.open` to `x.com`/`twitter.com` for the duration of the synthetic click burst.
   - **React-safe input filling**: Uses `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set` + `input`/`change` events, then submits the enclosing form or clicks the submit/verify/unlock button.
   - **Delayed reveal handling**: Runs a short-lived `MutationObserver` (up to 4s) to catch buttons that unhide/enable after a delay (`#confirm`, `"I already follow"`, `"Verify & Unlock"`).
3. **Stage 3 — Extensible Site Fast-Paths (`fastpaths.js`)**
   - Small, declarative table for sites with direct API/storage shortcuts:
     - `firstuser.si`: Direct download link `/api/skills/<slug>/download?post=<encoded_url>` + `localStorage["firstuser.skill-unlock.<slug>"]`.
     - `lucienapps.pages.dev`: `localStorage.followed = "true"` + direct `/drops.json` / `/skills/<slug>.zip` access.
     - `music-vault.surge.sh`: `localStorage.music_vault_unlocked_v1 = "true"`.

### 4.4 uBlock Origin–Style Popup UI (`popup.html`)
Flat, compact (~260px wide), system sans + monospace, zero bloat:

```text
┌────────────────────────────────────┐
│ INDEFECATOR                 v0.1.0 │
│ example.vercel.app                 │
├────────────────────────────────────┤
│            ┌──────────┐            │
│            │    ⏻     │            │  <- Big per-site power button
│            │  ACTIVE  │            │     (blue/green = on, gray = off)
│            └──────────┘            │
│                                    │
│  [ Sweep This Page Now ]           │  <- Manual force-sweep button
├────────────────────────────────────┤
│ Gate score       6 (auto-swept)    │
│ Bypassed on site 1                 │
│ Total swept      14                │
├────────────────────────────────────┤
│ Extracted links:                   │
│ ↗ https://gemini.google/students/  │
├────────────────────────────────────┤
│ Burger King Paper Crown™ · KTNBOTP │
└────────────────────────────────────┘
```

---

## 5. Verification Plan
- **Unit tests** (`node --test`): Test `detector.js` scoring (true positives across all 6 site fixtures + true negatives on normal pages like GitHub/X/docs), URL/handle extraction, and `harvester.js`.
- **Live browser verification**: Load the unpacked extension in Chrome / test via Chrome DevTools against all 6 real target URLs to verify zero X tabs opened and clean unlocks/extractions.
