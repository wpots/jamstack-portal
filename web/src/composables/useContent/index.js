import { reactive, computed, onMounted, watch } from 'vue';
import { useStore } from '../../store';
import { useRoute } from 'vue-router';
import { useQuery } from '@vue/apollo-composable';
import { toDomain } from './content.mapper';
import { getProgramPreviewPage } from '@/content/program-preview-data';
import { getHomePageQuery } from './queries/home.graphql';
import { getLayoutComponentsQuery } from './queries/layout.graphql';
import { getTimeTableQuery } from './queries/timeTableBlock.graphql';
import { getProgramPageQuery } from './queries/programPage.graphql';
import { getConcertPageQuery } from './queries/concert.graphql';
import { getRepertoirBlock } from './queries/repertoirBlock.graphql';
import { getRepertoirSongs } from './queries/repertoirSongs.graphql';

export function useContent(id, ctx) {
  const enableQuery = reactive({
    layout: false,
    home: false,
    concert: false,
    timetable: false,
    repertoire: false,
    songs: false,
  });

  const store = useStore();
  const route = ctx?.route || useRoute();

  const slug = route.params.id;
  const layoutName = ctx?.layout || 'default';
  const previewConcertId = route.meta?.previewConcertId;
  const previewProgramPage = getProgramPreviewPage(previewConcertId);
  const showcaseProgramPage = getProgramPreviewPage(slug);

  const { result: homepage } = useQuery(getHomePageQuery, { title: 'Home' }, () => ({
    enabled: enableQuery.home,
  }));

  const { result: layout } = useQuery(getLayoutComponentsQuery, { title: layoutName }, () => ({
    enabled: enableQuery.layout,
  }));

  const { result: concert } = useQuery(getConcertPageQuery, { slug }, () => ({
    enabled: enableQuery.concert,
  }));

  const { result: timetable } = useQuery(getTimeTableQuery, { concertId: slug }, () => ({
    enabled: enableQuery.timetable,
  }));
  const { result: programPage } = useQuery(getProgramPageQuery, { concertId: slug }, () => ({
    enabled: enableQuery.timetable,
    errorPolicy: 'all',
  }));
  const { result: repertoire } = useQuery(getRepertoirBlock, { anchor: 'ons-repertoire' }, () => ({
    enabled: enableQuery.repertoire,
  }));

  const { result: songs, refetch: refetchSongs } = useQuery(getRepertoirSongs, {}, () => ({
    enabled: enableQuery.songs,
  }));

  const fetchSongs = async () => {
    enableQuery.songs = true;
    await refetchSongs();
  };

  const layoutComponents = computed(() => toDomain.mapLayout(layout.value));
  const getHomepage = computed(() => toDomain.mapHomepage(homepage.value));
  const getConcertpage = computed(() => toDomain.mapConcertpage(concert.value));
  const getTimeTable = computed(() => {
    if (previewProgramPage?.programItems?.length) {
      return previewProgramPage;
    }

    const cmsProgramPage = toDomain.mapProgramPage(programPage.value);
    const legacyTimeTable = toDomain.mapTimeTable(timetable.value);

    if (cmsProgramPage?.programItems?.length) {
      return cmsProgramPage;
    }

    if (legacyTimeTable?.programItems?.length) {
      return legacyTimeTable;
    }

    return showcaseProgramPage || legacyTimeTable;
  });
  const getRepertoirePage = computed(() => toDomain.mapRepertoire(repertoire.value));
  const getSongs = computed(() => toDomain.mapSongs(songs.value));
  const sortSongs = (genre) =>
    getSongs.value.filter((song) => song.genre.find((i) => i.genre === genre));

  watch(layoutComponents, () => {
    if (layoutComponents.value?.footer) {
      store.dispatch('content/setLayout', { home: layoutComponents.value });
    }
  });
  const fetchLayout = () => {
    if (!store.state.content.layout) {
      enableQuery.layout = true;
    }
  };

  const getHeader = computed(() => store.getters['content/getHeader']);
  const getFooter = computed(() => store.getters['content/getFooter']);

  onMounted(() => {
    if (id) {
      if (id === 'timetable' && previewProgramPage?.programItems?.length) {
        return;
      }

      enableQuery[id] = true;
    }
    fetchLayout();
  });

  return {
    fetchLayout,
    getHomepage,
    getConcertpage,
    getTimeTable,
    getRepertoirePage,
    fetchSongs,
    sortSongs,
    getSongs,
    getHeader,
    getFooter,
  };
}
