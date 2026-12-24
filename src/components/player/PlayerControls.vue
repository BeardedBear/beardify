<template>
  <div class="controls" :class="{ 'force-mobile': props.forceMobile }">
    <div class="btns">
      <IconButton
        v-if="!isEpisode"
        :class="{ active: playerStore.currentlyPlaying?.shuffle_state, big: props.forceMobile }"
        :pressed="!!playerStore.currentlyPlaying?.shuffle_state"
        class="control-button shuffle bd-squircle"
        icon="shuffle"
        label="Shuffle"
        @click="playerStore.toggleShuffle()"
      />
      <IconButton
        v-if="!isEpisode"
        :class="{ active: playerStore.currentlyPlaying?.repeat_state !== 'off', big: props.forceMobile }"
        :pressed="playerStore.currentlyPlaying?.repeat_state !== 'off'"
        class="control-button repeat bd-squircle"
        icon="repeat"
        label="Repeat"
        @click="playerStore.toggleRepeat()"
      />
      <IconButton
        v-if="!isEpisode"
        :class="{ big: props.forceMobile }"
        class="control-button previous bd-squircle"
        icon="skip-back"
        label="Previous track"
        @click="playerStore.previous()"
      />
      <!--
        An episode used to lose four controls and gain none, leaving play/pause
        alone: the one gesture a 90-minute listen actually needs — "back up, I
        missed that" — had to be aimed at the seek bar with a mouse.
      -->
      <IconButton
        v-if="isEpisode"
        :class="{ big: props.forceMobile }"
        class="control-button rewind bd-squircle"
        icon="rewind"
        label="Back 15 seconds"
        @click="skip(-SKIP_BACK_MS)"
      />
      <IconButton
        v-if="playerStore.playerState?.paused"
        :class="{ big: props.forceMobile }"
        class="control-button play bd-squircle"
        icon="play"
        label="Play"
        @click="playerStore.play()"
      />
      <IconButton
        v-else
        :class="{ big: props.forceMobile }"
        class="control-button play bd-squircle"
        icon="pause"
        label="Pause"
        @click="playerStore.pause()"
      />
      <IconButton
        v-if="isEpisode"
        :class="{ big: props.forceMobile }"
        class="control-button forward bd-squircle"
        icon="fast-forward"
        label="Forward 30 seconds"
        @click="skip(SKIP_FORWARD_MS)"
      />
      <IconButton
        v-if="!isEpisode"
        :class="{ big: props.forceMobile }"
        class="control-button next bd-squircle"
        icon="skip-forward"
        label="Next track"
        @click="playerStore.next()"
      />
    </div>
    <div class="time bd-font-bold">
      {{ timecode(currentTime) || "00:00" }} /
      {{ timecode(duration) || "00:00" }}
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from "vue";

import { usePlayer } from "@/components/player/PlayerStore";
import IconButton from "@/components/ui/IconButton.vue";
import { usePlaybackClock } from "@/composables/usePlaybackClock";
import { timecode } from "@/helpers/date";
import { isPodcastTrack } from "@/helpers/player";

// The asymmetry is the podcast convention: a short step back, a longer skip forward.
const SKIP_BACK_MS = 15000;
const SKIP_FORWARD_MS = 30000;

const props = defineProps<{ forceMobile?: boolean }>();
const playerStore = usePlayer();
const isEpisode = computed(() => isPodcastTrack(playerStore.playerState?.track_window?.current_track));

function skip(deltaMs: number): void {
  const target = (playerStore.playerState?.position ?? 0) + deltaMs;
  playerStore.seek(Math.min(Math.max(0, target), duration.value ?? target));
}
/*
 * Shared with the seek bar. These two used to count on their own — 1s here,
 * 200ms there — so the number could sit up to 1.5s away from the bar it
 * describes, and a keyboard scrub moved the bar while the number stood still.
 */
const { position: currentTime } = usePlaybackClock();
const duration = computed(() => playerStore.playerState?.duration);
</script>

<style scoped>

.btns {
  align-items: center;
  display: flex;
  gap: var(--bd-space-3);

  /*
   * In the slide-up the row spans the sheet's content width: fixed gaps plus the
   * buttons' own padding came to more than a phone has, and it spilled out on
   * both sides.
   */
  .force-mobile & {
    gap: 0;
    justify-content: space-between;
    width: 100%;
  }
}

.time {
  font-size: var(--bd-font-size-sm);
  font-variant-numeric: tabular-nums;

  @media (--mobile) {
    display: none;
  }

  /* The slide-up shows its times under the seek bar instead. */
  .force-mobile & {
    display: none;
  }
}

.controls {
  align-items: center;
  display: flex;
  flex: 1;
  gap: var(--bd-space-4);
  justify-content: center;
}

.control-button {
  background-color: transparent;
  border: none;
  border-radius: var(--bd-radius-lg);
  color: currentcolor;
  cursor: pointer;
  font-size: var(--bd-font-size-lg);
  line-height: 0;
  opacity: 0.5;
  padding: var(--bd-space-2);

  &.active {
    opacity: 1;
  }

  &:hover {
    background-color: var(--bd-bg-light);
  }

  &:active {
    background-color: var(--bd-bg-lighter);
  }

  &.big {
    font-size: var(--bd-font-size-xl);
  }

  &.play {
    font-size: var(--bd-font-size-xl);
    opacity: 1;

    &:hover {
      background-color: var(--bd-bg-light);
    }

    &:active {
      background-color: var(--bd-bg-lighter);
    }

    &.big {
      font-size: var(--bd-font-size-xl);
      padding: var(--bd-space-2) var(--bd-space-3);
    }

    /*
     * In the slide-up, play is the one action the sheet exists for, so it is
     * the one filled shape. --bd-primary-bg is a tint, not the raw accent:
     * the theme's own text stays legible on it whatever accent the user picked.
     */
    .force-mobile & {
      background-color: var(--bd-primary-bg);
      padding: var(--bd-space-3) var(--bd-space-4);

      &:hover {
        background-color: var(--bd-primary-bg-hover);
      }

      &:active {
        background-color: var(--bd-primary-bg-active);
      }
    }
  }

  &.repeat {
    @media (--mobile) {
      display: none;
    }
  }

  &.shuffle {
    @media (--mobile) {
      display: none;
    }
  }

  &.next,
  &.previous {
    @media (--mobile) {
      display: none;
    }
  }

  /* The 44px touch target is the button itself; padding would only widen the row. */
  .force-mobile &:not(.play) {
    padding: 0;
  }

  /* Force show on mobile when parent adds .force-mobile */
  .force-mobile &.repeat {
    display: inline-flex;

    /* Repeat closes the row, so play sits dead centre between two pairs. */
    order: 1;
  }

  .force-mobile &.shuffle {
    display: inline-flex;
  }

  .force-mobile &.next,
  .force-mobile &.previous {
    display: inline-flex;
  }
}
</style>
