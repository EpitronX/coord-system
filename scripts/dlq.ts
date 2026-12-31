// dlq.ts — Dead Letter Queue
// Projet : 

export interface DeadLetter {
  id: string;
  payload: unknown;
  reason: string;
  timestamp: string;
}

const letters: DeadLetter[] = [];

export function push(id: string, payload: unknown, reason: string): void {
  letters.push({ id, payload, reason, timestamp: new Date().toISOString() });
}

export function list(): DeadLetter[] {
  return [...letters];
}

export function clear(): void {
  letters.length = 0;
}

export function size(): number {
  return letters.length;
}