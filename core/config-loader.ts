import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import YAML from "yaml";

export type CoordConfig = {
  project: Record<string, unknown>;
  coordination: Record<string, unknown>;
  environment: Record<string, unknown>;
};

export function loadYamlFile<T = Record<string, unknown>>(filePath: string): T {
  if (!existsSync(filePath)) {
    throw new Error(`Fichier de configuration introuvable: ${filePath}`);
  }
  const raw = readFileSync(filePath, "utf8");
  return YAML.parse(raw) as T;
}

export function loadCoordConfig(
  rootDir: string,
  envName = "development",
): CoordConfig {
  const configDir = join(rootDir, "config");
  const project = loadYamlFile<Record<string, unknown>>(
    join(configDir, "project.yaml"),
  );
  const coordination = loadYamlFile<Record<string, unknown>>(
    join(configDir, "coordination.yaml"),
  );
  const environment = loadYamlFile<Record<string, unknown>>(
    join(configDir, "environments", `${envName}.yaml`),
  );
  return { project, coordination, environment };
}
