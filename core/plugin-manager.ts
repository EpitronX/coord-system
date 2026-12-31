import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { loadYamlFile } from "./config-loader.js";

export type PluginDefinition = {
  name: string;
  version?: string;
  enabled?: boolean;
  hooks?: Record<string, string>;
  config?: Record<string, unknown>;
};

export function listPlugins(pluginsDir: string): PluginDefinition[] {
  if (!existsSync(pluginsDir)) return [];
  const files = readdirSync(pluginsDir).filter(
    (f) => f.endsWith(".yaml") || f.endsWith(".yml"),
  );
  return files.map((file) => {
    const def = loadYamlFile<PluginDefinition>(join(pluginsDir, file));
    return { enabled: true, ...def, name: def.name ?? file.replace(/\.ya?ml$/, "") };
  });
}

export function loadEnabledPlugins(pluginsDir: string): PluginDefinition[] {
  return listPlugins(pluginsDir).filter((p) => p.enabled !== false);
}
