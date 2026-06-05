<template>
  <li>
    <div class="list-item__content row">
      <div class="list-item__figure col-3">
        <LazyImage
          class="content"
          :srcset="[100]"
          :media="{ landscape: { src: albumArtUrl, alt: song.title } }"
        />
      </div>

      <div class="list-item__details col-9">
        <h3 class="list-item__title">{{ song.title }}</h3>
        <p class="list-item__meta">{{ song.artist }}</p>
      </div>
    </div>
  </li>
</template>
<script>
import { computed } from 'vue';
import { resolveImageUrl } from '@/composables/useContent/resolveImageUrl.ts';
import LazyImage from './LazyImage.vue';

export default {
  components: { LazyImage },
  name: 'RepertoirItem',
  props: {
    song: {
      type: Object,
      default: () => {
        return {};
      },
    },
  },
  setup(props) {
    const albumArtUrl = computed(() => resolveImageUrl(props.song));

    return { albumArtUrl };
  },
};
</script>
