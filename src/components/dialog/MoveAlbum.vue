<template>
  <Dialog :title="moved ? `Move ${moved.name}` : 'Move album'" with-title>
    <div class="content">
      <p class="hint">Pick the place where the album should go.</p>
      <section v-for="(entries, groupIndex) in entryGroups" :key="groupIndex">
        <h3 v-if="tierList" class="tier-title bd-font-bold">{{ groupLabel(groupIndex) }}</h3>
        <template v-for="entry in entries" :key="entry.type === 'album' ? entry.item.id : `slot-${entry.position}`">
          <button
            v-if="entry.type === 'slot'"
            :aria-label="slotLabel(entry, groupIndex)"
            class="slot"
            type="button"
            @click="moveTo(entry, groupIndex)"
          >
            <span class="slot-position bd-font-bold">{{ entry.position }}</span>
          </button>
          <div v-else :aria-current="entry.item.id === moved?.id || undefined" class="row">
            <span class="position">{{ entry.position }}</span>
            <Cover :images="entry.item.images" class="cover" size="small" />
            <span class="infos">
              <span class="name bd-font-bold">{{ entry.item.name }}</span>
              <span class="artists">{{ entry.item.artists.map((artist) => artist.name).join(", ") }}</span>
            </span>
          </div>
        </template>
      </section>
    </div>
  </Dialog>
</template>

<script lang="ts" setup>
import { computed } from "vue";

import { useDialog } from "@/components/dialog/DialogStore";
import Dialog from "@/components/dialog/DialogWrap.vue";
import Cover from "@/components/ui/AlbumCover.vue";
import { useCollectionRanking } from "@/composables/useCollectionRanking";
import { buildMoveEntries, groupSizesAfterMove, MoveSlotEntry } from "@/helpers/albumMove";
import { displayTierLabel, groupByTierList, UNSORTED_TIER_LABEL } from "@/helpers/collectionOptions";
import { removeDuplicatesAlbums } from "@/helpers/removeDuplicate";
import { usePlaylist } from "@/views/playlist/PlaylistStore";

const dialogStore = useDialog();
const playlistStore = usePlaylist();

const albums = computed(() => removeDuplicatesAlbums(playlistStore.tracks.map((track) => track.item.album)));
const description = computed(() => playlistStore.playlist.description);
const { tierList } = useCollectionRanking(description, albums);

const moved = computed(() => albums.value.find((album) => album.id === dialogStore.albumId));
/* "Top" tiers are plain position ranges, so only a tier list needs its groups kept apart. */
const groups = computed(() => (tierList.value ? groupByTierList(albums.value, tierList.value) : [albums.value]));
const entryGroups = computed(() => {
  const all = buildMoveEntries(groups.value, dialogStore.albumId ?? "");
  // The trailing Unsorted bucket only exists on the page while something is in it.
  return tierList.value && !groups.value[tierList.value.length].length ? all.slice(0, -1) : all;
});

function groupLabel(index: number): string {
  const tier = tierList.value?.[index];
  return tier ? displayTierLabel(tier.label) : UNSORTED_TIER_LABEL;
}

function moveTo(slot: MoveSlotEntry, groupIndex: number): void {
  // The list stays clickable while the dialog fades out
  if (!moved.value || dialogStore.isClosing) return;
  const movedId = moved.value.id;
  // Read before the move: reordering recomputes the groups
  const sizes = groupSizesAfterMove(groups.value, movedId, groupIndex);
  const tiers = tierList.value?.map((tier, index) => ({ ...tier, size: sizes[index] }));

  dialogStore.close();
  playlistStore.updateCollectionPosition(movedId, slot.beforeId);
  if (tiers) playlistStore.updateTierList(tiers);
}

function slotLabel(slot: MoveSlotEntry, groupIndex: number): string {
  const position = `Move to position ${slot.position}`;
  return tierList.value ? `${position} in ${groupLabel(groupIndex)}` : position;
}
</script>

<style scoped>
.content {
  padding: var(--bd-space-3);
}

.hint {
  color: var(--bd-font-color-dark);
  margin: 0 0 var(--bd-space-2);
}

.tier-title {
  margin: var(--bd-space-4) 0 var(--bd-space-1);
}

.row {
  align-items: center;
  border-radius: var(--bd-radius-sm);
  display: flex;
  gap: var(--bd-space-3);
  padding: 0 var(--bd-space-2);

  &[aria-current] {
    background: color-mix(in oklab, var(--bd-primary) 20%, transparent);
    margin-block: var(--bd-space-2);
    padding-block: var(--bd-space-2);
  }
}

.position {
  color: var(--bd-font-color-dark);
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
  text-align: right;
  width: 2rem;
}

.cover {
  cursor: default;
  flex-shrink: 0;
  width: 2.25rem;
}

.infos {
  display: grid;
  min-width: 0;
}

.name,
.artists {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.artists {
  color: var(--bd-font-color-dark);
  font-size: var(--bd-font-size-sm);
}

/* A line between two albums: the whole strip is the target, not just the line. */
.slot {
  align-items: center;
  background: none;
  border: 0;
  border-radius: var(--bd-radius-sm);
  color: var(--bd-font-color-dark);
  cursor: pointer;
  display: flex;
  font-family: inherit;
  gap: var(--bd-space-2);
  height: 1.5rem;
  padding: 0 var(--bd-space-2);
  width: 100%;

  &::before,
  &::after {
    border-top: 0.1rem dashed currentcolor;
    content: "";
    flex: 1;
    opacity: 0.3;
  }

  &:hover,
  &:focus-visible {
    background: color-mix(in oklab, var(--bd-primary) 20%, transparent);
    color: var(--bd-font-color-light);

    &::before,
    &::after {
      border-top-color: var(--bd-primary);
      border-top-style: solid;
      opacity: 1;
    }
  }

  @media (pointer: coarse) {
    height: 44px;
  }
}

.slot-position {
  font-size: var(--bd-font-size-sm);
}
</style>
