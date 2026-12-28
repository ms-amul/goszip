import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getMusicCatalog,
  getPlaylistsForContext,
  validateMusicPlaylistConfig,
} from '@/lib/musicPlaylists';

test('loads centralized musicPlaylists.json catalog cleanly', () => {
  const catalog = getMusicCatalog();
  assert.ok(catalog.version >= 1);
  assert.ok(catalog.playlists.length >= 6);
  assert.ok(getPlaylistsForContext('room').length >= 2);
  assert.ok(getPlaylistsForContext('personal').length >= 2);
});

test('rejects duplicate playlist IDs and duplicate track IDs', () => {
  assert.throws(() =>
    validateMusicPlaylistConfig({
      version: 1,
      defaultLanguage: 'Hindi',
      defaultPlaylistId: 'p1',
      categories: [{ id: 'c1', name: 'Cat' }],
      playlists: [
        {
          id: 'p1',
          name: 'One',
          category: 'c1',
          language: ['Hindi'],
          moods: ['romantic'],
          contexts: ['room'],
          tracks: [{ id: 'BddP6PYo2gs', title: 'A', artist: 'B' }],
        },
        {
          id: 'p1',
          name: 'Two',
          category: 'c1',
          language: ['Hindi'],
          moods: ['romantic'],
          contexts: ['room'],
          tracks: [{ id: 'Umqb9KENgmk', title: 'C', artist: 'D' }],
        },
      ],
    })
  );

  assert.throws(() =>
    validateMusicPlaylistConfig({
      version: 1,
      defaultLanguage: 'Hindi',
      defaultPlaylistId: 'p1',
      categories: [{ id: 'c1', name: 'Cat' }],
      playlists: [
        {
          id: 'p1',
          name: 'Dup Track',
          category: 'c1',
          language: ['Hindi'],
          moods: ['romantic'],
          contexts: ['room'],
          tracks: [
            { id: 'BddP6PYo2gs', title: 'A', artist: 'B' },
            { id: 'BddP6PYo2gs', title: 'A2', artist: 'B' },
          ],
        },
      ],
    })
  );
});

test('filters disabled and empty playlists gracefully and supports mood/language filtering', () => {
  const validated = validateMusicPlaylistConfig({
    version: 1,
    defaultLanguage: 'Hindi',
    defaultPlaylistId: 'p-active',
    categories: [{ id: 'c1', name: 'Cat' }],
    playlists: [
      {
        id: 'p-disabled',
        name: 'Disabled',
        category: 'c1',
        language: ['Hindi'],
        moods: ['party'],
        contexts: ['room'],
        enabled: false,
        tracks: [{ id: 'BddP6PYo2gs', title: 'A', artist: 'B' }],
      },
      {
        id: 'p-empty',
        name: 'Empty',
        category: 'c1',
        language: ['Hindi'],
        moods: ['party'],
        contexts: ['room'],
        enabled: true,
        tracks: [],
      },
      {
        id: 'p-active',
        name: 'Active',
        category: 'c1',
        language: ['Hindi'],
        moods: ['party'],
        contexts: ['room'],
        enabled: true,
        tracks: [{ id: 'BddP6PYo2gs', title: 'A', artist: 'B' }],
      },
    ],
  });

  assert.equal(validated.playlists.length, 1);
  assert.equal(validated.playlists[0].id, 'p-active');

  const teluguRomantic = getPlaylistsForContext('personal', { mood: 'romantic', language: 'Telugu' });
  assert.ok(teluguRomantic.length >= 1);
});

test('accepts official youtubePlaylistId without manual track list', () => {
  const validated = validateMusicPlaylistConfig({
    version: 1,
    defaultLanguage: 'Hindi',
    defaultPlaylistId: 'yt-official',
    categories: [{ id: 'c1', name: 'Cat' }],
    playlists: [
      {
        id: 'yt-official',
        name: 'Official YT Hitlist',
        category: 'c1',
        language: ['Hindi'],
        moods: ['party'],
        contexts: ['room', 'personal'],
        enabled: true,
        youtubePlaylistId: 'PL4fGSI1pDJn60r0nQqs6TqP-Tq6238bV9',
      },
    ],
  });

  assert.equal(validated.playlists.length, 1);
  assert.equal(validated.playlists[0].youtubePlaylistId, 'PL4fGSI1pDJn60r0nQqs6TqP-Tq6238bV9');
});
