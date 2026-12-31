// saga-coordinator.ts - Coordinateur Saga (transactions distribuees)

export interface SagaStep {
  name: string;
  execute: () => Promise<void>;
  compensate: () => Promise<void>;
}

export class SagaCoordinator {
  private steps: SagaStep[] = [];
  private executed: SagaStep[] = [];
  private readonly maxSteps: number;

  constructor(maxSteps = 20) {
    this.maxSteps = maxSteps;
  }

  add(step: SagaStep): this {
    if (this.steps.length >= this.maxSteps) {
      throw new Error(`Max etapes saga atteint (${this.maxSteps})`);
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
        console.error("Compensation echouee:", step.name, e);
      }
    }
    this.executed = [];
  }

  getExecutedCount(): number {
    return this.executed.length;
  }
}
