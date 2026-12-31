import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { loadCoordConfig } from "./config-loader.js";
import { renderTemplate } from "./template-engine.js";

export type InstallOptions = {
  sourceRoot: string;
  targetRoot: string;
  environment?: string;
  dryRun?: boolean;
  /** Mappings de templates personnalisés. Par défaut : DEFAULT_TEMPLATE_MAPPINGS. */
  mappings?: TemplateMapping[];
};

export type TemplateMapping = {
  /** Chemin du template relatif au dossier templates/ */
  template: string;
  /** Chemin de sortie relatif à la racine cible */
  output: string;
  /** Environnements autorisés. Si omis, le template est rendu pour tous les environnements. */
  environments?: string[];
};

export type InstallResult = {
  targetRoot: string;
  environment: string;
  copied: string[];
  rendered: string[];
  skipped: string[];
};

type LogLevel = "info" | "warn" | "error";

type LogEvent = {
  ts: string;
  level: LogLevel;
  event: string;
  [key: string]: unknown;
};

/** Mappings par défaut (dynamiques, surchargeables via InstallOptions.mappings). */
export const DEFAULT_TEMPLATE_MAPPINGS: TemplateMapping[] = [
  {
    template: "agent-coordn.md.hbs",
    output: ".coord/generated/agent-coordn.md",
  },
  {
    template: "agent-coordinator.md.hbs",
    output: ".opencode/agents/coordinator.md",
  },
  {
    template: "bootstrap-coord1.md.hbs",
    output: ".coord/generated/bootstrap-coord1.md",
  },
  {
    template: "bootstrap-coordn.md.hbs",
    output: ".coord/generated/bootstrap-coordn.md",
  },
];

/** Dossiers copiés par défaut depuis la source vers target/.coord/. */
export const DEFAULT_COPY_DIRS: string[] = ["scripts", "config"];

function log(level: LogLevel, event: string, data: Record<string, unknown> = {}): void {
  const entry: LogEvent = {
    ts: new Date().toISOString(),
    level,
    event,
    ...data,
  };
  console.log(JSON.stringify(entry));
}

function shouldRenderForEnvironment(mapping: TemplateMapping, environment: string): boolean {
  if (!mapping.environments || mapping.environments.length === 0) {
    return true;
  }
  return mapping.environments.includes(environment);
}

/**
 * Valide le contenu rendu : refuse les placeholders vides ({{}}, {{ }}, etc.).
 * Lève une erreur explicite pour éviter d'écrire un fichier invalide.
 */
export function assertNoEmptyPlaceholders(content: string, sourceLabel: string): void {
  const emptyPlaceholderPattern = /\{\{\s*\}\}/g;
  const matches = content.match(emptyPlaceholderPattern);
  if (matches) {
    throw new Error(
      `Validation post-rendu échouée pour ${sourceLabel}: ${matches.length} placeholder(s) vide(s) détecté(s) ({{}} / {{ }}).`,
    );
  }
}

function renderMapping(
  sourceRoot: string,
  targetRoot: string,
  mapping: TemplateMapping,
  context: Record<string, unknown>,
  dryRun: boolean,
): "rendered" | "skipped" {
  const templatePath = join(sourceRoot, "templates", mapping.template);
  const outputPath = join(targetRoot, mapping.output);

  if (!existsSync(templatePath)) {
    throw new Error(`Template introuvable: ${templatePath}`);
  }

  if (dryRun) {
    log("info", "template.dry_run", {
      template: mapping.template,
      output: outputPath,
    });
    return "rendered";
  }

  const rendered = renderTemplate(templatePath, context);
  assertNoEmptyPlaceholders(rendered, templatePath);

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, rendered, "utf8");

  log("info", "template.rendered", {
    template: mapping.template,
    output: outputPath,
    bytes: Buffer.byteLength(rendered, "utf8"),
  });

  return "rendered";
}

export function installCoord(options: InstallOptions): InstallResult {
  const sourceRoot = resolve(options.sourceRoot);
  const targetRoot = resolve(options.targetRoot);
  const environment = options.environment ?? "development";
  const dryRun = options.dryRun ?? false;
  const mappings = options.mappings ?? DEFAULT_TEMPLATE_MAPPINGS;

  log("info", "install.start", {
    sourceRoot,
    targetRoot,
    environment,
    dryRun,
    mappingsCount: mappings.length,
  });

  const config = loadCoordConfig(sourceRoot, environment);

  const context: Record<string, unknown> = {
    ...config.project,
    ...config.coordination,
    env: config.environment,
    environment,
  };

  const copied: string[] = [];
  const rendered: string[] = [];
  const skipped: string[] = [];

  for (const dir of DEFAULT_COPY_DIRS) {
    const src = join(sourceRoot, dir);
    const dst = join(targetRoot, ".coord", dir);
    if (!existsSync(src)) {
      log("warn", "copy.skipped_missing", { source: src, destination: dst });
      continue;
    }
    if (!dryRun) {
      mkdirSync(dst, { recursive: true });
      cpSync(src, dst, { recursive: true, force: true });
    }
    copied.push(dst);
    log("info", "copy.dir", { source: src, destination: dst, dryRun });
  }

  for (const mapping of mappings) {
    if (!shouldRenderForEnvironment(mapping, environment)) {
      const outputPath = join(targetRoot, mapping.output);
      skipped.push(outputPath);
      log("info", "template.skipped_environment", {
        template: mapping.template,
        output: outputPath,
        environment,
        allowedEnvironments: mapping.environments ?? [],
      });
      continue;
    }

    try {
      const status = renderMapping(sourceRoot, targetRoot, mapping, context, dryRun);
      const outputPath = join(targetRoot, mapping.output);
      if (status === "rendered") {
        rendered.push(outputPath);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log("error", "template.error", {
        template: mapping.template,
        output: join(targetRoot, mapping.output),
        message,
      });
      throw error;
    }
  }

  const result: InstallResult = { targetRoot, environment, copied, rendered, skipped };

  log("info", "install.done", {
    targetRoot,
    environment,
    dryRun,
    copiedCount: copied.length,
    renderedCount: rendered.length,
    skippedCount: skipped.length,
  });

  return result;
}
