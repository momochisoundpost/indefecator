<p align="center">
  <img src="icons/icon128.png" alt="Indefecator Paper Crown Icon" width="84" height="84">
</p>

<h1 align="center">Indefecator</h1>

<p align="center">
  <strong>Clean and bypass X/Twitter engagement-bait "copy tweet link / follow" unlock gates — without opening X.</strong><br>
  Chrome / Chromium &amp; Firefox Manifest V3 · Zero dependencies · Zero build step · uBlock Origin–style UI
</p>

---

## Manifesto

> The internet is an information superhighway, highway is basically a big ass street. In the age of AI, especially in countries with laughable job market and social media platforms can monetize based on engagement metrics. They are willing to optimize and exploit the algorithm to survive, but it defecates the information superhighway with generic slop that actually takes a google search away. But where's the janitor to clean this shit up? nobody, and this extension will hopefully clean and bypass this littered street.

---

## Why These Gates Exist

Viral "free drop / leaked prompt / free AI tool" posts on X routinely funnel visitors to throwaway landing pages (`*.deed.page`, `*.pages.dev`, `*.vercel.app`, `*.surge.sh`, `*.web.app`) that demand you **go back to the tweet, copy its link, paste it in a box, and follow an account** before unlocking a link or ZIP file.

None of these sites verify anything with X's API:
- **Algorithmic farming:** Under X's open-sourced recommendation algorithm, **Share → Copy Link**, **profile visits**, and **follows** carry strong positive ranking weights compared to passive impressions — pushing engagement-bait threads into wider "For You" feeds and inflating creator ad-revenue payouts.
- **Client-side theater:** In practice, these gates are just regex checks on pasted URLs, `localStorage` flags, CSS `.hidden` / `[hidden]` elements holding public URLs, or `blur` / `visibilitychange` / `focus` tab-return traps.

> **A note to X engagement-farming LARPers:** Creator payout money made by exploiting users and gaming the algorithm with fake "follow & copy link" gates is unethical — straight-up haram. Feeding off deceptive engagement traps erodes moral integrity and keeps the vicious cycle of slop spinning. Build something genuinely useful instead.

## How Indefecator Works

Indefecator runs 100% locally in your browser with zero telemetry, zero remote lists, and zero framework bloat:

1. **Heuristic Gate Detector (`src/content/detector.js`)**
   - Scores pages (including inline `<script>` templates and priority throwaway hosts like `*.deed.page`, `*.pages.dev`, `*.vercel.app`, `*.surge.sh`, `*.web.app`) for X follow intents, status-URL inputs, and hidden destination links.
   - Stays completely dormant on native sites (`x.com`, `twitter.com`, `github.com`, `google.com`, etc.).
   - **Hybrid mode:** Auto-sweeps on high-confidence gates (`score ≥ 5`), shows a `?` badge on borderline pages (`score 2–4`), and gives you a per-site power toggle + manual **Sweep this page now** trigger in the popup.
2. **Stage 1 — Hidden Payload Harvester (`src/content/harvester.js`)**
   - Extracts destination links hidden inside `[hidden]` / `.hidden` / `display:none` containers and inline `<script>` payloads, unhides unlocked sections, and surfaces up to 50 links in the popup (10 inline on the top bar).
3. **Stage 2 — Tabless Gate Solver (`src/content/solver.js` + `src/injected/neuter-popups.js`)**
   - Suppresses `x.com` / `twitter.com` popups and tab navigation while still firing React/vanilla click handlers.
   - Spoofs `blur` → `visibilitychange` → `focus` tab-return events to fool *"Follow and come back here"* traps.
   - Pulls the required `@handle` or exact tweet URL from the page's own links/`placeholder`, fills React-safe inputs with a synthetic status URL, and uses a `MutationObserver` to click dynamically revealed confirm/unlock buttons.
4. **Stage 3 — Extensible Site Fast-Paths (`src/content/fastpaths.js`)**
   - Lightweight shortcuts for known client-side storage templates and unprotected static downloads (e.g. `firstuser.si`, `lucienapps.pages.dev`, `music-vault.surge.sh`, `itsmarinasid.pages.dev`).

## Install

### Chrome / Chromium / Brave / Edge
1. Clone or download this repository.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the `indefecator/` folder.

### Firefox
1. Run:
   ```bash
   node scripts/build-firefox.mjs
   ```
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on...** and select `dist/firefox/manifest.json`.

## Development & Tests

No `npm install` needed — everything runs on Node's built-in test runner:

```bash
node --test tests/*.test.mjs
```

Regenerate icons (`icons/icon16.png`, `icon48.png`, `icon128.png`) from the 4×4-supersampled generator:

```bash
node scripts/generate-icons.mjs
```

## Report a Site / Bypass Failure

Found a new throwaway drop site that slipped past Indefecator — or one that somehow managed to bolt on an "anti-adblocker" / anti-bypass script (highly unlikely given it's almost always vibecoded slop, but miracles happen)?

**[Open an issue](https://github.com/momochisoundpost/indefecator/issues/new)** and drop:
- The site URL (e.g. `*.deed.page`, `*.pages.dev`, `*.vercel.app`, `*.web.app`, `*.surge.sh`, etc.)
- Which step stalled or what message it showed (e.g. "not their post", disabled unlock button, anti-bypass nag)

We'll dissect the gate and patch the generic engine or fast-path so it stays broken for good.

---

*Powered by The Burger King Paper Crown™ with patented proprietary KTNBOTP ("Can I have a glass of water?") technology.*

## License

[MIT](LICENSE) © 2026 Caitlyn Momochi
