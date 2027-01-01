# Référence API — coord-system

## `core/config-loader.ts`

### `loadYamlFile<T>(filePath: string): T`
Charge et parse un fichier YAML. Lève une erreur si le fichier est absent.

### `loadCoordConfig(rootDir: string, envName?: string): CoordConfig`
Charge `config/project.yaml`, `config/coordination.yaml` et `config/environments/<envName>.yaml`.

Retour :

```ts
type CoordConfig = {
  project: Record<string, unknown>;
  coordination: Record<string, unknown>;
  environment: Record<string, unknown>;
};
```

## `core/template-engine.ts`

### `renderTemplate(templatePath: string, context: TemplateContext): string`
Rend un template Handlebars en chaîne.

### `renderTemplateToFile(templatePath: string, outputPath: string, context: TemplateContext): void`
Rend un template vers un fichier (crée les dossiers parents).

### `renderTemplatesDir(templatesDir, outputDir, context, files): string[]`
Rend une liste de templates `.hbs` vers un dossier de sortie (supprime le suffixe `.hbs`).

## `core/plugin-manager.ts`

### `listPlugins(pluginsDir: string): PluginDefinition[]`
Liste les plugins YAML déclarés.

### `loadEnabledPlugins(pluginsDir: string): PluginDefinition[]`
Retourne les plugins activés (`enabled !== false`).

## `core/installer.ts`

### `installCoord(options: InstallOptions): InstallResult`
Installe la coordination dans un projet cible.

Options :

```ts
type InstallOptions = {
  sourceRoot: string;
  targetRoot: string;
  environment?: string; // défaut: development
  dryRun?: boolean;
};
```

Résultat :

```ts
type InstallResult = {
  targetRoot: string;
  environment: string;
  copied: string[];
  rendered: string[];
};
```

## Scripts

- `scripts/install-coord.ts` — CLI d'installation (`--source`, `--target`, `--env`, `--dry-run`).
- `scripts/coord-*.ts` — polling, automation, responder, status, health, doctor, ack, git, io.
- `scripts/rsi-loop.ts` — boucle RSI (OBSERVE/ANALYZE/FIX/VERIFY).
- `scripts/clean-locks.ts` / `clean-timestamps.ts` — maintenance des locks.
- `scripts/circuit-breaker.ts`, `dlq.ts`, `saga-coordinator.ts`, `policy-engine.ts`, `health-endpoint.ts` — briques de résilience.
