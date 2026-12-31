// policy-engine.ts — Moteur de politiques coordination
// Projet : 

export interface Policy {
  name: string;
  condition: (ctx: Record<string, unknown>) => boolean;
  action: (ctx: Record<string, unknown>) => void;
}

const policies: Policy[] = [];

export function register(policy: Policy): void {
  policies.push(policy);
}

export function evaluate(ctx: Record<string, unknown>): string[] {
  const triggered: string[] = [];
  for (const p of policies) {
    if (p.condition(ctx)) {
      p.action(ctx);
      triggered.push(p.name);
    }
  }
  return triggered;
}

export function listPolicies(): string[] {
  return policies.map((p) => p.name);
}