import { CollectionRankingMode } from "@/helpers/collectionOptions";
import { AlbumGroup } from "@/helpers/groupAlbumVariants";

import { Track, TrackSimplified } from "./Track";

export interface Dialog {
  albumGroup?: AlbumGroup;
  albumId?: string;
  isClosing: boolean;
  playlistId?: string;
  show: boolean;
  track?: Spotify.Track | Track | TrackSimplified;
  type: DialogType;
}

export type DialogType
  = | "addalbum"
    | "addSong"
    | "albumVariants"
    | "artistOptions"
    | "createCollection"
    | "createPlaylist"
    | "editPlaylist"
    | "moveAlbum"
    | "playlistOptions"
    | "releaseFilters"
    | "search"
    | "shareCollection"
    | "widevine"
    | null;

export interface UpdatePlaylistValues {
  collaborative: boolean;
  description: string;
  name: string;
  public: boolean;
  rankingMode: CollectionRankingMode;
}
