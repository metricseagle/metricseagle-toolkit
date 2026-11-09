/** FIFO queue with a fixed number of tasks in flight (FR-009: at most 4 requests at a time). */
export class Queue {
  private active = 0;
  /** Each waiter is resolved with `true` when it is handed a slot, `false` on abort. */
  private readonly waiting: Array<(gotSlot: boolean) => void> = [];

  constructor(
    private readonly limit: number,
    private readonly signal?: AbortSignal,
  ) {
    signal?.addEventListener("abort", () => {
      for (const wake of this.waiting.splice(0)) wake(false);
    });
  }

  private abortError(): Error {
    const reason: unknown = this.signal?.reason;
    return reason instanceof Error ? reason : new Error("aborted");
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.signal?.aborted) throw this.abortError();
    if (this.active < this.limit) {
      this.active++;
    } else {
      const gotSlot = await new Promise<boolean>((resolve) => this.waiting.push(resolve));
      if (!gotSlot) throw this.abortError();
    }
    try {
      if (this.signal?.aborted) throw this.abortError();
      return await task();
    } finally {
      // Hand the slot straight to the next waiter so no new caller can overtake it.
      const next = this.waiting.shift();
      if (next) next(true);
      else this.active--;
    }
  }
}
