import { resolve } from "node:path";
import { installCoord } from "../core/installer.js";

function parseArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const arg = process.argv.find((a) => a.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : undefined;
}

async function main(): Promise<void> {
  const sourceRoot = resolve(parseArg("source") ?? process.cwd());
  const targetRoot = resolve(parseArg("target") ?? process.cwd());
  const environment = parseArg("env") ?? "development";
  const dryRun = process.argv.includes("--dry-run");

  const result = installCoord({ sourceRoot, targetRoot, environment, dryRun });

  console.log("coord-system install");
  console.log(`  target:      ${result.targetRoot}`);
  console.log(`  environment: ${result.environment}`);
  console.log(`  dryRun:      ${dryRun}`);
  console.log(`  copied:      ${result.copied.length}`);
  for (const p of result.copied) console.log(`    - ${p}`);
  console.log(`  rendered:    ${result.rendered.length}`);
  for (const p of result.rendered) console.log(`    - ${p}`);
}

main().catch((err) => {
  console.error("Installation échouée:", err);
  process.exit(1);
});
