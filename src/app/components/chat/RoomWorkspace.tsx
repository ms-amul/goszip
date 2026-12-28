'use client';

import { useMemo, useState, type ReactNode, type RefObject } from 'react';
import dynamic from 'next/dynamic';
import { Cake, Menu, MessageCircle, Radio, Sparkles, X } from 'lucide-react';
import type { ChatroomUser } from '@/app/components/AuthPanel';
import SmartImage from '@/app/components/SmartImage';
import { hasAdminAccess } from '@/lib/badges';
import { dismissIcebreaker, getDailyIcebreaker, isIcebreakerDismissed } from '@/lib/chatClientExtras';
import type { ReplyQuote } from '@/lib/reply';
import type { SidebarWeatherPreset } from '@/lib/siteTheme';
import { MessageThreadSkeleton } from './ChatSkeletons';
import MessageThread, { TypingIndicator } from './MessageThread';
import { RoomGlyph, type ChatMessage, type ChatRoomInfo, type Contact, type LiveMedia, type SharedYouTube } from './types';

const SidebarWeatherBackdrop = dynamic(() => import('./SidebarWeatherBackdrop'), { ssr: false });

interface RoomWorkspaceProps {
  selectedRoom: ChatRoomInfo;
  hasOverlayChat: boolean;
  user: ChatroomUser;
  contacts: Contact[];
  messages: ChatMessage[];
  upcomingBirthdays: Array<{ contact: Contact; next: Date; days: number }>;
  historyLoading: boolean;
  activeTypers: string[];
  recordingNames?: string[];
  messageError: string;
  selectedMessageId: string | null;
  replyTarget: ReplyQuote | null;
  deletingMessageId: string | null;
  activeAudioId: string | null;
  radioActive?: boolean;
  onToggleRadio?: () => void;
  onAnswerIcebreaker?: (prompt: string) => void;
  reactionsByMessageId?: Record<string, Record<string, string[]>>;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  messageListRef?: RefObject<HTMLDivElement | null>;
  bottomRef?: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  onOpenBirthdays: () => void;
  onOpenSidebar?: () => void;
  chatBackground?: { url: string; isCustom: boolean };
  weatherPreset?: SidebarWeatherPreset;
  onOpenRoomSettings: (room: ChatRoomInfo) => void;
  onOpenConversation: (contact: Contact) => void;
  onSelectMessage: (updater: (current: string | null) => string | null) => void;
  onReplyToMessage: (reply: ReplyQuote) => void;
  onDeleteMessage: (message: ChatMessage) => void;
  onReportMessage?: (message: ChatMessage) => void;
  onOpenProfile: (userId: string) => void;
  onTagUser: (username: string) => void;
  onPreviewYouTube: (video: SharedYouTube) => void;
  onExpandMedia: (media: LiveMedia) => void;
  onActivateAudio: (messageId: string) => void;
  onGameMove?: (messageId: string, move: Record<string, unknown>) => Promise<void> | void;
  onAutoDeleteGame?: (messageId: string) => void;
  notificationBell?: ReactNode;
  hasNotifications?: boolean;
  composer: ReactNode;
}

