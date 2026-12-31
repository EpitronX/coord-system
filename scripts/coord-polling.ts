import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCoordConfig } from "../core/config-loader.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, "..");

const BUS_TEMPLATE_DIR = join(ROOT, "templates", "bus");

const BUS_TEMPLATES: Record<string, string> = {
  "coord-tasks.md": "coord-tasks.md.hbs",
  "phase1-coord-log.md": "phase1-coord-log.md.hbs",
  "phase1-coord-registry.md": "phase1-coord-registry.md.hbs",
  "master-directives.md": "master-directives.md.hbs",
  "handoff-coordinateurs.md": "handoff-coordinateurs.md.hbs",
  "coord-status.md": "coord-status.md.hbs",
  "coord-protocol.md": "coord-protocol.md.hbs",
};

function ensureBusFile(busDir: string, fileName: string): void {
  const targetPath = join(busDir, fileName);
  if (existsSync(targetPath)) return;
  const templateName = BUS_TEMPLATES[fileName];
  if (!templateName) return;
  const templatePath = join(BUS_TEMPLATE_DIR, templateName);
  if (!existsSync(templatePath)) return;
  try {
    const template = readFileSync(templatePath, "utf8");
    mkdirSync(busDir, { recursive: true });
    writeFileSync(targetPath, template, "utf8");
  } catch {
    // Ignore: le fichier sera lu comme absent au prochain cycle
  }
}

function ensureAllBusFiles(busDir: string, busFiles: string[]): void {
  for (const fileName of busFiles) {
    ensureBusFile(busDir, fileName);
  }
}

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

interface PollingConfig {
  enabled: boolean;
  interval_ms: number;
}

interface BusConfig {
  path: string;
  files: string[];
}

interface LimitsConfig {
  max_coordN: number;
  max_subagents_per_coordN: number;
}

interface Drift {
  type: "heartbeat_stale" | "lock_orphelin" | "parallelisme" | "horodatage_non_utc";
  severity: "warning" | "error";
  message: string;
  file?: string;
  details?: Record<string, JsonValue>;
}

interface PollReport {
  timestamp: string;
  ok: boolean;
  busPath: string;
  filesChecked: number;
  drifts: Drift[];
  summary: {
    heartbeatsStale: number;
    locksOrphelins: number;
    parallelisme: number;
    horodatagesNonUtc: number;
  };
}

const DEFAULT_INTERVAL_MS = 30_000;
const HEARTBEAT_STALE_MS = 120_000;
const LOCK_TTL_MS = 10_000;
const LOCK_FILE_STALE_MS = 10 * 60 * 1000;

let running = true;
let timer: ReturnType<typeof setTimeout> | null = null;
let pollInFlight: Promise<PollReport> | null = null;

function log(level: "info" | "warn" | "error", event: string, data: Record<string, JsonValue> = {}): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    service: "coord-polling",
    pid: process.pid,
    ...data,
  };
  console.log(JSON.stringify(entry));
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}

function asStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const items = value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  return items.length > 0 ? items : fallback;
}

function readPollingConfig(): { intervalMs: number; bus: BusConfig; limits: LimitsConfig; enabled: boolean } {
  const envName = process.env.NODE_ENV || "development";
  const config = loadCoordConfig(ROOT, envName);
  const coordination = asRecord(config.coordination);
  const daemons = asRecord(coordination.daemons);
  const polling = asRecord(daemons.polling) as Partial<PollingConfig>;
  const busRaw = asRecord(coordination.bus);
  const limitsRaw = asRecord(coordination.limits);

  const intervalMs = asNumber(polling.interval_ms, DEFAULT_INTERVAL_MS);
  const enabled = typeof polling.enabled === "boolean" ? polling.enabled : true;
  const bus: BusConfig = {
    path: asString(busRaw.path, "docs"),
    files: asStringArray(busRaw.files, [
      "coord-tasks.md",
      "phase1-coord-log.md",
      "phase1-coord-registry.md",
      "master-directives.md",
      "handoff-coordinateurs.md",
      "coord-status.md",
      "coord-protocol.md",
    ]),
  };
  const limits: LimitsConfig = {
    max_coordN: asNumber(limitsRaw.max_coordN, 10),
    max_subagents_per_coordN: asNumber(limitsRaw.max_subagents_per_coordN, 10),
  };

  return { intervalMs, bus, limits, enabled };
}

