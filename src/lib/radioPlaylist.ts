import {
  getMusicCatalog,
  getPlaylistById,
  getPlaylistsForContext,
  type MusicTrackConfig,
} from '@/lib/musicPlaylists';

export type RadioMood = 'all' | 'romantic' | 'party' | 'chill' | 'sad' | 'energetic' | 'happy' | 'nostalgic' | 'focus' | 'devotional';
export type RadioLanguage = 'all' | 'hindi' | 'punjabi' | 'telugu' | 'tamil' | 'kannada' | 'malayalam' | 'english';

export interface RadioTrack {
  videoId: string;
  title: string;
  artist: string;
  durationSec: number;
  mood: Exclude<RadioMood, 'all'>;
  language: Exclude<RadioLanguage, 'all'>;
  streamUrl?: string;
  playlistId?: string;
  playlistIndex?: number;
}

export const RADIO_MOOD_OPTIONS: Array<{ value: RadioMood; label: string }> = [
  { value: 'all', label: 'All Moods' },
  { value: 'romantic', label: 'Romantic' },
  { value: 'party', label: 'Party & Dance' },
  { value: 'chill', label: 'Chill & Lo-Fi' },
  { value: 'sad', label: 'Soulful & Sad' },
];

export const RADIO_LANGUAGE_OPTIONS: Array<{ value: RadioLanguage; label: string }> = [
  { value: 'all', label: 'All Languages' },
  { value: 'hindi', label: 'Hindi / Bollywood' },
  { value: 'punjabi', label: 'Punjabi' },
  { value: 'telugu', label: 'Telugu' },
  { value: 'english', label: 'English / Lo-Fi' },
];

export const LIVE_AUDIO_STATIONS: RadioTrack[] = [
  {
    videoId: 'BddP6PYo2gs',
    title: 'Mixify Hindi Hits',
    artist: 'Live Hindi · Latest Bollywood',
    durationSec: 0,
    mood: 'energetic',
    language: 'hindi',
    streamUrl: 'https://server.mixify.in/listen/new_hits/radio.mp3',
  },
  {
    videoId: 'BddP6PYo2gs',
    title: "Mixify 90's Hits",
    artist: 'Live Hindi · 90s Classics',
    durationSec: 0,
    mood: 'nostalgic',
    language: 'hindi',
    streamUrl: 'https://server.mixify.in/listen/listen/radio.mp3',
  },
  {
    videoId: 'BddP6PYo2gs',
    title: 'Mixify Evergreen Hits',
    artist: 'Live Hindi · Retro Melodies',
    durationSec: 0,
    mood: 'romantic',
    language: 'hindi',
    streamUrl: 'https://server.mixify.in/listen/evergreen/radio.mp3',
  },
  {
    videoId: 'jfKfPfyJRdk',
    title: 'AP9FM Telugu',
    artist: 'Live Telugu · 24/7 Hits',
    durationSec: 0,
    mood: 'romantic',
    language: 'telugu',
    streamUrl: 'https://stream.ap9fm.in/radio/8000/radio.mp3',
  },
  {
    videoId: 'jfKfPfyJRdk',
    title: 'Mixify English Hits',
    artist: 'Live English · Pop & Chart Hits',
    durationSec: 0,
    mood: 'party',
    language: 'english',
    streamUrl: 'https://server.mixify.in/listen/english/radio.mp3',
  },
  {
    videoId: 'jfKfPfyJRdk',
    title: 'Chill Ambient Radio',
    artist: 'SomaFM · Lo-Fi & Beats',
    durationSec: 0,
    mood: 'chill',
    language: 'english',
    streamUrl: 'https://ice1.somafm.com/groovesalad-128-mp3',
  },
];

function mapConfigTrack(
  track: MusicTrackConfig,
  mood: Exclude<RadioMood, 'all'>,
  language: Exclude<RadioLanguage, 'all'>
): RadioTrack {
  return {
    videoId: track.id,
    title: track.title,
    artist: track.artist,
    durationSec: track.durationSec ?? 0,
    mood,
    language,
    ...(track.streamUrl ? { streamUrl: track.streamUrl } : {}),
  };
}

