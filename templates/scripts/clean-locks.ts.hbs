// clean-locks.ts — Purge des locks orphelins
// Projet : 

import { readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.argv[2] || ".";

function purge(dir: string): number {
  let count = 0;
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) count += purge(full);
      else if (entry.name.endsWith(".lock")) {
        unlinkSync(full);
        count++;
        console.log("Lock supprimé:", full);
      }
    }
  } catch {
    // ignore
  }
  return count;
}

const removed = purge(ROOT);
console.log("Locks purgés:", removed);