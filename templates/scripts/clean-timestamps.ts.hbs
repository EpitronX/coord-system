// clean-timestamps.ts — Nettoyage des horodatages dans les fichiers coordination
// Projet : 

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.argv[2] || ".";

function cleanFile(filePath: string): void {
  const content = readFileSync(filePath, "utf8");
  const cleaned = content.replace(/\r?\n?<!-- timestamp:.*?-->/g, "");
  if (cleaned !== content) {
    writeFileSync(filePath, cleaned, "utf8");
    console.log("Nettoyé:", filePath);
  }
}

function walk(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".md") || entry.name.endsWith(".ts")) cleanFile(full);
  }
}

walk(ROOT);
console.log("Nettoyage terminé.");