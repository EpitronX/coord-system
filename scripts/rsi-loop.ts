// rsi-loop.ts - Boucle RSI formelle (OBSERVE/ANALYZE/FIX/VERIFY)
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, resolve, dirname, extname, basename } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkHealth } from "./coord-health.js";
import { status as getCoordStatus } from "./coord-status.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, "..");
const HISTORY_PATH = join(ROOT, "docs", "rsi-history.md");
const PENDING_APPROVALS_PATH = join(ROOT, "docs", "rsi-pending-approvals.md");
const RSI_RULES_PATH = join(ROOT, "docs", "rsi-rules.md");
const SCRIPTS_DIR = join(ROOT, "scripts");
const DOCS_DIR = join(ROOT, "docs");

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
  tests_by_file: Record<string, { total: number; pass: number; fail: number }>;
  typecheck_ok: boolean;
  build_ok: boolean;
  health_check_ok: boolean;
  bus_files_present: number;
  bus_files_expected: number;
  bus_files_freshness: Array<{ file: string; mtime: string; lastCommit: string; ageHours: number }>;
  locks_active: number;
  locks_stale: number;
  fail_open_warnings: number;
  fail_open_errors: number;
  todo_fixme_count: number;
  node_version: string;
  node_pinned_version: string;
  node_version_mismatch: boolean;
  quality_score: number;
}

