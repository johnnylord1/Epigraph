<script lang="ts">
  import { onMount } from "svelte";
  import { translate } from "../../lib/i18n/runtime";
  import { _ } from "../../lib/i18n/runtime";
  import { X, FloppyDisk, UploadSimple, DownloadSimple, ArrowLeft, Trash, CaretDown } from "phosphor-svelte";
  import {
    store, saveCustomTheme, deleteCustomTheme,
    type HudThemeTokens,
    type ThemeMotionPreset,
    type ThemeTokens,
    DEFAULT_HUD_THEME_TOKENS,
    NOCTURNE_HUD_THEME_TOKENS,
    NOCTURNE_THEME_TOKENS,
  } from "../../store/state.svelte";
  import {
    createThemeDocumentV5,
    importThemeDocument,
    isValidThemeTokenValue,
    migrateThemeDocument,
    resolveThemeDocument,
    serializeThemeDocument,
  } from "../../lib/theme/document";
  import { applyThemeContract, readBuiltinThemeContract } from "../../lib/theme/provider";
  import { contrastRatio, parseThemeColor } from "../../lib/theme/paletteQuality";
  import { builtinThemeLabel } from "../../lib/theme/themeLabels";
  import Cover from "../ui/Cover.svelte";
  import { setupCovers } from "../firstRun/setupCovers";
  import NocturneState from "../shared/NocturneState.svelte";
  import ThemeDeleteDialog from "./ThemeDeleteDialog.svelte";
  import {
    DEFAULT_BUILTIN_THEME_ID,
    BUILTIN_THEMES,
    THEME_PRIMITIVE_TOKEN_KEYS,
    getBuiltinThemeFallbackContract,
    isBuiltinTheme,
    resolveThemeTokenLayers,
    type BuiltinTheme,
    type ThemePrimitiveTokens,
    type ThemeSemanticTokens,
  } from "../../lib/theme/contract";

  interface Props {
    editingId?: string | null;
    initialImport?: File;
    embedded?: boolean;
    onClose: () => void;
  }

  let { editingId = $bindable(null), initialImport, embedded = false, onClose }: Props = $props();
  let titleElement = $state<HTMLHeadingElement>();
  onMount(() => {
    titleElement?.focus();
    if (initialImport) void importFile(initialImport);
  });
  type EditorTab = "colors" | "hud";

  // ── Token group definitions ───────────────────────────────────────────────

  const TOKEN_GROUPS: { label: string; tokens: (keyof ThemeTokens)[] }[] = $derived.by(() => [
    {
      label: $_("ui_backgrounds"),
      tokens: ["bg-void", "bg-base", "bg-surface", "bg-raised", "bg-overlay", "bg-subtle"],
    },
    {
      label: $_("ui_borders"),
      tokens: ["border-dim", "border-base", "border-strong", "border-focus"],
    },
    {
      label: $_("ui_text"),
      tokens: ["text-primary", "text-secondary", "text-tertiary", "text-muted", "text-faint", "text-disabled", "text-inverse"],
    },
    {
      label: $_("ui_accent"),
      tokens: ["accent", "accent-dim", "accent-muted", "accent-fg", "accent-bright"],
    },
    {
      label: $_("ui_semantic"),
      tokens: [
        "color-background",
        "color-background-void",
        "color-surface",
        "color-surface-secondary",
        "color-elevated",
        "color-card",
        "color-modal",
        "color-popover",
        "color-menu",
        "color-overlay",
        "color-border",
        "color-outline",
        "color-divider",
        "color-accent",
        "color-accent-muted",
        "color-error",
        "color-error-bg",
        "color-danger",
        "color-danger-bg",
        "color-success",
        "color-success-bg",
        "color-warning",
        "color-warning-bg",
        "color-info",
        "color-info-bg",
        "color-shadow-source",
        "color-highlight-source",
      ],
    },
  ]);

  const TOKEN_LABELS: Record<keyof ThemeTokens, string> = {
    "bg-void":    "themeEditor_token_bgVoid",
    "bg-base":    "themeEditor_token_bgBase",
    "bg-surface": "themeEditor_token_bgSurface",
    "bg-raised":  "themeEditor_token_bgRaised",
    "bg-overlay": "themeEditor_token_bgOverlay",
    "bg-subtle":  "themeEditor_token_bgSubtle",
    "border-dim":    "themeEditor_token_borderDim",
    "border-base":   "themeEditor_token_borderBase",
    "border-strong": "themeEditor_token_borderStrong",
    "border-focus":  "themeEditor_token_borderFocus",
    "text-primary":   "themeEditor_token_textPrimary",
    "text-secondary": "themeEditor_token_textSecondary",
    "text-muted":     "themeEditor_token_textMuted",
    "text-faint":     "themeEditor_token_textFaint",
    "text-disabled":  "themeEditor_token_textDisabled",
    "text-tertiary":  "themeEditor_token_textTertiary",
    "text-inverse":   "themeEditor_token_textInverse",
    "accent":        "themeEditor_token_accent",
    "accent-dim":    "themeEditor_token_accentDim",
    "accent-muted":  "themeEditor_token_accentMuted",
    "accent-fg":     "themeEditor_token_accentFg",
    "accent-bright": "themeEditor_token_accentBright",
    "color-error":    "themeEditor_token_colorError",
    "color-error-bg": "themeEditor_token_colorErrorBg",
    "color-danger":   "themeEditor_token_colorDanger",
    "color-danger-bg": "themeEditor_token_colorDangerBg",
    "color-success":  "themeEditor_token_colorSuccess",
    "color-success-bg": "themeEditor_token_colorSuccessBg",
    "color-warning": "themeEditor_token_colorWarning",
    "color-warning-bg": "themeEditor_token_colorWarningBg",
    "color-info":     "themeEditor_token_colorInfo",
    "color-info-bg":  "themeEditor_token_colorInfoBg",
    "color-background": "themeEditor_token_colorBackground",
    "color-background-void": "themeEditor_token_colorBackgroundVoid",
    "color-surface": "themeEditor_token_colorSurface",
    "color-surface-secondary": "themeEditor_token_colorSurfaceSecondary",
    "color-elevated": "themeEditor_token_colorElevated",
    "color-card": "themeEditor_token_colorCard",
    "color-modal": "themeEditor_token_colorModal",
    "color-popover": "themeEditor_token_colorPopover",
    "color-menu": "themeEditor_token_colorMenu",
    "color-overlay": "themeEditor_token_colorOverlay",
    "color-border": "themeEditor_token_colorBorder",
    "color-outline": "themeEditor_token_colorOutline",
    "color-divider": "themeEditor_token_colorDivider",
    "color-accent": "themeEditor_token_colorAccent",
    "color-accent-muted": "themeEditor_token_colorAccentMuted",
    "color-shadow-source": "themeEditor_token_colorShadowSource",
    "color-highlight-source": "themeEditor_token_colorHighlightSource",
  };

  const HUD_TOKEN_LABELS: Record<keyof HudThemeTokens, string> = {
    "hud-control-height":        "themeEditor_hud_controlHeight",
    "hud-icon-button-size":      "themeEditor_hud_iconButtonSize",
    "hud-control-radius":        "themeEditor_hud_controlRadius",
    "hud-chip-radius":           "themeEditor_hud_chipRadius",
    "hud-popover-radius":        "themeEditor_hud_popoverRadius",
    "hud-status-radius":         "themeEditor_hud_statusRadius",
    "hud-toast-radius":          "themeEditor_hud_toastRadius",
    "hud-chapter-row-radius":    "themeEditor_hud_chapterRowRadius",
    "hud-surface-opacity":       "themeEditor_hud_surfaceOpacity",
    "hud-sidebar-width":         "themeEditor_hud_sidebarWidth",
    "hud-toolbar-gap":           "themeEditor_hud_toolbarGap",
    "hud-reader-chrome-opacity": "themeEditor_hud_readerChromeOpacity",
    "hud-selection-bg":          "themeEditor_hud_selectionBg",
    "hud-selection-border":      "themeEditor_hud_selectionBorder",
    "hud-progress-height":       "themeEditor_hud_progressHeight",
  };

  const HUD_PRESETS: {
    id: "default" | "nocturne";
    label: string;
    description: string;
    hud: HudThemeTokens;
    tokens?: ThemeTokens;
    motion: ThemeMotionPreset;
  }[] = $derived.by(() => [
    {
      id: "default",
      label: $_("ui_defaultHud"),
      description: $_("ui_matchesTheCurrentCompactEpigraphShell"),
      hud: DEFAULT_HUD_THEME_TOKENS,
      motion: "soft",
    },
    {
      id: "nocturne",
      label: $_("ui_nocturneHud"),
      description: $_("ui_compactLunarControlsForTheNewIdentity"),
      hud: NOCTURNE_HUD_THEME_TOKENS,
      tokens: NOCTURNE_THEME_TOKENS,
      motion: "soft",
    },
  ]);

  const cornerRadius = { token: "hud-control-radius", min: 2, max: 16, step: 1, unit: "px" } as const;
  const HUD_SLIDER_TOKENS: {
    token: keyof HudThemeTokens;
    min: number;
    max: number;
    step: number;
    unit: "px" | "";
  }[] = [
    { token: "hud-control-height", min: 24, max: 38, step: 1, unit: "px" },
    { token: "hud-icon-button-size", min: 24, max: 38, step: 1, unit: "px" },
    cornerRadius,
    { token: "hud-popover-radius", min: 4, max: 20, step: 1, unit: "px" },
    { token: "hud-sidebar-width", min: 48, max: 72, step: 1, unit: "px" },
    { token: "hud-toolbar-gap", min: 4, max: 16, step: 1, unit: "px" },
    { token: "hud-reader-chrome-opacity", min: 0.72, max: 1, step: 0.01, unit: "" },
    { token: "hud-progress-height", min: 2, max: 8, step: 1, unit: "px" },
  ];

  // ── State ─────────────────────────────────────────────────────────────────

  type InitialThemeState = {
    name: string;
    base: BuiltinTheme;
    primitives: ThemePrimitiveTokens;
    semanticOverrides: Partial<ThemeSemanticTokens>;
    tokens: ThemeTokens;
    hud: HudThemeTokens;
    motion: ThemeMotionPreset;
  };

  const PRIMITIVE_TOKEN_SET = new Set<keyof ThemeTokens>(THEME_PRIMITIVE_TOKEN_KEYS);

  function loadInitial(): InitialThemeState {
    const sourceId = editingId ?? store.settings.theme;
    if (sourceId.startsWith("custom:")) {
      const existing = store.settings.customThemes.find((theme) => theme.id === sourceId);
      if (existing) {
        const migrated = migrateThemeDocument(existing);
        if (migrated.ok) {
          const baseContract = readBuiltinThemeContract(migrated.document.base);
          const resolved = resolveThemeDocument(migrated.document, baseContract.tokens, baseContract.hud);
          return {
            name: editingId ? migrated.document.name : translate("themeEditor_defaultName"),
            base: migrated.document.base,
            primitives: { ...migrated.document.primitives },
            semanticOverrides: { ...(migrated.document.semanticOverrides ?? {}) },
            tokens: resolved.tokens,
            hud: resolved.hud,
            motion: migrated.document.motion,
          };
        }
      }
    }
    const selectedBase = isBuiltinTheme(store.settings.theme)
      ? store.settings.theme
      : DEFAULT_BUILTIN_THEME_ID;
    const baseContract = readBuiltinThemeContract(selectedBase);
    return {
      name: translate("themeEditor_defaultName"),
      base: selectedBase,
      primitives: {},
      semanticOverrides: {},
      tokens: { ...baseContract.tokens },
      hud: { ...baseContract.hud },
      motion: getBuiltinThemeFallbackContract(selectedBase).motion,
    };
  }

  const initial = loadInitial();
  let themeName: string   = $state(initial.name);
  let base: BuiltinTheme  = $state(initial.base);
  let primitiveOverrides: ThemePrimitiveTokens = $state(initial.primitives);
  let semanticOverrides: Partial<ThemeSemanticTokens> = $state(initial.semanticOverrides);
  let tokens: ThemeTokens = $state(initial.tokens);
  let hud: HudThemeTokens = $state(initial.hud);
  let motion: ThemeMotionPreset = $state(initial.motion);
  let editorTab: EditorTab = $state("colors");
  let saveStatus: "idle" | "saved" = $state("idle");
  let importError: string | null   = $state(null);
  const baseColors = [
    ["bg-base", "reader_panel_background", "themeEditor_baseWindowPages"],
    ["bg-surface", "themeEditor_token_bgSurface", "themeEditor_baseSurfaceHint"],
    ["text-primary", "ui_text", ""],
    ["text-tertiary", "themeEditor_token_textMuted", "themeEditor_baseTextHint"],
    ["accent", "ui_accent", "themeEditor_baseAccentHint"],
  ] as const;
  const statusColors = [
    ["color-success", "themeEditor_token_colorSuccess", "suwayomi_update_state_upToDate"],
    ["color-warning", "themeEditor_token_colorWarning", "themeEditor_statusWarningSample"],
    ["color-danger", "themeEditor_token_colorDanger", "downloads_status_failed"],
    ["color-info", "themeEditor_token_colorInfo", "activity_newCount"],
  ] as const;
  const baseLabel = $derived.by(() => {
    const theme = BUILTIN_THEMES.find((entry) => entry.id === base);
    return theme ? builtinThemeLabel(theme, $_) : base;
  });
  const contrastChecks = [
    ["themeEditor_contrastTextOnBackground", "text-primary", "bg-base"],
    ["themeEditor_contrastMutedOnBackground", "text-tertiary", "bg-base"],
    ["themeEditor_contrastLinksOnBackground", "accent", "bg-base"],
    ["themeEditor_contrastTextOnSurface", "text-primary", "bg-surface"],
  ] as const;
  const sampleBooks = [
    [setupCovers.frieren, "46%"],
    [setupCovers.onepiece, "100%"],
    [setupCovers.chainsaw, "12%"],
    [setupCovers.spyfamily, "70%"],
  ] as const;

  const TOKEN_COUNT = $derived(TOKEN_GROUPS.reduce((count, group) => count + group.tokens.length, 0));
  const cornerStops = Array.from({ length: (cornerRadius.max - cornerRadius.min) / 2 + 1 }, (_, i) => cornerRadius.min + i * 2);
  const cornerPercent = (value: number) => ((value - cornerRadius.min) / (cornerRadius.max - cornerRadius.min)) * 100;
  let everyColorOpen = $state(false);

  // The nine colors with their own row above are picked there; any other override was set by hand.
  const pickedTokens = new Set<keyof ThemeTokens>([...baseColors, ...statusColors].map(([token]) => token));
  function setByHand(token: keyof ThemeTokens): boolean {
    return !pickedTokens.has(token) && (token in primitiveOverrides || token in semanticOverrides);
  }

  function measureContrast(foreground: string, background: string): number | null {
    try { return contrastRatio(foreground, background); }
    catch { return null; }
  }

  function statusSample(token: keyof ThemeTokens, key: string): string {
    return token === "color-info" ? $_(key, { count: 3 }) : $_(key);
  }

  function motionLabel(option: ThemeMotionPreset): string {
    return $_(option === "minimal" ? "themeEditor_motionMinimal" : option === "soft" ? "themeEditor_motionSoft" : "themeEditor_motionExpressive");
  }

  function changeBase(next: BuiltinTheme) {
    const currentBase = readBuiltinThemeContract(base);
    const hudOverrides = Object.fromEntries(Object.entries(hud).filter(([key, value]) => currentBase.hud[key as keyof HudThemeTokens] !== value));
    const nextBase = readBuiltinThemeContract(next);
    if (motion === getBuiltinThemeFallbackContract(base).motion) motion = getBuiltinThemeFallbackContract(next).motion;
    hud = { ...nextBase.hud, ...hudOverrides };
    base = next;
    refreshResolvedTokens();
  }

  const DEFAULT_PICKER_COLOR = "#000000";

  function toValidColorPickerValue(value: string): string {
    if (!value) return DEFAULT_PICKER_COLOR;
    const clean = value.trim();
    if (/^#[0-9a-f]{8}$/i.test(clean)) return clean.slice(0, 7).toLowerCase();
    try {
      return `#${parseThemeColor(clean).slice(0, 3).map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
    } catch {
      return DEFAULT_PICKER_COLOR;
    }
  }

  // ── CSS vars helper ───────────────────────────────────────────────────────
  function themePreview(
    node: HTMLElement,
    draft: { tokens: ThemeTokens; hud: HudThemeTokens; motion: ThemeMotionPreset },
  ) {
    applyThemeContract(node, draft.tokens, draft.hud, draft.motion);
    return {
      update(next: { tokens: ThemeTokens; hud: HudThemeTokens; motion: ThemeMotionPreset }) {
        applyThemeContract(node, next.tokens, next.hud, next.motion);
      },
    };
  }

  function parseHudNumber(token: keyof HudThemeTokens): number {
    const baseHudValue = getBuiltinThemeFallbackContract(base).hud[token];
    return Number.parseFloat(String(hud[token]).replace("px", "")) || Number.parseFloat(baseHudValue) || 0;
  }

  function setHudNumeric(token: keyof HudThemeTokens, value: number, unit: "px" | "") {
    hud = { ...hud, [token]: unit ? `${value}${unit}` : String(value) };
  }

  function refreshResolvedTokens() {
    const baseContract = readBuiltinThemeContract(base);
    tokens = resolveThemeTokenLayers(baseContract.tokens, primitiveOverrides, semanticOverrides);
  }

  function setThemeToken(token: keyof ThemeTokens, value: string) {
    const baseContract = readBuiltinThemeContract(base);
    if (PRIMITIVE_TOKEN_SET.has(token)) {
      const next = { ...primitiveOverrides } as Partial<Record<keyof ThemeTokens, string>>;
      delete next[token];
      const natural = resolveThemeTokenLayers(
        baseContract.tokens,
        next as ThemePrimitiveTokens,
        semanticOverrides,
      );
      if (value !== natural[token]) next[token] = value;
      primitiveOverrides = next as ThemePrimitiveTokens;
    } else {
      const next = { ...semanticOverrides } as Partial<Record<keyof ThemeTokens, string>>;
      delete next[token];
      const natural = resolveThemeTokenLayers(
        baseContract.tokens,
        primitiveOverrides,
        next as Partial<ThemeSemanticTokens>,
      );
      if (value !== natural[token]) next[token] = value;
      semanticOverrides = next as Partial<ThemeSemanticTokens>;
    }
    refreshResolvedTokens();
  }

  function applyHudPreset(id: "default" | "nocturne") {
    const preset = HUD_PRESETS.find((entry) => entry.id === id);
    if (!preset) return;
    hud = { ...preset.hud };
    motion = preset.motion;
    if (preset.tokens) {
      const baseContract = readBuiltinThemeContract(base);
      const draft = createThemeDocumentV5(
        {
          id: "custom:hud-preset",
          name: "HUD preset",
          base,
          tokens: preset.tokens,
          hud: preset.hud,
          motion: preset.motion,
        },
        baseContract.tokens,
        baseContract.hud,
      );
      primitiveOverrides = { ...draft.primitives };
      semanticOverrides = { ...(draft.semanticOverrides ?? {}) };
      refreshResolvedTokens();
    }
  }

  // ── Actions ───────────────────────────────────────────────────────────────

  function handleSave() {
    const name = themeName.trim() || translate("themeEditor_untitled");
    const id   = editingId ?? `custom:${Math.random().toString(36).slice(2, 10)}`;
    try {
      const baseContract = readBuiltinThemeContract(base);
      const theme = createThemeDocumentV5(
        { id, name, base, tokens: { ...tokens }, hud: { ...hud }, motion },
        baseContract.tokens,
        baseContract.hud,
      );
      if (!saveCustomTheme(theme, true)) throw new Error(translate("themeEditor_saveFailed"));
      editingId = id;
      importError = null;
      saveStatus = "saved";
      setTimeout(() => (saveStatus = "idle"), 1800);
    } catch (error) {
      importError = error instanceof Error ? error.message : translate("themeEditor_saveFailed");
      setTimeout(() => (importError = null), 4000);
    }
  }

  let deleteAsked = $state(false);

  function handleDelete() {
    if (!editingId) { onClose(); return; }
    deleteAsked = true;
  }

  function confirmDelete() {
    deleteAsked = false;
    if (editingId) deleteCustomTheme(editingId);
    onClose();
  }

  function handleExport() {
    try {
      const baseContract = readBuiltinThemeContract(base);
      const data = createThemeDocumentV5(
        {
          id: editingId ?? "custom:export",
          name: themeName.trim() || translate("themeEditor_untitled"),
          base,
          tokens: { ...tokens },
          hud: { ...hud },
          motion,
        },
        baseContract.tokens,
        baseContract.hud,
      );
      const blob = new Blob([serializeThemeDocument(data)], { type: "application/json" });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href     = url;
      a.download = `${data.name.replace(/[^a-z0-9]/gi, "-").toLowerCase()}-theme.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      importError = error instanceof Error ? error.message : translate("themeEditor_exportFailed");
      setTimeout(() => (importError = null), 4000);
    }
  }

  function handleImport() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void importFile(file);
    };
    input.click();
  }

  async function importFile(file: File) {
    try {
      const text = await file.text();
      const imported = importThemeDocument(text);
      if (!imported.ok) throw new Error(imported.error);
      const baseContract = readBuiltinThemeContract(imported.document.base);
      const resolved = resolveThemeDocument(imported.document, baseContract.tokens, baseContract.hud);
      themeName = imported.document.name;
      base = imported.document.base;
      primitiveOverrides = { ...imported.document.primitives };
      semanticOverrides = { ...(imported.document.semanticOverrides ?? {}) };
      tokens = resolved.tokens;
      hud = resolved.hud;
      motion = imported.document.motion;
      importError = null;
    } catch (error) {
      importError = error instanceof Error ? error.message : translate("themeEditor_parseFailed");
      setTimeout(() => (importError = null), 3000);
    }
  }

  function resetToDefaults() {
    const baseContract = readBuiltinThemeContract(base);
    primitiveOverrides = {};
    semanticOverrides = {};
    tokens = { ...baseContract.tokens };
    hud = { ...baseContract.hud };
    motion = getBuiltinThemeFallbackContract(base).motion;
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape" && !e.defaultPrevented && !deleteAsked) {
      e.preventDefault();
      onClose();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

{#if deleteAsked}
  <ThemeDeleteDialog name={themeName} onConfirm={confirmDelete} onClose={() => (deleteAsked = false)} />
{/if}

<!-- ── Main editor ────────────────────────────────────────────────────────────── -->
<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
<div class="te-backdrop" class:te-page={embedded} onclick={embedded ? undefined : onClose} role="presentation">
  <div
    class="te-shell"
    role={embedded ? "region" : "dialog"}
    aria-modal={embedded ? undefined : true}
    aria-label={$_("ui_themeEditor")}
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
  >

    <!-- ── Header ──────────────────────────────────────────────────────── -->
    <header class="te-header">
      <div class="te-header-left">
        {#if embedded}
          <div class="te-page-heading">
            <h1 bind:this={titleElement} tabindex="-1">{$_("ui_themeEditor")}</h1>
            <p>{$_("themeEditor_makeThemeDescription")}</p>
          </div>
        {:else}
          <button class="te-icon-btn" onclick={onClose} title={$_("ui_closeEditor")}>
            <ArrowLeft size={14} weight="bold" />
          </button>
          {@render nameInput()}
        {/if}
      </div>

      <div class="te-header-actions">
        <button class="te-action-btn" onclick={handleImport} title={$_("ui_importFromJson")}>
          <UploadSimple size={13} />
          <span>{$_("ui_import")}</span>
        </button>
        <button class="te-action-btn" onclick={handleExport} title={$_("ui_exportAsJson")}>
          <DownloadSimple size={13} />
          <span>{$_("ui_export")}</span>
        </button>
        {#if !embedded}
          <button class="te-action-btn te-ghost" onclick={resetToDefaults} title={$_("ui_reset")}>
            {$_("ui_reset")}
          </button>
          {#if editingId}
            <button class="te-action-btn te-danger" onclick={handleDelete} title={$_("ui_deleteTheme")}>
              <Trash size={13} />
            </button>
          {/if}
        {/if}
        <button class="te-save-btn" class:saved={saveStatus === "saved"} onclick={handleSave}>
          <FloppyDisk size={13} />
          <span>{saveStatus === "saved" ? $_("common_saved") : $_("ui_saveTheme")}</span>
        </button>
        {#if !embedded}
          <button class="te-icon-btn" onclick={onClose} title={$_("ui_close_bbfa773e")}>
            <X size={14} weight="bold" />
          </button>
        {/if}
      </div>
    </header>

    {#if importError}
      <NocturneState layout="compact" tone="danger" icon="warning" eyebrow={$_("ui_themeEditor")} title={$_("ui_import")} body={importError} />
    {/if}

    <!-- ── Body ───────────────────────────────────────────────────────── -->
    <div class="te-body">

      <!-- Left: live preview -->
      {#if embedded}
        <aside class="te-page-preview">
          <section>
            <h2>{$_("bookDetail_preview")}</h2>
            <div class="te-library-preview" use:themePreview={{ tokens, hud, motion }}>
              <div class="te-library-rail" aria-hidden="true">
                <span>{$_("shell_navigation_home")}</span><strong>{$_("shell_navigation_library")}</strong><span>{$_("shell_navigation_browse")}</span><span>{$_("browse_tabs_sources")}</span><span>{$_("shell_navigation_downloads")}</span>
              </div>
              <div class="te-library-body">
                <strong>{$_("shell_navigation_library")}</strong>
                <small>{$_("settings_library_worksCount", { count: 142 })} · {$_("preview_unreadCount", { count: 9 })}</small>
                <div class="te-library-covers">
                  {#each sampleBooks as [book, progress] (book.src)}
                    <div>
                      <Cover src={book.src} size="sm" />
                      <span aria-hidden="true"><i style:width={progress}></i></span>
                      <b title={book.title}>{book.title}</b>
                    </div>
                  {/each}
                </div>
                <div class="te-library-actions">
                  <strong style:color={(measureContrast(tokens["text-inverse"], tokens.accent) ?? 0) >= (measureContrast(tokens["text-primary"], tokens.accent) ?? 0) ? tokens["text-inverse"] : tokens["text-primary"]}>{$_("firstRun_shell_continue")}</strong>
                  <span>{$_("home_seeAll")}</span>
                </div>
              </div>
            </div>
          </section>
          <section>
            <h2>{$_("library_filter_status")}</h2>
            <div class="te-page-status">
              {#each statusColors as [token, , sample]}
                <span><i style:background={tokens[token]}></i>{statusSample(token, sample)}</span>
              {/each}
            </div>
            <h2>{$_("themeEditor_readability")}</h2>
            {#each contrastChecks as [label, foreground, background]}
              {@const contrast = measureContrast(tokens[foreground], tokens[background])}
              <div class="te-page-contrast">
                <span>{$_(label)}</span>
                <span>{contrast === null ? "—" : `${contrast.toFixed(1)} : 1`}</span>
                <strong class:low={contrast !== null && contrast < 4.5}>{contrast === null ? "—" : contrast >= 7 ? "AAA" : contrast >= 4.5 ? "AA" : $_("themeEditor_lowContrast")}</strong>
              </div>
            {/each}
            <h2>{$_("themeEditor_readerControls")}</h2>
            <div class="te-reader-example" use:themePreview={{ tokens, hud, motion }} aria-hidden="true">
              <div class="te-reader-menu"><span>{$_("settings_reader_singlePage")}</span><strong>{$_("settings_reader_longStrip")}</strong><span>{$_("reader_panel_twoPages")}</span></div>
              <div class="te-reader-bar"><span>12</span><i><b></b></i><span>38</span></div>
            </div>
          </section>
        </aside>
      {:else}
      <aside class="te-preview-pane">
        <div class="te-pane-label">{$_("ui_livePreview")}</div>

        <div class="te-preview-ui" use:themePreview={{ tokens, hud, motion }}>
          <!-- Sidebar -->
          <div class="prv-sidebar">
            {#each [true, false, false, false] as active}
              <div class="prv-sb-dot" class:active></div>
            {/each}
          </div>
          <!-- Main -->
          <div class="prv-main">
            <div class="prv-titlebar">
              <div class="prv-win-dots">
                <span></span><span></span><span></span>
              </div>
              <div class="prv-win-title">Epigraph</div>
            </div>
            <div class="prv-content">
              <div class="prv-row">
                <div class="prv-bar prv-bar--primary"></div>
                <div class="prv-bar prv-bar--accent"></div>
              </div>
              <div class="prv-toolbar">
                <span class="prv-control active">{$_("library_sort")}</span>
                <span class="prv-control">{$_("library_filter")}</span>
                <span class="prv-icon-control"></span>
              </div>
              <div class="prv-popover">
                <span class="prv-popover-row active"></span>
                <span class="prv-popover-row"></span>
                <span class="prv-popover-row short"></span>
              </div>
              <div class="prv-grid">
                {#each Array(6) as _, i}
                  <div class="prv-card" class:active-card={i === 0}>
                    <div class="prv-cover"></div>
                    <div class="prv-card-line"></div>
                  </div>
                {/each}
              </div>
              <div class="prv-reader">
                <div class="prv-reader-chrome"></div>
                <div class="prv-page"></div>
                <div class="prv-reader-chrome bottom"></div>
              </div>
              <div class="prv-chapter-row">
                <span class="prv-status-pill">{$_("ui_reading_f09e6eca")}</span>
                <span class="prv-progress-track"><span></span></span>
              </div>
              <div class="prv-toast">
                <div class="prv-toast-dot"></div>
                <div class="prv-toast-lines">
                  <div class="prv-bar prv-bar--toast-primary"></div>
                  <div class="prv-bar prv-bar--toast-secondary"></div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Swatch strip — scoped to draft tokens too -->
        <div class="te-swatches" use:themePreview={{ tokens, hud, motion }}>
          {#each [
            ["bg-base","bg-base"],["bg-surface","bg-surface"],
            ["accent","accent"],["accent-fg","accent-fg"],
            ["text-primary","text-primary"],["text-muted","text-muted"],
            ["color-error","color-error"],
          ] as [varName, label]}
            <div
              class="te-swatch"
              style="background: var(--{varName})"
              title={label}
            ></div>
          {/each}
        </div>
      </aside>
      {/if}

      <!-- Right: token editor -->
      <div class="te-editor-pane">
        {#if embedded}
          <section class="te-page-group">
            <h2>{$_("ui_theme")}</h2>
            <label class="te-page-row"><span>{$_("settings_novelStyle_name")}</span>{@render nameInput()}</label>
            <label class="te-page-row">
              <span>{$_("themeEditor_startFrom")}<small>{$_("themeEditor_startFromHint")}</small></span>
              <span class="te-page-select">
                <select value={base} onchange={(event) => changeBase(event.currentTarget.value as BuiltinTheme)}>
                  {#each BUILTIN_THEMES as theme (theme.id)}
                    <option value={theme.id}>{builtinThemeLabel(theme, $_)}</option>
                  {/each}
                </select>
                <CaretDown size={14} aria-hidden="true" />
              </span>
            </label>
            <div class="te-page-row"><span>{$_("ui_reset")}<small>{$_("settings_inline_backToThemeColors", { theme: baseLabel })}</small></span><button type="button" onclick={resetToDefaults}>{$_("ui_reset")}</button></div>
            {#if editingId}
              <div class="te-page-row">
                <span>{$_("ui_deleteTheme")}{#if store.settings.theme === editingId}<small>{$_("settings_inline_appearanceBackToNocturne")}</small>{/if}</span>
                <button class="te-danger" type="button" onclick={handleDelete}>{$_("common_delete")}</button>
              </div>
            {/if}
          </section>
          <section class="te-page-group">
            <h2>{$_("ui_colors")}</h2>
            <p>{$_("themeEditor_colorsDescription")}</p>
            {#each baseColors as [token, label, hint]}
              {@render colorRow(token, $_(label), hint ? $_(hint) : "")}
            {/each}
          </section>
          <section class="te-page-group">
            <h2>{$_("library_filter_status")}</h2>
            {#each statusColors as [token, label]}
              {@render colorRow(token, $_(label))}
            {/each}
          </section>
          <section class="te-page-group">
            <h2>{$_("themeEditor_readerControls")}</h2>
            <div class="te-page-row">
              <span>{$_("ui_motion")}<small>{$_("themeEditor_motionDescription")}</small></span>
              <div class="te-page-motion" role="group" aria-label={$_("ui_motion")}>
                {#each ["minimal", "soft", "expressive"] as option (option)}
                  <button type="button" aria-pressed={motion === option} onclick={() => (motion = option as ThemeMotionPreset)}>{motionLabel(option as ThemeMotionPreset)}</button>
                {/each}
              </div>
            </div>
            <label class="te-page-row">
              <span>{$_("themeEditor_cornerRoundness")}</span>
              <span class="te-page-range">
                <span class="te-page-rail" style:--te-rail={`${cornerPercent(parseHudNumber(cornerRadius.token))}%`}>
                  <input type="range" min={cornerRadius.min} max={cornerRadius.max} step={cornerRadius.step}
                    aria-label={$_("themeEditor_cornerRoundness")} value={parseHudNumber(cornerRadius.token)}
                    oninput={(e) => setHudNumeric(cornerRadius.token, e.currentTarget.valueAsNumber, cornerRadius.unit)} />
                  {#each cornerStops as stop (stop)}
                    <i class:on={stop <= parseHudNumber(cornerRadius.token)} style:left={`${cornerPercent(stop)}%`} aria-hidden="true"></i>
                  {/each}
                  <b aria-hidden="true"></b>
                </span>
                <span class="te-page-range-value">{parseHudNumber(cornerRadius.token)}</span>
              </span>
            </label>
            {@render colorRow("hud-selection-bg", $_("themeEditor_selection"), $_("themeEditor_selectionDescription"))}
            {@render colorRow("hud-selection-border", $_("themeEditor_selectionEdge"))}
            <details class="te-advanced">
              <summary>{$_("themeEditor_advancedReaderControls")}</summary>
              {@render editorControls("hud")}
            </details>
          </section>
          <section class="te-page-group">
            <h2>
              {$_("themeEditor_everyColor")}
              <button type="button" aria-expanded={everyColorOpen} onclick={() => (everyColorOpen = !everyColorOpen)}>
                {everyColorOpen ? $_("settings_about_hide") : $_("settings_inline_showAllCount", { count: TOKEN_COUNT })}
              </button>
            </h2>
            <p>{$_("settings_inline_everyColorHint")}</p>
            {#if everyColorOpen}
              {#each TOKEN_GROUPS as group (group.label)}
                <h3>{group.label}</h3>
                {#each group.tokens as token (token)}
                  {@render tokenRow(token)}
                {/each}
              {/each}
            {/if}
          </section>
        {:else}
        <div class="te-editor-tabs">
          <button class:active={editorTab === "colors"} onclick={() => (editorTab = "colors")}>{$_("ui_colors")}</button>
          <button class:active={editorTab === "hud"} onclick={() => (editorTab = "hud")}>{$_("ui_hud")}</button>
        </div>

        {@render editorControls()}
        {/if}
      </div>

    </div>
  </div>
</div>

{#snippet editorControls(controls: EditorTab = editorTab)}
        {#if controls === "colors"}
          {#each TOKEN_GROUPS as group}
            <div class="te-group">
              <div class="te-group-label">{group.label}</div>
              <div class="te-token-list">
                {#each group.tokens as token}
                  <div class="te-token-row">
                    <span class="te-color-swatch" style="background: {tokens[token]};">
                      <input
                        type="color"
                        value={toValidColorPickerValue(tokens[token])}
                        oninput={(e) => {
                          const v = (e.target as HTMLInputElement).value;
                          setThemeToken(token, v);
                        }}
                        class="te-color-picker-input"
                        title={$_("ui_chooseColorVisually")}
                      />
                    </span>
                    <span class="te-token-name">{$_(TOKEN_LABELS[token])}</span>
                    <span class="te-token-key">{token}</span>
                    <input
                      type="text"
                      class="te-hex-input"
                      value={tokens[token]}
                      spellcheck={false}
                      oninput={(e) => {
                        const v = (e.target as HTMLInputElement).value.trim();
                        if (isValidThemeTokenValue(v)) setThemeToken(token, v);
                      }}
                      onblur={(e) => {
                        const v = (e.target as HTMLInputElement).value.trim();
                        if (!isValidThemeTokenValue(v)) {
                          (e.target as HTMLInputElement).value = tokens[token];
                        }
                      }}
                    />
                  </div>
                {/each}
              </div>
            </div>
          {/each}
        {:else}
          <div class="te-group">
            <div class="te-group-label">{$_("ui_hudPreset")}</div>
            <div class="te-preset-grid">
              {#each HUD_PRESETS as preset}
                <button class="te-preset-card" onclick={() => applyHudPreset(preset.id)}>
                  <span class="te-preset-title">{preset.label}</span>
                  <span class="te-preset-desc">{preset.description}</span>
                </button>
              {/each}
            </div>
          </div>

          {#if !embedded}
            <div class="te-group">
              <div class="te-group-label">{$_("ui_motion")}</div>
              <div class="te-motion-row">
                {#each ["minimal", "soft", "expressive"] as option}
                  <button
                    class="te-motion-btn"
                    class:active={motion === option}
                    onclick={() => (motion = option as ThemeMotionPreset)}
                  >
                    {motionLabel(option as ThemeMotionPreset)}
                  </button>
                {/each}
              </div>
            </div>
          {/if}
          <div class="te-group">
            <div class="te-group-label">{$_("ui_hudGeometry")}</div>
            <div class="te-token-list">
              {#each HUD_SLIDER_TOKENS.filter(item => !embedded || item !== cornerRadius) as item (item.token)}
                <div class="te-token-row te-slider-row">
                  <span class="te-color-swatch te-shape-swatch" style="border-radius: {hud[item.token]}"></span>
                  <span class="te-token-name">{$_(HUD_TOKEN_LABELS[item.token])}</span>
                  <span class="te-token-key">{item.token}</span>
                  <input
                    type="range"
                    aria-label={$_(HUD_TOKEN_LABELS[item.token])}
                    class="te-range-input"
                    min={item.min}
                    max={item.max}
                    step={item.step}
                    value={parseHudNumber(item.token)}
                    oninput={(e) => setHudNumeric(item.token, Number((e.target as HTMLInputElement).value), item.unit)}
                  />
                  <span class="te-slider-value">{hud[item.token]}</span>
                </div>
              {/each}
            </div>
          </div>

          <div class="te-group">
            <div class="te-group-label">{$_("ui_hudColors")}</div>
            <div class="te-token-list">
              {#each ["hud-selection-bg", "hud-selection-border"] as token}
                <div class="te-token-row">
                  <span class="te-color-swatch" style="background: {hud[token as keyof HudThemeTokens]};">
                    <input
                      type="color"
                      value={toValidColorPickerValue(hud[token as keyof HudThemeTokens])}
                      oninput={(e) => {
                        const v = (e.target as HTMLInputElement).value;
                        hud = { ...hud, [token]: v };
                      }}
                      class="te-color-picker-input"
                      title={$_("ui_chooseColorVisually")}
                    />
                  </span>
                  <span class="te-token-name">{$_(HUD_TOKEN_LABELS[token as keyof HudThemeTokens])}</span>
                  <span class="te-token-key">{token}</span>
                  <input
                    type="text"
                    class="te-hex-input"
                    value={hud[token as keyof HudThemeTokens]}
                    spellcheck={false}
                    oninput={(e) => {
                      const v = (e.target as HTMLInputElement).value.trim();
                      if (/^#[0-9a-fA-F]{3,8}$/.test(v)) hud = { ...hud, [token]: v };
                    }}
                  />
                </div>
              {/each}
            </div>
          </div>
        {/if}
{/snippet}

{#snippet colorRow(token: keyof ThemeTokens | "hud-selection-bg" | "hud-selection-border", label: string, hint = "")}
  {@const value = token === "hud-selection-bg" || token === "hud-selection-border" ? hud[token] : tokens[token]}
  <label class="te-page-row">
    <span>{label}{#if hint}<small>{hint}</small>{/if}</span>
    <span class="te-page-color">
      <span class="te-color-swatch" style:background={value}>
        <input class="te-color-picker-input" type="color" value={toValidColorPickerValue(value)}
          aria-label={label} oninput={(event) => {
            if (token === "hud-selection-bg" || token === "hud-selection-border") hud = { ...hud, [token]: event.currentTarget.value };
            else setThemeToken(token, event.currentTarget.value);
          }} />
      </span>
      <span title={value}>{value.startsWith("#") ? value.toUpperCase() : toValidColorPickerValue(value).toUpperCase()}</span>
    </span>
  </label>
{/snippet}

{#snippet tokenRow(token: keyof ThemeTokens)}
  <div class="te-page-token" class:own={setByHand(token)} title={$_(TOKEN_LABELS[token])}>
    <span class="te-color-swatch" style:background={tokens[token]}>
      <input class="te-color-picker-input" type="color" value={toValidColorPickerValue(tokens[token])}
        aria-label={$_(TOKEN_LABELS[token])} oninput={(event) => setThemeToken(token, event.currentTarget.value)} />
    </span>
    <span>{token}</span>
    <input type="text" class:hex={tokens[token].startsWith("#")} value={tokens[token]} aria-label={token} spellcheck={false}
      oninput={(event) => {
        const value = event.currentTarget.value.trim();
        if (isValidThemeTokenValue(value)) setThemeToken(token, value);
      }}
      onblur={(event) => {
        if (!isValidThemeTokenValue(event.currentTarget.value.trim())) event.currentTarget.value = tokens[token];
      }} />
  </div>
{/snippet}

{#snippet nameInput()}
  <input
    bind:value={themeName}
    class="te-name-input"
    aria-label={$_("ui_themeName")}
    placeholder={$_("ui_themeName")}
    maxlength={40}
    spellcheck={false}
  />
{/snippet}

<style>
  .te-backdrop.te-page {
    position: static;
    height: 100%;
    background: none;
  }
  .te-page .te-shell {
    width: 100%;
    max-width: none;
    height: 100%;
    max-height: none;
    border: 0;
    border-radius: var(--ep-radius-sheet);
    background: none;
    container-type: inline-size;
  }
  .te-page .te-header {
    height: auto;
    padding: 32px clamp(28px, 3.4cqw, 56px) 20px;
    align-items: baseline;
    flex-wrap: wrap;
    border: 0;
    background: none;
  }
  .te-page-heading { display: flex; align-items: baseline; gap: 16px; flex-wrap: wrap; }
  .te-page-heading p { margin: 0; color: var(--ep-ink-2); }
  .te-page-heading h1 {
    margin: 0;
    color: var(--ep-ink-1);
    font: 600 24px/30px var(--ep-font-ui);
    letter-spacing: -0.022em;
  }
  .te-page-heading h1:focus { outline: none; }
  .te-page .te-header-actions { gap: 10px; }
  .te-page .te-header-actions button { height: auto; padding: 0; border: 0; background: none; color: var(--ep-ink-2); font: 500 13px/18px var(--ep-font-ui); letter-spacing: normal; }
  .te-page .te-header-actions button:hover { color: var(--ep-ink-1); }
  .te-page .te-header-actions :global(svg) { display: none; }
  .te-page .te-header-actions .te-save-btn { color: var(--ep-accent); font-weight: 600; }
  .te-page .te-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) clamp(300px, 30cqw, 380px);
    align-content: start;
    gap: 30px clamp(40px, 5cqw, 80px);
    padding: 12px clamp(28px, 3.4cqw, 56px) 32px;
    overflow-y: auto;
    background: none;
  }
  .te-page .te-editor-pane {
    display: grid;
    grid-column: 1;
    grid-row: 1 / span 5;
    grid-template-rows: subgrid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    padding: 0;
    min-width: 0;
    overflow: visible;
    gap: 30px clamp(40px, 4cqw, 72px);
  }
  /* Preview rows follow Colors and Status even when the theme actions change height. */
  .te-page-preview {
    display: grid;
    grid-column: 2;
    grid-row: 2 / span 3;
    grid-template-rows: subgrid;
    align-items: start;
    min-width: 0;
  }
  .te-page-group, .te-page-preview > section { min-width: 0; }
  .te-page-preview > section + section { grid-row: span 2; }
  .te-page-group h2 { display: flex; align-items: baseline; gap: 10px; margin: 0 0 2px; color: var(--ep-ink-1); font: 600 14px/20px var(--ep-font-ui); }
  .te-page-group h2 button { padding: 0; border: 0; background: none; color: var(--ep-ink-2); font: 500 12px/18px var(--ep-font-ui); }
  .te-page-group h2 button:hover { color: var(--ep-ink-1); }
  .te-page-group h3 { margin: 16px 0 4px; color: var(--ep-ink-3); font: 500 12px/18px var(--ep-font-ui); }
  .te-page-preview h2 { margin: 2px 0 12px; color: var(--ep-ink-3); font: 500 12px/16px var(--ep-font-ui); }
  .te-page-preview h2:not(:first-child) { margin-top: 36px; }
  .te-page-group p { max-width: 60ch; margin: 0 0 4px; color: var(--ep-ink-3); font-size: 12px; line-height: 17px; }
  .te-page-row {
    display: flex;
    gap: 24px;
    justify-content: space-between;
    align-items: center;
    min-height: 50px;
    padding: 7px 0;
    color: var(--ep-ink-1);
    font: 500 13px/18px var(--ep-font-ui);
  }
  .te-page-row + .te-page-row { box-shadow: inset 0 1px 0 var(--ep-line); }
  .te-page-row > span:first-child { min-width: 0; }
  .te-page-row > :not(:first-child) { flex-shrink: 0; }
  .te-page-row small { display: block; margin-top: 2px; color: var(--ep-ink-3); font: 400 12px/16px var(--ep-font-ui); }
  .te-page-row .te-name-input { flex: 0 1 166px; height: 30px; padding: 0; font: 500 12px/18px var(--ep-font-ui); color: var(--ep-ink-1); border-bottom-color: var(--ep-line); }
  .te-page-row .te-name-input:focus { border-bottom-color: var(--ep-accent); }
  .te-page-row select, .te-page-row button { padding: 0; background: none; border: 0; color: var(--ep-ink-2); font: 500 13px/18px var(--ep-font-ui); cursor: default; }
  .te-page-row button:hover { color: var(--ep-ink-1); }
  .te-page-row option { background: var(--ep-bg-overlay); }
  .te-page-row .te-danger, .te-page-row .te-danger:hover { color: var(--ep-danger); }
  .te-page-select { position: relative; display: flex; align-items: center; color: var(--ep-ink-3); }
  .te-page-select select { appearance: none; field-sizing: content; padding-right: 20px; color: var(--ep-ink-1); }
  .te-page-select :global(svg) { position: absolute; right: 0; pointer-events: none; }
  .te-page-select:hover { color: var(--ep-ink-1); }
  .te-page-motion { display: flex; gap: 18px; }
  .te-page-motion button { position: relative; height: 28px; font-size: 12px; text-transform: capitalize; }
  .te-page-motion button[aria-pressed="true"] { color: var(--ep-ink-1); }
  .te-page-motion button[aria-pressed="true"]::after { content: ""; position: absolute; bottom: 1px; left: calc(50% - 8px); width: 16px; height: 2px; border-radius: var(--radius-full); background: var(--ep-accent); }
  .te-page-range { display: flex; align-items: center; gap: 24px; }
  .te-page-range-value { min-width: 30px; text-align: right; font-variant-numeric: tabular-nums; }
  .te-page-rail { position: relative; width: 160px; height: 26px; }
  .te-page-rail::before, .te-page-rail::after { content: ""; position: absolute; left: 0; top: 12px; width: 100%; height: 2px; border-radius: var(--radius-full); background: var(--ep-track); }
  .te-page-rail::after { width: var(--te-rail); background: var(--ep-accent); }
  .te-page-rail i { position: absolute; top: 11px; z-index: 1; width: 4px; height: 4px; margin-left: -2px; border-radius: var(--radius-full); background: var(--ep-ink-3); }
  .te-page-rail i.on { background: var(--ep-accent); }
  .te-page-rail b { position: absolute; left: var(--te-rail); top: 7px; z-index: 1; width: 12px; height: 12px; margin-left: -6px; border-radius: var(--radius-full); background: var(--ep-ink-1); box-shadow: var(--ep-shadow-cover); transition: transform 140ms var(--ep-ease-out); }
  .te-page-rail:hover b { transform: scale(1.15); }
  .te-page-rail:has(input:focus-visible) b { outline: 2px solid var(--ep-accent); outline-offset: 2px; }
  .te-page-rail input { position: absolute; inset: 0 -6px; z-index: 2; width: 172px; height: 100%; margin: 0; opacity: 0; cursor: default; }
  .te-advanced { margin-top: 12px; }
  .te-advanced summary { list-style: none; color: var(--ep-ink-2); font: 500 12px/18px var(--ep-font-ui); }
  .te-advanced summary:hover { color: var(--ep-ink-1); }
  .te-advanced .te-token-key { flex-shrink: 1; }
  .te-advanced .te-token-name { flex: 1 0 32%; overflow-wrap: anywhere; }
  .te-page-color { display: flex; align-items: center; gap: 10px; color: var(--ep-ink-2); }
  .te-page-color > span:last-child { min-width: 64px; font: 500 12.5px/18px var(--ep-font-mono); }
  .te-page-color .te-color-swatch { width: 22px; height: 22px; border-radius: var(--ep-radius-sm); }
  .te-page-token { display: grid; grid-template-columns: 14px auto minmax(0, 1fr); gap: 12px; align-items: center; height: 30px; color: var(--ep-ink-2); font: 400 12.5px/18px var(--ep-font-mono); }
  .te-page-token .te-color-swatch { width: 14px; height: 14px; border-radius: var(--ep-radius-control-thumb); }
  .te-page-token > input { min-width: 0; padding: 0; border: 0; outline: 0; background: none; color: var(--ep-ink-3); font: 500 12px/18px var(--ep-font-mono); text-align: right; text-overflow: ellipsis; }
  .te-page-token > input.hex { text-transform: uppercase; }
  .te-page-token.own > input { color: var(--ep-accent); }
  .te-page-token > input:focus { color: var(--ep-ink-1); box-shadow: 0 1px 0 var(--ep-accent); }
  .te-reader-example { position: relative; height: 120px; border-radius: var(--ep-radius-lg); background: var(--ep-reader-bg); outline: 1px solid var(--ep-line); color: var(--ep-ink-2); font-size: 10px; }
  .te-reader-menu { position: absolute; top: 12px; right: 14px; width: 128px; padding: 5px; border-radius: var(--hud-popover-radius); background: var(--bg-surface); }
  .te-reader-menu > * { display: block; padding: 0 8px; line-height: 22px; border-radius: var(--hud-control-radius); }
  .te-reader-menu strong { padding: 0 7px; line-height: 20px; border: 1px solid var(--hud-selection-border); background: var(--hud-selection-bg); color: var(--ep-ink-1); font-weight: 400; }
  .te-reader-bar { position: absolute; inset: auto 14px 14px; display: flex; align-items: center; gap: 10px; line-height: 18px; }
  .te-reader-bar i { position: relative; flex: 1; height: 3px; border-radius: var(--radius-full); background: var(--ep-reader-track); }
  .te-reader-bar i::before { content: ""; position: absolute; inset: 0 62% 0 0; border-radius: inherit; background: var(--accent); }
  .te-reader-bar b { position: absolute; left: 38%; top: -4px; width: 11px; height: 11px; margin-left: -5.5px; border-radius: var(--hud-control-radius); background: var(--ep-ink-1); }
  .te-library-preview {
    height: 250px;
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr);
    overflow: hidden;
    outline: 1px solid var(--ep-line);
    border-radius: var(--ep-radius-lg);
    background: var(--bg-base);
    color: var(--text-primary);
  }
  .te-library-rail { padding: 14px 8px; background: var(--bg-surface); display: grid; align-content: start; gap: 3px; font-size: 10px; color: var(--text-tertiary); }
  .te-library-rail > * { padding: 0 8px; line-height: 22px; }
  .te-library-rail strong { font-weight: 400; color: var(--text-primary); background: var(--accent-muted); border-radius: var(--ep-radius-sm); }
  .te-library-body { padding: 14px 16px; min-width: 0; }
  .te-library-body > strong { font: 500 15px/20px var(--ep-font-display); }
  .te-library-body > strong { display: block; }
  .te-library-body small { display: block; margin-top: 2px; color: var(--text-tertiary); font-size: 9.5px; line-height: 18px; }
  .te-library-covers { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 12px; }
  .te-library-covers > div { min-width: 0; }
  .te-library-covers :global(.ep-cover) { background: var(--bg-raised); }
  .te-library-covers :global(.ep-cover__fallback) { color: var(--text-tertiary); }
  .te-library-covers span { display: block; height: 2px; margin-top: 4px; background: var(--border-dim); }
  .te-library-covers i { display: block; height: 100%; background: var(--accent); }
  .te-library-covers b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 5px; font: 500 9.5px/13px var(--ep-font-display); }
  .te-library-actions { display: flex; gap: 12px; align-items: center; color: var(--accent); font-size: 10px; margin-top: 14px; }
  .te-library-actions strong { padding: 0 10px; line-height: 22px; font-weight: 600; background: var(--accent); color: var(--accent-fg); border-radius: var(--ep-radius-sm); }
  .te-page-status { display: flex; flex-wrap: wrap; gap: 8px 18px; font-size: 12px; line-height: 18px; color: var(--ep-ink-2); }
  .te-page-status span { display: flex; align-items: center; gap: 7px; }
  .te-page-status i { width: 8px; height: 8px; border-radius: var(--radius-full); }
  .te-page-contrast { display: grid; grid-template-columns: minmax(0, 1fr) auto 40px; gap: 12px; align-items: baseline; color: var(--ep-ink-2); font-size: 12.5px; line-height: 26px; font-variant-numeric: tabular-nums; }
  .te-page-contrast span + span { color: var(--ep-ink-1); font-weight: 500; }
  .te-page-contrast strong { color: var(--ep-ok); font-size: 11px; font-weight: 600; text-align: right; }
  .te-page-contrast strong.low { color: var(--ep-danger); }
  @container (width >= 1200px) {
    .te-page .te-body { grid-template-rows: auto auto 1fr; }
    .te-page .te-editor-pane { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-row: 1 / span 3; }
    .te-page-preview { grid-row: 1 / span 3; }
  }
  @container (width < 740px) {
    .te-page .te-body { grid-template-columns: minmax(0, 1fr); }
    .te-page .te-editor-pane, .te-page-preview { grid-column: 1; grid-template-rows: auto; }
    .te-page .te-editor-pane { grid-row: 1; }
    .te-page-preview { grid-row: 2; gap: 30px; max-width: 380px; }
    .te-page-preview > section + section { grid-row: auto; }
  }
  /* ── Backdrop ─────────────────────────────────────────────────────────────── */
  .te-backdrop {
    position: fixed; inset: 0;
    background: var(--component-theme-editor-backdrop-bg);
    z-index: var(--component-theme-editor-backdrop-z-index);
    /* FIX 2: center the modal instead of stretch */
    display: flex; align-items: center; justify-content: center;
    animation: teBackdropIn var(--component-theme-editor-backdrop-animation) both;
  }
  @keyframes teBackdropIn { from { opacity: 0; } to { opacity: 1; } }

  /* ── Shell ────────────────────────────────────────────────────────────────── */
  .te-shell {
    /* FIX 2: constrained dimensions so it doesn't fill the screen */
    width: var(--component-theme-editor-shell-width);
    max-width: var(--component-theme-editor-shell-max-width);
    height: var(--component-theme-editor-shell-height);
    max-height: var(--component-theme-editor-shell-max-height);
    display: flex; flex-direction: column;
    background: var(--component-theme-editor-shell-bg);
    border: 1px solid var(--component-theme-editor-shell-border);
    border-radius: var(--component-theme-editor-shell-radius);
    animation: teShellIn var(--component-theme-editor-shell-animation) both;
    overflow: hidden;
  }
  @keyframes teShellIn {
    from { transform: translateY(10px) scale(0.99); opacity: 0; }
    to   { transform: translateY(0) scale(1);       opacity: 1; }
  }

  /* ── Header ───────────────────────────────────────────────────────────────── */
  .te-header {
    display: flex; align-items: center; justify-content: space-between;
    gap: var(--component-theme-editor-header-gap);
    padding: var(--component-theme-editor-header-padding);
    height: var(--component-theme-editor-header-height);
    border-bottom: 1px solid var(--component-theme-editor-header-border);
    background: var(--component-theme-editor-header-bg);
    flex-shrink: 0;
  }

  .te-header-left {
    display: flex; align-items: center; gap: var(--component-theme-editor-header-left-gap); flex: 1; min-width: 0;
  }

  .te-icon-btn {
    display: flex; align-items: center; justify-content: center;
    width: var(--component-theme-editor-icon-button-size);
    height: var(--component-theme-editor-icon-button-size);
    border-radius: var(--component-theme-editor-icon-button-radius);
    color: var(--component-theme-editor-icon-button-fg);
    transition:
      color var(--component-theme-editor-transition-fast),
      background var(--component-theme-editor-transition-fast);
    flex-shrink: 0;
  }
  .te-icon-btn:hover {
    color: var(--component-theme-editor-icon-button-hover-fg);
    background: var(--component-theme-editor-icon-button-hover-bg);
  }

  .te-name-input {
    flex: 1; min-width: 0;
    background: none; border: none; outline: none;
    font-family: var(--component-theme-editor-input-font);
    font-size: var(--component-theme-editor-input-font-size);
    font-weight: var(--component-theme-editor-input-font-weight);
    color: var(--component-theme-editor-input-fg);
    border-bottom: 1px solid transparent;
    padding: var(--component-theme-editor-name-input-padding);
    transition: border-color var(--component-theme-editor-transition-fast);
  }
  .te-name-input:focus { border-color: var(--component-theme-editor-input-focus-border); }
  .te-name-input::placeholder { color: var(--component-theme-editor-input-placeholder-fg); }

  .te-header-actions {
    display: flex; align-items: center; gap: var(--component-theme-editor-header-actions-gap); flex-shrink: 0;
  }

  .te-action-btn {
    display: flex; align-items: center; gap: var(--component-theme-editor-action-gap);
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-tab-font-size);
    letter-spacing: var(--component-theme-editor-tab-letter-spacing);
    padding: var(--component-theme-editor-action-padding);
    border-radius: var(--component-theme-editor-action-radius);
    border: 1px solid var(--component-theme-editor-action-border);
    background: none;
    color: var(--component-theme-editor-action-fg);
    cursor: pointer; flex-shrink: 0;
    transition:
      color var(--component-theme-editor-transition-fast),
      border-color var(--component-theme-editor-transition-fast),
      background var(--component-theme-editor-transition-fast);
  }
  .te-action-btn:hover {
    color: var(--component-theme-editor-action-hover-fg);
    border-color: var(--component-theme-editor-action-hover-border);
  }

  .te-ghost { border-color: transparent; }
  .te-ghost:hover { border-color: var(--component-theme-editor-action-border); }

  .te-danger { color: var(--component-theme-editor-danger-fg); border-color: transparent; }
  .te-danger:hover {
    background: var(--component-theme-editor-danger-bg);
    border-color: var(--component-theme-editor-danger-fg);
  }

  .te-save-btn {
    display: flex; align-items: center; gap: var(--component-theme-editor-action-gap);
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-tab-font-size);
    letter-spacing: var(--component-theme-editor-tab-letter-spacing);
    padding: var(--component-theme-editor-save-padding);
    border-radius: var(--component-theme-editor-action-radius);
    border: 1px solid var(--component-theme-editor-save-border);
    background: var(--component-theme-editor-save-bg);
    color: var(--component-theme-editor-save-fg);
    cursor: pointer; flex-shrink: 0;
    transition:
      filter var(--component-theme-editor-transition-fast),
      background var(--component-theme-editor-transition-fast);
  }
  .te-save-btn:hover { filter: var(--component-theme-editor-save-hover-filter); }
  .te-save-btn.saved {
    background: var(--component-theme-editor-save-saved-bg);
    border-color: var(--component-theme-editor-save-saved-border);
  }

  /* ── Body ─────────────────────────────────────────────────────────────────── */
  .te-body {
    flex: 1;
    overflow: hidden;
    display: flex;
    min-height: 0;
    background: var(--component-theme-editor-body-bg);
  }

  /* ── Preview pane ─────────────────────────────────────────────────────────── */
  .te-preview-pane {
    width: var(--component-theme-editor-preview-pane-width);
    flex-shrink: 0;
    border-right: 1px solid var(--component-theme-editor-preview-pane-border);
    background: var(--component-theme-editor-preview-pane-bg);
    display: flex; flex-direction: column;
    padding: var(--component-theme-editor-preview-pane-padding);
    gap: var(--component-theme-editor-preview-pane-gap);
  }

  .te-pane-label {
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-label-font-size);
    letter-spacing: var(--component-theme-editor-label-letter-spacing);
    text-transform: uppercase;
    color: var(--component-theme-editor-label-fg);
    flex-shrink: 0;
  }

  /* te-preview-ui receives draft CSS vars via inline style */
  .te-preview-ui {
    flex: 1; min-height: 0;
    border-radius: var(--component-theme-editor-preview-radius);
    overflow: hidden;
    border: 1px solid var(--component-theme-editor-preview-border);
    display: flex;
    background: var(--component-theme-editor-preview-bg);
  }

  /* Sidebar strip */
  .prv-sidebar {
    width: var(--component-theme-editor-preview-sidebar-width);
    flex-shrink: 0;
    background: var(--component-theme-editor-preview-sidebar-bg);
    border-right: 1px solid var(--component-theme-editor-preview-pane-border);
    display: flex; flex-direction: column;
    align-items: center;
    padding: var(--component-theme-editor-preview-sidebar-padding);
    gap: var(--component-theme-editor-preview-sidebar-gap);
  }
  .prv-sb-dot {
    width: var(--component-theme-editor-preview-dot-size);
    height: var(--component-theme-editor-preview-dot-size);
    border-radius: var(--component-theme-editor-preview-dot-radius);
    background: var(--component-theme-editor-preview-dot-bg);
    opacity: var(--component-theme-editor-preview-dot-opacity);
    transition:
      background var(--component-theme-editor-transition-fast),
      opacity var(--component-theme-editor-transition-fast);
  }
  .prv-sb-dot.active {
    background: var(--component-theme-editor-preview-dot-active-bg);
    opacity: var(--component-theme-editor-preview-dot-active-opacity);
  }

  .prv-main { flex: 1; display: flex; flex-direction: column; overflow: hidden; }

  .prv-titlebar {
    height: var(--component-theme-editor-preview-titlebar-height);
    flex-shrink: 0;
    background: var(--component-theme-editor-preview-titlebar-bg);
    border-bottom: 1px solid var(--component-theme-editor-preview-pane-border);
    display: flex;
    align-items: center;
    padding: var(--component-theme-editor-preview-titlebar-padding);
    gap: var(--component-theme-editor-preview-titlebar-gap);
  }
  .prv-win-dots { display: flex; gap: var(--component-theme-editor-preview-grid-gap); }
  .prv-win-dots span {
    width: var(--component-theme-editor-preview-window-dot-size);
    height: var(--component-theme-editor-preview-window-dot-size);
    border-radius: var(--component-theme-editor-preview-window-dot-radius);
    background: var(--component-theme-editor-preview-window-dot-bg);
  }
  .prv-win-title {
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-preview-title-font-size);
    letter-spacing: var(--component-theme-editor-label-letter-spacing);
    color: var(--component-theme-editor-label-fg);
  }

  .prv-content {
    flex: 1; overflow: hidden;
    padding: var(--component-theme-editor-preview-content-padding);
    display: flex;
    flex-direction: column;
    gap: var(--component-theme-editor-preview-content-gap);
    background: var(--component-theme-editor-preview-content-bg);
  }

  .prv-row {
    display: flex;
    align-items: center;
    gap: var(--component-theme-editor-preview-row-gap);
    flex-shrink: 0;
  }
  .prv-bar {
    height: var(--component-theme-editor-preview-bar-height);
    border-radius: var(--component-theme-editor-preview-bar-radius);
  }
  .prv-bar--primary {
    width: var(--component-theme-editor-preview-bar-primary-width);
    background: var(--component-theme-editor-preview-bar-primary-bg);
    opacity: var(--component-theme-editor-preview-bar-muted-opacity);
  }
  .prv-bar--accent {
    width: var(--component-theme-editor-preview-bar-secondary-width);
    background: var(--component-theme-editor-preview-bar-secondary-bg);
  }
  .prv-bar--toast-primary {
    width: var(--component-theme-editor-preview-toast-line-primary-width);
    background: var(--component-theme-editor-preview-bar-primary-bg);
  }
  .prv-bar--toast-secondary {
    width: var(--component-theme-editor-preview-toast-line-secondary-width);
    margin-top: var(--component-theme-editor-preview-toast-line-secondary-margin-top);
    background: var(--component-theme-editor-preview-popover-row-bg);
  }

  .prv-toolbar {
    display: flex; align-items: center; gap: var(--hud-toolbar-gap);
    flex-shrink: 0;
  }
  .prv-control {
    display: inline-flex; align-items: center; justify-content: center;
    height: var(--hud-control-height);
    padding: 0 var(--component-theme-editor-preview-toolbar-padding-x);
    border-radius: var(--hud-control-radius);
    border: 1px solid var(--component-theme-editor-preview-control-border);
    background: var(--component-theme-editor-preview-control-bg);
    color: var(--component-theme-editor-preview-control-fg);
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-preview-control-font-size);
    letter-spacing: var(--component-theme-editor-preview-control-letter-spacing);
    text-transform: none;
  }
  .prv-control.active {
    border-color: var(--hud-selection-border);
    background: var(--hud-selection-bg);
    color: var(--accent-fg);
  }
  .prv-icon-control {
    width: var(--hud-icon-button-size);
    height: var(--hud-icon-button-size);
    border-radius: var(--hud-control-radius);
    border: 1px solid var(--component-theme-editor-preview-control-border);
    background: var(--component-theme-editor-preview-control-bg);
  }

  .prv-popover {
    display: flex;
    flex-direction: column;
    gap: var(--component-theme-editor-preview-popover-gap);
    width: var(--component-theme-editor-preview-popover-width);
    padding: var(--component-theme-editor-preview-popover-padding);
    border: 1px solid var(--component-theme-editor-preview-popover-border);
    border-radius: var(--hud-popover-radius);
    background: var(--component-theme-editor-preview-popover-bg);
    box-shadow: var(--component-theme-editor-preview-popover-shadow);
  }
  .prv-popover-row {
    height: var(--component-theme-editor-preview-popover-row-height);
    width: 100%;
    border-radius: var(--hud-control-radius);
    background: var(--component-theme-editor-preview-popover-row-bg);
    opacity: var(--component-theme-editor-preview-popover-row-opacity);
  }
  .prv-popover-row.short { width: var(--component-theme-editor-preview-popover-row-short-width); }
  .prv-popover-row.active {
    background: var(--component-theme-editor-preview-popover-row-active-bg);
    opacity: var(--component-theme-editor-preview-popover-row-active-opacity);
  }

  .prv-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--component-theme-editor-preview-grid-gap);
    flex-shrink: 0;
  }
  .prv-card {
    border-radius: var(--component-theme-editor-preview-card-radius);
    border: 1px solid var(--component-theme-editor-preview-card-border);
    background: var(--component-theme-editor-preview-card-bg);
    overflow: hidden;
    transition: border-color var(--component-theme-editor-transition-fast);
  }
  .prv-card.active-card { border-color: var(--component-theme-editor-preview-card-active-border); }
  .prv-cover {
    height: var(--component-theme-editor-preview-cover-height);
    background: var(--component-theme-editor-preview-cover-bg);
  }
  .prv-card-line {
    height: var(--component-theme-editor-preview-card-line-height);
    margin: var(--component-theme-editor-preview-card-line-margin);
    border-radius: var(--component-theme-editor-preview-bar-radius);
    background: var(--component-theme-editor-preview-card-line-bg);
    opacity: var(--component-theme-editor-preview-card-line-opacity);
  }

  .prv-reader {
    flex: 1; min-height: 0;
    border-radius: var(--component-theme-editor-preview-reader-radius);
    border: 1px solid var(--component-theme-editor-preview-reader-border);
    background: var(--component-theme-editor-preview-reader-bg);
    display: flex; align-items: center; justify-content: center;
    position: relative;
    overflow: hidden;
  }
  .prv-page {
    width: var(--component-theme-editor-preview-page-width);
    height: var(--component-theme-editor-preview-page-height);
    background: var(--component-theme-editor-preview-page-bg);
    border-radius: var(--component-theme-editor-preview-page-radius);
  }
  .prv-reader-chrome {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: var(--hud-control-height);
    background: var(--component-theme-editor-preview-reader-chrome-bg);
    border-bottom: 1px solid var(--component-theme-editor-preview-pane-border);
  }
  .prv-reader-chrome.bottom {
    top: auto;
    bottom: 0;
    border-top: 1px solid var(--component-theme-editor-preview-pane-border);
    border-bottom: none;
  }

  .prv-chapter-row {
    display: flex;
    align-items: center;
    gap: var(--component-theme-editor-preview-chapter-gap);
    padding: var(--component-theme-editor-preview-chapter-padding);
    border-radius: var(--hud-chapter-row-radius);
    border: 1px solid var(--component-theme-editor-preview-card-border);
    background: var(--component-theme-editor-preview-card-bg);
  }
  .prv-status-pill {
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-preview-control-font-size);
    letter-spacing: var(--component-theme-editor-status-pill-letter-spacing);
    color: var(--accent-fg);
    border: 1px solid var(--hud-selection-border);
    border-radius: var(--hud-status-radius);
    background: var(--hud-selection-bg);
    padding: var(--component-theme-editor-status-pill-padding);
  }
  .prv-progress-track {
    flex: 1;
    height: var(--hud-progress-height);
    border-radius: var(--radius-full);
    background: var(--component-theme-editor-preview-progress-bg);
    overflow: hidden;
  }
  .prv-progress-track span {
    display: block;
    height: 100%;
    width: var(--component-theme-editor-preview-progress-fill-width);
    background: var(--component-theme-editor-preview-progress-fill-bg);
  }

  .prv-toast {
    flex-shrink: 0;
    display: flex; align-items: center; gap: var(--component-theme-editor-preview-toast-gap);
    padding: var(--component-theme-editor-preview-toast-padding);
    border-radius: var(--hud-toast-radius);
    background: var(--component-theme-editor-preview-toast-bg);
    border: 1px solid var(--component-theme-editor-preview-toast-border);
  }
  .prv-toast-dot {
    width: var(--component-theme-editor-preview-toast-dot-size);
    height: var(--component-theme-editor-preview-toast-dot-size);
    border-radius: var(--radius-full);
    background: var(--component-theme-editor-preview-toast-dot-bg);
    flex-shrink: 0;
  }
  .prv-toast-lines { flex: 1; }

  /* Swatch strip */
  .te-swatches {
    display: flex;
    gap: var(--component-theme-editor-swatch-gap);
    flex-wrap: wrap;
    flex-shrink: 0;
  }
  .te-swatch {
    width: var(--component-theme-editor-swatch-size);
    height: var(--component-theme-editor-swatch-size);
    border-radius: var(--component-theme-editor-swatch-radius);
    border: 1px solid var(--component-theme-editor-swatch-border);
    flex-shrink: 0; cursor: default;
  }

  /* ── Editor pane ──────────────────────────────────────────────────────────── */
  .te-editor-pane {
    flex: 1; overflow-y: auto;
    padding: var(--component-theme-editor-editor-padding);
    display: flex;
    flex-direction: column;
    gap: var(--component-theme-editor-editor-gap);
  }
  .te-editor-pane::-webkit-scrollbar { width: var(--component-theme-editor-scrollbar-width); }
  .te-editor-pane::-webkit-scrollbar-track { background: transparent; }
  .te-editor-pane::-webkit-scrollbar-thumb {
    background: var(--component-theme-editor-scrollbar-thumb-bg);
    border-radius: var(--radius-full);
  }

  .te-editor-tabs {
    display: flex;
    gap: var(--component-theme-editor-tabs-gap);
    padding: var(--component-theme-editor-tabs-padding);
    border: 1px solid var(--component-theme-editor-tabs-border);
    border-radius: var(--component-theme-editor-tabs-radius);
    background: var(--component-theme-editor-tabs-bg);
    width: fit-content;
  }
  .te-editor-tabs button,
  .te-motion-btn {
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-tab-font-size);
    letter-spacing: var(--component-theme-editor-tab-letter-spacing);
    text-transform: none;
    color: var(--component-theme-editor-tab-fg);
    border: 1px solid var(--component-theme-editor-tab-border);
    border-radius: var(--component-theme-editor-tab-radius);
    padding: var(--component-theme-editor-tab-padding);
    transition:
      color var(--component-theme-editor-transition-fast),
      border-color var(--component-theme-editor-transition-fast),
      background var(--component-theme-editor-transition-fast);
  }
  .te-editor-tabs button:hover,
  .te-motion-btn:hover {
    color: var(--component-theme-editor-tab-hover-fg);
    border-color: var(--component-theme-editor-tab-hover-border);
  }
  .te-editor-tabs button.active,
  .te-motion-btn.active {
    color: var(--component-theme-editor-tab-active-fg);
    border-color: var(--component-theme-editor-tab-active-border);
    background: var(--component-theme-editor-tab-active-bg);
  }

  .te-group {
    display: flex;
    flex-direction: column;
    gap: var(--component-theme-editor-group-gap);
  }

  .te-preset-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--component-theme-editor-preset-grid-gap);
  }
  .te-preset-card {
    display: flex;
    flex-direction: column;
    gap: var(--component-theme-editor-preset-card-gap);
    align-items: flex-start;
    padding: var(--component-theme-editor-preset-card-padding);
    border-radius: var(--component-theme-editor-preset-card-radius);
    border: 1px solid var(--component-theme-editor-preset-card-border);
    background: var(--component-theme-editor-preset-card-bg);
    text-align: left;
    transition:
      border-color var(--component-theme-editor-transition-normal),
      background var(--component-theme-editor-transition-normal);
  }
  .te-preset-card:hover {
    border-color: var(--component-theme-editor-preset-card-hover-border);
    background: var(--component-theme-editor-preset-card-hover-bg);
  }
  .te-preset-title {
    font-size: var(--component-theme-editor-preset-title-font-size);
    color: var(--component-theme-editor-preset-title-fg);
    font-weight: var(--component-theme-editor-preset-title-weight);
  }
  .te-preset-desc {
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-preset-desc-font-size);
    letter-spacing: var(--component-theme-editor-preset-desc-letter-spacing);
    color: var(--component-theme-editor-preset-desc-fg);
    line-height: var(--component-theme-editor-preset-desc-line-height);
  }

  .te-motion-row {
    display: flex;
    align-items: center;
    gap: var(--component-theme-editor-motion-row-gap);
    flex-wrap: wrap;
  }

  .te-group-label {
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-label-font-size);
    letter-spacing: var(--component-theme-editor-label-letter-spacing);
    text-transform: uppercase;
    color: var(--component-theme-editor-label-fg);
    padding-bottom: var(--component-theme-editor-group-label-padding-bottom);
    margin-bottom: var(--component-theme-editor-group-label-margin-bottom);
    border-bottom: 1px solid var(--component-theme-editor-group-label-border);
  }

  .te-token-list {
    display: flex;
    flex-direction: column;
    gap: var(--component-theme-editor-token-list-gap);
  }

  .te-token-row {
    display: flex;
    align-items: center;
    gap: var(--component-theme-editor-token-row-gap);
    padding: var(--component-theme-editor-token-row-padding);
    border-radius: var(--component-theme-editor-token-row-radius);
    transition: background var(--component-theme-editor-transition-fast);
  }
  .te-token-row:hover { background: var(--component-theme-editor-token-row-hover-bg); }
  .te-slider-row { gap: var(--component-theme-editor-slider-row-gap); }

  .te-color-swatch {
    width: var(--component-theme-editor-color-swatch-size);
    height: var(--component-theme-editor-color-swatch-size);
    border-radius: var(--component-theme-editor-color-swatch-radius);
    flex-shrink: 0;
    border: 1px solid var(--component-theme-editor-color-swatch-border);
    box-shadow: var(--component-theme-editor-color-swatch-shadow);
    position: relative;
    cursor: pointer;
  }
  .te-color-picker-input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: var(--component-theme-editor-hidden-opacity);
    cursor: pointer;
    padding: 0;
    border: 0;
  }
  .te-shape-swatch {
    background: var(--component-theme-editor-shape-swatch-bg);
    border-color: var(--component-theme-editor-shape-swatch-border);
  }

  .te-token-name {
    flex: 1;
    font-size: var(--component-theme-editor-token-name-font-size);
    color: var(--component-theme-editor-token-name-fg);
  }

  .te-token-key {
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-token-key-font-size);
    letter-spacing: var(--component-theme-editor-token-key-letter-spacing);
    color: var(--component-theme-editor-token-key-fg);
    flex-shrink: 0; min-width: 0;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    max-width: var(--component-theme-editor-token-key-max-width);
  }

  .te-hex-input {
    width: var(--component-theme-editor-hex-input-width);
    flex-shrink: 0;
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-hex-input-font-size);
    letter-spacing: var(--component-theme-editor-hex-input-letter-spacing);
    color: var(--component-theme-editor-hex-input-fg);
    background: var(--component-theme-editor-hex-input-bg);
    border: 1px solid var(--component-theme-editor-hex-input-border);
    border-radius: var(--component-theme-editor-hex-input-radius);
    padding: var(--component-theme-editor-hex-input-padding);
    outline: none;
    transition:
      border-color var(--component-theme-editor-transition-fast),
      color var(--component-theme-editor-transition-fast);
  }
  .te-hex-input:focus {
    border-color: var(--component-theme-editor-input-focus-border);
    color: var(--component-theme-editor-hex-input-focus-fg);
  }

  .te-range-input {
    width: var(--component-theme-editor-range-width);
    flex-shrink: 0;
  }
  .te-slider-value {
    width: var(--component-theme-editor-slider-value-width);
    flex-shrink: 0;
    font-family: var(--component-theme-editor-label-font);
    font-size: var(--component-theme-editor-slider-value-font-size);
    letter-spacing: var(--component-theme-editor-slider-value-letter-spacing);
    color: var(--component-theme-editor-slider-value-fg);
    text-align: right;
  }

</style>
