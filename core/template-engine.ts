import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import Handlebars from "handlebars";

export type TemplateContext = Record<string, unknown>;

export function renderTemplate(
  templatePath: string,
  context: TemplateContext,
): string {
  if (!existsSync(templatePath)) {
    throw new Error(`Template introuvable: ${templatePath}`);
  }
  const source = readFileSync(templatePath, "utf8");
  const compiled = Handlebars.compile(source, { noEscape: true });
  return compiled(context);
}

export function renderTemplateToFile(
  templatePath: string,
  outputPath: string,
  context: TemplateContext,
): void {
  const rendered = renderTemplate(templatePath, context);
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, rendered, "utf8");
}

export function renderTemplatesDir(
  templatesDir: string,
  outputDir: string,
  context: TemplateContext,
  files: string[],
): string[] {
  const written: string[] = [];
  for (const file of files) {
    const src = join(templatesDir, file);
    const outName = file.endsWith(".hbs") ? file.slice(0, -4) : file;
    const dst = join(outputDir, outName);
    renderTemplateToFile(src, dst, context);
    written.push(dst);
  }
  return written;
}
