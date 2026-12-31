// coord-automation.ts — Daemon d'automatisation coordination
// Cron 5 min (configurable) : exécute les tâches de maintenance du bus.

import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCoordConfig } from "../core/config-loader.js";

type Tache = {
  nom: string;
  script: string;
  args: string[];
  /** Condition optionnelle évaluée avant exécution. */
  condition?: "log>1000";
};

type ResultatTache = {
  nom: string;
  ok: boolean;
  dureeMs: number;
  sautee?: boolean;
  raison?: string;
  sortie?: string;
  erreur?: string;
};

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const LOG_COORD_PATH = join(ROOT, "docs", "phase1-coord-log.md");
const INTERVALLE_DEFAUT_MS = 300_000;

function log(event: string, data: Record<string, unknown> = {}): void {
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      service: "coord-automation",
      event,
      ...data,
    }),
  );
}

function lireIntervalleMs(): number {
  try {
    const config = loadCoordConfig(ROOT, process.env.COORD_ENV ?? "development");
    const coordination = config.coordination as Record<string, unknown>;
    const daemons = coordination?.daemons as Record<string, unknown> | undefined;
    const automation = daemons?.automation as Record<string, unknown> | undefined;
    const brut = automation?.interval_ms;
    const n = typeof brut === "number" ? brut : Number(brut);
    if (Number.isFinite(n) && n > 0) return n;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log("config_warning", {
      message: `Configuration illisible, intervalle par défaut utilisé (${INTERVALLE_DEFAUT_MS}ms)`,
      erreur: message,
    });
  }
  return INTERVALLE_DEFAUT_MS;
}

function compterLignes(fichier: string): number {
  if (!existsSync(fichier)) return 0;
  const contenu = readFileSync(fichier, "utf8");
  if (contenu.length === 0) return 0;
  // Compte les lignes de contenu (cohérent avec rotate-coord-log.ts).
  const lignes = contenu.split(/\r?\n/);
  const finVide = lignes.length > 0 && lignes[lignes.length - 1] === "" ? 1 : 0;
  return finVide ? lignes.length - 1 : lignes.length;
}

function conditionRemplie(tache: Tache): { ok: boolean; raison?: string } {
  if (tache.condition === "log>1000") {
    const nb = compterLignes(LOG_COORD_PATH);
    if (nb <= 1000) {
      return { ok: false, raison: `log ${nb} lignes <= 1000` };
    }
    return { ok: true };
  }
  return { ok: true };
}

function construireCommande(tache: Tache): string {
  const scriptAbs = join(ROOT, tache.script);
  // On passe le ROOT en premier arg (compat scripts qui attendent ROOT en argv[2])
  // puis les flags demandés par la configuration de la tâche.
  const args = [ROOT, ...tache.args]
    .map((a) => `"${a.replace(/"/g, '\\"')}"`)
    .join(" ");
  return `npx.cmd tsx "${scriptAbs}" ${args}`;
}

function executerTache(tache: Tache): ResultatTache {
  const debut = Date.now();

  const cond = conditionRemplie(tache);
  if (!cond.ok) {
    return {
      nom: tache.nom,
      ok: true,
      sautee: true,
      raison: cond.raison,
      dureeMs: Date.now() - debut,
    };
  }

  const commande = construireCommande(tache);
  try {
    const sortie = execSync(commande, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: "pipe",
      windowsHide: true,
      timeout: 120_000,
    });
    return {
      nom: tache.nom,
      ok: true,
      dureeMs: Date.now() - debut,
      sortie: (sortie ?? "").toString().trim().slice(0, 2000),
    };
  } catch (err) {
    const e = err as {
      message?: string;
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      status?: number | null;
    };
    const stdout = (e.stdout ?? "").toString().trim();
    const stderr = (e.stderr ?? "").toString().trim();
    const message = e.message ?? String(err);
    return {
      nom: tache.nom,
      ok: false,
      dureeMs: Date.now() - debut,
      erreur: message.slice(0, 1000),
      sortie: [stdout, stderr].filter(Boolean).join("\n").slice(0, 2000),
    };
  }
}

function construireTaches(): Tache[] {
  // Ordre demandé : maintenance locks/horodatages/santé/statut + rotation log conditionnelle.
  return [
    { nom: "clean-locks", script: "scripts/clean-locks.ts", args: ["--appliquer"] },
    {
      nom: "coord-health-archive-stale",
      script: "scripts/coord-health.ts",
      args: ["--archive-stale"],
    },
    { nom: "coord-status", script: "scripts/coord-status.ts", args: [] },
    { nom: "clean-timestamps", script: "scripts/clean-timestamps.ts", args: ["--fix"] },
    {
      nom: "coord-health-sync-registry",
      script: "scripts/coord-health.ts",
      args: ["--sync-registry"],
    },
    { nom: "coord-status-generation", script: "scripts/coord-status.ts", args: [] },
    {
      nom: "clean-timestamps-horodatages",
      script: "scripts/clean-timestamps.ts",
      args: ["--fix"],
    },
    {
      nom: "rotation-log",
      script: "scripts/rotate-coord-log.ts",
      args: [],
      condition: "log>1000",
    },
  ];
}

