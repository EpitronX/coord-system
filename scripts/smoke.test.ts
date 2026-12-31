import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { status } from "./coord-status.js";
import { checkHealth } from "./coord-health.js";
import { respond, isHealthy } from "./coord-responder.js";
import { SagaCoordinator } from "./saga-coordinator.js";
import { CircuitBreaker } from "./circuit-breaker.js";
import { runRsi } from "./rsi-loop.js";
import { loadCoordConfig } from "../core/config-loader.js";
import { listPlugins } from "../core/plugin-manager.js";
import { render } from "../core/template-engine.js";
import { resolve } from "node:path";

const ROOT = resolve(process.cwd());

describe("coord-status", () => {
  it("retourne un statut valide", () => {
    const s = status();
    assert.ok(s.project);
    assert.ok(s.max_parallel_agents > 0);
    assert.equal(typeof s.rsi_enabled, "boolean");
  });
});

describe("coord-health", () => {
  it("retourne un rapport de sante", () => {
    const report = checkHealth();
    assert.equal(report.ok, true);
    assert.ok(report.checks.length > 0);
  });
});

describe("coord-responder", () => {
  it("construit une reponse", () => {
    const r = respond("t1", "ok", "fait");
    assert.equal(r.id, "t1");
    assert.equal(r.status, "ok");
    assert.equal(r.message, "fait");
    assert.ok(r.timestamp);
  });
  it("detecte la sante", () => {
    assert.equal(isHealthy([respond("a", "ok")]), true);
    assert.equal(isHealthy([respond("a", "ko")]), false);
    assert.equal(isHealthy([]), false);
  });
});

describe("saga-coordinator", () => {
  it("execute les etapes dans l'ordre", async () => {
    const saga = new SagaCoordinator(5);
    const seen: string[] = [];
    saga.add({ name: "a", execute: async () => { seen.push("a"); }, compensate: async () => { seen.push("ca"); } });
    saga.add({ name: "b", execute: async () => { seen.push("b"); }, compensate: async () => { seen.push("cb"); } });
    await saga.run();
    assert.deepEqual(seen, ["a", "b"]);
  });
  it("compense en cas d echec", async () => {
    const saga = new SagaCoordinator(5);
    const seen: string[] = [];
    saga.add({ name: "a", execute: async () => { seen.push("a"); }, compensate: async () => { seen.push("ca"); } });
    saga.add({ name: "b", execute: async () => { throw new Error("boom"); }, compensate: async () => { seen.push("cb"); } });
    await assert.rejects(() => saga.run(), /boom/);
    assert.deepEqual(seen, ["a", "ca"]);
  });
});

describe("circuit-breaker", () => {
  it("reste ferme sur succes", async () => {
    const cb = new CircuitBreaker({ threshold: 2, resetMs: 1000, halfOpenMax: 1 });
    const v = await cb.execute(async () => 42);
    assert.equal(v, 42);
    assert.equal(cb.getState(), "closed");
  });
  it("s ouvre apres seuil d echec", async () => {
    const cb = new CircuitBreaker({ threshold: 2, resetMs: 1000, halfOpenMax: 1 });
    await assert.rejects(() => cb.execute(async () => { throw new Error("x"); }), /x/);
    await assert.rejects(() => cb.execute(async () => { throw new Error("x"); }), /x/);
    assert.equal(cb.getState(), "open");
    await assert.rejects(() => cb.execute(async () => 1), /Circuit ouvert/);
  });
});

describe("rsi-loop", () => {
  it("produit les 4 phases", () => {
    const reports = runRsi();
    assert.deepEqual(reports.map((r) => r.phase), ["OBSERVE", "ANALYZE", "FIX", "VERIFY"]);
  });
});

describe("config-loader", () => {
  it("charge la config de dev", () => {
    const cfg = loadCoordConfig(ROOT, "development");
    assert.ok(cfg.project);
    assert.ok(cfg.coordination);
  });
});

describe("plugin-manager", () => {
  it("liste les plugins", () => {
    const plugins = listPlugins(resolve(ROOT, "config/plugins"));
    assert.ok(plugins.length > 0);
  });
});

describe("template-engine", () => {
  it("rend un template simple", () => {
    const out = render("Hello {{name}}", { name: "Coord" });
    assert.equal(out, "Hello Coord");
  });
});
