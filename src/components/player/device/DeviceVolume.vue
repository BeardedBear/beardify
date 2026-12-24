<template>
  <div :class="['volume-wrapper', { 'force-visible': forceMobile }]">
    <div ref="refVolume" class="volume bd-font-bold" @mouseleave="onLeave" @mousemove="onMove">
      <div :style="{ width: currentSliderPercent + '%' }" class="cursor" />
      <div :style="{ width: wedgePercent + '%' }" class="hover">
        <div class="perc">
          {{ wedgeVolume + "%" }}
        </div>
      </div>
      <!--
        The wedge above is painted by divs and a clip-path, so the control that
        actually handles input is a real range sitting invisibly on top of it.
        That buys arrow keys, Home/End, drag, and a correct announced value from
        the platform, none of which the old click-on-a-div version had.
      -->
      <input
        :value="sliderPercent"
        :aria-valuetext="`${announcedVolume}%`"
        aria-label="Volume"
        class="range"
        max="100"
        min="0"
        step="1"
        type="range"
        @change="onCommit"
        @input="onScrub"
      />
    </div>
    <!-- The wedge's own % only shows on hover, which touch never produces. -->
    <span v-if="forceMobile" class="value bd-font-bold" aria-hidden="true">{{ announcedVolume }}%</span>
    <IconButton
      v-if="!forceMobile"
      class="mute"
      :icon="isMuted ? 'volume-x' : 'volume-2'"
      :label="isMuted ? 'Unmute' : 'Mute'"
      :pressed="isMuted"
      @click="toggleMute"
    />
  </div>
</template>

<script lang="ts" setup>
import { computed, onMounted, ref, watch } from "vue";

import { NotificationType } from "@/@types/Notification";
import { usePlayer } from "@/components/player/PlayerStore";
import IconButton from "@/components/ui/IconButton.vue";
import { notification } from "@/helpers/notifications";
import { clamp, sliderPercentToVolume, volumeToSliderPercent } from "@/helpers/volume";

defineProps<{ forceMobile?: boolean }>();

const refVolume = ref<HTMLDivElement | null>(null);

/*
 * Deux positions, et elles doivent rester distinctes. `sliderPercent` est la
 * valeur que porte le <input type="range"> ; `hoverPercent` n'est que l'aperçu
 * sous le curseur.
 *
 * Les deux n'en faisaient qu'une : `onMove` écrivait dans `sliderPercent`, lié à
 * `:value`, donc au moment du clic l'input portait déjà la valeur du pixel visé.
 * Un range qui reçoit la valeur qu'il a déjà n'émet ni `input` ni `change` — le
 * clic ne réglait rien, sauf quand l'arrondi de `onMove` et celui du range
 * tombaient à un cran d'écart.
 */
const sliderPercent = ref<number>(0);
const hoverPercent = ref<null | number>(null);

/* Le coin peint suit le curseur au survol, la valeur de l'input sinon. */
const wedgePercent = computed<number>(() => hoverPercent.value ?? sliderPercent.value);
const wedgeVolume = computed<number>(() => sliderPercentToVolume(wedgePercent.value));

/* Ce qu'annonce le lecteur d'écran : la valeur réglée, jamais celle survolée. */
const announcedVolume = computed<number>(() => sliderPercentToVolume(sliderPercent.value));
const currentSliderPercent = computed<number>(() =>
  volumeToSliderPercent(playerStore.devices.activeDevice.volume_percent ?? 0),
);
const playerStore = usePlayer();
const previousVolume = ref<null | number>(null);
const oldDeviceVolume = ref<null | number>(null);
const currentDeviceVolume = computed(() => playerStore.devices.activeDevice.volume_percent ?? 0);
const isMuted = computed(() => playerStore.devices.activeDevice.volume_percent === 0);

// Ensure slider follows current device volume when device changes
onMounted(() => {
  sliderPercent.value = volumeToSliderPercent(playerStore.devices.activeDevice.volume_percent ?? 0);
});

/*
 * Snaps the slider back onto the device volume, unless it already sits on a
 * position that produces it. The gamma curve is not round-trip exact once both
 * ends are integers — a click at 10% stores volume 2, which maps back to 11% —
 * so resyncing unconditionally nudged the bar away from the pixel just clicked.
 */
function syncSliderToDevice(): void {
  const volume = currentDeviceVolume.value;

  if (sliderPercentToVolume(sliderPercent.value) === volume) return;
  sliderPercent.value = volumeToSliderPercent(volume);
}

// If volume changes externally, update the slider
watch(() => playerStore.devices.activeDevice.volume_percent, syncSliderToDevice);

// The request goes out once the value settles, so a drag across the bar is one
// call to Spotify instead of one per pixel.
async function onCommit(e: Event): Promise<void> {
  sliderPercent.value = Number((e.target as HTMLInputElement).value);
  await setVolumeOptimistic(sliderPercentToVolume(sliderPercent.value));
}

function onLeave(): void {
  hoverPercent.value = null;
  syncSliderToDevice();
}

