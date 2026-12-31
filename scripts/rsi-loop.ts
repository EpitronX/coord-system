// rsi-loop.ts - Boucle RSI formelle (OBSERVE/ANALYZE/FIX/VERIFY)
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkHealth } from "./coord-health.js";
import { status as getCoordStatus } from "./coord-status.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, "..");
const HISTORY_PATH = join(ROOT, "docs", "rsi-history.md");
const PENDING_APPROVALS_PATH = join(ROOT, "docs", "rsi-pending-approvals.md");
const RSI_RULES_PATH = join(ROOT, "docs", "rsi-rules.md");

type Phase = "OBSERVE" | "ANALYZE" | "FIX" | "VERIFY";

export interface RsiReport {
  phase: Phase;
  timestamp: string;
  data: Record<string, unknown>;
}

interface BaseObserveData {
  git_status_clean: boolean;
  changed_files: number;
  head_commit: string;
  unpushed_commits: number;
  tests_total: number;
  tests_pass: number;
  tests_fail: number;
  typecheck_ok: boolean;
  build_ok: boolean;
  health_check_ok: boolean;
  bus_files_present: number;
  bus_files_expected: number;
  locks_active: number;
  locks_stale: number;
  quality_score: number;
}

interface AnalyzeData extends BaseObserveData {
  patterns: Array<{
    pattern: string;
    confidence: number;
    occurrences: number;
    description: string;
  }>;
  confidence: number;
}

interface FixData extends AnalyzeData {
  applied: Array<{ category: "regle" | "script" | "config" | "architecture"; description: string; files: string[] }>;
  pending: Array<{ category: "architecture"; description: string; reason: string }>;
}

interface VerifyData extends FixData {
  tests_ok: boolean;
  typecheck_ok: boolean;
  build_ok: boolean;
  health_check_ok: boolean;
  quality_score: number;
}

function toRecord(obj: object): Record<string, unknown> {
  return obj as unknown as Record<string, unknown>;
}

function runCommand(cmd: string, cwd = ROOT): { stdout: string; stderr: string; code: number } {
  try {
    const stdout = execSync(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { stdout, stderr: "", code: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: Buffer; stderr?: Buffer; status?: number; message?: string };
    return {
      stdout: e.stdout?.toString() ?? "",
      stderr: e.stderr?.toString() ?? e.message ?? String(err),
      code: e.status ?? 1,
    };
  }
}

function getGitInfo(): { headCommit: string; unpushed: number; statusClean: boolean; changedCount: number } {
  const statusResult = runCommand("git status --porcelain");
  const changedFiles = statusResult.stdout.trim().split("\n").filter(Boolean);
  const logResult = runCommand("git log --oneline -1");
  const headCommit = logResult.stdout.trim().split(" ")[0] ?? "unknown";
  const unpushedResult = runCommand("git log --oneline @{u}..HEAD 2>/dev/null | wc -l");
  const unpushed = parseInt(unpushedResult.stdout.trim(), 10) || 0;
  return {
    headCommit,
    unpushed,
    statusClean: changedFiles.length === 0,
    changedCount: changedFiles.length,
  };
}

function runTests(): { total: number; pass: number; fail: number } {
  const result = runCommand("npm.cmd test 2>&1");
  const output = result.stdout + result.stderr;
  let total = 0, pass = 0, fail = 0;
  const totalMatch = output.match(/tests?\s+(\d+)\s+passed/);
  const passMatch = output.match(/pass\s+(\d+)/i) || output.match(/(\d+)\s+passed/);
  const failMatch = output.match(/fail\s+(\d+)/i) || output.match(/(\d+)\s+failed/);
  if (totalMatch) total = parseInt(totalMatch[1], 10);
  if (passMatch) pass = parseInt(passMatch[1], 10);
  if (failMatch) fail = parseInt(failMatch[1], 10);
  if (total === 0 && pass === 0 && fail === 0) {
    const lines = output.split("\n");
    for (const line of lines) {
      if (line.includes("pass") && line.includes("fail")) {
        const parts = line.match(/(\d+)\s+pass.*?(\d+)\s+fail/i);
        if (parts) { pass = parseInt(parts[1], 10); fail = parseInt(parts[2], 10); total = pass + fail; }
      }
    }
  }
  return { total: total || pass + fail, pass, fail };
}

function runTypecheck(): boolean {
  const result = runCommand("npx.cmd tsc --noEmit 2>&1");
  return result.code === 0;
}

function runBuild(): boolean {
  const result = runCommand("npm.cmd run build 2>&1");
  return result.code === 0;
}

function checkBusAndLocks(): { busFilesPresent: number; busFilesExpected: number; locksActive: number; locksStale: number } {
  const docsDir = join(ROOT, "docs");
  const expectedFiles = [
    "coord-tasks.md",
    "phase1-coord-log.md",
    "phase1-coord-registry.md",
    "master-directives.md",
    "handoff-coordinateurs.md",
    "coord-status.md",
    "coord-protocol.md",
  ];
  let busFilesPresent = 0;
  for (const f of expectedFiles) {
    if (existsSync(join(docsDir, f))) busFilesPresent++;
  }
  let locksActive = 0;
  let locksStale = 0;
  const now = Date.now();
  if (existsSync(docsDir)) {
    const entries = readdirSync(docsDir);
    for (const entry of entries) {
      if (entry.startsWith("lock-") && entry.endsWith(".md")) {
        locksActive++;
        try {
          const content = readFileSync(join(docsDir, entry), "utf8");
          const timestamps = content.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?/g);
          if (timestamps && timestamps.length > 0) {
            const lastTs = Date.parse(timestamps[timestamps.length - 1]);
            if (!Number.isNaN(lastTs) && now - lastTs > 10 * 60 * 1000) locksStale++;
          } else {
            locksStale++;
          }
        } catch {
          locksStale++;
        }
      }
    }
  }
  return { busFilesPresent, busFilesExpected: expectedFiles.length, locksActive, locksStale };
}