function buildDeduplicatedCatalogTracks(): RadioTrack[] {
  const catalog = getMusicCatalog();
  const seen = new Set<string>();
  const tracks: RadioTrack[] = [];
  for (const pl of catalog.playlists) {
    const primaryMood = (pl.moods[0]?.toLowerCase() || 'chill') as Exclude<RadioMood, 'all'>;
    const primaryLang = (pl.language[0]?.toLowerCase() || 'hindi') as Exclude<RadioLanguage, 'all'>;
    for (const tr of pl.tracks) {
      if (seen.has(tr.id)) continue;
      seen.add(tr.id);
      tracks.push(mapConfigTrack(tr, primaryMood, primaryLang));
    }
    if (pl.tracks.length === 0 && pl.youtubePlaylistId) {
      tracks.push({
        videoId: 'jfKfPfyJRdk',
        title: pl.name,
        artist: pl.description || 'Official YouTube Playlist',
        durationSec: 0,
        mood: primaryMood,
        language: primaryLang,
        playlistId: pl.youtubePlaylistId,
        playlistIndex: Math.floor(Math.random() * 12),
      });
    }
  }
  return tracks.length > 0 ? tracks : LIVE_AUDIO_STATIONS;
}

// Derived from src/config/musicPlaylists.json (single source of truth)
export const BOLLYWOOD_TOP_PLAYLIST: RadioTrack[] = buildDeduplicatedCatalogTracks();

export function getTracksForPlaylistId(playlistId: string): RadioTrack[] {
  const pl = getPlaylistById(playlistId);
  if (!pl) return BOLLYWOOD_TOP_PLAYLIST;
  const primaryMood = (pl.moods[0]?.toLowerCase() || 'chill') as Exclude<RadioMood, 'all'>;
  const primaryLang = (pl.language[0]?.toLowerCase() || 'hindi') as Exclude<RadioLanguage, 'all'>;
  if (pl.tracks.length === 0 && pl.youtubePlaylistId) {
    return [
      {
        videoId: 'jfKfPfyJRdk',
        title: pl.name,
        artist: pl.description || 'Official YouTube Playlist',
        durationSec: 0,
        mood: primaryMood,
        language: primaryLang,
      },
    ];
  }
  return pl.tracks.map(t => mapConfigTrack(t, primaryMood, primaryLang));
}

function fisherYatesShuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function buildShuffledRadioQueue(
  tracks: RadioTrack[] = BOLLYWOOD_TOP_PLAYLIST,
  avoidFirstVideoId?: string | null
): RadioTrack[] {
  // Deduplicate by (playlistId + playlistIndex) when playlist-backed, or normalized videoId
  const uniqueMap = new Map<string, RadioTrack>();
  for (const tr of tracks) {
    const key = tr.playlistId ? `pl:${tr.playlistId}:${tr.playlistIndex ?? 0}` : tr.videoId.trim();
    if (key && !uniqueMap.has(key)) uniqueMap.set(key, tr);
  }
  const copy = fisherYatesShuffle([...uniqueMap.values()]);
  if (avoidFirstVideoId && copy.length > 1 && (copy[0].playlistId || copy[0].videoId) === avoidFirstVideoId) {
    const swapIdx = 1 + Math.floor(Math.random() * (copy.length - 1));
    [copy[0], copy[swapIdx]] = [copy[swapIdx], copy[0]];
  }
  return copy;
}

