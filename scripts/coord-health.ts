/**
 * coord-health.ts - Verification sante coordination (implementation complete)
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCoordConfig } from "../core/config-loader.js";

const BUS_TEMPLATE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "templates", "bus");

const BUS_TEMPLATES: Record<string, string> = {
  "coord-tasks.md": "coord-tasks.md.hbs",
  "phase1-coord-log.md": "phase1-coord-log.md.hbs",
  "phase1-coord-registry.md": "phase1-coord-registry.md.hbs",
  "master-directives.md": "master-directives.md.hbs",
  "handoff-coordinateurs.md": "handoff-coordinateurs.md.hbs",
  "coord-status.md": "coord-status.md.hbs",
  "coord-protocol.md": "coord-protocol.md.hbs",
};

export function ensureBusFile(rootDir: string, fileName: string): void {
  const docsDir = join(rootDir, "docs");
  const targetPath = join(docsDir, fileName);
  if (existsSync(targetPath)) return;
  const templateName = BUS_TEMPLATES[fileName];
  if (!templateName) return;
  const templatePath = join(BUS_TEMPLATE_DIR, templateName);
  if (!existsSync(templatePath)) return;
  try {
    const template = readFileSync(templatePath, "utf8");
    mkdirSync(docsDir, { recursive: true });
    writeFileSync(targetPath, template, "utf8");
  } catch {
    // Ignore
  }
}

export function ensureAllBusFiles(rootDir: string, busFiles?: string[]): void {
  const files = busFiles ?? Object.keys(BUS_TEMPLATES);
  for (const fileName of files) {
    ensureBusFile(rootDir, fileName);
  }
}

export interface HealthCheck {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface HealthReport {
  ok: boolean;
  timestamp: string;
  checks: HealthCheck[];
}

type AnyRecord = Record<string, unknown>;

function asRecord(value: unknown): AnyRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as AnyRecord)
    : {};
}

function asString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}

function getRoot(argRoot?: string): string {
  if (argRoot && !argRoot.startsWith("--")) return resolve(argRoot);
  return resolve(dirname(fileURLToPath(import.meta.url)), "..");
}

function checkConfig(root: string, envName: string): HealthCheck {
  try {
    const config = loadCoordConfig(root, envName);
    const project = asRecord(config.project);
    const coordination = asRecord(config.coordination);
    // Config YAML files have top-level keys: project: {...}, coordination: {...}
    const projectData = asRecord(project.project);
    const coordinationData = asRecord(coordination.coordination);
    const name = asString(projectData.name, "");
    const models = asRecord(coordinationData.models);
    const model = asString(models.coordinator, "");
    if (!name) return { name: "config", ok: false, detail: "project.name manquant" };
    if (!model) return { name: "config", ok: false, detail: "coordination.models.coordinator manquant" };
    return { name: "config", ok: true, detail: `ok (${name}, ${model})` };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { name: "config", ok: false, detail: message };
  }
}

function checkBus(root: string): HealthCheck {
  const docsDir = join(root, "docs");
  if (!existsSync(docsDir)) {
    return { name: "bus", ok: false, detail: "dossier docs/ absent" };
  }
  const lockPath = join(docsDir, ".coord-lock");
  if (!existsSync(lockPath)) {
    return { name: "bus", ok: true, detail: "docs/ present, aucun lock actif" };
  }
  try {
    const content = readFileSync(lockPath, "utf8");
    const [tsRaw] = content.trim().split(/\r?\n/);
    const ts = Number(tsRaw);
    if (!Number.isFinite(ts)) {
      return { name: "bus", ok: false, detail: "lock present mais timestamp invalide" };
    }
    const ageMs = Date.now() - ts;
    const ttlMs = 10_000;
    if (ageMs > ttlMs) {
      return {
        name: "bus",
        ok: false,
        detail: `lock perime (${Math.round(ageMs / 1000)}s > ${ttlMs / 1000}s)`,
      };
    }
    return { name: "bus", ok: true, detail: `lock actif (${Math.round(ageMs / 1000)}s)` };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { name: "bus", ok: false, detail: `lecture lock impossible: ${message}` };
  }
}

function checkFiles(root: string): HealthCheck {
  const required = [
    "config/project.yaml",
    "config/coordination.yaml",
    "scripts/coord-io.ts",
    "core/config-loader.ts",
  ];
  const missing = required.filter((p) => !existsSync(join(root, p)));
  if (missing.length > 0) {
    return { name: "files", ok: false, detail: `manquants: ${missing.join(", ")}` };
  }
  return { name: "files", ok: true, detail: `${required.length} fichiers critiques presents` };
}

function checkRegistry(root: string): HealthCheck {
  const registryPath = join(root, "docs", "phase1-coord-registry.md");
  if (!existsSync(registryPath)) {
    return { name: "registry", ok: true, detail: "registre absent (sera cree au besoin)" };
  }
  try {
    const content = readFileSync(registryPath, "utf8");
    const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
    return { name: "registry", ok: true, detail: `${lines.length} lignes` };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { name: "registry", ok: false, detail: `lecture impossible: ${message}` };
  }
}

export function checkHealth(rootDir?: string, envName?: string): HealthReport {
  const root = getRoot(rootDir);
  const env = envName ?? process.env.COORD_ENV ?? "development";
  const checks: HealthCheck[] = [
    checkConfig(root, env),
    checkBus(root),
    checkFiles(root),
    checkRegistry(root),
  ];
  return {
    ok: checks.every((c) => c.ok),
    timestamp: new Date().toISOString(),
    checks,
  };
}

export function archiveStaleLocks(rootDir?: string): { archived: string[]; kept: string[] } {
  const root = getRoot(rootDir);
  const docsDir = join(root, "docs");
  const archiveDir = join(docsDir, "archive", "locks");
  const archived: string[] = [];
  const kept: string[] = [];

  if (!existsSync(docsDir)) return { archived, kept };

  const now = Date.now();
  const staleMs = 10 * 60 * 1000; // 10 min
  const entries = readdirSync(docsDir).filter(
    (f) => f.startsWith("lock-") && f.endsWith(".md"),
  );

  for (const name of entries) {
    const full = join(docsDir, name);
    try {
      const st = statSync(full);
      const ageMs = now - st.mtimeMs;
      if (ageMs > staleMs) {
        mkdirSync(archiveDir, { recursive: true });
        const dest = join(archiveDir, name);
        renameSync(full, dest);
        archived.push(name);
      } else {
        kept.push(name);
      }
    } catch {
      // fichier disparu ou inaccessible: ignorer
      kept.push(name);
    }
  }

  // Nettoyage du lock bus perime
  const coordLock = join(docsDir, ".coord-lock");
  if (existsSync(coordLock)) {
    try {
      const content = readFileSync(coordLock, "utf8");
      const [tsRaw] = content.trim().split(/\r?\n/);
      const ts = Number(tsRaw);
      if (Number.isFinite(ts) && now - ts > 10_000) {
        mkdirSync(archiveDir, { recursive: true });
        const dest = join(archiveDir, `.coord-lock.stale-${Date.now()}`);
        renameSync(coordLock, dest);
        archived.push(".coord-lock");
      }
    } catch {
      // ignore
    }
  }

  return { archived, kept };
}

export function syncRegistry(rootDir?: string): { created: boolean; path: string; lines: number } {
  const root = getRoot(rootDir);
  const docsDir = join(root, "docs");
  const registryPath = join(docsDir, "phase1-coord-registry.md");
  mkdirSync(docsDir, { recursive: true });

  if (!existsSync(registryPath)) {
    const header = [
      "# Registre Coordination",
      "",
      "| id | horodatage | type | mission | statut | agent | note |",
      "|---|---|---|---|---|---|---|",
      "",
    ].join("\n");
    writeFileSync(registryPath, header, "utf8");
    return { created: true, path: registryPath, lines: 5 };
  }

  const content = readFileSync(registryPath, "utf8");
  const lines = content.split(/\r?\n/).length;
  return { created: false, path: registryPath, lines };
}

const isMain = (() => {
  try {
    const argv1 = process.argv[1] ? resolve(process.argv[1]) : "";
    const self = resolve(fileURLToPath(import.meta.url));
    return argv1.toLowerCase() === self.toLowerCase();
  } catch {
    return false;
  }
})();

if (isMain) {
  const args = process.argv.slice(2);
  const rootArg = args.find((a) => !a.startsWith("--"));
  const root = getRoot(rootArg);

  if (args.includes("--archive-stale")) {
    const result = archiveStaleLocks(root);
    console.log(JSON.stringify({ action: "archive-stale", ...result }));
    process.exit(0);
  }

  if (args.includes("--sync-registry")) {
    const result = syncRegistry(root);
    console.log(JSON.stringify({ action: "sync-registry", ...result }));
    process.exit(0);
  }

  const report = checkHealth(root);
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}
