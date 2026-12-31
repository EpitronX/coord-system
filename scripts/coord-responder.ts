/**
 * coord-responder.ts - Repondeur automatique coordination (bus reel)
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { withLock } from "./coord-io.js";

const BUS_TEMPLATE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "templates", "bus");

function ensureLogTemplate(rootDir?: string): void {
  const root = rootDir ? resolve(rootDir) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const logPath = join(root, "docs", "phase1-coord-log.md");
  if (existsSync(logPath)) return;
  const templatePath = join(BUS_TEMPLATE_DIR, "phase1-coord-log.md.hbs");
  if (!existsSync(templatePath)) return;
  try {
    const template = readFileSync(templatePath, "utf8");
    mkdirSync(dirname(logPath), { recursive: true });
    writeFileSync(logPath, template, "utf8");
  } catch {
    // Ignore: appendFileSync créera le fichier vide si besoin
  }
}

export interface TaskResult {
  id: string;
  status: "ok" | "ko" | "pending";
  message?: string;
  timestamp: string;
}

export interface BusResponse {
  written: boolean;
  line: string;
  file: string;
}

function getLogPath(rootDir?: string): string {
  const root = rootDir ? resolve(rootDir) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
  return join(root, "docs", "phase1-coord-log.md");
}

function formatLine(result: TaskResult): string {
  // Format 6 colonnes (type REPORT = famille 6 champs: type|ts|id|mission|status|lock)
  // lock = "-" quand non applicable
  const safeMsg = (result.message ?? "").replace(/\|/g, "/").replace(/\r?\n/g, " ").trim();
  return `| REPORT | ${result.timestamp} | ${result.id} | ${safeMsg} | ${result.status} | - |`;
}

export function respond(
  taskId: string,
  status: TaskResult["status"],
  message?: string,
): TaskResult {
  return {
    id: taskId,
    status,
    message,
    timestamp: new Date().toISOString(),
  };
}

export async function respondAndLog(
  taskId: string,
  status: TaskResult["status"],
  message?: string,
  rootDir?: string,
): Promise<{ result: TaskResult; bus: BusResponse }> {
  ensureLogTemplate(rootDir);
  const result = respond(taskId, status, message);
  const file = getLogPath(rootDir);
  const line = formatLine(result);

  mkdirSync(dirname(file), { recursive: true });
  await withLock(async () => {
    // S'assure que le fichier se termine par un saut de ligne avant append.
    const prefix = existsSync(file) ? "" : "";
    appendFileSync(file, `${prefix}${line}\n`, "utf8");
  });

  return { result, bus: { written: true, line, file } };
}

export function isHealthy(results: TaskResult[]): boolean {
  return results.length > 0 && results.every((r) => r.status === "ok");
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
  const root = rootArg ? resolve(rootArg) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const id = args.find((a) => a.startsWith("--id="))?.slice("--id=".length) ?? "demo";
  const statusArg = (args.find((a) => a.startsWith("--status="))?.slice("--status=".length) ?? "ok") as TaskResult["status"];
  const message = args.find((a) => a.startsWith("--message="))?.slice("--message=".length) ?? "Coordination operationnelle";
  const dryRun = args.includes("--dry-run");

  if (dryRun) {
    const result = respond(id, statusArg, message);
    console.log(JSON.stringify({ result, bus: { written: false, line: formatLine(result), file: getLogPath(root) } }));
  } else {
    respondAndLog(id, statusArg, message, root)
      .then((out) => {
        console.log(JSON.stringify(out));
      })
      .catch((err) => {
        console.error("Erreur coord-responder:", err);
        process.exit(1);
      });
  }
}
