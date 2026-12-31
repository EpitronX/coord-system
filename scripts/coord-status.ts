/**
 * coord-status.ts - Statut de coordination (lecture config reelle)
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadCoordConfig } from "../core/config-loader.js";

export interface CoordStatus {
  project: string;
  coordinator_model: string;
  max_parallel_agents: number;
  rsi_enabled: boolean;
  circuit_breaker_enabled: boolean;
  saga_enabled: boolean;
  environment: string;
  source: "config" | "defaut";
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

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

const DEFAULT_STATUS: CoordStatus = {
  project: "coord-system",
  coordinator_model: "opencode/iceman-free",
  max_parallel_agents: 10,
  rsi_enabled: true,
  circuit_breaker_enabled: true,
  saga_enabled: true,
  environment: "development",
  source: "defaut",
};

export function status(rootDir?: string, envName?: string): CoordStatus {
  const root = resolve(rootDir ?? process.cwd());
  const env = envName ?? process.env.COORD_ENV ?? "development";
  try {
    const config = loadCoordConfig(root, env);
    const project = asRecord(config.project);
    const coordination = asRecord(config.coordination);
    const model = asRecord(coordination.model);
    const limits = asRecord(coordination.limits);
    const rsi = asRecord(coordination.rsi);
    const circuit = asRecord(coordination.circuit_breaker);
    const saga = asRecord(coordination.saga);

    return {
      project: asString(project.name, DEFAULT_STATUS.project),
      coordinator_model: asString(model.name, DEFAULT_STATUS.coordinator_model),
      max_parallel_agents: asNumber(
        limits.max_subagents_per_coordN,
        DEFAULT_STATUS.max_parallel_agents,
      ),
      rsi_enabled: asBoolean(rsi.enabled, DEFAULT_STATUS.rsi_enabled),
      circuit_breaker_enabled: asBoolean(
        circuit.enabled,
        DEFAULT_STATUS.circuit_breaker_enabled,
      ),
      saga_enabled: asBoolean(saga.enabled, DEFAULT_STATUS.saga_enabled),
      environment: env,
      source: "config",
    };
  } catch {
    return { ...DEFAULT_STATUS, environment: env, source: "defaut" };
  }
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
  // Accepte optionnellement un ROOT en premier arg (compat coord-automation)
  const arg = process.argv[2];
  const root = arg && !arg.startsWith("--") ? resolve(arg) : dirname(resolve(fileURLToPath(import.meta.url)));
  // Si l'arg ressemble au root du projet (contient config/), on l'utilise.
  const rootDir = arg && !arg.startsWith("--") ? root : resolve(dirname(fileURLToPath(import.meta.url)), "..");
  console.log(JSON.stringify(status(rootDir), null, 2));
}
