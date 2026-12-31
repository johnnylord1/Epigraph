import { afterEach, describe, expect, it } from "vitest";
import { applyAppLanguage, messagesReady } from "./runtime";
import { readableErrorText } from "./networkErrorText";
import { addToast, store } from "../../store/state.svelte";

afterEach(() => {
  applyAppLanguage("en");
  store.toasts = [];
});

describe("toasts about a request that never reached its server", () => {
  it("say so in the app language instead of the WebView's English wording", async () => {
    applyAppLanguage("pt-BR");
    await messagesReady();

    addToast({ kind: "error", title: "Não foi possível excluir os downloads", body: "Failed to fetch" });
    addToast({ kind: "error", title: "Falha na sincronização", body: "NetworkError when attempting to fetch resource." });
    addToast({ kind: "error", title: "Falha na busca", body: "TypeError: Failed to fetch" });

    expect(store.toasts.map((toast) => toast.body)).toEqual([
      "Não foi possível acessar o serviço. Verifique sua conexão e tente novamente.",
      "Não foi possível acessar o serviço. Verifique sua conexão e tente novamente.",
      "Não foi possível acessar o serviço. Verifique sua conexão e tente novamente.",
    ]);
  });

  it("keep any other error text as the server wrote it", () => {
    addToast({ kind: "error", title: "Could not delete the downloads", body: "Suwayomi HTTP 500" });
    addToast({ kind: "info", title: "Downloads deleted", body: "Failed to fetch the moon" });

    expect(store.toasts.map((toast) => toast.body)).toEqual(["Suwayomi HTTP 500", "Failed to fetch the moon"]);
  });
});

describe("source errors relayed by the comics server", () => {
  const fetching = "Exception while fetching data (/fetchSourceManga) : ";

  it("keep what the source said and drop the stack", () => {
    expect(readableErrorText(`${fetching}HTTP error 503\n\tat okhttp3.Call.execute(Call.kt:12)`)).toBe("HTTP error 503");
    expect(readableErrorText(`${fetching}加载失败`)).toBe("加载失败");
  });

  it("replace a bare class name, which tells nothing", () => {
    const generic = readableErrorText(fetching);
    expect(generic).toMatch(/\s/);
    expect(readableErrorText(`${fetching}e2`)).toBe(generic);
    expect(readableErrorText(`${fetching}java.lang.Object`)).toBe(generic);
  });
});

describe("Epigraph's own errors", () => {
  afterEach(() => applyAppLanguage("en"));

  it("are shown in the app language", async () => {
    applyAppLanguage("pt-BR");
    await messagesReady();
    expect(readableErrorText("Connect Hardcover in Settings first.")).toBe("Conecte o Hardcover nas Configurações primeiro.");
    expect(readableErrorText("Error: Novel source is not installed, enabled, and trusted."))
      .toBe("Esta fonte de novels não está instalada ou está desligada. Confira em Fontes.");
    expect(readableErrorText("The source and target are linked to different Hardcover editions."))
      .toBe("As duas obras estão vinculadas a livros diferentes no Hardcover. Desvincule uma delas primeiro.");
    expect(readableErrorText("Migration links or folders changed after migration; undo requires manual recovery."))
      .toBe("Sua biblioteca mudou durante a migração, e essas mudanças foram mantidas. Confira a obra e tente de novo.");
  });

  it("keep what the site answered when a novel extension fails", async () => {
    applyAppLanguage("pt-BR");
    await messagesReady();
    expect(readableErrorText('Plugin royalroad searchNovels failed for "mage: reborn" page 1: HTTP 503'))
      .toMatch(/^O Epigraph não conseguiu concluir esta operação da fonte de novels\. .*HTTP 503$/);
    expect(readableErrorText("Plugin royalroad parseChapter failed for /fiction/1: Failed to fetch"))
      .toBe("Não foi possível acessar o serviço. Verifique sua conexão e tente novamente.");
  });

  it("never replace a work whose title looks like one of them", () => {
    for (const title of ["Migration to Another World", "Plugin Boy", "Hardcover", "Target Manga", "Mass Migration"]) {
      expect(readableErrorText(title)).toBe(title);
    }
  });
});
