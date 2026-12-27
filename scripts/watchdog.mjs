/* Indefecator Daily Multi-Drop Watchdog
 * Fetches public client-side catalogs from multi-drop sites, updates rules/rules.json
 * when new drops or rotated file hashes appear, and bumps rulesVersion.
 * Zero external dependencies; safe parsing (no eval / no vm execution of remote code).
 *
 * Usage:
 *   node scripts/watchdog.mjs            # update rules/rules.json in place
 *   node scripts/watchdog.mjs --dry-run  # print diff summary without writing
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const RULES_PATH = path.join(ROOT, "rules", "rules.json");
const DRY_RUN = process.argv.includes("--dry-run");
const UA = "Indefecator-Watchdog/1.0 (+https://github.com/momochisoundpost/indefecator)";

async function fetchText(url) {
  const resp = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "*/*" },
    signal: AbortSignal.timeout(15000)
  });
  if (!resp.ok) throw new Error(`${url} -> HTTP ${resp.status}`);
  return resp.text();
}

async function fetchJson(url) {
  const resp = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });
  if (!resp.ok) throw new Error(`${url} -> HTTP ${resp.status}`);
  return resp.json();
}

function toTemplateUrl(raw, origin) {
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) {
    return raw.startsWith(origin) ? `$ORIGIN${raw.slice(origin.length)}` : raw;
  }
  const clean = raw.startsWith("/") ? raw : `/${raw}`;
  return `$ORIGIN${clean}`;
}

/**
 * 1. ladprofit.com — parses window.KITS from /kits.js without eval.
 */
