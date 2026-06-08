export interface ArtworkSource {
  spotifyTrackId?: string;
  /** Handmatige override voor nummers die niet op Spotify staan */
  imageUrl?: string;
}

export interface SpotifyTrackArtwork {
  id: string;
  title: string;
  artist: string;
  imageUrl: string;
  albumName?: string;
}
