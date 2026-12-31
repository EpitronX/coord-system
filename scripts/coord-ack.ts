import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { withLock } from "./coord-io.js";

const LOG_FILE = path.join(process.cwd(), 'docs', 'phase1-coord-log.md');

interface LogEntry {
  type: string;
  timestamp: string;
  id: string;
  mission: string;
  status: string;
}

function parseLogLine(line: string): LogEntry | null {
  const parts = line.split('|').map(s => s.trim());
  // Les lignes du log commencent par « | » : split('|') laisse parts[0] vide
  // et place « CONNECT » en parts[1] (parts[0] uniquement si pas de « | » initial).
  const idx = parts[0] === 'CONNECT' ? 0 : parts[1] === 'CONNECT' ? 1 : -1;
  if (idx === -1 || parts.length < idx + 5) {
    return null;
  }
  return {
    type: parts[idx],
    timestamp: parts[idx + 1],
    // Clé d'identité de l'entrée : l'id (jamais le timestamp, qui peut être réémis)
    id: parts[idx + 2],
    mission: parts[idx + 3],
    status: parts[idx + 4]
  };
}

function ackExists(entry: LogEntry): boolean {
  try {
    const content = fs.readFileSync(LOG_FILE, 'utf-8');
    // Recherche par id uniquement : le timestamp de l'ACK est toujours différent
    // (date d'émission), il ne peut pas servir de clé de déduplication.
    return content.split('\n').some(ligne => ligne.includes('ACK COORD1') && ligne.includes(entry.id));
  } catch {
    return false;
  }
}

export async function emitAck(entry: LogEntry): Promise<void> {
  await withLock(async () => {
    const ackLine = `| ACK COORD1 | ${new Date().toISOString()} | COORD1 | ${entry.id} | mission validée, continue |\n`;
    fs.appendFileSync(LOG_FILE, ackLine, 'utf-8');
  });
}

export async function processLog(): Promise<void> {
  try {
    const content = fs.readFileSync(LOG_FILE, 'utf-8');
    const lines = content.split('\n');
    for (const line of lines) {
      const entry = parseLogLine(line);
      if (entry && !ackExists(entry)) {
        await emitAck(entry);
        console.log(`ACK émis pour ${entry.id}`);
      }
    }
  } catch (e) {
    console.error('Erreur coord-ack:', e);
  }
}

// Auto-run si exécuté directement (ESM : `require` indisponible → comparaison d'URL)
const cheminModule = fileURLToPath(import.meta.url);
const cheminLance = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (cheminLance && cheminLance === cheminModule) {
  processLog().catch(console.error);
}
