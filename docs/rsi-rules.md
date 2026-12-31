# RSI Rules - coord-system

Auto-applied rules from RSI passes (categories: `regle` | `script` | `config`).

## Rules Applied (2026-12-31)

### script: Health check config path resolution
- **Trigger**: Health check fails with "project.name manquant" / "coordination.model.name manquant"
- **Fix**: Access nested config keys: `project.project.name`, `coordination.models.coordinator`
- **Rationale**: YAML config files have top-level keys matching filename
- **Files**: `scripts/coord-health.ts`

### script: Test expectations match implementation interfaces
- **Trigger**: Test fails on deepEqual due to extra fields (timestamp)
- **Fix**: Check individual required fields instead of deepEqual on full object
- **Rationale**: Interfaces evolve; tests should validate contract not exact shape
- **Files**: `scripts/smoke.test.ts`

### script: TypeScript promise types match return types
- **Trigger**: Type error "Type 'Promise<PollReport>' is not assignable to type 'Promise<void>'"
- **Fix**: Update variable type annotation to match actual return type
- **Rationale**: Type safety; caught by tsc --noEmit
- **Files**: `scripts/coord-polling.ts`

### regle: Always run full QA (lint → typecheck → test → build) after fixes
- **Trigger**: Any code modification
- **Action**: `npm run typecheck && npm test && npm run build`
- **Rationale**: CI pipeline order; catch regressions early

### regle: RSI history append-only JSONL
- **Trigger**: Each RSI pass completion
- **Action**: Append single-line JSON to `docs/rsi-history.md`
- **Rationale**: Audit trail; trend analysis

### regle: Pending architecture items go to rsi-pending-approvals.md
- **Trigger**: FIX phase identifies `architecture` category items
- **Action**: List in `docs/rsi-pending-approvals.md` with context
- **Rationale**: Human-in-the-loop for architectural decisions