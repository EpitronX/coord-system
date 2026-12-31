// saga-coordinator.ts — Coordinateur Saga (transactions distribuées)
// Projet : 

export interface SagaStep {
  name: string;
  execute: () => Promise<void>;
  compensate: () => Promise<void>;
}

export class SagaCoordinator {
  private steps: SagaStep[] = [];
  private executed: SagaStep[] = [];

  add(step: SagaStep): this {
    if (this.steps.length >= ) {
      throw new Error("Max étapes saga atteint");
    }
    this.steps.push(step);
    return this;
  }

  async run(): Promise<void> {
    for (const step of this.steps) {
      try {
        await step.execute();
        this.executed.push(step);
      } catch (e) {
        await this.compensate();
        throw e;
      }
    }
  }

  private async compensate(): Promise<void> {
    for (const step of [...this.executed].reverse()) {
      try {
        await step.compensate();
      } catch (e) {
        console.error("Compensation échouée:", step.name, e);
      }
    }
    this.executed = [];
  }
}