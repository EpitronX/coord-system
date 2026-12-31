/**
 * Verrou d'écriture « bus unique » des coordinateurs (O_EXCL + TTL 10 s).
 *
 * - `acquireLock` crée `docs/.coord-lock` de façon atomique (flag `wx` = O_EXCL) ;
 *   si le fichier existe déjà, il est considéré comme périmé au-delà de `TTL_MS`
 *   et forcé (déblocage des locks orphelins après crash d'un coordinateur).
 * - `releaseLock` supprime le lock (jamais d'erreur si absent).
 * - `withLock` exécute `fn` sous verrou : attente active (50 ms) tant que le
 *   verrou est tenu par un autre processus, libération garantie en `finally`.
 *
 * Conventions alignées sur `scripts/rotate-coord-log.ts` (chemins projet,
 * commentaires en français, pas de sortie console inutile).
 */
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";

const LOCK_DIR = join(process.cwd(), "docs");
const LOCK_FILE = join(LOCK_DIR, ".coord-lock");
const TTL_MS = 10_000;
const ATTENTE_MS = 50;

/** Tente de prendre le verrou de façon atomique. `false` = verrou tenu par un autre. */
export async function acquireLock(): Promise<boolean> {
  try {
    // O_EXCL = échoue si le fichier existe déjà (création atomique).
    mkdirSync(LOCK_DIR, { recursive: true });
    const fd = openSync(LOCK_FILE, "wx");
    writeSync(fd, `${Date.now()}\n${process.pid}\n`);
    closeSync(fd);
    return true;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EEXIST") {
      // Verrou présent : vérifier le TTL pour forcer un lock périmé.
      try {
        const content = readFileSync(LOCK_FILE, "utf-8");
        const [ts] = content.trim().split("\n").map(Number);
        if (Date.now() - ts > TTL_MS) {
          // Lock expiré → forcer la reprise.
          unlinkSync(LOCK_FILE);
          return acquireLock();
        }
      } catch {
        // Fichier disparu entre-temps : on laisse le prochain essai décider.
      }
    }
    return false;
  }
}

/** Libère le verrou. Jamais d'erreur si le fichier est déjà absent. */
export function releaseLock(): void {
  try {
    unlinkSync(LOCK_FILE);
  } catch {
    // absent ou déjà supprimé : rien à faire
  }
}

/** Exécute `fn` sous verrou, en réessayant toutes les 50 ms jusqu'à acquisition. */
export async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  while (!(await acquireLock())) {
    await new Promise((resolve) => setTimeout(resolve, ATTENTE_MS));
  }
  try {
    return await fn();
  } finally {
    releaseLock();
  }
}
