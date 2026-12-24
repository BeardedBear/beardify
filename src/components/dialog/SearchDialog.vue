<template>
  <!--
    A fixed height, not a cap: results arrive after the dialog is open, so a
    content-driven panel is a thin strip on open and jumps once the first
    response lands, under a reader who is still typing. `max-height` cannot fix
    that — a ceiling is not a floor.

    Sized as a palette, not a browser: this is a jump-to tool used mid-listen,
    dozens of times a day, and at 90dvh x 90dvw it blanked the discography you
    opened it to compare against. But `big` alone (56rem) is too narrow for
    three columns carrying album art, so the width is set explicitly rather than
    left to the preset.

    The lengths go through custom properties because BdDialog writes these props
    as inline styles, which a media query could not override otherwise.
  -->
  <Dialog
    class="search-dialog"
    height="var(--search-dialog-height)"
    max-height="var(--search-dialog-max-height)"
    max-width="var(--search-dialog-max-width)"
    title="Search"
    width="var(--search-dialog-width)"
    with-title
  >
    <Search />
  </Dialog>
</template>

<script lang="ts" setup>
import Dialog from "@/components/dialog/DialogWrap.vue";
import Search from "@/components/search/SearchIndex.vue";
</script>

<style scoped>
/* `dialog` in the selector outranks the library's own `.bd-dialog` rules. */
dialog.search-dialog {
  --search-dialog-height: min(60rem, 82dvh);
  --search-dialog-max-height: 90vh;
  --search-dialog-max-width: 90vw;
  --search-dialog-width: min(94vw, 80rem);

  /* On a phone the outer margins only take room from the results: fill the screen. */
  @media (--mobile) {
    --search-dialog-height: 100dvh;
    --search-dialog-max-height: 100dvh;
    --search-dialog-max-width: 100vw;
    --search-dialog-width: 100vw;

    border: 0;
    border-radius: 0;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
      env(safe-area-inset-left);
  }
}
</style>