function onMove(e: MouseEvent): void {
  const el = refVolume.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const pos = clamp(((e.clientX - rect.left) / rect.width) * 100);
  hoverPercent.value = Math.round(pos);
}

// Dragging and arrow keys meanwhile only move the painted wedge.
function onScrub(e: Event): void {
  sliderPercent.value = Number((e.target as HTMLInputElement).value);
  // Au clavier il n'y a pas de curseur : le coin doit suivre l'input.
  hoverPercent.value = null;
}

/**
 * Set device volume with optimistic UI update and error revert.
 */
async function setVolumeOptimistic(volume: number): Promise<void> {
  oldDeviceVolume.value = currentDeviceVolume.value ?? 0;
  playerStore.devices.activeDevice.volume_percent = volume; // optimistic
  try {
    await playerStore.setVolume(volume);
  } catch (err: any) {
    if (import.meta.env.DEV) console.error("Failed to set volume:", err);
    // revert UI on failure
    if (oldDeviceVolume.value !== null) {
      playerStore.devices.activeDevice.volume_percent = oldDeviceVolume.value;
    }
    notification({ msg: "Unable to set the volume", type: NotificationType.Error });
  } finally {
    oldDeviceVolume.value = null;
  }
}

// No try/catch here: setVolumeOptimistic already reverts and notifies, and
// never rethrows, so a second copy of that handling could not fire.
async function toggleMute(): Promise<void> {
  const current = playerStore.devices.activeDevice.volume_percent ?? 0;

  if (current === 0) {
    // unmute
    const to = previousVolume.value ?? 50;
    previousVolume.value = null;
    await setVolumeOptimistic(to);
  } else {
    // mute
    previousVolume.value = current;
    await setVolumeOptimistic(0);
  }
}
</script>

<style scoped>

.mute {
  background-color: transparent;
  border: 0;
  color: var(--bd-font-color);
  cursor: pointer;
  opacity: 0.5;
  padding: var(--bd-space-2);

  &:hover {
    opacity: 1;
  }
}

.volume-wrapper {
  align-items: center;
  display: flex;
  gap: var(--bd-space-4);

  &.force-visible {
    gap: var(--bd-space-2);
  }

  @media (--mobile) {
    display: none;

    /* In the slide-up the volume takes its own full-width line. */
    &.force-visible {
      display: flex;
      flex: 1 0 100%;
      gap: var(--bd-space-3);
    }
  }
}

.value {
  font-size: var(--bd-font-size-sm);
  font-variant-numeric: tabular-nums;
  min-width: 4ch;
  text-align: right;
}

.volume {
  background-color: var(--bd-bg-light);
  cursor: pointer;
  display: inline-block;
  font-size: var(--bd-font-size-sm);
  height: 1.7rem;
  position: relative;
  width: 6rem;

  /* Only the slide-up shows it at this size, and there it fills its line. */
  @media (--mobile) {
    flex: 1;
  }

  &::before {
    background-color: var(--bd-bg);
    clip-path: polygon(-10% -10%, 0 82%, 100% 0);
    content: "";
    inset: -0.1rem;
    position: absolute;
    z-index: 9;
  }

  .cursor {
    background-color: var(--bd-primary);
    bottom: 0;
    left: 0;
    position: absolute;
    top: 0;
  }

  .perc {
    pointer-events: none;
    position: absolute;
    right: 0;
    top: -1.2rem;
    transform: translateX(50%);
    z-index: 999;
  }

  .hover {
    background-color: var(--bd-primary-light);
    bottom: 0;
    left: 0;
    opacity: 0;
    pointer-events: none;
    position: absolute;
    top: 0;
  }

  .range {
    appearance: none;
    background: transparent;
    cursor: pointer;
    height: 100%;
    inset: 0;
    margin: 0;
    opacity: 0;
    position: absolute;
    width: 100%;
    z-index: 10;

    /* The wedge is 1.7rem tall; a finger gets 44px, centred on it, without growing the drawing. */
    @media (pointer: coarse) {
      height: auto;
      inset: calc(50% - 22px) 0;
    }
  }

  /*
   * A range spreads its value over the track minus one thumb width, so a click
   * lands up to half a thumb (~8px of a 96px bar) off the pixel it hit — and
   * the wedge, which follows the pointer exactly, made the gap obvious. A
   * zero-width thumb maps the value linearly across the whole bar. Nothing is
   * lost visually: the position is painted by `.cursor` and `.hover`.
   */
  .range::-webkit-slider-thumb {
    appearance: none;
    height: 100%;
    width: 0;
  }

  .range::-moz-range-thumb {
    border: 0;
    height: 100%;
    width: 0;
  }

  &:hover {
    .hover {
      opacity: 0.7;
    }
  }

  /*
   * The range itself is transparent, so its focus ring would be too. Draw it on
   * the wedge instead — otherwise tabbing to the volume lands on nothing
   * visible.
   */
  &:has(.range:focus-visible) {
    outline: 2px solid var(--bd-primary);
    outline-offset: 2px;

    .hover {
      opacity: 0.7;
    }
  }
}
</style>
