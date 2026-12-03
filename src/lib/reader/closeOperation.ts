export type ReaderOperationResult<T> =
  | { status: "fulfilled"; value: T }
  | { status: "rejected"; error: unknown }
  | { status: "timeout" };

/** Observes a best-effort reader flush without allowing an unavailable bridge to trap the window. */
export function settleReaderOperation<T>(operation: Promise<T>, timeoutMs: number): Promise<ReaderOperationResult<T>> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ status: "timeout" });
    }, Math.max(0, timeoutMs));
    operation.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ status: "fulfilled", value });
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ status: "rejected", error });
      },
    );
  });
}