function resolveBusDir(busPath: string): string {
  return resolve(ROOT, busPath);
}

function safeReadFile(filePath: string): string | null {
  try {
    if (!existsSync(filePath)) return null;
    return readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}

function extractIsoTimestamps(text: string): string[] {
  const matches = text.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?/g);
  return matches ?? [];
}

function isUtcTimestamp(ts: string): boolean {
  // UTC strict: se termine par Z. Les offsets +00:00 sont acceptes comme UTC.
  return /Z$/.test(ts) || /[+-]00:00$/.test(ts);
}

function hasTimezone(ts: string): boolean {
  return /(?:Z|[+-]\d{2}:\d{2})$/.test(ts);
}

function detectNonUtcTimestamps(fileName: string, content: string): Drift[] {
  const drifts: Drift[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const timestamps = extractIsoTimestamps(line);
    for (const ts of timestamps) {
      if (!hasTimezone(ts) || !isUtcTimestamp(ts)) {
        drifts.push({
          type: "horodatage_non_utc",
          severity: "warning",
          message: `Horodatage non UTC detecte: ${ts}`,
          file: fileName,
          details: { line: i + 1, timestamp: ts },
        });
      }
    }
  }
  return drifts;
}

function parseTimestampMs(ts: string): number | null {
  const ms = Date.parse(ts);
  return Number.isNaN(ms) ? null : ms;
}

function detectStaleHeartbeats(fileName: string, content: string, nowMs: number): Drift[] {
  const drifts: Drift[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/heartbeat/i.test(line)) continue;
    const timestamps = extractIsoTimestamps(line);
    for (const ts of timestamps) {
      const ms = parseTimestampMs(ts);
      if (ms === null) continue;
      const ageMs = nowMs - ms;
      if (ageMs > HEARTBEAT_STALE_MS) {
        drifts.push({
          type: "heartbeat_stale",
          severity: "warning",
          message: `Heartbeat stale (${Math.round(ageMs / 1000)}s) detecte`,
          file: fileName,
          details: { line: i + 1, timestamp: ts, ageMs },
        });
      }
    }
  }
  return drifts;
}

function detectOrphanLocks(busDir: string, nowMs: number): Drift[] {
  const drifts: Drift[] = [];

  const coordLockPath = join(busDir, ".coord-lock");
  const coordLockContent = safeReadFile(coordLockPath);
  if (coordLockContent !== null) {
    const [tsRaw, pidRaw] = coordLockContent.trim().split(/\r?\n/);
    const ts = Number(tsRaw);
    if (Number.isFinite(ts)) {
      const ageMs = nowMs - ts;
      if (ageMs > LOCK_TTL_MS) {
        drifts.push({
          type: "lock_orphelin",
          severity: "error",
          message: `Lock orphelin detecte: .coord-lock (${Math.round(ageMs / 1000)}s)`,
          file: ".coord-lock",
          details: { ageMs, pid: pidRaw ?? null, ttlMs: LOCK_TTL_MS },
        });
      }
    } else {
      drifts.push({
        type: "lock_orphelin",
        severity: "warning",
        message: "Lock .coord-lock illisible (timestamp invalide)",
        file: ".coord-lock",
      });
    }
  }

  try {
    if (!existsSync(busDir)) return drifts;
    const entries = readdirSync(busDir);
    for (const entry of entries) {
      if (!entry.startsWith("lock-") || !entry.endsWith(".md")) continue;
      const fullPath = join(busDir, entry);
      const content = safeReadFile(fullPath);
      if (content === null) continue;
      const timestamps = extractIsoTimestamps(content);
      const lastTs = timestamps[timestamps.length - 1];
      if (!lastTs) {
        drifts.push({
          type: "lock_orphelin",
          severity: "warning",
          message: `Fichier de lock sans horodatage: ${entry}`,
          file: entry,
        });
        continue;
      }
      const ms = parseTimestampMs(lastTs);
      if (ms === null) continue;
      const ageMs = nowMs - ms;
      if (ageMs > LOCK_FILE_STALE_MS) {
        drifts.push({
          type: "lock_orphelin",
          severity: "warning",
          message: `Lock fichier potentiellement orphelin: ${entry} (${Math.round(ageMs / 1000)}s)`,
          file: entry,
          details: { ageMs, lastTimestamp: lastTs },
        });
      }
    }
  } catch (err) {
    drifts.push({
      type: "lock_orphelin",
      severity: "warning",
      message: `Lecture des locks impossible: ${String(err)}`,
    });
  }

  return drifts;
}

