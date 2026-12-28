export const REACTION_EMOJIS = ['❤️', '😂', '🔥', '👀', '👏'] as const;

const DRAFTS_STORAGE_KEY = 'goszip-drafts-v1';
const MUTED_CHATS_KEY = 'goszip-muted-chats-v1';

export function getChatDraft(chatKey: string): string {
  if (typeof window === 'undefined' || !chatKey) return '';
  try {
    const raw = window.localStorage.getItem(DRAFTS_STORAGE_KEY);
    if (!raw) return '';
    const map = JSON.parse(raw) as Record<string, string>;
    return typeof map[chatKey] === 'string' ? map[chatKey] : '';
  } catch {
    return '';
  }
}

export function setChatDraft(chatKey: string, text: string): void {
  if (typeof window === 'undefined' || !chatKey) return;
  try {
    const raw = window.localStorage.getItem(DRAFTS_STORAGE_KEY);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (!text.trim()) {
      delete map[chatKey];
    } else {
      map[chatKey] = text.slice(0, 2000);
      const keys = Object.keys(map);
      if (keys.length > 25) {
        for (const oldKey of keys.slice(0, keys.length - 25)) {
          delete map[oldKey];
        }
      }
    }
    window.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getMutedChatKeys(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(MUTED_CHATS_KEY);
    if (!raw) return new Set();
    const list = JSON.parse(raw);
    return Array.isArray(list) ? new Set(list.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function toggleMutedChatKey(chatKey: string): boolean {
  if (typeof window === 'undefined' || !chatKey) return false;
  const current = getMutedChatKeys();
  const nextMuted = !current.has(chatKey);
  if (nextMuted) current.add(chatKey);
  else current.delete(chatKey);
  try {
    window.localStorage.setItem(MUTED_CHATS_KEY, JSON.stringify([...current].slice(-50)));
  } catch {
    // Ignore storage errors
  }
  return nextMuted;
}

export type SlashCommandResult =
  | { kind: 'text'; text: string }
  | { kind: 'game'; game: 'dice' | 'coin' }
  | { kind: 'anon'; text: string }
  | { kind: 'effect'; effect: string }
  | null;

export function parseSlashCommand(raw: string, inRoom: boolean): SlashCommandResult {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return null;
  const spaceIdx = trimmed.indexOf(' ');
  const cmd = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  const rest = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

  if (cmd === '/shrug') {
    return { kind: 'text', text: rest ? `${rest} ¯\\_(ツ)_/¯` : '¯\\_(ツ)_/¯' };
  }
  if (cmd === '/roll') {
    return { kind: 'game', game: 'dice' };
  }
  if (cmd === '/coin' || cmd === '/flip') {
    return { kind: 'game', game: inRoom ? 'dice' : 'coin' };
  }
  if (cmd === '/anon' && inRoom) {
    return { kind: 'anon', text: rest };
  }
  if (!inRoom) {
    if (cmd === '/love') return { kind: 'effect', effect: '❤️' };
    if (cmd === '/celebrate') return { kind: 'effect', effect: '🎉' };
    if (cmd === '/fire') return { kind: 'effect', effect: '🔥' };
  }
  return null;
}
