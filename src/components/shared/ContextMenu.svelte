<script module lang="ts">
  export interface MenuItem {
    label:      string;
    icon?:      any;
    onClick:    () => void;
    danger?:    boolean;
    disabled?:  boolean;
    separator?: never;
  }
  export interface MenuSeparator { separator: true }
  export type MenuEntry = MenuItem | MenuSeparator;
</script>

<script lang="ts">
  interface Props {
    x:       number;
    y:       number;
    items:   MenuEntry[];
    trigger?: HTMLElement;
    label?: string;
    onClose: () => void;
  }

  let { x, y, items, trigger, label, onClose }: Props = $props();

  let focused = $state(-1);
  let el      = $state<HTMLDivElement | undefined>(undefined);

  function portalToBody(node: HTMLDivElement) {
    document.body.appendChild(node);
    return {
      destroy() {
        node.remove();
      },
    };
  }

  const actionable = $derived(
    items
      .map((_, i) => i)
      .filter((i) => !("separator" in items[i]) && !(items[i] as MenuItem).disabled)
  );

  // Nothing is highlighted when the menu opens, as in a native menu: a right-click should not light up
  // the first item (often Remove). The arrow keys start from the first or the last item.

  const pos = $derived.by(() => {
    const zoom  = parseFloat(document.documentElement.style.zoom || "100") / 100 || 1;
    const menuW = 238, menuH = items.length * 34 + 12;
    const vw = window.innerWidth / zoom, vh = window.innerHeight / zoom;
    const sx = x / zoom, sy = y / zoom;
    return {
      left: Math.max(4, sx + menuW > vw ? sx - menuW : sx),
      top:  Math.max(4, sy + menuH > vh ? sy - menuH : sy),
    };
  });

  function onMouseDown(e: MouseEvent) {
    if (el && !el.contains(e.target as Node) && !trigger?.contains(e.target as Node)) onClose();
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); trigger?.focus(); return; }
    if (e.key === "Tab") { onClose(); return; }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const cur = actionable.indexOf(focused);
      focused = actionable[(cur + 1) % actionable.length] ?? actionable[0];
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      const cur = actionable.indexOf(focused);
      focused = cur < 0 ? actionable[actionable.length - 1] : actionable[(cur - 1 + actionable.length) % actionable.length] ?? actionable[0];
      return;
    }
    if (e.key === "Enter" && focused >= 0) {
      e.preventDefault();
      const item = items[focused] as MenuItem;
      if (item && !item.disabled) { item.onClick(); onClose(); }
    }
  }

  $effect(() => {
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  });
</script>

<div use:portalToBody bind:this={el} class="menu" role="menu" aria-label={label} tabindex="-1" style="left:{pos.left}px;top:{pos.top}px"
  oncontextmenu={(e) => e.preventDefault()}>
  {#each items as item, i}
    {#if "separator" in item}
      <div class="sep"></div>
    {:else}
      {@const mi = item as MenuItem}
      <button
        type="button" role="menuitem"
        class="item"
        class:danger={mi.danger}
        class:disabled={mi.disabled}
        class:focused={focused === i}
        disabled={mi.disabled}
        onmousedown={(event) => { if (event.button === 0) event.preventDefault(); }}
        onclick={() => { if (!mi.disabled) { mi.onClick(); onClose(); } }}
        onmouseenter={() => { if (!mi.disabled) focused = i; }}
        onmouseleave={() => focused = -1}
      >
        <span class="icon" class:icon-danger={mi.danger}>
          {#if mi.icon}<mi.icon size={15} weight="light" />{/if}
        </span>
        <span class="label">{mi.label}</span>
      </button>
    {/if}
  {/each}
</div>

<style>
  /* One menu for the whole app: the window surface of the cover, download and
     reader More menus (238px, 6px padding, 34px rows, 12px corner), solid so
     the covers behind it never tint it. */
  .menu {
    position: fixed;
    z-index: var(--component-menu-z-index);
    width: 238px;
    padding: 6px;
    border: 0;
    border-radius: var(--component-menu-radius);
    color: var(--component-menu-item-fg);
    /* the window fill is opaque; the theme's menu background stays the bottom layers */
    background: var(--ep-win-hair), var(--ep-win-fill), var(--component-menu-bg);
    box-shadow: var(--component-menu-shadow);
    font-family: var(--ep-font-ui);
    animation: scaleIn 160ms var(--ep-ease-out) both;
    transform-origin: top left;
  }
  /* Portaled menus sit outside the app-shell rules, so respect both motion settings here. */
  :global(html[data-epigraph-reduced-motion="true"]) .menu {
    animation: none;
  }
  @media (prefers-reduced-motion: reduce) {
    :global(html:not([data-epigraph-reduced-motion="false"])) .menu {
      animation: none;
    }
  }
  .item {
    display: flex; align-items: center; gap: 10px;
    width: 100%; height: 34px; padding: 0 10px;
    border: 0; border-radius: var(--component-menu-item-radius);
    color: var(--component-menu-item-fg);
    background: none;
    font: inherit; font-size: 13px; line-height: 18px;
    text-align: left; cursor: default; outline: none;
  }
  .item:hover:not(.disabled), .item.focused:not(.disabled) { background: var(--component-menu-item-hover-bg); color: var(--component-menu-item-hover-fg); }
  .item.danger { color: var(--component-menu-item-danger-fg); }
  .item.danger:hover:not(.disabled), .item.danger.focused:not(.disabled) { background: var(--component-menu-item-danger-hover-bg); color: var(--component-menu-item-danger-fg); }
  .item.disabled { opacity: 0.4; pointer-events: none; }
  .icon {
    display: flex; align-items: center; justify-content: center;
    width: 15px; height: 15px; flex-shrink: 0;
    color: var(--component-menu-icon-fg); border-radius: var(--component-menu-icon-radius);
  }
  .icon-danger { color: var(--component-menu-item-danger-fg); }
  .label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sep { height: 1px; margin: 6px 10px; background: var(--component-menu-divider); }
</style>
