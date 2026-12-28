import { z } from 'zod';
import rawCatalog from '../config/musicPlaylists.json' with { type: 'json' };

export const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

export const MUSIC_MOOD_OPTIONS = [
  { id: 'romantic', label: 'Romantic', emoji: '❤️' },
  { id: 'happy', label: 'Happy', emoji: '😊' },
  { id: 'sad', label: 'Sad', emoji: '💔' },
  { id: 'energetic', label: 'Energetic', emoji: '⚡' },
  { id: 'party', label: 'Party', emoji: '🪩' },
  { id: 'chill', label: 'Chill', emoji: '🌙' },
  { id: 'nostalgic', label: 'Nostalgic', emoji: '✨' },
  { id: 'devotional', label: 'Devotional', emoji: '🪷' },
  { id: 'focus', label: 'Focus', emoji: '🎧' },
] as const;

export const MUSIC_LANGUAGE_OPTIONS = [
  'Hindi',
  'Telugu',
  'Tamil',
  'Kannada',
  'Malayalam',
  'Punjabi',
  'English',
] as const;

export type MusicContextKind = 'room' | 'personal';

const TrackSchema = z.object({
  id: z.string().trim().regex(YOUTUBE_ID_RE, 'Track id must be a valid 11-character YouTube video ID'),
  title: z.string().trim().min(1).max(160),
  artist: z.string().trim().min(1).max(160),
  durationSec: z.number().int().min(0).max(86400).optional().default(0),
  streamUrl: z.string().url().optional(),
});

const CategorySchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(200).optional().default(''),
  icon: z.string().trim().max(40).optional().default('music'),
});

const PlaylistSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(220).optional().default(''),
  category: z.string().trim().min(1).max(64),
  language: z.array(z.string().trim().min(1)).min(1),
  moods: z.array(z.string().trim().min(1)).min(1),
  contexts: z.array(z.enum(['room', 'personal'])).min(1),
  enabled: z.boolean().default(true),
  shuffle: z.boolean().default(true),
  order: z.number().int().optional().default(999),
  coverImage: z.string().url().optional(),
  tags: z.array(z.string().trim().min(1)).optional().default([]),
  youtubePlaylistId: z.string().trim().min(8).max(80).optional(),
  tracks: z.array(TrackSchema).optional().default([]),
});

const CatalogSchema = z.object({
  version: z.number().int().min(1),
  defaultLanguage: z.string().trim().min(1),
  defaultPlaylistId: z.string().trim().min(1),
  categories: z.array(CategorySchema).min(1),
  playlists: z.array(PlaylistSchema),
});

export type MusicTrackConfig = z.infer<typeof TrackSchema>;
export type MusicCategoryConfig = z.infer<typeof CategorySchema>;
export type MusicPlaylistConfig = z.infer<typeof PlaylistSchema>;
export type MusicCatalogConfig = z.infer<typeof CatalogSchema>;

export function validateMusicPlaylistConfig(input: unknown): MusicCatalogConfig {
  const parsed = CatalogSchema.parse(input);
  const seenPlaylistIds = new Set<string>();
  const validPlaylists: MusicPlaylistConfig[] = [];

  for (const pl of parsed.playlists) {
    const normalizedId = pl.id.toLowerCase();
    if (seenPlaylistIds.has(normalizedId)) {
      throw new Error(`Duplicate playlist id "${pl.id}" in musicPlaylists.json`);
    }
    seenPlaylistIds.add(normalizedId);

    const seenTrackIds = new Set<string>();
    for (const track of pl.tracks) {
      if (seenTrackIds.has(track.id)) {
        throw new Error(`Duplicate track id "${track.id}" in playlist "${pl.id}"`);
      }
      seenTrackIds.add(track.id);
    }

    if (pl.enabled && (pl.tracks.length > 0 || Boolean(pl.youtubePlaylistId))) {
      validPlaylists.push(pl);
    }
  }

  validPlaylists.sort((a, b) => a.order - b.order);

  return {
    ...parsed,
    playlists: validPlaylists,
  };
}

let cachedCatalog: MusicCatalogConfig | null = null;

export function getMusicCatalog(): MusicCatalogConfig {
  if (!cachedCatalog) {
    cachedCatalog = validateMusicPlaylistConfig(rawCatalog);
  }
  return cachedCatalog;
}

export function getPlaylistById(playlistId: string): MusicPlaylistConfig | null {
  const catalog = getMusicCatalog();
  return catalog.playlists.find(p => p.id === playlistId) ?? null;
}

export function getPlaylistsForContext(
  context: MusicContextKind,
  filters?: { mood?: string; language?: string; category?: string }
): MusicPlaylistConfig[] {
  const catalog = getMusicCatalog();
  const moodFilter = filters?.mood && filters.mood !== 'all' ? filters.mood.toLowerCase() : '';
  const langFilter = filters?.language && filters.language !== 'all' ? filters.language.toLowerCase() : '';
  const catFilter = filters?.category && filters.category !== 'all' ? filters.category.toLowerCase() : '';

  return catalog.playlists.filter(pl => {
    if (!pl.contexts.includes(context)) return false;
    if (moodFilter && !pl.moods.some(m => m.toLowerCase() === moodFilter)) return false;
    if (langFilter && !pl.language.some(l => l.toLowerCase() === langFilter)) return false;
    if (catFilter && pl.category.toLowerCase() !== catFilter) return false;
    return true;
  });
}
