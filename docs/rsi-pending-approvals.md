# RSI Pending Approvals - coord-system

Architecture-level items requiring human decision (never auto-applied).

## 2026-12-31 - Post-push 4947dbf

### 1. Missing coordination bus files (daemon initialization)
- **Context**: `coordination.yaml` references 7 bus files in `docs/` that don't exist:
  - `coord-tasks.md`
  - `phase1-coord-log.md`
  - `phase1-coord-registry.md`
  - `master-directives.md`
  - `handoff-coordinateurs.md`
  - `coord-status.md`
  - `coord-protocol.md`
- **Impact**: Daemons (polling, automation, responder) may fail or create files with defaults
- **Options**:
  A. Create minimal template files in `templates/` and initialize on first daemon start
  B. Create all files at install time (`coord:install` script)
  C. Make daemons resilient to missing files (current: health check treats registry as optional)
- **Recommendation**: Option A - templates + lazy init, consistent with `syncRegistry` pattern
- **Decision needed**: **APPROUVÉ OPÉRATEUR 2026-12-31 + APPLIQUÉ**
  - Templates créés dans `templates/bus/` (7 fichiers .hbs)
  - Initialisation paresseuse ajoutée dans `coord-polling.ts`, `coord-health.ts`, `coord-responder.ts`, `coord-doctor.ts`

### 2. Node v26.15.1 daemon compatibility (heartbeat timing)
- **Context**: Known issue from MidasERP RSI - daemons show stale heartbeats on Node 26.15.1
- **Impact**: `coord-polling` heartbeat stale detection may false-positive; `coord-automation` interval drift
- **Investigation needed**:
  - `setTimeout`/`setInterval` behavior changes in Node 26
  - `timer.unref()` interaction with event loop
  - High-resolution time (`process.hrtime.bigint()`) vs `Date.now()`
- **Options**:
  A. Pin Node version to 22 LTS in `.nvmrc` / `package.json` engines
  B. Use `setInterval` with drift correction (already partially implemented)
  C. Switch to `setTimeout` recursive scheduling (current polling uses this)
- **Recommendation**: Option A + C - pin Node 22 LTS for production, keep recursive setTimeout
- **Decision needed**: **APPROUVÉ OPÉRATEUR 2026-12-31 + APPLIQUÉ**
  - `engines: { "node": ">=22 <23" }` ajouté dans `package.json`
  - Note de compatibilité ajoutée dans `README.md`
  - `coord-automation.ts` migré vers `setTimeout` récursif (pattern déjà utilisé par `coord-polling.ts`)
- **Résidu (2027-01-01, passe finale)** : le runtime courant observé reste Node v26.15.1 (hors contrôle repo) ; le pin `package.json` est en place. Action opérateur : exécuter les daemons sous Node 22 LTS (`nvm use 22` / conteneur `node:22-alpine`).

### 3. RSI loop enhancement (current implementation is minimal)
- **Context**: `scripts/rsi-loop.ts` only checks git status, no deep analysis
- **Impact**: Not detecting recurring patterns, mojibake, lock orphans, metric drift
- **Options**:
  A. Extend rsi-loop.ts with full OBSERVE/ANALYZE/FIX/VERIFY logic
  B. Keep minimal, rely on external automation daemon (MidasERP pattern)
  C. Create separate `rsi-deep.ts` for comprehensive passes
- **Recommendation**: Option A - enhance in-place, reuse MidasERP `scripts/rsi-loop.ts` patterns
- **Decision needed**: **APPROUVÉ OPÉRATEUR 2026-12-31 + APPLIQUÉ** (instruction opérateur : « fais mieux RSI »)
  - `scripts/rsi-loop.ts` entièrement réécrit avec 4 phases complètes
  - **OBSERVE enrichi** : git, tests (inventaire par fichier), typecheck, build, health, bus/locks, fail-open scan (console.warn/error), TODO/FIXME scan, fraîcheur bus (mtime + dernier commit), pin Node (engines vs version locale)
  - **ANALYZE tendanciel** : relecture `docs/rsi-history.md` (JSONL) — récurrence/évolution patterns, confiance calibrée avec preuves fraîches, trend (stable/increasing/decreasing/new)
  - **FIX** : auto-fixes (script/config/regle) + items architecture en attente humaine
  - **VERIFY scoré** : objet `scores` structuré { technique, coordination, livrabilite } 0..100 avec justification courte dans l'entrée JSONL
  - **Flag `--deep`** : mode approfondi (défaut = rapide inchangé) — même contrat CLI `npx.cmd tsx scripts/rsi-loop.ts [coordinateur]`
  - Persistance JSONL dans `docs/rsi-history.md` (UTF-8 explicite) + mise à jour `docs/rsi-pending-approvals.md`

## 2026-12-31 - Create missing coordination bus files (daemon initialization with templates)
- **Category**: architecture
- **Reason**: Requires decision on template content and initialization strategy
- **Status**: **APPROUVÉ OPÉRATEUR 2026-12-31 + APPLIQUÉ** (voir item 1 ci-dessus)

## 2026-12-31 - Node v26.15.1 daemon compatibility investigation
- **Category**: architecture
- **Reason**: Requires human decision on pinning Node 22 LTS vs fixing timer behavior
- **Status**: **APPROUVÉ OPÉRATEUR 2026-12-31 + APPLIQUÉ** (voir item 2 ci-dessus)

## 2026-12-31 - Enhance RSI loop with full OBSERVE/ANALYZE/FIX/VERIFY logic
- **Category**: architecture
- **Reason**: Requires human approval for observability scope and persistence strategy
- **Status**: **APPROUVÉ OPÉRATEUR 2026-12-31 + APPLIQUÉ** (voir item 3 ci-dessus — instruction « fais mieux RSI », flag --deep, analyse tendancielle, scores structurés)

## 2027-01-01 - Passe finale coord-system (R19) — constats
- **Category**: regle/config (appliqué) + architecture (résidu)
- **Appliqué** : correction mojibake docs/templates bootstraps (R23/R24 lisibles), alignement `docs/coord-protocol.md` sur R24 (performatives normalisées, boucle fermée, ACK terminal), ajout recherche R19 `docs/rsi-recherches/passe-finale-coord-system.md`, dédup entrées pending dupliquées.
- **Résidu architecture (inchangé, déjà tracé)** : runtime Node v26.15.1 vs pin 22.x (action opérateur). Aucun autre item architecture nouveau.
- **Status**: [INFO — pas d'approbation requise pour les correctifs docs/config appliqués]

