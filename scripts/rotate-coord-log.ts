import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const LOG_PATH = join(ROOT, "docs", "phase1-coord-log.md");
const ARCHIVE_DIR = join(ROOT, "docs");
const KEEP_LINES = 500;

function main() {
  if (!existsSync(LOG_PATH)) {
    console.log(`[rotate-coord-log] fichier absent: ${LOG_PATH}`);
    return;
  }
  const raw = readFileSync(LOG_PATH, "utf-8");
  const lines = raw.split(/\r?\n/);
  const trailingEmpty =
    lines.length > 0 && lines[lines.length - 1] === "" ? 1 : 0;
  const contentLines = trailingEmpty ? lines.slice(0, -1) : lines;

  if (contentLines.length <= KEEP_LINES) {
    console.log(
      `[rotate-coord-log] ${contentLines.length} lignes <= ${KEEP_LINES}, rien a archiver.`,
    );
    return;
  }

  const archiveLines = contentLines.slice(0, contentLines.length - KEEP_LINES);
  const keepLines = contentLines.slice(contentLines.length - KEEP_LINES);

  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  let archiveName = `coord-log-archive-${date}.md`;
  let archivePath = join(ARCHIVE_DIR, archiveName);
  if (existsSync(archivePath)) {
    const stamp = now.toISOString().replace(/[:.]/g, "-");
    archiveName = `coord-log-archive-${stamp}.md`;
    archivePath = join(ARCHIVE_DIR, archiveName);
  }

  const archiveContent = archiveLines.join("\n") + "\n";
  writeFileSync(archivePath, archiveContent, "utf-8");
  writeFileSync(LOG_PATH, keepLines.join("\n") + "\n", "utf-8");

  console.log(
    `[rotate-coord-log] ${archiveLines.length} lignes archivees dans ${archiveName}; ${keepLines.length} conservees.`,
  );
}

main();