function detectParallelism(busDir: string, limits: LimitsConfig): Drift[] {
  const drifts: Drift[] = [];
  const registryPath = join(busDir, "phase1-coord-registry.md");
  const registry = safeReadFile(registryPath);

  if (registry) {
    const lines = registry.split(/\r?\n/).filter((l) => l.trim().startsWith("|"));
    let activeCount = 0;
    for (const line of lines) {
      if (/^\|[\s|:-]+\|$/.test(line.replace(/\s/g, ""))) continue;
      const lower = line.toLowerCase();
      if (lower.includes("horodatage") && lower.includes("coord")) continue;
      // Heuristique: une ligne de registre contenant un statut actif.
      if (/\b(actif|active|en_cours|running|connected)\b/i.test(line)) {
        activeCount += 1;
      }
    }
    if (activeCount > limits.max_coordN) {
      drifts.push({
        type: "parallelisme",
        severity: "error",
        message: `Parallelisme excessif: ${activeCount} coordinateurs actifs (max ${limits.max_coordN})`,
        file: "phase1-coord-registry.md",
        details: { activeCount, maxCoordN: limits.max_coordN },
      });
    }
  }

  // Heuristique complementaire: nombre de fichiers lock-* actifs.
  try {
    if (existsSync(busDir)) {
      const lockFiles = readdirSync(busDir).filter((f) => f.startsWith("lock-") && f.endsWith(".md"));
      if (lockFiles.length > limits.max_subagents_per_coordN) {
        drifts.push({
          type: "parallelisme",
          severity: "warning",
          message: `Nombre eleve de locks actifs: ${lockFiles.length} (seuil ${limits.max_subagents_per_coordN})`,
          details: { lockFilesCount: lockFiles.length, maxSubagentsPerCoordN: limits.max_subagents_per_coordN },
        });
      }
    }
  } catch {
    // Ignore: la detection principale reste basee sur le registre.
  }

  return drifts;
}

function collectDrifts(busDir: string, busFiles: string[], limits: LimitsConfig): Drift[] {
  const nowMs = Date.now();
  const drifts: Drift[] = [];

  for (const fileName of busFiles) {
    const fullPath = join(busDir, fileName);
    const content = safeReadFile(fullPath);
    if (content === null) continue;
    drifts.push(...detectNonUtcTimestamps(fileName, content));
    drifts.push(...detectStaleHeartbeats(fileName, content, nowMs));
  }

  drifts.push(...detectOrphanLocks(busDir, nowMs));
  drifts.push(...detectParallelism(busDir, limits));

  return drifts;
}

function buildReport(busDir: string, busFiles: string[], drifts: Drift[]): PollReport {
  const existingCount = busFiles.filter((f) => existsSync(join(busDir, f))).length;
  const summary = {
    heartbeatsStale: drifts.filter((d) => d.type === "heartbeat_stale").length,
    locksOrphelins: drifts.filter((d) => d.type === "lock_orphelin").length,
    parallelisme: drifts.filter((d) => d.type === "parallelisme").length,
    horodatagesNonUtc: drifts.filter((d) => d.type === "horodatage_non_utc").length,
  };
  return {
    timestamp: new Date().toISOString(),
    ok: drifts.filter((d) => d.severity === "error").length === 0,
    busPath: busDir,
    filesChecked: existingCount,
    drifts,
    summary,
  };
}

function renderStatusMarkdown(report: PollReport, intervalMs: number): string {
  const lines: string[] = [];
  lines.push("# Coordination Status");
  lines.push("");
  lines.push(`- Dernier poll: ${report.timestamp}`);
  lines.push(`- Statut: ${report.ok ? "OK" : "ALERTE"}`);
  lines.push(`- Bus: \`${report.busPath}\``);
  lines.push(`- Fichiers verifies: ${report.filesChecked}`);
  lines.push(`- Intervalle polling: ${intervalMs} ms`);
  lines.push("");
  lines.push("## Resume derives");
  lines.push("");
  lines.push(`- Heartbeats stale: ${report.summary.heartbeatsStale}`);
  lines.push(`- Locks orphelins: ${report.summary.locksOrphelins}`);
  lines.push(`- Parallelisme: ${report.summary.parallelisme}`);
  lines.push(`- Horodatages non UTC: ${report.summary.horodatagesNonUtc}`);
  lines.push("");
  lines.push("## Derives detectees");
  lines.push("");
  if (report.drifts.length === 0) {
    lines.push("Aucune derive detectee.");
  } else {
    lines.push("| Type | Severite | Fichier | Message |");
    lines.push("|---|---|---|---|");
    for (const drift of report.drifts) {
      const file = drift.file ?? "-";
      const msg = drift.message.replace(/\|/g, "\\|");
      lines.push(`| ${drift.type} | ${drift.severity} | ${file} | ${msg} |`);
    }
  }
  lines.push("");
  lines.push("## Dernier rapport JSON");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(report, null, 2));
  lines.push("```");
  lines.push("");
  return lines.join("\n");
}

