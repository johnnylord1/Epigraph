import type { NovelRuntimeHostAdapter, NovelRuntimeInvokeAction } from "./contracts";

/** Coordinates consumers of the existing host; it does not create another runtime. */
export class NovelRuntimeSession {
  private readonly owners = new Set<symbol>();
  private readonly requests = new Set<Promise<unknown>>();
  private stopping: Promise<void> | null = null;
  private generation = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly host: Pick<NovelRuntimeHostAdapter, "invoke" | "stop">,
    private readonly options: { idleTimeoutMs?: number } = {},
  ) {}

  private cancelIdleStop() {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private scheduleIdleStop() {
    this.cancelIdleStop();
    const idleTimeoutMs = this.options.idleTimeoutMs ?? 60_000;
    if (idleTimeoutMs <= 0 || this.owners.size > 0 || this.requests.size > 0) return;
    const generation = this.generation;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (generation === this.generation && this.owners.size === 0 && this.requests.size === 0) {
        void this.stop();
      }
    }, idleTimeoutMs);
  }

  acquire(): () => Promise<void> {
    this.cancelIdleStop();
    const owner = Symbol();
    this.owners.add(owner);
    this.generation += 1;
    return async () => {
      if (!this.owners.delete(owner)) return;
      await this.stop();
    };
  }

  invoke<TPayload = unknown, TResult = unknown>(action: NovelRuntimeInvokeAction, payload: TPayload): Promise<TResult> {
    this.cancelIdleStop();
    this.generation += 1;
    const operation = (async () => {
      if (this.stopping) await this.stopping;
      return this.host.invoke<TPayload, TResult>(action, payload);
    })();
    this.requests.add(operation);
    const settle = () => {
      this.requests.delete(operation);
      this.scheduleIdleStop();
    };
    void operation.then(settle, settle);
    return operation;
  }

  async stop(): Promise<void> {
    this.cancelIdleStop();
    if (this.owners.size > 0) return;
    const generation = this.generation;
    if (this.requests.size > 0) await Promise.allSettled([...this.requests]);
    if (this.owners.size > 0 || generation !== this.generation) return;
    if (this.stopping) return this.stopping;
    const stopping = this.host.stop();
    this.stopping = stopping;
    try {
      await stopping;
    } finally {
      if (this.stopping === stopping) this.stopping = null;
    }
  }
}
