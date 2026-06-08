<template>
  <li>
    <div class="list-item__content row">
      <div class="list-item__figure col-3">
        <SongArtwork
          class="content song-artwork"
          :sources="[song]"
          :alt="song.title"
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
import SongArtwork from './SongArtwork.vue';

export default {
  components: { SongArtwork },
  name: 'RepertoirItem',
  props: {
    song: {
      type: Object,
      default: () => {
        return {};
      },
    },
  },
};
</script>
<style scoped>
.song-artwork {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
}
</style>
