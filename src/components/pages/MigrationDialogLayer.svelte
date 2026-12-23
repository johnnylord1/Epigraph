<script lang="ts">
  import { closeMigrationDialog, migrationLayer, startMigrationPeek } from "./migrationLayer.svelte";

  // One migration dialog at a time, above every page. Its work's page can be swapped for a match's
  // page and back while it waits, hidden, with its search still running.
  const dialog = $derived(migrationLayer.dialog);
</script>

{#if dialog}
  {#key dialog}
    {#if dialog.kind === "manga"}
      {@const request = dialog}
      {#await import("./MigrateModal.svelte") then { default: MigrateModal }}
        <MigrateModal
          manga={request.manga}
          currentChapters={request.currentChapters}
          onClose={closeMigrationDialog}
          onMigrated={(next) => {
            closeMigrationDialog();
            request.onMigrated(next);
          }}
          onPeek={startMigrationPeek}
        />
      {/await}
    {:else if dialog.kind === "novel"}
      {@const request = dialog}
      {#await import("./NovelMigrateModal.svelte") then { default: NovelMigrateModal }}
        <NovelMigrateModal
          active={request.active}
          onClose={closeMigrationDialog}
          onMigrated={(next) => {
            closeMigrationDialog();
            request.onMigrated(next);
          }}
          onPeek={startMigrationPeek}
        />
      {/await}
    {:else}
      {@const request = dialog}
      {#await import("./BookToNovelModal.svelte") then { default: BookToNovelModal }}
        <BookToNovelModal
          book={request.book}
          progress={request.progress}
          coverSrc={request.coverSrc}
          onClose={closeMigrationDialog}
          onPeek={startMigrationPeek}
        />
      {/await}
    {/if}
  {/key}
{/if}
