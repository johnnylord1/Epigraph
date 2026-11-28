type Translate = typeof import("../i18n/runtime").translate;

export interface ShareImportCompletionPorts {
  addToast: (toast: { kind: "success"; title: string }) => unknown;
  clearLibraryCache: () => void;
  announceServerReady: () => void;
  translate: Translate;
}

export function createShareImportCompletion(ports: ShareImportCompletionPorts) {
  return (added: number) => {
    if (added <= 0) return;

    ports.addToast({
      kind: "success",
      title: added === 1
        ? ports.translate("library.import.toastAddedOne")
        : ports.translate("library.import.toastAddedMany", { count: added }),
    });
    ports.clearLibraryCache();
    ports.announceServerReady();
  };
}
