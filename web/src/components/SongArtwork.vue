<template>
  <img
    v-if="artworkUrl"
    :src="artworkUrl"
    :alt="alt"
    :class="className"
    loading="lazy"
  />
</template>

<script lang="ts">
import { computed, defineComponent, PropType } from 'vue';
import type { ArtworkSource } from '@/composables/useContent/artwork.types.ts';
import { useSongArtwork } from '@/composables/useSpotifyArtwork/index.ts';

export default defineComponent({
  name: 'SongArtwork',
  props: {
    sources: {
      type: Array as PropType<ArtworkSource[]>,
      default: () => [],
    },
    alt: {
      type: String,
      default: '',
    },
    className: {
      type: String,
      default: '',
    },
  },
  setup(props) {
    const sourceList = computed(() => props.sources);
    const { artworkUrl } = useSongArtwork(() => sourceList.value);

    return { artworkUrl };
  },
});
</script>