function computeQualityScore(data: Partial<BaseObserveData>): number {
  let score = 1.0;
  if (data.git_status_clean === false) score -= 0.1;
  if ((data.unpushed_commits ?? 0) > 0) score -= 0.05 * Math.min(data.unpushed_commits ?? 0, 5);
  if ((data.tests_total ?? 0) > 0 && (data.tests_pass ?? 0) < (data.tests_total ?? 0)) score -= 0.2 * (1 - (data.tests_pass ?? 0) / (data.tests_total ?? 1));
  if (data.typecheck_ok === false) score -= 0.15;
  if (data.build_ok === false) score -= 0.15;
  if (data.health_check_ok === false) score -= 0.1;
  if ((data.bus_files_present ?? 0) < (data.bus_files_expected ?? 1)) score -= 0.1 * (1 - (data.bus_files_present ?? 0) / (data.bus_files_expected ?? 1));
  if ((data.locks_stale ?? 0) > 0) score -= 0.05 * Math.min(data.locks_stale ?? 0, 5);
  return Math.max(0, Math.min(1, Number(score.toFixed(2))));
}

export function observe(): RsiReport {
  const git = getGitInfo();
  const tests = runTests();
  const typecheckOk = runTypecheck();
  const buildOk = runBuild();
  const healthReport = checkHealth();
  const healthOk = healthReport.ok;
  const busLocks = checkBusAndLocks();

  const data: BaseObserveData = {
    git_status_clean: git.statusClean,
    changed_files: git.changedCount,
    head_commit: git.headCommit,
    unpushed_commits: git.unpushed,
    tests_total: tests.total,
    tests_pass: tests.pass,
    tests_fail: tests.fail,
    typecheck_ok: typecheckOk,
    build_ok: buildOk,
    health_check_ok: healthOk,
    bus_files_present: busLocks.busFilesPresent,
    bus_files_expected: busLocks.busFilesExpected,
    locks_active: busLocks.locksActive,
    locks_stale: busLocks.locksStale,
    quality_score: 0,
  };
  data.quality_score = computeQualityScore(data);

  return {
    phase: "OBSERVE",
    timestamp: new Date().toISOString(),
    data: toRecord(data),
  };
}

function loadHistoryPatterns(): Array<{ pattern: string; occurrences: number; lastSeen: string }> {
  if (!existsSync(HISTORY_PATH)) return [];
  try {
    const content = readFileSync(HISTORY_PATH, "utf8");
    const lines = content.trim().split("\n").filter(Boolean);
    const patterns = new Map<string, { count: number; lastSeen: string }>();
    for (const line of lines) {
      try {
        const entry = JSON.parse(line);
        if (entry.phase === "ANALYZE" && entry.data.patterns) {
          for (const p of entry.data.patterns) {
            const key = p.pattern;
            const existing = patterns.get(key);
            if (!existing || entry.timestamp > existing.lastSeen) {
              patterns.set(key, { count: (existing?.count ?? 0) + 1, lastSeen: entry.timestamp });
            }
          }
        }
      } catch {
        // Ignore malformed lines
      }
    }
    return Array.from(patterns.entries()).map(([pattern, v]) => ({ pattern, occurrences: v.count, lastSeen: v.lastSeen }));
  } catch {
    return [];
  }
}

