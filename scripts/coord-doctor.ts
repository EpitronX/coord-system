import * as fs from 'fs';
import * as path from 'path';

const LOG_FILE = path.join(process.cwd(), 'docs', 'phase1-coord-log.md');
const REGISTRY_FILE = path.join(process.cwd(), 'docs', 'phase1-coord-registry.md');
const LOCKS_DIR = path.join(process.cwd(), 'docs');

interface ValidationResult {
  file: string;
  errors: string[];
  warnings: string[];
}

// Famille 1 : 5 champs (sans lock)
const TYPES_5_CHAMPS = ['CONNECT', 'ACK COORD1', 'HEARTBEAT', 'INSTRUCTION COORD1', 'GO COORD1'];
// Famille 2 : 6 champs (avec lock)
const TYPES_6_CHAMPS = ['TASK', 'REPORT', 'AUDIT'];
// Types acceptés par le bus (toutes familles)
const VALID_TYPES = [
  'CONNECT', 'TASK', 'REPORT', 'AUDIT', 'WAIT', 'HEARTBEAT',
  'ACK COORD1', 'GO COORD1', 'INSTRUCTION COORD1',
  'RSI', 'CONFLIT', 'FIX', 'NETTOYAGE', 'RESTAURATION',
];

/** Ligne d'en-tête de tableau Markdown (| Type | Horodatage | ... ) ou séparateur (|---|). */
function estLigneEntete(line: string): boolean {
  const bas = line.toLowerCase();
  if (/^\|[\s|:-]+\|$/.test(line.replace(/\s/g, ''))) return true; // |---|---|
  return bas.includes('horodatage') || bas.includes('tâche') || bas.includes('tache');
}

/** Découpe une ligne de tableau en cellules (sans les cellules vides des bords). */
function decouperColonnes(line: string): string[] {
  return line.split('|').map(s => s.trim()).filter(Boolean);
}

function validateLog(): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const content = fs.readFileSync(LOG_FILE, 'utf-8');
    const rawLines = content.split('\n');

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i].trim();
      if (!line) continue;

      // 3. Ignorer les lignes ne commençant pas par "|"
      if (!line.startsWith('|')) continue;

      // 2. Ignorer les lignes d'en-tête
      if (estLigneEntete(line)) continue;

      const cols = decouperColonnes(line);
      const type = cols[0];

      // 5. Type connu
      if (!VALID_TYPES.includes(type)) {
        warnings.push(`L${i + 1}: type inconnu "${type}"`);
      }

      // 1. 5 OU 6 colonnes selon le type
      const attendu = TYPES_5_CHAMPS.includes(type)
        ? 5
        : TYPES_6_CHAMPS.includes(type)
          ? 6
          : 0; // autres types : les deux familles sont acceptées
      if (attendu !== 0 && cols.length !== attendu) {
        errors.push(`L${i + 1}: ${cols.length} colonnes au lieu de ${attendu} (${type})`);
      } else if (attendu === 0 && cols.length !== 5 && cols.length !== 6) {
        errors.push(`L${i + 1}: ${cols.length} colonnes (5 ou 6 attendues pour ${type})`);
      }

      // 4. Timestamp ISO8601 valide seulement si présent
      const ts = cols[1];
      if (ts !== undefined && ts !== '' && isNaN(Date.parse(ts))) {
        errors.push(`L${i + 1}: timestamp invalide "${ts}"`);
      }
    }

    // Doublons CONNECT sans ACK
    const connects = new Map<string, number>();
    for (const raw of rawLines) {
      const line = raw.trim();
      if (!line.startsWith('|') || estLigneEntete(line)) continue;
      const cols = decouperColonnes(line);
      if (cols[0] === 'CONNECT') {
        const id = cols[2];
        connects.set(id, (connects.get(id) || 0) + 1);
      }
    }
    for (const [id, count] of connects) {
      if (count > 1) warnings.push(`CONNECT dupliqué pour ${id} (${count}x)`);
    }

  } catch (e) {
    errors.push(`Lecture log échouée: ${e}`);
  }

  return { file: 'phase1-coord-log.md', errors, warnings };
}

