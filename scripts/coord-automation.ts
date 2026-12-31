// coord-automation.ts — Automatisation daemons coordination
// Projet : 

const daemons = {

};

export function listDaemons() {
  return Object.entries(daemons).map(([name, d]) => ({ name, ...d }));
}

export function isEnabled(name: string): boolean {
  return !!daemons[name as keyof typeof daemons]?.enabled;
}

console.log("Daemons coordination:", listDaemons().map((d) => d.name + (d.enabled ? " (on)" : " (off)")).join(", "));