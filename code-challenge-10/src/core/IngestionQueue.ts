import { EventEmitter } from "node:events";

import type { MessageConsumer } from "../types/queue.ts";

export class IngestionQueue<T> extends EventEmitter {
  private queue: T[] = [];
  private consumer: MessageConsumer<T> | null = null;
  private isDraining = false;
  private activeProducers = 0;
  private readonly drainDelayMs: number;
  private idleResolvers: Array<() => void> = [];

  constructor({ drainDelayMs = 0 }: { drainDelayMs?: number } = {}) {
    super();
    this.drainDelayMs = drainDelayMs;
  }

  registerProducer(): void {
    this.activeProducers += 1;
  }

  markProducerComplete(): void {
    this.activeProducers = Math.max(0, this.activeProducers - 1);
    this.resolveIfIdle();
  }

  subscribe(consumer: MessageConsumer<T>): void {
    this.consumer = consumer;
    void this.drain();
  }

  enqueue(message: T & { claim_id?: string }): void {
    this.queue.push(message);
    this.emit("queued", { depth: this.queue.length, claim_id: message.claim_id });
    void this.drain();
  }

  waitForIdle(): Promise<void> {
    if (this.isIdle()) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.idleResolvers.push(resolve);
    });
  }

  private async drain(): Promise<void> {
    if (this.isDraining || !this.consumer) {
      return;
    }

    this.isDraining = true;

    while (this.queue.length > 0) {
      const message = this.queue.shift();
      if (message === undefined) {
        continue;
      }

      const claimAwareMessage = message as T & { claim_id?: string };
      this.emit("dequeued", { depth: this.queue.length, claim_id: claimAwareMessage.claim_id });
      await this.consumer(message);

      if (this.drainDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.drainDelayMs));
      }
    }

    this.isDraining = false;
    this.resolveIfIdle();
  }

  private isIdle(): boolean {
    return this.queue.length === 0 && !this.isDraining && this.activeProducers === 0;
  }

  private resolveIfIdle(): void {
    if (!this.isIdle()) {
      return;
    }

    while (this.idleResolvers.length > 0) {
      const resolve = this.idleResolvers.shift();
      if (resolve) {
        resolve();
      }
    }
  }
}
