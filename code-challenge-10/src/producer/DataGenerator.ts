import type { PlannedClaim } from "../types/planning.ts";
import { IngestionQueue } from "../core/IngestionQueue.ts";
import { ClaimFactory } from "./claimFactory.ts";

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

interface DataGeneratorOptions {
  queue: IngestionQueue<PlannedClaim>;
  claimFactory: ClaimFactory;
  intervalMs: number;
}

export class DataGenerator {
  private readonly queue: IngestionQueue<PlannedClaim>;
  private readonly claimFactory: ClaimFactory;
  private readonly intervalMs: number;

  constructor({ queue, claimFactory, intervalMs }: DataGeneratorOptions) {
    this.queue = queue;
    this.claimFactory = claimFactory;
    this.intervalMs = intervalMs;
  }

  async *streamClaims(): AsyncGenerator<PlannedClaim, void, void> {
    const plan = this.claimFactory.getPlan();

    for (let index = 0; index < plan.length; index += 1) {
      yield this.claimFactory.nextClaim();

      if (this.intervalMs > 0) {
        await sleep(this.intervalMs);
      }
    }
  }

  async start(): Promise<void> {
    this.queue.registerProducer();

    try {
      for await (const claim of this.streamClaims()) {
        this.queue.enqueue(claim);
      }
    } finally {
      this.queue.markProducerComplete();
    }
  }
}
