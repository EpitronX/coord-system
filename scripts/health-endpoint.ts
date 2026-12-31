/**
 * health-endpoint.ts - Endpoint de sante coordination (HTTP handler simple)
 */
import { checkHealth } from "./coord-health.js";

export interface HealthEndpointResponse {
  status: "ok" | "error";
  project: string;
  coordinator: string;
  timestamp: string;
  checks: Array<{ name: string; ok: boolean; detail?: string }>;
}

export async function GET(): Promise<Response> {
  const report = checkHealth();
  const body: HealthEndpointResponse = {
    status: report.ok ? "ok" : "error",
    project: "coord-system",
    coordinator: "COORD1",
    timestamp: report.timestamp,
    checks: report.checks,
  };
  return new Response(JSON.stringify(body, null, 2), {
    status: report.ok ? 200 : 503,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
