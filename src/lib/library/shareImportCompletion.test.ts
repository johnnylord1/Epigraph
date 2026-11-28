import { describe, expect, test, vi } from "vitest";
import { createShareImportCompletion } from "./shareImportCompletion";

describe("share import completion", () => {
  test("announces and refreshes the library after works were imported", () => {
    const addToast = vi.fn();
    const clearLibraryCache = vi.fn();
    const announceServerReady = vi.fn();
    const translate = vi.fn((key: string) => key);

    const onCompleted = createShareImportCompletion({
      addToast,
      clearLibraryCache,
      announceServerReady,
      translate,
    });

    onCompleted(3);

    expect(addToast).toHaveBeenCalledWith({
      kind: "success",
      title: "library.import.toastAddedMany",
    });
    expect(translate).toHaveBeenCalledWith("library.import.toastAddedMany", { count: 3 });
    expect(clearLibraryCache).toHaveBeenCalledOnce();
    expect(announceServerReady).toHaveBeenCalledOnce();
  });

  test("does nothing when no works were imported", () => {
    const addToast = vi.fn();
    const clearLibraryCache = vi.fn();
    const announceServerReady = vi.fn();

    const onCompleted = createShareImportCompletion({
      addToast,
      clearLibraryCache,
      announceServerReady,
      translate: (key) => key,
    });

    onCompleted(0);

    expect(addToast).not.toHaveBeenCalled();
    expect(clearLibraryCache).not.toHaveBeenCalled();
    expect(announceServerReady).not.toHaveBeenCalled();
  });
});