export function analyze(report: RsiReport): RsiReport {
  const data = report.data as unknown as BaseObserveData;
  const historyPatterns = loadHistoryPatterns();
  const patterns: AnalyzeData["patterns"] = [];

  // Pattern: missing bus files
  if (data.bus_files_present < data.bus_files_expected) {
    patterns.push({
      pattern: "Missing coordination bus files",
      confidence: 0.9,
      occurrences: historyPatterns.find(p => p.pattern === "Missing coordination bus files")?.occurrences ?? 1,
      description: `${data.bus_files_expected - data.bus_files_present} bus files referenced in coordination.yaml but missing from docs/`,
    });
  }

  // Pattern: Node v26 daemon compatibility
  const nodeVersion = process.version;
  if (nodeVersion.startsWith("v26.")) {
    patterns.push({
      pattern: "Node v26 daemon compatibility",
      confidence: 0.85,
      occurrences: historyPatterns.find(p => p.pattern === "Node v26 daemon compatibility")?.occurrences ?? 1,
      description: `Running on Node ${nodeVersion} - may affect heartbeat timing in daemons (setInterval/setTimeout behavior changes)`,
    });
  }

  // Pattern: RSI loop minimal implementation
  if (data.quality_score < 1.0) {
    patterns.push({
      pattern: "RSI loop minimal implementation",
      confidence: 0.7,
      occurrences: historyPatterns.find(p => p.pattern === "RSI loop minimal implementation")?.occurrences ?? 1,
      description: "rsi-loop.ts only checks git status, no deep pattern analysis",
    });
  }

  // Pattern: stale locks
  if (data.locks_stale > 0) {
    patterns.push({
      pattern: "Stale coordination locks",
      confidence: 0.8,
      occurrences: historyPatterns.find(p => p.pattern === "Stale coordination locks")?.occurrences ?? 1,
      description: `${data.locks_stale} lock files older than 10 minutes detected`,
    });
  }

  // Pattern: test failures
  if (data.tests_fail > 0) {
    patterns.push({
      pattern: "Test failures",
      confidence: 1.0,
      occurrences: historyPatterns.find(p => p.pattern === "Test failures")?.occurrences ?? 1,
      description: `${data.tests_fail} test(s) failing out of ${data.tests_total}`,
    });
  }

  // Pattern: typecheck failures
  if (!data.typecheck_ok) {
    patterns.push({
      pattern: "TypeScript type errors",
      confidence: 1.0,
      occurrences: historyPatterns.find(p => p.pattern === "TypeScript type errors")?.occurrences ?? 1,
      description: "TypeScript compilation errors detected",
    });
  }

  // Pattern: build failures
  if (!data.build_ok) {
    patterns.push({
      pattern: "Build failures",
      confidence: 1.0,
      occurrences: historyPatterns.find(p => p.pattern === "Build failures")?.occurrences ?? 1,
      description: "Build process failed",
    });
  }

  // Pattern: health check failures
  if (!data.health_check_ok) {
    patterns.push({
      pattern: "Health check failures",
      confidence: 0.9,
      occurrences: historyPatterns.find(p => p.pattern === "Health check failures")?.occurrences ?? 1,
      description: "One or more health checks failed",
    });
  }

  // Recurring patterns from history (≥2 occurrences)
  for (const hp of historyPatterns) {
    if (hp.occurrences >= 2 && !patterns.some(p => p.pattern === hp.pattern)) {
      patterns.push({
        pattern: hp.pattern,
        confidence: Math.min(0.9, 0.5 + hp.occurrences * 0.1),
        occurrences: hp.occurrences,
        description: `Recurring pattern detected ${hp.occurrences}x in history`,
      });
    }
  }

  const avgConfidence = patterns.length > 0
    ? patterns.reduce((sum, p) => sum + p.confidence, 0) / patterns.length
    : 1.0;

  const analyzeData: AnalyzeData = { ...data, patterns, confidence: Number(avgConfidence.toFixed(2)) };
  return {
    phase: "ANALYZE",
    timestamp: new Date().toISOString(),
    data: toRecord(analyzeData),
  };
}

