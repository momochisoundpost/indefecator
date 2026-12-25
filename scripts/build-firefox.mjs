import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "dist", "firefox");

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const entry of ["src", "icons", "rules", "LICENSE", "README.md"]) {
  fs.cpSync(path.join(root, entry), path.join(outDir, entry), { recursive: true });
}

fs.copyFileSync(path.join(root, "manifest.firefox.json"), path.join(outDir, "manifest.json"));
console.log(`Staged Firefox MV3 extension at ${outDir}`);
