import { describe, expect, it, vi } from "vitest";
import { createSharedRestoreCoordinator } from "./sharedRestoreCoordinator";

describe("shared flat restore coordinator", () => {
  it("holds the native restore admission through readiness and the domain commit", async () => {
    const events: string[] = [];
    const target = crypto.randomUUID();
    const admitted = createSharedRestoreCoordinator({ target: () => target,
      admit: async () => { events.push("admitted"); return async () => { events.push("released"); }; },
      ready: async () => { events.push("ready"); return true; },
    });
    await admitted.run([{ id: "local", domain: "app", execute: async () => { events.push("committed"); } }]);
    expect(events).toEqual(["admitted", "ready", "committed", "released"]);
  });
  it.each([null, undefined, 0, ""])("reports a local failed mutation even when the rejection is falsy: %s", async failure => {
    const target = crypto.randomUUID();
    const stable = createSharedRestoreCoordinator({ target: () => target, ready: async () => true });
    await expect(stable.run([{ id: "a", domain: "app", execute: async () => { throw failure; } }])).rejects.toThrow("RESTORE_DOMAIN_FAILED");
    expect(stable.snapshot().units.a).toBe("failed");
  });
  it("does not execute caller mutations to the plan while readiness is pending", async () => {
    let ready!: () => void;
    const wait = new Promise<void>(resolve => { ready = resolve; });
    const calls: string[] = [];
    const coordinator = createSharedRestoreCoordinator({ target: () => "frozen-plan", ready: async () => { await wait; return true; } });
    const units = [{ id: "a", domain: "app" as const, execute: async () => { calls.push("approved"); } }];
    const run = coordinator.run(units);
    units[0].execute = async () => { calls.push("changed"); };
    units.push({ id: "b", domain: "app", execute: async () => { calls.push("injected"); } });
    ready(); await run;
    expect(calls).toEqual(["approved"]);
  });
  it("reconciling a different Manga cannot release another input's ambiguity guard", async () => {
    const a = createSharedRestoreCoordinator({ target: () => "foreign-reconcile", ready: async () => true });
    await expect(a.run([{ id: "unknown-a", domain: "manga", execute: async () => { throw Error("lost"); } }])).rejects.toThrow();
    const b = createSharedRestoreCoordinator({ target: () => "foreign-reconcile", ready: async () => true });
    const send = vi.fn(async () => {});
    await expect(b.run([{ id: "known-b", domain: "manga", execute: send, reconcile: async () => {} }])).rejects.toThrow("RESTORE_EXTERNAL_UNRESOLVED");
    expect(b.snapshot().units["known-b"]).not.toBe("unknown");
    const c = createSharedRestoreCoordinator({ target: () => "foreign-reconcile", ready: async () => true });
    await expect(c.run([{ id: "new-c", domain: "manga", execute: send }])).rejects.toThrow("RESTORE_EXTERNAL_UNRESOLVED");
    expect(send).not.toHaveBeenCalled();
  });
  it("uses observation-only reconciliation for unknown Manga and skips successful local work", async () => {
    const calls: string[] = [];
    const coordinator = createSharedRestoreCoordinator({ target: () => "reconcile-test", ready: async () => true });
    const units = [
      { id: "a", domain: "app" as const, execute: async () => { calls.push("app"); } },
      { id: "b", domain: "manga" as const, execute: async () => { calls.push("send"); throw Error("lost"); }, reconcile: async () => { calls.push("observe"); } },
    ];
    await expect(coordinator.run(units)).rejects.toThrow("lost");
    await coordinator.run(units);
    expect(calls).toEqual(["app", "send", "observe"]);
    expect(coordinator.snapshot().units.b).toBe("succeeded");
  });
  it("skips completed local work on retry and retries an ordinary local failure", async () => {
    const calls: string[] = [];
    let fail = true;
    const coordinator = createSharedRestoreCoordinator({ target: () => "local-test", ready: async () => true });
    const units = ["a", "b"].map(id => ({ id, domain: "novels" as const, execute: async () => { calls.push(id); if (id === "b" && fail) throw Error("disk"); } }));
    await expect(coordinator.run(units)).rejects.toThrow();
    fail = false;
    await coordinator.run(units);
    expect(calls).toEqual(["a", "b", "b"]);
  });
  it("retains uncertain external submission protection across retry and detach", async () => {
    const execute = vi.fn(async () => { throw Error("response lost"); });
    const coordinator = createSharedRestoreCoordinator({ target: () => "external-test", ready: async () => true });
    const units = [{ id: "manga", domain: "manga" as const, execute }];
    await expect(coordinator.run(units)).rejects.toThrow();
    coordinator.detach();
    await expect(coordinator.run(units)).rejects.toThrow("RESTORE_EXTERNAL_UNRESOLVED");
    expect(execute).toHaveBeenCalledOnce();
  });
  it("cancellation cannot relabel an accepted unknown mutation as cancelled", async () => {
    const coordinator = createSharedRestoreCoordinator({ target: () => "cancel-unknown", ready: async () => true });
    const units = [{ id: "m", domain: "manga" as const, execute: async () => { throw Error("lost"); } }];
    await expect(coordinator.run(units)).rejects.toThrow();
    coordinator.cancel();
    await expect(coordinator.run(units)).rejects.toThrow("RESTORE_EXTERNAL_UNRESOLVED");
    expect(coordinator.snapshot().units.m).toBe("unknown");
    coordinator.resumeCancelled();
    await expect(coordinator.run(units)).rejects.toThrow("RESTORE_EXTERNAL_UNRESOLVED");
    expect(coordinator.snapshot().units.m).toBe("unknown");
  });
  it("refuses readiness and target drift before any mutation", async () => {
    let target = "a";
    const execute = vi.fn();
    const coordinator = createSharedRestoreCoordinator({ target: () => target, ready: async () => false });
    await expect(coordinator.run([{ id: "a", domain: "app", execute }])).rejects.toThrow("RESTORE_WAITING_FOR_DEPENDENCIES");
    target = "b";
    await expect(coordinator.run([{ id: "a", domain: "app", execute }])).rejects.toThrow("RESTORE_TARGET_CHANGED");
    expect(execute).not.toHaveBeenCalled();
  });
  it("refuses overlapping target execution and keeps exclusion after detach", async () => {
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const a = createSharedRestoreCoordinator({ target: () => "shared", ready: async () => true });
    const b = createSharedRestoreCoordinator({ target: () => "shared", ready: async () => true });
    const run = a.run([{ id: "a", domain: "books", execute: () => wait }]);
    a.detach();
    await expect(b.run([{ id: "b", domain: "books", execute: async () => {} }])).rejects.toThrow("RESTORE_CONFLICT");
    release(); await run;
  });
  it("cancel stops future domains while preserving completed results", async () => {
    const coordinator = createSharedRestoreCoordinator({ target: () => "cancel", ready: async () => true });
    const second = vi.fn();
    await expect(coordinator.run([{ id: "a", domain: "novels", execute: async () => { coordinator.cancel(); } }, { id: "b", domain: "app", execute: second }])).rejects.toThrow("RESTORE_CANCELLED");
    expect(coordinator.snapshot().units).toEqual({ a: "succeeded", b: "cancelled" });
    expect(second).not.toHaveBeenCalled();
  });
  it.each([false, true])("reports cancellation when pending readiness fails (throws: %s)", async throws => {
    const checked = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const execute = vi.fn();
    const release = vi.fn(async () => {});
    const ready = vi.fn(async () => {
      checked.resolve();
      await finish.promise;
      if (throws) throw Error("inventory unavailable");
      return false;
    });
    const target = crypto.randomUUID();
    const coordinator = createSharedRestoreCoordinator({ target: () => target, ready, admit: async () => release });
    const units = [{ id: "app", domain: "app" as const, execute }];
    const outcome = expect(coordinator.run(units)).rejects.toThrow("RESTORE_CANCELLED");
    await checked.promise;
    coordinator.cancel();
    expect(() => coordinator.resumeCancelled()).toThrow("RESTORE_CONFLICT");
    finish.resolve();
    await outcome;
    expect(coordinator.snapshot()).toMatchObject({ running: false, cancelled: true, units: { app: "cancelled" } });
    expect(execute).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);

    await expect(coordinator.run(units)).rejects.toThrow("RESTORE_CANCELLED");
    expect(ready).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(2);
  });
  it("refuses to resume a cancelled operation on another target", async () => {
    let target = "cancel-original";
    const coordinator = createSharedRestoreCoordinator({ target: () => target, ready: async () => true });
    coordinator.cancel();
    target = "cancel-other";
    expect(() => coordinator.resumeCancelled()).toThrow("RESTORE_TARGET_CHANGED");
    expect(coordinator.snapshot().cancelled).toBe(true);
  });
  it("does not report success when cancellation preserves an earlier failed unit", async () => {
    const coordinator = createSharedRestoreCoordinator({ target: () => "cancel-failed", ready: async () => true });
    const execute = vi.fn(async () => { throw Error("disk"); });
    const units = [{ id: "a", domain: "books" as const, execute }];
    await expect(coordinator.run(units)).rejects.toThrow("disk");
    coordinator.cancel();
    await expect(coordinator.run(units)).rejects.toThrow("RESTORE_CANCELLED");
    expect(coordinator.snapshot().units.a).toBe("failed");
    expect(execute).toHaveBeenCalledOnce();
  });
  it("returns a completed snapshot only after releasing admission", async () => {
    let released = false;
    const coordinator = createSharedRestoreCoordinator({ target: () => "terminal-snapshot", ready: async () => true,
      admit: async () => async () => { released = true; } });
    const result = await coordinator.run([{ id: "a", domain: "app", execute: async () => {} }]);
    expect(released).toBe(true);
    expect(result).toMatchObject({ running: false, units: { a: "succeeded" } });
  });
});
