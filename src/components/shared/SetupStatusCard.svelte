<script lang="ts">
  import type { SetupActionKind, SetupState, SetupSurface } from "../../lib/setupState";
  import { getSetupStatePresentation } from "../../lib/setupState";
  import { _ } from "../../lib/i18n/runtime";
  import { setRuntimeSettingsTab, setSettingsOpen } from "../../store/state.svelte";
  import NocturneState from "./NocturneState.svelte";

  let {
    state,
    surface,
    actionBusy = false,
    onAddManually = () => {},
    onBrowseAvailableExtensions = () => {},
    onOpenExtensions = () => {},
    onOpenRepoManager = () => {},
    onRetry = () => {},
  }: {
    state: SetupState;
    surface: SetupSurface;
    actionBusy?: boolean;
    onAddManually?: () => void;
    onBrowseAvailableExtensions?: () => void;
    onOpenExtensions?: () => void;
    onOpenRepoManager?: () => void;
    onRetry?: () => void;
  } = $props();

  const content = $derived(getSetupStatePresentation(state, surface, $_));
  const tone = $derived(state.kind === "server_offline" ? "danger" : state.kind === "ready" ? "success" : state.kind === "server_initializing" ? "info" : "warning");
  const icon = $derived(state.kind === "server_offline" ? "plug" : state.kind === "ready" ? "check" : surface === "search" ? "search" : "puzzle");
  const actions = $derived(content.actions.map((action) => ({
    label: action.label,
    kind: action.kind === "retry_connection" || action.kind === "open_server_details" ? "secondary" as const : "primary" as const,
    disabled: actionBusy,
    onClick: () => handleAction(action.kind),
  })));

  function handleAction(kind: SetupActionKind) {
    if (kind === "add_manually") onAddManually();
    if (kind === "browse_available_extensions") onBrowseAvailableExtensions();
    if (kind === "open_extensions") onOpenExtensions();
    if (kind === "open_repo_manager") onOpenRepoManager();
    if (kind === "retry_connection") onRetry();
    if (kind === "open_server_details") {
      setSettingsOpen(true);
      setRuntimeSettingsTab("about");
    }
  }
</script>

<NocturneState
  busy={state.kind === "server_initializing"}
  eyebrow={$_("setup.status")}
  title={content.title}
  body={content.body}
  hint={content.hint}
  {tone}
  {icon}
  {actions}
/>
