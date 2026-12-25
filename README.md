<p align="center">
  <img src="icons/icon128.png" alt="Indefecator Paper Crown Icon" width="84" height="84">
</p>

<h1 align="center">Indefecator</h1>

<p align="center">
  Bypass X/Twitter "copy tweet link and follow" unlock gates without opening X.<br>
  Chrome, Chromium, and Firefox (Manifest V3). Plain JavaScript, GPLv3.
</p>

## Manifesto

> The internet is an information superhighway, highway is basically a big ass street. In the age of AI, especially in countries with laughable job market and social media platforms can monetize based on engagement metrics. They are willing to optimize and exploit the algorithm to survive, but it defecates the information superhighway with generic slop that actually takes a google search away. But where's the janitor to clean this shit up? nobody, and this extension will hopefully clean and bypass this littered street.

## Why these gates exist

Viral "free drop" and "leaked prompt" posts on X send people to throwaway pages (`*.deed.page`, `*.pages.dev`, `*.vercel.app`, `*.netlify.app`, `*.workers.dev`, `*.surge.sh`, `*.web.app`) that tell you to go back to the tweet, copy its link, paste it into a box, and follow an account before you can open a link or download a ZIP.

None of those pages check X's API. In X's open-sourced recommendation code, copying a post link, visiting a profile, and following an account all carry heavy ranking weight compared to a normal view. Sending visitors back and forth pushes the thread into more "For You" feeds and inflates ad-revenue payouts. Under the hood, the gate is almost always a regex on the pasted URL, a `localStorage` flag, a hidden HTML element holding a public URL, or a `blur` / `visibilitychange` / `focus` tab-return timer.

> A note to X engagement-farming LARPers: payout money made by tricking users with fake "follow and copy link" gates is unethical, straight-up haram. Living off engagement traps rots your integrity and keeps the slop cycle going. Build something people actually want instead.

## How Indefecator works

Indefecator runs locally in your browser with no telemetry, no remote code execution, and no UI framework.

1. Dynamic GitHub rules (`rules/rules.json`): syncs declarative site rules and priority hosts from `main/rules/rules.json` every 6 hours, with a manual "Update rules now" button in the History page and a bundled copy for offline fallback. New site fixes land without reinstalling the extension.
2. Heuristic detector (`src/content/detector.js`): scores pages (including inline scripts, `data-gate="closed"`, and throwaway drop hosts) while staying off native sites like `x.com`, `twitter.com`, `github.com`, and `google.com`. High-confidence pages (`score >= 5`) sweep automatically; borderline pages (`score 2 to 4`) show a `?` badge so you can trigger a sweep manually. Each site also has a power toggle in the popup.
3. Three-stage bypass pipeline:
   - Hidden payload harvester (`src/content/harvester.js`) pulls destination links out of `[hidden]`, `.hidden`, `.hub-button`, `display:none` containers, and inline scripts.
   - Tabless gate solver (`src/content/solver.js` and `src/injected/neuter-popups.js`) strips `href` and blocks navigation on `x.com`, `twitter.com`, `t.co`, `t.me`, and `telegram.me` links during synthetic clicks, fakes `blur` / `visibilitychange` / `focus` tab-return waits, fills React-safe inputs with the gate's post URL or a synthetic status URL, and retries delayed confirm buttons.
   - Declarative fast-paths (`src/content/fastpaths.js`) apply per-site rules from `rules/rules.json` for `localStorage` / `sessionStorage` unlocks, direct catalog or ZIP links, and custom wait timers.
4. Local swept history (`src/history/`): stores your last 200 swept pages and extracted links in `chrome.storage.local` with search, JSON export, and one-click clear. Open it from the clock icon in the popup toolbar.

## Install

### One-line install scripts

These scripts download and extract the latest ZIP from [GitHub Releases](https://github.com/momochisoundpost/indefecator/releases/latest) without admin privileges. Re-run the same command to update.

Windows (PowerShell):
```powershell
# Chrome / Edge / Brave (default):
irm https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-windows.ps1 | iex

# Firefox:
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-windows.ps1))) -Browser firefox

# Uninstall:
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-windows.ps1))) -Uninstall
```

Linux (Bash):
```bash
# Chrome / Chromium / Brave / Edge:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-linux.sh | bash

# Firefox:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-linux.sh | bash -s -- --browser firefox

# Uninstall:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-linux.sh | bash -s -- --uninstall
```

macOS (Bash/Zsh):
```bash
# Chrome / Brave / Edge:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-macos.sh | bash

# Firefox:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-macos.sh | bash -s -- --browser firefox

# Uninstall:
curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-macos.sh | bash -s -- --uninstall
```

### Manual install

- Chrome, Chromium, Brave, or Edge: unzip `indefecator-chrome-*.zip` (or clone this repo), open `chrome://extensions`, turn on Developer mode, click Load unpacked, and select the folder.
- Firefox: unzip `indefecator-firefox-*.zip` (or run `node scripts/build-firefox.mjs`), open `about:debugging#/runtime/this-firefox`, click Load Temporary Add-on, and pick `manifest.json`.

## Development and tests

Everything runs on Node's built-in test runner with no `npm install`:

```bash
node --test tests/*.test.mjs
```

To regenerate the 16px, 48px, and 128px icons:

```bash
node scripts/generate-icons.mjs
```

## Report a broken site

Found a throwaway drop site that Indefecator missed, or one that tried to bolt on an "anti-adblocker" script (unlikely given most of these are vibecoded, but anything can happen)?

[Open an issue](https://github.com/momochisoundpost/indefecator/issues/new) with the site URL and whichever step got stuck (like a "not their post" error, a disabled unlock button, or an anti-bypass prompt). We will check the gate and push a rule update to `rules/rules.json`.

*Powered by The Burger King Paper Crown™ with patented proprietary KTNBOTP ("Can I have a glass of water?") technology.*

## License

[GNU GPL v3.0 or later](LICENSE) (`GPL-3.0-or-later`), Copyright 2026 Caitlyn Momochi.
