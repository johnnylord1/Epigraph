import { describe, expect, it, vi } from "vitest";
import { bindReaderScreenWakeLock } from "./readerScreenWakeLock";

function eventTarget<EventName extends string>() {
  const listeners = new Map<EventName, Set<() => void>>();
  return {
    addEventListener(type: EventName, listener: () => void) {
      const entries = listeners.get(type) ?? new Set();
      entries.add(listener);
      listeners.set(type, entries);
    },
    removeEventListener(type: EventName, listener: () => void) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type: EventName) {
      for (const listener of listeners.get(type) ?? []) listener();
    },
  };
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
}

describe("reader screen wake lock", () => {
  it("holds only while enabled and visible, reacquires after showing, and releases on cleanup", async () => {
    const documentEvents = eventTarget<"visibilitychange">();
    const pageEvents = eventTarget<"pagehide">();
    const documentRef = Object.assign(documentEvents, { visibilityState: "visible" as string });
    const firstSentinel = { release: vi.fn() };
    const secondSentinel = { release: vi.fn() };
    const sentinels = [firstSentinel, secondSentinel];
    const wakeLock = { request: vi.fn(async () => sentinels.shift()!) };

    const cleanup = bindReaderScreenWakeLock(true, {
      document: documentRef,
      pageTarget: pageEvents,
      wakeLock,
    });
    await flushPromises();
    expect(wakeLock.request).toHaveBeenCalledTimes(1);

    documentRef.visibilityState = "hidden";
    documentEvents.dispatch("visibilitychange");
    expect(firstSentinel.release).toHaveBeenCalledOnce();
    expect(wakeLock.request).toHaveBeenCalledTimes(1);

    documentRef.visibilityState = "visible";
    documentEvents.dispatch("visibilitychange");
    await flushPromises();
    expect(wakeLock.request).toHaveBeenCalledTimes(2);

    cleanup();
    expect(secondSentinel.release).toHaveBeenCalledOnce();
  });

  it("does not request a lock when disabled and releases an acquired lock on page hide", async () => {
    const documentEvents = eventTarget<"visibilitychange">();
    const pageEvents = eventTarget<"pagehide">();
    const documentRef = Object.assign(documentEvents, { visibilityState: "visible" as string });
    const sentinel = { release: vi.fn() };
    const wakeLock = { request: vi.fn(async () => sentinel) };

    const disabledCleanup = bindReaderScreenWakeLock(false, {
      document: documentRef,
      pageTarget: pageEvents,
      wakeLock,
    });
    expect(wakeLock.request).not.toHaveBeenCalled();
    disabledCleanup();

    const cleanup = bindReaderScreenWakeLock(true, {
      document: documentRef,
      pageTarget: pageEvents,
      wakeLock,
    });
    await flushPromises();
    pageEvents.dispatch("pagehide");
    expect(sentinel.release).toHaveBeenCalledOnce();
    cleanup();
  });
});