function validateRegistry(): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const content = fs.readFileSync(REGISTRY_FILE, 'utf-8');
    const lines = content.split('\n').filter(l => l.trim() && l.startsWith('|'));

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      const cols = line.split('|').map(s => s.trim()).filter(Boolean);

      if (cols.length !== 7) {
        errors.push(`L${i+1}: ${cols.length} colonnes au lieu de 7`);
        continue;
      }

      const ts = cols[1];
      if (ts && isNaN(Date.parse(ts))) {
        errors.push(`L${i+1}: timestamp invalide "${ts}"`);
      }

      // ID format
      const id = cols[0];
      if (!id.match(/^coord-\d{8}T\d{6}Z-[a-z0-9]{6}$/)) {
        warnings.push(`L${i+1}: ID format inattendu "${id}"`);
      }
    }

    // Doublons ID
    const ids = new Map<string, number>();
    const lines2 = fs.readFileSync(REGISTRY_FILE, 'utf-8').split('\n');
    for (const line of lines2) {
      const cols = line.split('|').map(s => s.trim()).filter(Boolean);
      if (cols.length >= 1) {
        const id = cols[0];
        if (id.startsWith('coord-')) {
          ids.set(id, (ids.get(id) || 0) + 1);
        }
      }
    }
    for (const [id, count] of ids) {
      if (count > 1) warnings.push(`ID dupliqué: ${id} (${count}x)`);
    }

  } catch (e) {
    errors.push(`Lecture registry échouée: ${e}`);
  }

  return { file: 'phase1-coord-registry.md', errors, warnings };
}

function validateLocks(): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const files = fs.readdirSync(LOCKS_DIR).filter(f => f.startsWith('lock-') && f.endsWith('.md'));

    for (const file of files) {
      const content = fs.readFileSync(path.join(LOCKS_DIR, file), 'utf-8');
      const lines = content.split('\n').filter(l => l.trim());

      // Vérifier owner, statut, timestamp
      let hasOwner = false, hasStatut = false, hasTs = false;
      for (const line of lines) {
        if (line.includes('owner') || line.includes('id')) hasOwner = true;
        if (line.includes('statut')) hasStatut = true;
        if (line.includes('horodatage') || line.includes('début')) hasTs = true;
      }

      if (!hasOwner) warnings.push(`${file}: pas d'owner`);
      if (!hasStatut) warnings.push(`${file}: pas de statut`);
      if (!hasTs) warnings.push(`${file}: pas d'horodatage`);

      // Date invalide
      const tsMatch = content.match(/(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})/);
      if (tsMatch && isNaN(Date.parse(tsMatch[1]))) {
        errors.push(`${file}: timestamp invalide`);
      }
    }
  } catch (e) {
    errors.push(`Locks: ${e}`);
  }

  return { file: 'locks', errors, warnings };
}

function main() {
  console.log('🔍 COORD DOCTOR — Validation schéma bus\n');

  // Initialisation paresseuse des fichiers de bus depuis les templates
  const docsDir = path.join(process.cwd(), 'docs');
  const templateDir = path.join(process.cwd(), 'templates', 'bus');
  const busFiles = [
    'coord-tasks.md',
    'phase1-coord-log.md',
    'phase1-coord-registry.md',
    'master-directives.md',
    'handoff-coordinateurs.md',
    'coord-status.md',
    'coord-protocol.md',
  ];
  for (const file of busFiles) {
    const target = path.join(docsDir, file);
    if (!fs.existsSync(target)) {
      const template = path.join(templateDir, `${file}.hbs`);
      if (fs.existsSync(template)) {
        try {
          const content = fs.readFileSync(template, 'utf8');
          fs.mkdirSync(docsDir, { recursive: true });
          fs.writeFileSync(target, content, 'utf8');
        } catch {
          // Ignore
        }
      }
    }
  }

  const results = [validateLog(), validateRegistry(), validateLocks()];
  let totalErrors = 0, totalWarnings = 0;

  for (const r of results) {
    console.log(`\n📄 ${r.file}:`);
    if (r.errors.length === 0 && r.warnings.length === 0) {
      console.log('  ✅ OK');
    } else {
      for (const e of r.errors) {
        console.log(`  ❌ ${e}`);
        totalErrors++;
      }
      for (const w of r.warnings) {
        console.log(`  ⚠️ ${w}`);
        totalWarnings++;
      }
    }
  }

  console.log(`\n📊 Total: ${totalErrors} erreurs, ${totalWarnings} avertissements`);

  if (totalErrors > 0) {
    console.log('\n❌ ÉCHEC — Bus invalide');
    process.exit(1);
  } else {
    console.log('\n✅ SUCCÈS — Bus valide');
    process.exit(0);
  }
}

main();