export function buildShuffledPlaylistQueue(
  context: 'room' | 'personal',
  mood: RadioMood,
  language: RadioLanguage,
  avoidFirstPlaylistId?: string | null
): RadioTrack[] {
  let matching = getPlaylistsForContext(context, {
    mood: mood === 'all' ? undefined : mood,
    language: language === 'all' ? undefined : language,
  }).filter(pl => Boolean(pl.youtubePlaylistId) || pl.tracks.length > 0);

  if (matching.length === 0 && language !== 'all') {
    matching = getPlaylistsForContext(context, { language }).filter(
      pl => Boolean(pl.youtubePlaylistId) || pl.tracks.length > 0
    );
  }
  if (matching.length === 0) {
    matching = getPlaylistsForContext(context).filter(pl => Boolean(pl.youtubePlaylistId) || pl.tracks.length > 0);
  }

  if (matching.length === 0) {
    return buildFilteredRadioQueue(mood, language);
  }

  // Build interleaved slots across matching playlists and their songs so playback shuffles
  // both between playlists and across song positions within each playlist.
  const slots: RadioTrack[] = [];
  const slotsPerPlaylist = matching.length > 1 ? 3 : 1;

  for (const pl of matching) {
    const pMood = (pl.moods[0]?.toLowerCase() || 'chill') as Exclude<RadioMood, 'all'>;
    const pLang = (pl.language[0]?.toLowerCase() || 'hindi') as Exclude<RadioLanguage, 'all'>;
    if (pl.tracks.length > 0) {
      for (const tr of pl.tracks) {
        slots.push(mapConfigTrack(tr, pMood, pLang));
      }
    }
    if (pl.youtubePlaylistId) {
      const pickedIndices = fisherYatesShuffle(Array.from({ length: 24 }, (_, idx) => idx)).slice(0, slotsPerPlaylist);
      for (const pIdx of pickedIndices) {
        slots.push({
          videoId: 'jfKfPfyJRdk',
          title: pl.name,
          artist: pl.description || 'Official YouTube Playlist',
          durationSec: 0,
          mood: pMood,
          language: pLang,
          playlistId: pl.youtubePlaylistId,
          playlistIndex: pIdx,
        });
      }
    }
  }

  const shuffled = fisherYatesShuffle(slots);
  // Avoid two consecutive slots from the exact same playlist when multiple playlists exist
  if (matching.length > 1) {
    for (let i = 1; i < shuffled.length; i += 1) {
      if (shuffled[i].playlistId && shuffled[i].playlistId === shuffled[i - 1].playlistId) {
        const swapIdx = shuffled.findIndex(
          (cand, idx) => idx > i && cand.playlistId !== shuffled[i - 1].playlistId
        );
        if (swapIdx !== -1) {
          [shuffled[i], shuffled[swapIdx]] = [shuffled[swapIdx], shuffled[i]];
        }
      }
    }
  }

  if (avoidFirstPlaylistId && shuffled.length > 1 && shuffled[0].playlistId === avoidFirstPlaylistId) {
    const swapIdx = shuffled.findIndex(cand => cand.playlistId !== avoidFirstPlaylistId);
    if (swapIdx > 0) {
      [shuffled[0], shuffled[swapIdx]] = [shuffled[swapIdx], shuffled[0]];
    }
  }

  return shuffled;
}

export function buildFilteredRadioQueue(mood: RadioMood, language: RadioLanguage): RadioTrack[] {
  const matchingPlaylists = getPlaylistsForContext('personal', {
    mood: mood === 'all' ? undefined : mood,
    language: language === 'all' ? undefined : language,
  });

  const matchedTracks: RadioTrack[] = [];
  const seen = new Set<string>();
  for (const pl of matchingPlaylists) {
    const pMood = (pl.moods[0]?.toLowerCase() || 'chill') as Exclude<RadioMood, 'all'>;
    const pLang = (pl.language[0]?.toLowerCase() || 'hindi') as Exclude<RadioLanguage, 'all'>;
    for (const tr of pl.tracks) {
      if (!seen.has(tr.id)) {
        seen.add(tr.id);
        matchedTracks.push(mapConfigTrack(tr, pMood, pLang));
      }
    }
  }

  const matchedStreams = LIVE_AUDIO_STATIONS.filter(
    s => (mood === 'all' || s.mood === mood) && (language === 'all' || s.language === language)
  );

  if (matchedTracks.length === 0 && matchedStreams.length === 0) {
    return [...LIVE_AUDIO_STATIONS, ...buildShuffledRadioQueue(BOLLYWOOD_TOP_PLAYLIST)];
  }
  return [...matchedStreams, ...buildShuffledRadioQueue(matchedTracks)];
}
