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
- **Decision needed**: [PENDING]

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
- **Decision needed**: [PENDING]

### 3. RSI loop enhancement (current implementation is minimal)
- **Context**: `scripts/rsi-loop.ts` only checks git status, no deep analysis
- **Impact**: Not detecting recurring patterns, mojibake, lock orphans, metric drift
- **Options**:
  A. Extend rsi-loop.ts with full OBSERVE/ANALYZE/FIX/VERIFY logic
  B. Keep minimal, rely on external automation daemon (MidasERP pattern)
  C. Create separate `rsi-deep.ts` for comprehensive passes
- **Recommendation**: Option A - enhance in-place, reuse MidasERP `scripts/rsi-loop.ts` patterns
- **Decision needed**: [PENDING]