async function scrapeLadProfit() {
  const origin = "https://ladprofit.com";
  const text = await fetchText(`${origin}/kits.js?t=${Date.now()}`);
  const m = text.match(/window\.KITS\s*=\s*(\{[\s\S]*?\n\});/);
  if (!m) throw new Error("Could not locate window.KITS block in kits.js");

  const block = m[1];
  const drops = [];
  // Match top-level kit entries: 'slug': { ... } or "slug": { ... }
  const entryRe = /["']([a-z0-9-]+)["']\s*:\s*\{([\s\S]*?)\n  \}/gi;
  let match;
  while ((match = entryRe.exec(block)) !== null) {
    const body = match[2];
    const nameMatch = body.match(/\bname\s*:\s*["']([^"']+)["']/);
    const fileMatch = body.match(/\bfile\s*:\s*["']([^"']+)["']/);
    const guideMatch = body.match(/\bguide\s*:\s*["']([^"']+)["']/);
    const linkMatch = body.match(/\blink\s*:\s*["']([^"']+)["']/);

    const links = [];
    if (fileMatch) links.push({ label: "ZIP", url: toTemplateUrl(fileMatch[1], origin) });
    if (guideMatch) links.push({ label: "Guide PDF", url: toTemplateUrl(guideMatch[1], origin) });
    if (linkMatch) {
      const label = /\.pdf(?:[?#]|$)/i.test(linkMatch[1]) ? "Guide PDF" : "Open";
      links.push({ label, url: toTemplateUrl(linkMatch[1], origin) });
    }
    if (links.length > 0) {
      drops.push({ title: nameMatch ? nameMatch[1] : match[1], links });
    }
  }
  return drops.length ? { id: "ladprofit", drops } : null;
}

/**
 * 2. zeshflow.com — fetches public /api/drops JSON catalog.
 */
async function scrapeZeshflow() {
  const origin = "https://zeshflow.com";
  const data = await fetchJson(`${origin}/api/drops`);
  const list = Array.isArray(data) ? data : Array.isArray(data?.drops) ? data.drops : [];
  const drops = [];

  for (const item of list) {
    const title = item.title || item.name || item.id || item.slug;
    const files = Array.isArray(item.files) ? item.files : [];
    const links = [];
    for (const f of files) {
      const href = f.href || f.url;
      if (!href) continue;
      const label = /\.zip(?:[?#]|$)/i.test(href) ? "ZIP" : /\.pdf(?:[?#]|$)/i.test(href) ? "PDF" : (f.label || "Download");
      links.push({ label, url: toTemplateUrl(href, origin) });
    }
    if (title && links.length > 0) {
      drops.push({ title: String(title).slice(0, 80), links });
    }
  }
  return drops.length ? { id: "zeshflow", drops } : null;
}

/**
 * 3. lucienapps.pages.dev — fetches public /drops.json catalog.
 */
async function scrapeLucienApps() {
  const origin = "https://lucienapps.pages.dev";
  const data = await fetchJson(`${origin}/drops.json?t=${Date.now()}`);
  const list = Array.isArray(data) ? data : Array.isArray(data?.drops) ? data.drops : [];
  const drops = [];

  for (const item of list) {
    const slug = item.slug || item.id;
    const title = item.title || item.name || slug;
    const zipUrl = item.zipUrl || item.zip || (slug ? `/skills/${slug}.zip` : null);
    if (title && zipUrl) {
      drops.push({
        title: String(title).slice(0, 80),
        links: [{ label: "ZIP", url: toTemplateUrl(zipUrl, origin) }]
      });
    }
  }
  return drops.length ? { id: "lucienapps", drops } : null;
}

/**
 * 4. itsmarinasid.pages.dev — scans index bundle for *-playbook slugs.
 */
async function scrapeItsMarinaSid() {
  const origin = "https://itsmarinasid.pages.dev";
  const html = await fetchText(`${origin}/`);
  const scriptMatch = html.match(/src=["'](\/assets\/index-[^"']+\.js)["']/);
  if (!scriptMatch) throw new Error("Could not find index bundle on itsmarinasid.pages.dev");
  const js = await fetchText(`${origin}${scriptMatch[1]}`);
  const slugMatches = js.match(/["']([a-z0-9-]+-playbook)["']/g) || [];
  const uniqueSlugs = Array.from(new Set(slugMatches.map((s) => s.slice(1, -1))));
  if (!uniqueSlugs.length) return null;

  const drops = uniqueSlugs.map((slug) => ({
    title: slug
      .split("-")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" "),
    links: [{ label: "ZIP", url: `$ORIGIN/resources/${slug}/downloads/${slug}.zip` }]
  }));
  return { id: "itsmarinasid-playbook", drops };
}

/**
 * 5. firstuser.si/skills — scrapes SSR HTML for free skills (those exposing /skills/<slug>.txt).
 * Strictly excludes paid/Pro skills (#buy).
 */
async function scrapeFirstUser() {
  const origin = "https://firstuser.si";
  const html = await fetchText(`${origin}/skills`);
  const freeSlugs = Array.from(
    new Set(Array.from(html.matchAll(/href=["']\/skills\/([a-z0-9-]+)\.txt["']/gi), (m) => m[1]))
  );
  if (!freeSlugs.length) return null;

  const dummyPost = encodeURIComponent("https://x.com/x/status/1234567890123456789");
  const drops = freeSlugs.map((slug) => {
    const titleRe = new RegExp(`href=["']/skills/${slug}["'][^>]*>([^<]+)<`, "i");
    const m = html.match(titleRe);
    const title = m
      ? m[1].replace(/\s+/g, " ").trim()
      : slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
    return {
      title,
      links: [
        { label: "ZIP", url: `$ORIGIN/api/skills/${slug}/download?post=${dummyPost}` },
        { label: "SKILL.md", url: `$ORIGIN/skills/${slug}.txt` }
      ]
    };
  });
  return { id: "firstuser-skills", drops };
}

/**
 * 6. fuckscales.com — parses /db.js drops safely without eval.
 */
async function scrapeFuckScales() {
  const origin = "https://www.fuckscales.com";
  const text = await fetchText(`${origin}/db.js?t=${Date.now()}`);
  const drops = [];
  // Split roughly by top-level drop keys inside drops: { ... }
  const blockRe = /["']([a-z0-9-]+)["']\s*:\s*\{([\s\S]*?)(?=\n    ["'][a-z0-9-]+["']\s*:\s*\{|\n  \}\s*\n\};)/gi;
  let m;
  while ((m = blockRe.exec(text)) !== null) {
    const body = m[2];
    const titleM = body.match(/\btitle\s*:\s*["']([^"']+)["']/);
    if (!titleM) continue;
    const linkM = body.match(/https?:\/\/(?:x|twitter)\.com\/fuckscales\/status\/\d+/i);
    const kwM = body.match(/\bkeywords\s*:\s*\[([^\]]+)\]/);
    let unlockValue = linkM ? linkM[0] : null;
    if (!unlockValue && kwM) {
      const firstKw = kwM[1].match(/["']([^"']+)["']/);
      if (firstKw) unlockValue = firstKw[1];
    }

    const fileMatches = Array.from(body.matchAll(/\b(?:href|file|url)\s*:\s*["'](drops\/[^"']+)["']/gi));
    const seen = new Set();
    const links = [];
    for (const fm of fileMatches) {
      const rel = fm[1];
      if (seen.has(rel)) continue;
      seen.add(rel);
      const label = /\.zip$/i.test(rel) ? "ZIP" : /\.pdf$/i.test(rel) ? "PDF" : /\.md$/i.test(rel) ? "MD" : "File";
      links.push({ label, url: toTemplateUrl(rel, origin) });
    }
    if (links.length > 0) {
      const entry = { title: titleM[1], links };
      if (unlockValue) entry.unlockValue = unlockValue;
      drops.push(entry);
    }
  }
  return drops.length ? { id: "fuckscales", drops } : null;
}

function nextRulesVersion(prevVersion) {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const prefix = `${y}.${m}.${d}`;
  if (String(prevVersion || "").startsWith(`${prefix}.`)) {
    const rev = parseInt(String(prevVersion).split(".")[3], 10) || 1;
    return `${prefix}.${rev + 1}`;
  }
  return `${prefix}.1`;
}

async function main() {
  const rules = JSON.parse(fs.readFileSync(RULES_PATH, "utf8"));
  const scrapers = [
    ["ladprofit", scrapeLadProfit],
    ["zeshflow", scrapeZeshflow],
    ["lucienapps", scrapeLucienApps],
    ["itsmarinasid-playbook", scrapeItsMarinaSid],
    ["firstuser-skills", scrapeFirstUser],
    ["fuckscales", scrapeFuckScales]
  ];

  let changedCount = 0;
  for (const [name, fn] of scrapers) {
    try {
      const res = await fn();
      if (!res || !res.drops || !res.drops.length) {
        console.log(`[watchdog] ${name}: no drops extracted (keeping existing)`);
        continue;
      }
      const site = rules.sites.find((s) => s.id === res.id);
      if (!site) {
        console.log(`[watchdog] ${name}: rule id not found in rules.json`);
        continue;
      }
      const before = JSON.stringify(site.drops || []);
      const after = JSON.stringify(res.drops);
      if (before !== after) {
        site.drops = res.drops;
        changedCount += 1;
        console.log(`[watchdog] ${name}: UPDATED (${res.drops.length} drops)`);
      } else {
        console.log(`[watchdog] ${name}: up to date (${res.drops.length} drops)`);
      }
    } catch (err) {
      console.warn(`[watchdog] ${name}: skipped (${err.message})`);
    }
  }

  if (changedCount === 0) {
    console.log("[watchdog] No changes detected across multi-drop sites.");
    return;
  }

  rules.rulesVersion = nextRulesVersion(rules.rulesVersion);
  if (DRY_RUN) {
    console.log(`[watchdog] --dry-run: would update ${changedCount} site(s) -> rulesVersion ${rules.rulesVersion}`);
    return;
  }

  fs.writeFileSync(RULES_PATH, `${JSON.stringify(rules, null, 2)}\n`, "utf8");
  console.log(`[watchdog] Wrote rules/rules.json (v${rules.rulesVersion}, ${changedCount} site(s) updated).`);
}

main().catch((err) => {
  console.error("[watchdog] Fatal:", err);
  process.exit(1);
});