export default function RoomWorkspace({
  selectedRoom,
  hasOverlayChat,
  user,
  contacts,
  messages,
  upcomingBirthdays,
  historyLoading,
  activeTypers,
  recordingNames = [],
  messageError,
  selectedMessageId,
  replyTarget,
  deletingMessageId,
  activeAudioId,
  radioActive = false,
  onToggleRadio,
  onAnswerIcebreaker,
  reactionsByMessageId,
  onToggleReaction,
  messageListRef,
  bottomRef,
  onScroll,
  onOpenBirthdays,
  onOpenSidebar,
  chatBackground,
  weatherPreset = 'none',
  onOpenRoomSettings,
  onOpenConversation,
  onSelectMessage,
  onReplyToMessage,
  onDeleteMessage,
  onReportMessage,
  onOpenProfile,
  onTagUser,
  onPreviewYouTube,
  onExpandMedia,
  onActivateAudio,
  onGameMove,
  onAutoDeleteGame,
  notificationBell,
  hasNotifications = false,
  composer,
}: RoomWorkspaceProps) {
  const icebreaker = useMemo(() => getDailyIcebreaker(), []);
  const [icebreakerDismissed, setIcebreakerDismissed] = useState(() => isIcebreakerDismissed(icebreaker.dateKey));

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" aria-hidden={hasOverlayChat}>
      {chatBackground && (
        <div
          aria-hidden="true"
          className={`chat-theme-bg-layer pointer-events-none absolute inset-0 z-0 ${
            chatBackground.isCustom ? 'chat-theme-bg-custom' : 'chat-theme-bg-pattern'
          }`}
          style={{ backgroundImage: `url("${chatBackground.url}")` }}
        />
      )}
      {weatherPreset !== 'none' && (
        <SidebarWeatherBackdrop preset={weatherPreset} variant="wallpaper" />
      )}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2.5 px-3 pb-1.5 pt-2.5 sm:px-5 sm:pt-3">
        <div className="ios-glass-pill pointer-events-auto flex min-h-[46px] min-w-0 max-w-[calc(100%-5.75rem)] items-center gap-2 rounded-full py-1.5 pl-2 pr-4 sm:pl-2.5 sm:pr-4.5">
          {onOpenSidebar && (
            <>
              <button
                type="button"
                onClick={onOpenSidebar}
                aria-label="Open sidebar"
                title="Open chats and rooms"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[var(--accent-text)] transition-colors hover:bg-[var(--accent-soft)] md:hidden"
              >
                <Menu className="h-4 w-4 stroke-[2.2]" />
              </button>
              <span aria-hidden="true" className="h-5 w-px shrink-0 bg-[var(--glass-border)] md:hidden" />
            </>
          )}
          {hasAdminAccess(user) ? (
            <button
              type="button"
              onClick={() => onOpenRoomSettings(selectedRoom)}
              aria-label={`${selectedRoom.name} settings`}
              title="Room banner, icon, and settings"
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left transition-opacity hover:opacity-85"
            >
              <span className="gz-accent-soft grid h-8 w-8 shrink-0 place-items-center rounded-full border">
                <RoomGlyph icon={selectedRoom.icon} className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold leading-tight text-[var(--text-primary)]">{selectedRoom.name}</span>
                <span
                  className={
                    'mt-0.5 block truncate text-[10px] leading-tight ' +
                    (!hasOverlayChat && activeTypers.length > 0 ? 'font-medium text-[var(--success)]' : 'text-[var(--text-secondary)]')
                  }
                >
                  {!hasOverlayChat && activeTypers.length > 0
                    ? activeTypers.length === 1
                      ? `${activeTypers[0]} is typing…`
                      : activeTypers.length === 2
                        ? `${activeTypers[0]} & ${activeTypers[1]} are typing…`
                        : `${activeTypers[0]} & ${activeTypers.length - 1} others are typing…`
                    : `${selectedRoom.onlineCount} online${selectedRoom.visibility === 'private' ? ' · Private room' : ''}${selectedRoom.slowModeSeconds ? ` · ${selectedRoom.slowModeSeconds}s slow` : ''}`}
                </span>
              </span>
            </button>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="gz-accent-soft grid h-8 w-8 shrink-0 place-items-center rounded-full border">
                <RoomGlyph icon={selectedRoom.icon} className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-semibold leading-tight text-[var(--text-primary)]">{selectedRoom.name}</h2>
                <p
                  className={
                    'mt-0.5 truncate text-[10px] leading-tight ' +
                    (!hasOverlayChat && activeTypers.length > 0 ? 'font-medium text-[var(--success)]' : 'text-[var(--text-secondary)]')
                  }
                >
                  {!hasOverlayChat && activeTypers.length > 0
                    ? activeTypers.length === 1
                      ? `${activeTypers[0]} is typing…`
                      : activeTypers.length === 2
                        ? `${activeTypers[0]} & ${activeTypers[1]} are typing…`
                        : `${activeTypers[0]} & ${activeTypers.length - 1} others are typing…`
                    : `${selectedRoom.onlineCount} online${selectedRoom.visibility === 'private' ? ' · Private room' : ''}${selectedRoom.slowModeSeconds ? ` · ${selectedRoom.slowModeSeconds}s slow` : ''}`}
                </p>
              </div>
            </div>
          )}
        </div>
        {(onToggleRadio || selectedRoom.isDefault || hasNotifications) && (
          <div className="ios-glass-pill pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-full p-1">
            {onToggleRadio && (
              <button
                type="button"
                onClick={onToggleRadio}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold transition-all active:scale-95 ${
                  radioActive
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent-border)]'
                    : 'text-[var(--gz-muted)] hover:bg-[var(--gz-accent-soft)] hover:text-[var(--gz-accent-3)]'
                }`}
                aria-label={radioActive ? 'Toggle Bollywood Radio' : 'Start Bollywood Radio'}
                title="Bollywood Audio Radio"
              >
                <Radio className={`h-3.5 w-3.5 shrink-0 ${radioActive ? 'animate-pulse' : ''}`} />
                <span className="hidden sm:inline">{radioActive ? 'Live' : 'Radio'}</span>
              </button>
            )}
            {selectedRoom.isDefault && (
              <button
                type="button"
                onClick={onOpenBirthdays}
                className="grid h-8 w-8 place-items-center rounded-full text-[var(--gz-muted)] transition-colors hover:bg-[var(--gz-accent-soft)] hover:text-[var(--gz-accent-3)]"
                aria-label="Member birthdays"
                title="Member birthdays"
              >
                <Cake className="h-3.5 w-3.5" />
              </button>
            )}
            {hasNotifications && (selectedRoom.isDefault || onToggleRadio) && <span aria-hidden="true" className="h-4 w-px bg-[var(--gz-border)]" />}
            {notificationBell}
          </div>
        )}
      </header>

      <div
        ref={hasOverlayChat ? undefined : messageListRef}
        onScroll={hasOverlayChat ? undefined : onScroll}
        className="chat-thread-scroll-fade relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-[76px] sm:px-8 sm:pb-5 sm:pt-[82px]"
      >
        <div className="mx-auto flex min-h-full max-w-3xl flex-col">
          {(selectedRoom.bannerText || selectedRoom.bannerImageUrl) && (
            <section className="room-sticky-banner ios-glass-tile mb-4 shrink-0 overflow-hidden rounded-2xl text-left">
              {selectedRoom.bannerImageUrl && (
                <SmartImage
                  src={selectedRoom.bannerImageUrl}
                  alt="Room banner"
                  width={768}
                  height={160}
                  sizes="(max-width: 768px) 96vw, 768px"
                  loading="eager"
                  className="max-h-24 w-full object-cover sm:max-h-28"
                />
              )}
              {selectedRoom.bannerText && <p className="px-4 py-2.5 text-xs leading-5 text-[var(--text-primary)]">{selectedRoom.bannerText}</p>}
            </section>
          )}

          <div className="flex flex-1 flex-col justify-end">
            {selectedRoom.isDefault && (
              <section className="ios-glass-tile mb-5 rounded-2xl border-[var(--accent-border)] p-3.5 text-left">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="gz-accent-soft grid h-8 w-8 shrink-0 place-items-center rounded-xl border">
                      <Cake className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-[var(--foreground)]">Birthday wall</p>
                      <p className="mt-0.5 truncate text-[10px] text-[var(--gz-muted)]">
                        {upcomingBirthdays.some(item => item.days === 0)
                          ? upcomingBirthdays
                              .filter(item => item.days === 0)
                              .map(item => item.contact.username)
                              .join(', ') + ' today'
                          : upcomingBirthdays.length
                            ? `${upcomingBirthdays.length} upcoming member birthday${upcomingBirthdays.length === 1 ? '' : 's'}`
                            : 'Celebrate members who choose to share'}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={onOpenBirthdays}
                    className="gz-accent-pill shrink-0 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold transition-colors"
                  >
                    View
                  </button>
                </div>
                {upcomingBirthdays.filter(item => item.days === 0).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {upcomingBirthdays
                      .filter(item => item.days === 0)
                      .map(item => (
                        <button
                          key={item.contact.id}
                          onClick={() => onOpenConversation(item.contact)}
                          className="gz-accent-pill rounded-full px-2.5 py-1 text-[9px] font-medium"
                        >
                          {item.contact.username} · Say happy birthday
                        </button>
                      ))}
                  </div>
                )}
              </section>
            )}

            {selectedRoom.isDefault && !icebreakerDismissed && (
              <section className="ios-glass-tile mb-4 rounded-2xl border-[var(--glass-border)] p-3.5 text-left">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="gz-accent-soft mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-xl border">
                      <Sparkles className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--accent-text)]">
                        Daily Icebreaker
                      </p>
                      <p className="mt-0.5 text-xs font-medium leading-snug text-[var(--text-primary)]">
                        {icebreaker.prompt}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {onAnswerIcebreaker && (
                      <button
                        type="button"
                        onClick={() => onAnswerIcebreaker(icebreaker.prompt)}
                        className="gz-accent-pill rounded-lg px-2.5 py-1 text-[10px] font-semibold"
                      >
                        Answer
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        dismissIcebreaker(icebreaker.dateKey);
                        setIcebreakerDismissed(true);
                      }}
                      aria-label="Dismiss daily icebreaker"
                      className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {!hasOverlayChat && historyLoading ? (
              <MessageThreadSkeleton />
            ) : messages.length === 0 ? (
              <div className="my-auto text-center">
                <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--gz-border)] bg-[var(--gz-surface-2)] text-[var(--gz-accent-3)]">
                  <MessageCircle className="h-6 w-6" />
                </span>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Welcome to {selectedRoom.name}</h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {selectedRoom.description || 'Start the conversation with everyone in this room.'}
                </p>
              </div>
            ) : (
              <>
                <MessageThread
                  items={messages}
                  user={user}
                  contacts={contacts}
                  inRoom={true}
                  interactive={!hasOverlayChat}
                  selectedMessageId={selectedMessageId}
                  replyTarget={replyTarget}
                  deletingMessageId={deletingMessageId}
                  activeAudioId={activeAudioId}
                  onSelectMessage={onSelectMessage}
                  onReplyToMessage={onReplyToMessage}
                  onDeleteMessage={onDeleteMessage}
                  onReportMessage={onReportMessage}
                  onOpenProfile={onOpenProfile}
                  onTagUser={onTagUser}
                  onPreviewYouTube={onPreviewYouTube}
                  onExpandMedia={onExpandMedia}
                  onActivateAudio={onActivateAudio}
                  onGameMove={onGameMove}
                  onAutoDeleteGame={onAutoDeleteGame}
                  reactionsByMessageId={reactionsByMessageId}
                  onToggleReaction={onToggleReaction}
                />
                {!hasOverlayChat && <div ref={bottomRef} />}
              </>
            )}

            {!hasOverlayChat && messageError && (
              <p role="alert" className="mt-4 text-center text-xs text-[var(--danger)]">
                {messageError}
              </p>
            )}
          </div>
        </div>
      </div>

      {!hasOverlayChat && (activeTypers.length > 0 || recordingNames.length > 0) && (
        <div className="shrink-0 px-4 pb-1 sm:px-8">
          <div className="mx-auto max-w-3xl">
            <TypingIndicator typers={activeTypers} recordingNames={recordingNames} />
          </div>
        </div>
      )}

      {!hasOverlayChat && composer}
    </div>
  );
}
