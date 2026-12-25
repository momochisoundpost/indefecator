<p align="center">
  <img src="icons/icon128.png" alt="Indefecator Paper Crown Icon" width="84" height="84">
</p>

<h1 align="center">Indefecator</h1>

<p align="center">
  <strong>Clean and bypass X/Twitter engagement-bait "copy tweet link / follow" unlock gates — without opening X.</strong><br>
  Chrome / Chromium &amp; Firefox Manifest V3 · Dynamic GitHub rules · Local swept history · uBlock Origin–style UI
</p>

---

## Manifesto

> The internet is an information superhighway, highway is basically a big ass street. In the age of AI, especially in countries with laughable job market and social media platforms can monetize based on engagement metrics. They are willing to optimize and exploit the algorithm to survive, but it defecates the information superhighway with generic slop that actually takes a google search away. But where's the janitor to clean this shit up? nobody, and this extension will hopefully clean and bypass this littered street.

---

## Why These Gates Exist

Viral "free drop / leaked prompt / free AI tool" posts on X routinely funnel visitors to throwaway landing pages (`*.deed.page`, `*.pages.dev`, `*.vercel.app`, `*.netlify.app`, `*.surge.sh`, `*.web.app`) that demand you **go back to the tweet, copy its link, paste it in a box, and follow an account** before unlocking a link or ZIP file.

None of these sites verify anything with X's API:
- **Algorithmic farming:** Under X's open-sourced recommendation algorithm, **Share → Copy Link**, **profile visits**, and **follows** carry strong positive ranking weights compared to passive impressions — pushing engagement-bait threads into wider "For You" feeds and inflating creator ad-revenue payouts.
- **Client-side theater:** In practice, these gates are just regex checks on pasted URLs, `localStorage` flags, CSS `.hidden` / `[hidden]` elements holding public URLs, or `blur` / `visibilitychange` / `focus` tab-return traps.

> **A note to X engagement-farming LARPers:** Creator payout money made by exploiting users and gaming the algorithm with fake "follow & copy link" gates is unethical — straight-up haram. Feeding off deceptive engagement traps erodes moral integrity and keeps the vicious cycle of slop spinning. Build something genuinely useful instead.

## How Indefecator Works

Indefecator runs locally in your browser with zero telemetry, zero remote JS execution, and zero framework bloat:

1. **Dynamic GitHub Rules (`rules/rules.json`)**
   - Automatically syncs declarative site rules and priority hosts from `main/rules/rules.json` every **6 hours** (plus a manual **Update rules now** button in the History & Rules page), with the bundled copy as an offline fallback — so new gate fixes land on the fly without reinstalling the extension.
2. **Heuristic Gate Detector (`src/content/detector.js`)**
   - Scores pages (including inline `<script>` templates, `data-gate="closed"`, and priority throwaway hosts) while staying dormant on native sites (`x.com`, `twitter.com`, `github.com`, `google.com`, etc.).
   - **Hybrid mode:** Auto-sweeps on high-confidence gates (`score ≥ 5`), shows a `?` badge on borderline pages (`score 2–4`), and gives you a per-site power toggle + manual **Sweep this page now** button.
3. **3-Stage Bypass Pipeline**
   - **Hidden Payload Harvester (`src/content/harvester.js`)**: Extracts destination links hidden in `[hidden]` / `.hidden` / `.hub-button` / `display:none` containers and inline `<script>` payloads.
   - **Tabless Gate Solver (`src/content/solver.js` + `src/injected/neuter-popups.js`)**: Strips `href` and blocks navigation on `x.com` / `twitter.com` / `t.co` / `t.me` / `telegram.me` during synthetic clicks, spoofs `blur` → `visibilitychange` → `focus` tab-return events, fills React-safe inputs with the exact gate post URL or a synthetic status URL, and retries delayed server-timestamp confirm buttons automatically.
   - **Declarative Site Fast-Paths (`src/content/fastpaths.js`)**: Executes per-site recipes from `rules/rules.json` (`localStorage` / `sessionStorage` unlocks, direct catalog/ZIP links, custom timers).
4. **Local Swept-Link History (`src/history/`)**
   - Saves the last **200** swept pages and extracted links locally in `chrome.storage.local` with search, JSON export, and one-click clear (open from the clock icon in the popup toolbar).

## Install

### One-Line Install Scripts (Latest Release)

Downloads and extracts the latest release ZIP from [GitHub Releases](https://github.com/momochisoundpost/indefecator/releases/latest) cleanly (no admin privileges required; re-run to update).

**Windows (PowerShell):**
```powershell
# Chrome / Edge / Brave (default):
irm https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-windows.ps1 | iex

# Firefox:
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-windows.ps1))) -Browser firefox

# Uninstall:
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-windows.ps1))) -Uninstall
```

**Linux (Bash):**
```bash
# Chrome / Chromium / Brave / Edge:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-linux.sh | bash

# Firefox:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-linux.sh | bash -s -- --browser firefox

# Uninstall:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-linux.sh | bash -s -- --uninstall
```

**macOS (Bash/Zsh):**
```bash
# Chrome / Brave / Edge:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-macos.sh | bash

# Firefox:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-macos.sh | bash -s -- --browser firefox

# Uninstall:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-macos.sh | bash -s -- --uninstall
```

### Manual Install (Zero Build)

- **Chrome / Chromium / Brave / Edge**: Download & unzip `indefecator-chrome-*.zip` (or clone this repo) → open `chrome://extensions` → enable **Developer mode** → **Load unpacked**.
- **Firefox**: Download & unzip `indefecator-firefox-*.zip` (or run `node scripts/build-firefox.mjs`) → open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on...** → select `manifest.json`.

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
- The site URL (e.g. `*.deed.page`, `*.pages.dev`, `*.vercel.app`, `*.netlify.app`, `*.web.app`, `*.surge.sh`, etc.)
- Which step stalled or what message it showed (e.g. "not their post", disabled unlock button, anti-bypass nag)

We'll dissect the gate and push a live rule patch to `rules/rules.json`.

---

*Powered by The Burger King Paper Crown™ with patented proprietary KTNBOTP ("Can I have a glass of water?") technology.*

## License

[GNU GPL v3.0 or later](LICENSE) (`GPL-3.0-or-later`) © 2026 Caitlyn Momochi
