// coord-polling.ts — Polling bus de coordination
// Généré par .coord installer. Projet : 

import { loadConfig } from "/../.coord/core/config-loader";

const config = loadConfig(process.env.NODE_ENV || "development");
const bus = config.coordination.bus;

export interface QueueItem {
  id: string;
  payload: unknown;
  retries: number;
}

const queue: QueueItem[] = [];

export function enqueue(item: QueueItem): void {
  if (queue.length >= bus.max_queue_size) {
    throw new Error("Bus saturé (max " + bus.max_queue_size + ")");
  }
  queue.push(item);
}

export function dequeue(): QueueItem | undefined {
  return queue.shift();
}

export function size(): number {
  return queue.length;
}

export async function poll(intervalMs: number = 1000): Promise<void> {
  while (true) {
    const item = dequeue();
    if (item) {
      try {
        // traitement item
        console.log("Traitement", item.id);
      } catch (e) {
        item.retries += 1;
        if (item.retries < ) {
          enqueue(item);
        } else {
          console.error("DLQ:", item.id, e);
        }
      }
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

if (require.main === module) {
  poll().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}