function writeStatusFile(busDir: string, report: PollReport, intervalMs: number): string {
  mkdirSync(busDir, { recursive: true });
  const statusPath = join(busDir, "coord-status.md");
  const content = renderStatusMarkdown(report, intervalMs);
  writeFileSync(statusPath, content, "utf8");
  return statusPath;
}

async function runPollOnce(bus: BusConfig, limits: LimitsConfig, intervalMs: number): Promise<PollReport> {
  const busDir = resolveBusDir(bus.path);
  const drifts = collectDrifts(busDir, bus.files, limits);
  const report = buildReport(busDir, bus.files, drifts);
  const statusPath = writeStatusFile(busDir, report, intervalMs);

  log(report.ok ? "info" : "warn", "poll_tick", {
    statusPath,
    filesChecked: report.filesChecked,
    driftsCount: report.drifts.length,
    summary: report.summary as unknown as JsonValue,
  });

  if (report.drifts.length > 0) {
    for (const drift of report.drifts) {
      log(drift.severity === "error" ? "error" : "warn", "drift_detected", {
        type: drift.type,
        severity: drift.severity,
        file: drift.file ?? null,
        message: drift.message,
        details: (drift.details ?? null) as unknown as JsonValue,
      });
    }
  }

  return report;
}

function scheduleNext(bus: BusConfig, limits: LimitsConfig, intervalMs: number): void {
  if (!running) return;
  timer = setTimeout(async () => {
    if (!running) return;
    try {
      pollInFlight = runPollOnce(bus, limits, intervalMs);
      await pollInFlight;
    } catch (err) {
      log("error", "poll_error", { message: err instanceof Error ? err.message : String(err) });
    } finally {
      pollInFlight = null;
      if (running) scheduleNext(bus, limits, intervalMs);
    }
  }, intervalMs);
  // Permet au process de sortir naturellement si rien d'autre ne le retient.
  if (typeof timer.unref === "function") {
    timer.unref();
  }
}

async function shutdown(signal: string): Promise<void> {
  if (!running) return;
  running = false;
  log("info", "shutdown", { signal });
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  try {
    if (pollInFlight) {
      await pollInFlight;
    }
  } catch (err) {
    log("error", "shutdown_poll_error", { message: err instanceof Error ? err.message : String(err) });
  } finally {
    process.exit(0);
  }
}

function registerShutdownHandlers(): void {
  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

export async function startPolling(): Promise<void> {
  const { intervalMs, bus, limits, enabled } = readPollingConfig();
  const busDir = resolveBusDir(bus.path);

  log("info", "startup", {
    root: ROOT,
    busDir,
    intervalMs,
    enabled,
    files: bus.files,
    limits: limits as unknown as JsonValue,
  });

  if (!enabled) {
    log("warn", "disabled", { message: "coordination.daemons.polling.enabled=false" });
    return;
  }

  mkdirSync(busDir, { recursive: true });
  ensureAllBusFiles(busDir, bus.files);
  registerShutdownHandlers();

  // Premier poll immediat pour produire un etat initial.
  try {
    pollInFlight = runPollOnce(bus, limits, intervalMs);
    await pollInFlight;
  } catch (err) {
    log("error", "initial_poll_error", { message: err instanceof Error ? err.message : String(err) });
  } finally {
    pollInFlight = null;
  }

  scheduleNext(bus, limits, intervalMs);

  // Garde le process vivant tant que running=true.
  while (running) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  try {
    return resolve(process.argv[1]) === __filename;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  startPolling().catch((err) => {
    log("error", "fatal", { message: err instanceof Error ? err.message : String(err) });
    process.exit(1);
  });
}