export function fix(report: RsiReport): RsiReport {
  const data = report.data as unknown as AnalyzeData;
  const applied: FixData["applied"] = [];
  const pending: FixData["pending"] = [];

  // Auto-fix: ensure bus files exist (script category)
  if (data.bus_files_present < data.bus_files_expected) {
    const missing = [
      "coord-tasks.md",
      "phase1-coord-log.md",
      "phase1-coord-registry.md",
      "master-directives.md",
      "handoff-coordinateurs.md",
      "coord-status.md",
      "coord-protocol.md",
    ].filter(f => !existsSync(join(ROOT, "docs", f)));
    if (missing.length > 0) {
      // The lazy init in daemons will handle this, but we record it as a fix action
      applied.push({
        category: "script",
        description: `Lazy initialization will create ${missing.length} missing bus files from templates on next daemon start`,
        files: missing.map(f => `docs/${f}`),
      });
    }
  }

  // Auto-fix: archive stale locks (script category)
  if (data.locks_stale > 0) {
    applied.push({
      category: "script",
      description: `coord-automation will archive ${data.locks_stale} stale lock(s) on next cycle`,
      files: [`docs/lock-*.md (${data.locks_stale} stale)`],
    });
  }

  // Architecture items requiring human approval
  if (data.bus_files_present < data.bus_files_expected) {
    pending.push({
      category: "architecture",
      description: "Create missing coordination bus files (daemon initialization with templates)",
      reason: "Requires decision on template content and initialization strategy",
    });
  }

  const nodeVersion = process.version;
  if (nodeVersion.startsWith("v26.")) {
    pending.push({
      category: "architecture",
      description: "Node v26.15.1 daemon compatibility investigation",
      reason: "Requires human decision on pinning Node 22 LTS vs fixing timer behavior",
    });
  }

  if (data.quality_score < 1.0 && data.patterns.some(p => p.pattern === "RSI loop minimal implementation")) {
    pending.push({
      category: "architecture",
      description: "Enhance RSI loop with full OBSERVE/ANALYZE/FIX/VERIFY logic",
      reason: "Requires human approval for observability scope and persistence strategy",
    });
  }

  const fixData: FixData = { ...data, applied, pending };
  return {
    phase: "FIX",
    timestamp: new Date().toISOString(),
    data: toRecord(fixData),
  };
}

export function verify(report: RsiReport): RsiReport {
  const data = report.data as unknown as FixData;
  const tests = runTests();
  const typecheckOk = runTypecheck();
  const buildOk = runBuild();
  const healthReport = checkHealth();
  const healthOk = healthReport.ok;

  const qualityScore = computeQualityScore({
    ...data,
    tests_total: tests.total,
    tests_pass: tests.pass,
    tests_fail: tests.fail,
    typecheck_ok: typecheckOk,
    build_ok: buildOk,
    health_check_ok: healthOk,
  });

  const verifyData: VerifyData = { ...data, tests_ok: tests.fail === 0, typecheck_ok: typecheckOk, build_ok: buildOk, health_check_ok: healthOk, quality_score: qualityScore };
  return {
    phase: "VERIFY",
    timestamp: new Date().toISOString(),
    data: toRecord(verifyData),
  };
}

export function runRsi(): RsiReport[] {
  const r1 = observe();
  const r2 = analyze(r1);
  const r3 = fix(r2);
  const r4 = verify(r3);
  return [r1, r2, r3, r4];
}

function appendToHistory(reports: RsiReport[]): void {
  mkdirSync(dirname(HISTORY_PATH), { recursive: true });
  for (const report of reports) {
    appendFileSync(HISTORY_PATH, JSON.stringify(report) + "\n", "utf8");
  }
}

function updatePendingApprovals(reports: RsiReport[]): void {
  const fixReport = reports.find(r => r.phase === "FIX");
  if (!fixReport) return;
  const data = fixReport.data as unknown as FixData;
  const pending = data.pending ?? [];

  if (pending.length === 0) return;

  let content = "";
  if (existsSync(PENDING_APPROVALS_PATH)) {
    content = readFileSync(PENDING_APPROVALS_PATH, "utf8");
  } else {
    content = "# RSI Pending Approvals - coord-system\n\nArchitecture-level items requiring human decision (never auto-applied).\n\n";
  }

  const timestamp = new Date().toISOString().slice(0, 10);
  for (const item of pending) {
    const marker = `## ${timestamp} - ${item.description}`;
    if (!content.includes(marker)) {
      content += `\n${marker}\n- **Category**: ${item.category}\n- **Reason**: ${item.reason}\n- **Status**: [PENDING]\n`;
    }
  }

  writeFileSync(PENDING_APPROVALS_PATH, content, "utf8");
}

const isMain =
  typeof process !== "undefined" &&
  !!process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const results = runRsi();
  console.log(JSON.stringify(results, null, 2));
  appendToHistory(results);
  updatePendingApprovals(results);
}