let cycleEnCours = false;
let arretDemande = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function executerCycle(): void {
  if (cycleEnCours) {
    log("cycle_skip", { raison: "cycle précédent toujours en cours" });
    return;
  }
  cycleEnCours = true;
  const debutCycle = Date.now();
  const taches = construireTaches();
  log("cycle_start", { nbTaches: taches.length });

  const resultats: ResultatTache[] = [];
  for (const tache of taches) {
    if (arretDemande) {
      log("cycle_interrompu", { raison: "arrêt demandé", tache: tache.nom });
      break;
    }
    log("task_start", { task: tache.nom, script: tache.script, args: tache.args });
    let resultat: ResultatTache;
    try {
      resultat = executerTache(tache);
    } catch (err) {
      // Garde-fou : une erreur inattendue ne doit jamais stopper le cycle.
      const message = err instanceof Error ? err.message : String(err);
      resultat = {
        nom: tache.nom,
        ok: false,
        dureeMs: 0,
        erreur: message.slice(0, 1000),
      };
    }
    resultats.push(resultat);
    log(resultat.sautee ? "task_skip" : resultat.ok ? "task_ok" : "task_error", {
      task: resultat.nom,
      dureeMs: resultat.dureeMs,
      ...(resultat.sautee ? { raison: resultat.raison } : {}),
      ...(!resultat.ok
        ? { erreur: resultat.erreur, sortie: resultat.sortie }
        : resultat.sortie
          ? { sortie: resultat.sortie.slice(0, 500) }
          : {}),
    });
    // Continue sur échec (aucun throw).
  }

  const echecs = resultats.filter((r) => !r.ok).length;
  const sautees = resultats.filter((r) => r.sautee).length;
  log("cycle_end", {
    dureeMs: Date.now() - debutCycle,
    total: resultats.length,
    ok: resultats.length - echecs - sautees,
    echecs,
    sautees,
  });

  cycleEnCours = false;
}

function arreter(signal: string): void {
  if (arretDemande) return;
  arretDemande = true;
  log("shutdown", { signal });
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  // Laisse le cycle en cours finir proprement (les tâches vérifient arretDemande).
  const attenteMaxMs = 30_000;
  const debutAttente = Date.now();
  const verifier = setInterval(() => {
    if (!cycleEnCours || Date.now() - debutAttente >= attenteMaxMs) {
      clearInterval(verifier);
      log("shutdown_complete", { force: cycleEnCours });
      process.exit(cycleEnCours ? 1 : 0);
    }
  }, 250);
}

function demarrer(): void {
  const intervalleMs = lireIntervalleMs();
  log("daemon_start", {
    root: ROOT,
    intervalleMs,
    intervalleMin: Math.round((intervalleMs / 60000) * 100) / 100,
    pid: process.pid,
  });

  process.on("SIGINT", () => arreter("SIGINT"));
  process.on("SIGTERM", () => arreter("SIGTERM"));

  // Exécution immédiate puis cron périodique (recursive setTimeout pour compat Node 26).
  executerCycle();
  function planifierProchain(): void {
    if (arretDemande) return;
    timer = setTimeout(() => {
      executerCycle();
      planifierProchain();
    }, intervalleMs);
    // Permet au process de sortir naturellement si rien d'autre ne le retient.
    if (typeof timer.unref === "function") {
      timer.unref();
    }
  }
  planifierProchain();
}

// API de compatibilité (ancien stub).
const daemons = {
  automation: {
    enabled: true,
    interval_ms: INTERVALLE_DEFAUT_MS,
    description: "Maintenance périodique du bus de coordination",
  },
};

export function listDaemons(): Array<{ name: string; enabled: boolean; interval_ms: number; description: string }> {
  return Object.entries(daemons).map(([name, d]) => ({ name, ...d }));
}

export function isEnabled(name: string): boolean {
  return !!daemons[name as keyof typeof daemons]?.enabled;
}

// Point d'entrée : exécution directe via tsx/node.
const estPointEntree = (() => {
  try {
    const argv1 = process.argv[1] ? resolve(process.argv[1]) : "";
    const self = resolve(fileURLToPath(import.meta.url));
    return argv1.toLowerCase() === self.toLowerCase();
  } catch {
    return false;
  }
})();

if (estPointEntree) {
  demarrer();
}
