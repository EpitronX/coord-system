import { cpSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadCoordConfig } from "./config-loader.js";
import { renderTemplatesDir } from "./template-engine.js";

export type InstallOptions = {
  sourceRoot: string;
  targetRoot: string;
  environment?: string;
  dryRun?: boolean;
};

export type InstallResult = {
  targetRoot: string;
  environment: string;
  copied: string[];
  rendered: string[];
};

export function installCoord(options: InstallOptions): InstallResult {
  const sourceRoot = resolve(options.sourceRoot);
  const targetRoot = resolve(options.targetRoot);
  const environment = options.environment ?? "development";
  const config = loadCoordConfig(sourceRoot, environment);

  const context = {
    ...config.project,
    ...config.coordination,
    env: config.environment,
    environment,
  };

  const copied: string[] = [];
  const rendered: string[] = [];

  const dirsToCopy = ["scripts", "config"];
  for (const dir of dirsToCopy) {
    const src = join(sourceRoot, dir);
    const dst = join(targetRoot, ".coord", dir);
    if (!existsSync(src)) continue;
    if (!options.dryRun) {
      mkdirSync(dst, { recursive: true });
      cpSync(src, dst, { recursive: true, force: true });
    }
    copied.push(dst);
  }

  const templateFiles = [
    "agent-coordn.md.hbs",
    "bootstrap-coord1.md.hbs",
    "bootstrap-coordn.md.hbs",
  ];
  const templatesDir = join(sourceRoot, "templates");
  const outDir = join(targetRoot, ".coord", "generated");

  if (!options.dryRun) {
    mkdirSync(outDir, { recursive: true });
    const written = renderTemplatesDir(templatesDir, outDir, context, templateFiles);
    rendered.push(...written);
  } else {
    rendered.push(...templateFiles.map((f) => join(outDir, f.replace(/\.hbs$/, ""))));
  }

  return { targetRoot, environment, copied, rendered };
}