interface AnalyzeData extends BaseObserveData {
  patterns: Array<{
    pattern: string;
    confidence: number;
    occurrences: number;
    trend: "stable" | "increasing" | "decreasing" | "new";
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
  scores: {
    technique: number;
    coordination: number;
    livrabilite: number;
  };
  scores_justification: {
    technique: string;
    coordination: string;
    livrabilite: string;
  };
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

function getLastCommitForFile(file: string): string {
  const relPath = file.replace(ROOT + "/", "");
  const result = runCommand(`git log -1 --format="%H %ci" -- "${relPath}" 2>/dev/null`);
  return result.stdout.trim() || "unknown";
}

function runTests(): { total: number; pass: number; fail: number; byFile: Record<string, { total: number; pass: number; fail: number }> } {
  const result = runCommand("npm.cmd test 2>&1");
  const output = result.stdout + result.stderr;
  
  // Parse overall totals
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

  // Parse per-file results (from vitest output)
  const byFile: Record<string, { total: number; pass: number; fail: number }> = {};
  const fileSection = output.split("ℹ tests")[0]; // Everything before summary
  const fileLines = fileSection.split("\n");
  let currentFile = "";
  for (const line of fileLines) {
    const fileMatch = line.match(/✔\s+(.+?)\s+\(/);
    if (fileMatch) {
      currentFile = fileMatch[1].trim();
      byFile[currentFile] = { total: 0, pass: 0, fail: 0 };
    }
    const testMatch = line.match(/✔\s+.+?\((\d+\.?\d*)ms\)/);
    if (testMatch && currentFile) {
      byFile[currentFile].pass++;
      byFile[currentFile].total++;
    }
    const failTestMatch = line.match(/×\s+.+?\((\d+\.?\d*)ms\)/);
    if (failTestMatch && currentFile) {
      byFile[currentFile].fail++;
      byFile[currentFile].total++;
    }
  }

  return { total: total || pass + fail, pass, fail, byFile };
}

function runTypecheck(): boolean {
  const result = runCommand("npx.cmd tsc --noEmit 2>&1");
  return result.code === 0;
}

function runBuild(): boolean {
  const result = runCommand("npm.cmd run build 2>&1");
  return result.code === 0;
}

function checkBusAndLocks(): { 
  busFilesPresent: number; 
  busFilesExpected: number; 
  busFilesFreshness: Array<{ file: string; mtime: string; lastCommit: string; ageHours: number }>;
  locksActive: number; 
  locksStale: number;
} {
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
  const busFilesFreshness: Array<{ file: string; mtime: string; lastCommit: string; ageHours: number }> = [];
  const now = Date.now();
  
  for (const f of expectedFiles) {
    const filePath = join(DOCS_DIR, f);
    if (existsSync(filePath)) {
      busFilesPresent++;
      const stats = statSync(filePath);
      const mtime = stats.mtime.toISOString();
      const lastCommit = getLastCommitForFile(filePath);
      const ageHours = (now - stats.mtime.getTime()) / (1000 * 60 * 60);
      busFilesFreshness.push({ file: f, mtime, lastCommit, ageHours: Number(ageHours.toFixed(1)) });
    }
  }
  
  let locksActive = 0;
  let locksStale = 0;
  if (existsSync(DOCS_DIR)) {
    const entries = readdirSync(DOCS_DIR);
    for (const entry of entries) {
      if (entry.startsWith("lock-") && entry.endsWith(".md")) {
        locksActive++;
        try {
          const content = readFileSync(join(DOCS_DIR, entry), "utf8");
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
  return { busFilesPresent, busFilesExpected: expectedFiles.length, busFilesFreshness, locksActive, locksStale };
}

function scanFailOpenAndTodos(): { warnings: number; errors: number; todoFixme: number } {
  let warnings = 0;
  let errors = 0;
  let todoFixme = 0;
  
  if (!existsSync(SCRIPTS_DIR)) return { warnings, errors, todoFixme };
  
  const entries = readdirSync(SCRIPTS_DIR);
  for (const entry of entries) {
    if (extname(entry) === ".ts" && !entry.endsWith(".test.ts")) {
      try {
        const content = readFileSync(join(SCRIPTS_DIR, entry), "utf8");
        // Count console.warn / console.error (fail-open patterns)
        const warnMatches = content.match(/console\.warn\(/g);
        const errorMatches = content.match(/console\.error\(/g);
        if (warnMatches) warnings += warnMatches.length;
        if (errorMatches) errors += errorMatches.length;
        // Count TODO/FIXME
        const todoMatches = content.match(/\/\/\s*(TODO|FIXME)/gi);
        if (todoMatches) todoFixme += todoMatches.length;
      } catch {
        // Ignore unreadable files
      }
    }
  }
  return { warnings, errors, todoFixme };
}

function getNodeVersionInfo(): { version: string; pinned: string; mismatch: boolean } {
  const current = process.version;
  let pinned = "22.x";
  try {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    if (pkg.engines?.node) {
      pinned = pkg.engines.node;
    }
  } catch {
    // Ignore
  }
  const mismatch = !current.startsWith("v22.") && pinned.includes("22");
  return { version: current, pinned, mismatch };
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
  if ((data.fail_open_errors ?? 0) > 0) score -= 0.02 * Math.min(data.fail_open_errors ?? 0, 10);
  if ((data.node_version_mismatch ?? false)) score -= 0.1;
  return Math.max(0, Math.min(1, Number(score.toFixed(2))));
}

function loadHistoryPatterns(): Array<{ pattern: string; occurrences: number; lastSeen: string; trendData: number[] }> {
  if (!existsSync(HISTORY_PATH)) return [];
  try {
    const content = readFileSync(HISTORY_PATH, "utf8");
    const lines = content.trim().split("\n").filter(Boolean);
    const patterns = new Map<string, { count: number; lastSeen: string; timestamps: number[] }>();
    for (const line of lines) {
      try {
        const entry = JSON.parse(line);
        if (entry.phase === "ANALYZE" && entry.data.patterns) {
          const ts = Date.parse(entry.timestamp);
          for (const p of entry.data.patterns) {
            const key = p.pattern;
            const existing = patterns.get(key);
            if (!existing || entry.timestamp > existing.lastSeen) {
              patterns.set(key, { 
                count: (existing?.count ?? 0) + 1, 
                lastSeen: entry.timestamp,
                timestamps: [...(existing?.timestamps ?? []), ts]
              });
            }
          }
        }
      } catch {
        // Ignore malformed lines
      }
    }
    return Array.from(patterns.entries()).map(([pattern, v]) => ({ 
      pattern, 
      occurrences: v.count, 
      lastSeen: v.lastSeen,
      trendData: v.timestamps
    }));
  } catch {
    return [];
  }
}

function computeTrend(pattern: string, historyPatterns: Array<{ pattern: string; occurrences: number; lastSeen: string; trendData: number[] }>): "stable" | "increasing" | "decreasing" | "new" {
  const hp = historyPatterns.find(p => p.pattern === pattern);
  if (!hp || hp.trendData.length < 2) return "new";
  
  // Compare first half vs second half frequency
  const mid = Math.floor(hp.trendData.length / 2);
  const firstHalf = hp.trendData.slice(0, mid).length;
  const secondHalf = hp.trendData.slice(mid).length;
  
  if (secondHalf > firstHalf * 1.5) return "increasing";
  if (firstHalf > secondHalf * 1.5) return "decreasing";
  return "stable";
}

export function observe(deep = false): RsiReport {
  const git = getGitInfo();
  const tests = runTests();
  const typecheckOk = runTypecheck();
  const buildOk = runBuild();
  const healthReport = checkHealth();
  const healthOk = healthReport.ok;
  const busLocks = checkBusAndLocks();
  const failOpen = scanFailOpenAndTodos();
  const nodeVersionInfo = getNodeVersionInfo();

  const data: BaseObserveData = {
    git_status_clean: git.statusClean,
    changed_files: git.changedCount,
    head_commit: git.headCommit,
    unpushed_commits: git.unpushed,
    tests_total: tests.total,
    tests_pass: tests.pass,
    tests_fail: tests.fail,
    tests_by_file: tests.byFile,
    typecheck_ok: typecheckOk,
    build_ok: buildOk,
    health_check_ok: healthOk,
    bus_files_present: busLocks.busFilesPresent,
    bus_files_expected: busLocks.busFilesExpected,
    bus_files_freshness: busLocks.busFilesFreshness,
    locks_active: busLocks.locksActive,
    locks_stale: busLocks.locksStale,
    fail_open_warnings: failOpen.warnings,
    fail_open_errors: failOpen.errors,
    todo_fixme_count: failOpen.todoFixme,
    node_version: nodeVersionInfo.version,
    node_pinned_version: nodeVersionInfo.pinned,
    node_version_mismatch: nodeVersionInfo.mismatch,
    quality_score: 0,
  };
  data.quality_score = computeQualityScore(data);

  return {
    phase: "OBSERVE",
    timestamp: new Date().toISOString(),
    data: toRecord(data),
  };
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
      trend: computeTrend("Missing coordination bus files", historyPatterns),
      description: `${data.bus_files_expected - data.bus_files_present} bus files referenced in coordination.yaml but missing from docs/`,
    });
  }

  // Pattern: Node v26 daemon compatibility
  if (data.node_version.startsWith("v26.")) {
    patterns.push({
      pattern: "Node v26 daemon compatibility",
      confidence: 0.85,
      occurrences: historyPatterns.find(p => p.pattern === "Node v26 daemon compatibility")?.occurrences ?? 1,
      trend: computeTrend("Node v26 daemon compatibility", historyPatterns),
      description: `Running on Node ${data.node_version} - may affect heartbeat timing in daemons (setInterval/setTimeout behavior changes)`,
    });
  }

  // Pattern: Node version mismatch
  if (data.node_version_mismatch) {
    patterns.push({
      pattern: "Node version mismatch (pinned vs actual)",
      confidence: 0.8,
      occurrences: historyPatterns.find(p => p.pattern === "Node version mismatch (pinned vs actual)")?.occurrences ?? 1,
      trend: computeTrend("Node version mismatch (pinned vs actual)", historyPatterns),
      description: `Package.json engines specifies ${data.node_pinned_version} but running ${data.node_version}`,
    });
  }

  // (Pattern "RSI loop minimal implementation" retiré — boucle RSI déjà améliorée, item APPLIQUÉ 2026-12-31.
  //  Le score de qualité reste exposé via data.quality_score / scores.livrabilite.)
  // Pattern: stale locks
  if (data.locks_stale > 0) {
    patterns.push({
      pattern: "Stale coordination locks",
      confidence: 0.8,
      occurrences: historyPatterns.find(p => p.pattern === "Stale coordination locks")?.occurrences ?? 1,
      trend: computeTrend("Stale coordination locks", historyPatterns),
      description: `${data.locks_stale} lock files older than 10 minutes detected`,
    });
  }

  // Pattern: test failures
  if (data.tests_fail > 0) {
    patterns.push({
      pattern: "Test failures",
      confidence: 1.0,
      occurrences: historyPatterns.find(p => p.pattern === "Test failures")?.occurrences ?? 1,
      trend: computeTrend("Test failures", historyPatterns),
      description: `${data.tests_fail} test(s) failing out of ${data.tests_total}`,
    });
  }

  // Pattern: typecheck failures
  if (!data.typecheck_ok) {
    patterns.push({
      pattern: "TypeScript type errors",
      confidence: 1.0,
      occurrences: historyPatterns.find(p => p.pattern === "TypeScript type errors")?.occurrences ?? 1,
      trend: computeTrend("TypeScript type errors", historyPatterns),
      description: "TypeScript compilation errors detected",
    });
  }

  // Pattern: build failures
  if (!data.build_ok) {
    patterns.push({
      pattern: "Build failures",
      confidence: 1.0,
      occurrences: historyPatterns.find(p => p.pattern === "Build failures")?.occurrences ?? 1,
      trend: computeTrend("Build failures", historyPatterns),
      description: "Build process failed",
    });
  }

  // Pattern: health check failures
  if (!data.health_check_ok) {
    patterns.push({
      pattern: "Health check failures",
      confidence: 0.9,
      occurrences: historyPatterns.find(p => p.pattern === "Health check failures")?.occurrences ?? 1,
      trend: computeTrend("Health check failures", historyPatterns),
      description: "One or more health checks failed",
    });
  }

  // Pattern: fail-open warnings/errors
  if (data.fail_open_warnings > 0 || data.fail_open_errors > 0) {
    patterns.push({
      pattern: "Fail-open patterns in scripts",
      confidence: 0.6,
      occurrences: historyPatterns.find(p => p.pattern === "Fail-open patterns in scripts")?.occurrences ?? 1,
      trend: computeTrend("Fail-open patterns in scripts", historyPatterns),
      description: `${data.fail_open_warnings} console.warn + ${data.fail_open_errors} console.error in scripts/ (fail-open logging)`,
    });
  }

  // Pattern: TODO/FIXME accumulation
  if (data.todo_fixme_count > 5) {
    patterns.push({
      pattern: "TODO/FIXME accumulation",
      confidence: 0.5,
      occurrences: historyPatterns.find(p => p.pattern === "TODO/FIXME accumulation")?.occurrences ?? 1,
      trend: computeTrend("TODO/FIXME accumulation", historyPatterns),
      description: `${data.todo_fixme_count} TODO/FIXME comments in scripts/`,
    });
  }

  // Recurring patterns from history (≥2 occurrences)
  for (const hp of historyPatterns) {
    if (hp.occurrences >= 2 && !patterns.some(p => p.pattern === hp.pattern)) {
      // Ne pas réinjecter des patterns résolus/obsolètes quand l'état courant est sain.
      if (hp.pattern === "Missing coordination bus files" && data.bus_files_present >= data.bus_files_expected) continue;
      if (hp.pattern === "RSI loop minimal implementation") continue; // obsolète (APPLIQUÉ 2026-12-31)
      patterns.push({
        pattern: hp.pattern,
        confidence: Math.min(0.9, 0.5 + hp.occurrences * 0.1),
        occurrences: hp.occurrences,
        trend: computeTrend(hp.pattern, historyPatterns),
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
  const pendingApprovalsContent = existsSync(PENDING_APPROVALS_PATH)
    ? readFileSync(PENDING_APPROVALS_PATH, "utf8")
    : "";
  const alreadyAppliedOrTracked = (description: string): boolean =>
    pendingApprovalsContent.includes(description) &&
    /APPLIQU[ÉE]|APPLIED|R[ÉE]SOLU|RESOLVED/i.test(
      // Vérifie le statut autour de la description (fenêtre locale)
      (() => {
        const idx = pendingApprovalsContent.indexOf(description);
        if (idx < 0) return "";
        return pendingApprovalsContent.slice(idx, idx + 400);
      })(),
    );

  if (data.bus_files_present < data.bus_files_expected) {
    const desc = "Create missing coordination bus files (daemon initialization with templates)";
    if (!alreadyAppliedOrTracked(desc)) {
      pending.push({
        category: "architecture",
        description: desc,
        reason: "Requires decision on template content and initialization strategy",
      });
    }
  }

  if (data.node_version.startsWith("v26.")) {
    const desc = "Node v26.15.1 daemon compatibility investigation";
    if (!alreadyAppliedOrTracked(desc)) {
      pending.push({
        category: "architecture",
        description: desc,
        reason: "Requires human decision on pinning Node 22 LTS vs fixing timer behavior",
      });
    }
  }

  // "Enhance RSI loop..." déjà APPLIQUÉ (2026-12-31, item 3) — ne pas re-pousser.

  const fixData: FixData = { ...data, applied, pending };
  return {
    phase: "FIX",
    timestamp: new Date().toISOString(),
    data: toRecord(fixData),
  };
}

interface ScoresInput {
  tests_ok: boolean;
  typecheck_ok: boolean;
  build_ok: boolean;
  health_check_ok: boolean;
  quality_score: number;
  git_status_clean: boolean;
  unpushed_commits: number;
  node_version_mismatch: boolean;
  bus_files_present: number;
  bus_files_expected: number;
  locks_stale: number;
  patterns: Array<{ trend: string }>;
}

function computeScores(data: ScoresInput): { scores: { technique: number; coordination: number; livrabilite: number }; justification: { technique: string; coordination: string; livrabilite: string } } {
  // Technique: tests + typecheck + build
  let technique = 100;
  if (!data.tests_ok) technique -= 40;
  if (!data.typecheck_ok) technique -= 30;
  if (!data.build_ok) technique -= 30;
  technique = Math.max(0, technique);

  // Coordination: bus files, locks, health, history patterns
  let coordination = 100;
  if (data.bus_files_present < data.bus_files_expected) coordination -= 20 * (1 - data.bus_files_present / data.bus_files_expected);
  if (data.locks_stale > 0) coordination -= 10 * Math.min(data.locks_stale, 5);
  if (!data.health_check_ok) coordination -= 25;
  if (data.patterns.some(p => p.trend === "increasing")) coordination -= 10;
  coordination = Math.max(0, Math.round(coordination));

  // Livrabilité: quality score, git clean, unpushed, version match
  let livrabilite = 100;
  if (!data.git_status_clean) livrabilite -= 15;
  if (data.unpushed_commits > 0) livrabilite -= 10 * Math.min(data.unpushed_commits, 5);
  if (data.node_version_mismatch) livrabilite -= 15;
  livrabilite = Math.max(0, Math.round(livrabilite * data.quality_score));

  return {
    scores: { technique, coordination, livrabilite },
    justification: {
      technique: `Tests: ${data.tests_ok ? "OK" : "FAIL"} | Typecheck: ${data.typecheck_ok ? "OK" : "FAIL"} | Build: ${data.build_ok ? "OK" : "FAIL"}`,
      coordination: `Bus files: ${data.bus_files_present}/${data.bus_files_expected} | Stale locks: ${data.locks_stale} | Health: ${data.health_check_ok ? "OK" : "FAIL"} | Increasing patterns: ${data.patterns.filter(p => p.trend === "increasing").length}`,
      livrabilite: `Git clean: ${data.git_status_clean ? "yes" : "no"} | Unpushed: ${data.unpushed_commits} | Node match: ${!data.node_version_mismatch ? "yes" : "no"} | Quality: ${(data.quality_score * 100).toFixed(0)}%`,
    },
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

  const scoresData = computeScores({
    ...data,
    tests_ok: tests.fail === 0,
    typecheck_ok: typecheckOk,
    build_ok: buildOk,
    health_check_ok: healthOk,
    quality_score: qualityScore,
  });

  const verifyData: VerifyData = {
    git_status_clean: data.git_status_clean,
    changed_files: data.changed_files,
    head_commit: data.head_commit,
    unpushed_commits: data.unpushed_commits,
    tests_total: tests.total,
    tests_pass: tests.pass,
    tests_fail: tests.fail,
    tests_by_file: data.tests_by_file,
    typecheck_ok: typecheckOk,
    build_ok: buildOk,
    health_check_ok: healthOk,
    bus_files_present: data.bus_files_present,
    bus_files_expected: data.bus_files_expected,
    bus_files_freshness: data.bus_files_freshness,
    locks_active: data.locks_active,
    locks_stale: data.locks_stale,
    fail_open_warnings: data.fail_open_warnings,
    fail_open_errors: data.fail_open_errors,
    todo_fixme_count: data.todo_fixme_count,
    node_version: data.node_version,
    node_pinned_version: data.node_pinned_version,
    node_version_mismatch: data.node_version_mismatch,
    quality_score: qualityScore,
    patterns: data.patterns,
    confidence: data.confidence,
    applied: data.applied,
    pending: data.pending,
    tests_ok: tests.fail === 0,
    scores: scoresData.scores,
    scores_justification: scoresData.justification,
  };
  return {
    phase: "VERIFY",
    timestamp: new Date().toISOString(),
    data: toRecord(verifyData),
  };
}

export function runRsi(deep = false): RsiReport[] {
  const r1 = observe(deep);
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
    // Ne pas dupliquer : même date+description, ou description déjà tracée comme APPLIQUÉE/RÉSOLUE.
    if (content.includes(marker)) continue;
    if (content.includes(item.description) && /APPLIQU[ÉE]|APPLIED|R[ÉE]SOLU|RESOLVED/i.test(content)) {
      // Description déjà présente et marquée comme appliquée/résolue quelque part → skip.
      // (garde-fou léger : évite les doublons inter-dates)
      const idx = content.indexOf(item.description);
      const window = content.slice(idx, idx + 400);
      if (/APPLIQU[ÉE]|APPLIED|R[ÉE]SOLU|RESOLVED/i.test(window)) continue;
    }
    content += `\n${marker}\n- **Category**: ${item.category}\n- **Reason**: ${item.reason}\n- **Status**: [PENDING]\n`;
  }

  writeFileSync(PENDING_APPROVALS_PATH, content, "utf8");
}

const isMain =
  typeof process !== "undefined" &&
  !!process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const args = process.argv.slice(2);
  const deep = args.includes("--deep");
  const startTime = Date.now();
  const results = runRsi(deep);
  const duration = Date.now() - startTime;
  console.log(JSON.stringify(results, null, 2));
  console.error(`[RSI] ${deep ? "DEEP" : "FAST"} pass completed in ${duration}ms`);
  appendToHistory(results);
  updatePendingApprovals(results);
}