'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  Activity,
  ArrowLeft,
  Bell,
  Bot,
  ChevronLeft,
  Clock,
  Dices,
  ExternalLink,
  Flag,
  Gamepad2,
  HardDrive,
  Layers,
  LoaderCircle,
  Menu,
  MessageSquareLock,
  MessageSquareText,
  Palette,
  Pencil,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Trophy,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import MemberBadges from '@/app/components/MemberBadges';
import ThemeToggleButton from '@/app/components/ThemeToggleButton';
import UserAvatar from '@/app/components/UserAvatar';
import type { AdminGameEntry, AdminGameSource, AdminGameStatus, AdminGamesSummary } from '@/lib/adminGames';
import { BADGE_LABELS, MEMBER_BADGES, hasAdminAccess, hasManagementAccess, type MemberBadge } from '@/lib/badges';
import { REPORT_CATEGORIES, type ReportCategory, type ReportSource, type ReportStatus } from '@/lib/reports';
import {
  DEFAULT_CHAT_BG_DARK,
  DEFAULT_CHAT_BG_LIGHT,
  DEFAULT_SITE_THEME,
  SIDEBAR_WEATHER_PRESETS,
  writeCachedSiteTheme,
  type SidebarWeatherPreset,
  type SiteThemeConfig,
  type WeatherTarget,
} from '@/lib/siteTheme';

const LiveBotsPanel = dynamic(() => import('./LiveBotsPanel'), {
  loading: () => <div role="status" className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] px-4 py-10 text-center text-xs text-[var(--text-muted)]">Loading Live Bots…</div>,
});
const SidebarWeatherBackdrop = dynamic(() => import('@/app/components/chat/SidebarWeatherBackdrop'), { ssr: false });

interface AdminUser {
  id: string;
  username: string;
  role: 'user' | 'admin';
  createdAt: string;
  lastActive: string | null;
  profileImage?: string;
  gender?: string;
  isGuest?: boolean;
  badges: string[];
  dateOfBirth?: string | null;
  adminIpOverride?: string;
  adminIpOverrideEnabled?: boolean;
}

interface InactiveGuest {
  id: string;
  username: string;
  createdAt: string;
  lastActive: string | null;
  profileImage?: string;
  gender?: string;
}

interface AdminStats {
  users: number;
  activeUsers: number;
  messagesToday: number;
  directMessagesToday?: number;
  roomMessagesToday?: number;
  newUsersToday: number;
  wallMessages?: number;
  directMessages?: number;
  totalRooms?: number;
  staleChatRooms?: number;
  gamesSummary?: AdminGamesSummary;
}

interface ActivityDay {
  date: string;
  newUsers: number;
  messages: number;
}

interface CountryCount {
  country: string;
  users: number;
}

interface AdminStorage {
  provider: 'uploadthing' | 'r2' | 'mongo';
  usedBytes: number;
  limitBytes: number;
  capBytes: number;
  filesCount: number;
  roomFilesCount: number;
  dmFilesCount: number;
  activeAssetsBytes: number;
  apps?: Array<{
    appId: string;
    label: string;
    usedBytes: number;
    limitBytes: number;
    filesUploaded: number;
  }>;
}

type AdminTab = 'overview' | 'reports' | 'accounts' | 'games' | 'livebots' | 'broadcast' | 'guests' | 'moderation' | 'themes';

interface ManagementReport {
  id: string;
  reporterId: string;
  reporterUsername: string;
  reportedUserId: string;
  reportedUsername: string;
  source: ReportSource;
  roomId: string | null;
  messageId: string;
  messageText: string;
  category: ReportCategory;
  details: string;
  status: ReportStatus;
  escalatedByUsername: string;
  escalatedAt: string | null;
  escalationNote: string;
  resolvedByUsername: string;
  resolvedAt: string | null;
  createdAt: string;
}

function formatStorageSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function timeAgo(value: string | null) {
  if (!value) return 'Never';
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function isValidIpAddress(value: string) {
  const address = value.trim();
  const isIpv4 = (candidate: string) => {
    const octets = candidate.split('.');
    return octets.length === 4 && octets.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255);
  };
  if (isIpv4(address)) return true;
  if (!address || address.includes('%') || (address.match(/::/g)?.length || 0) > 1) return false;
  let normalized = address.toLowerCase();
  if (normalized.includes('.')) {
    const lastColon = normalized.lastIndexOf(':');
    if (lastColon < 0 || !isIpv4(normalized.slice(lastColon + 1))) return false;
    normalized = `${normalized.slice(0, lastColon + 1)}0:0`;
  }
  const sides = normalized.split('::');
  const groups = sides.flatMap(side => (side ? side.split(':') : []));
  if (groups.some(group => !/^[\da-f]{1,4}$/.test(group))) return false;
  return sides.length === 2 ? groups.length < 8 : groups.length === 8;
}

interface PieSlice {
  label: string;
  value: number;
  color: string;
}

function DonutPieChart({
  title,
  subtitle,
  slices,
  centerValue,
  centerLabel,
}: {
  title: string;
  subtitle: string;
  slices: PieSlice[];
  centerValue: string | number;
  centerLabel: string;
}) {
  const total = Math.max(1, slices.reduce((sum, slice) => sum + Math.max(0, slice.value), 0));
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const arcs = slices.reduce<Array<{ label: string; color: string; dash: number; offset: number }>>(
    (acc, slice) => {
      const val = Math.max(0, slice.value);
      if (val <= 0) return acc;
      const prevDash = acc.reduce((sum, item) => sum + item.dash, 0);
      const dash = (val / total) * circumference;
      acc.push({ label: slice.label, color: slice.color, dash, offset: -prevDash });
      return acc;
    },
    []
  );

  return (
    <article className="flex min-w-0 flex-col justify-between rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4 shadow-[var(--glass-highlight)]">
      <div>
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{subtitle}</p>
      </div>
      <div className="mt-4 flex items-center gap-4">
        <div className="relative h-24 w-24 shrink-0">
          <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90" role="img" aria-label={title}>
            <circle
              cx="48"
              cy="48"
              r={radius}
              fill="none"
              stroke="var(--surface-secondary)"
              strokeWidth="11"
            />
            {arcs.map(arc => (
              <circle
                key={arc.label}
                cx="48"
                cy="48"
                r={radius}
                fill="none"
                stroke={arc.color}
                strokeWidth="11"
                strokeDasharray={`${arc.dash} ${circumference}`}
                strokeDashoffset={arc.offset}
                strokeLinecap="butt"
              />
            ))}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">{centerValue}</span>
            <span className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">{centerLabel}</span>
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          {slices.map(slice => {
            const pct = Math.round((Math.max(0, slice.value) / total) * 100);
            return (
              <div key={slice.label} className="flex items-center justify-between gap-2 text-xs">
                <span className="flex min-w-0 items-center gap-2 text-[var(--text-secondary)]">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: slice.color }} />
                  <span className="truncate">{slice.label}</span>
                </span>
                <span className="shrink-0 font-medium tabular-nums text-[var(--text-primary)]">
                  {slice.value} <span className="text-[10px] text-[var(--text-muted)]">({pct}%)</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </article>
  );
}

function ActivityChart({ activity }: { activity: ActivityDay[] }) {
  const width = 760;
  const height = 185;
  const padX = 14;
  const padY = 16;
  const max = Math.max(1, ...activity.flatMap(day => [day.newUsers, day.messages]));
  const points = (key: 'newUsers' | 'messages') =>
    activity
      .map((day, index) => {
        const x = padX + (index * (width - padX * 2)) / Math.max(1, activity.length - 1);
        const y = height - padY - (day[key] / max) * (height - padY * 2);
        return `${x},${y}`;
      })
      .join(' ');

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Daily new accounts and chat messages over the last seven days"
        className="h-44 w-full overflow-visible"
      >
        {[0, 1, 2, 3].map(index => (
          <line
            key={index}
            x1={padX}
            x2={width - padX}
            y1={padY + (index * (height - padY * 2)) / 3}
            y2={padY + (index * (height - padY * 2)) / 3}
            stroke="var(--glass-border)"
            strokeDasharray="3 6"
          />
        ))}
        <polyline points={points('messages')} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <polyline points={points('newUsers')} fill="none" stroke="var(--text-secondary)" strokeWidth="2" strokeDasharray="5 4" strokeLinecap="round" strokeLinejoin="round" />
        {activity.map((day, index) => {
          const x = padX + (index * (width - padX * 2)) / Math.max(1, activity.length - 1);
          return (
            <g key={day.date}>
              <title>
                {new Date(`${day.date}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}:{' '}
                {day.messages} messages, {day.newUsers} new members
              </title>
              <circle cx={x} cy={height - padY - (day.messages / max) * (height - padY * 2)} r="2.8" fill="var(--accent)" />
              <circle cx={x} cy={height - padY - (day.newUsers / max) * (height - padY * 2)} r="2.8" fill="var(--text-secondary)" />
            </g>
          );
        })}
      </svg>
        <div className="mt-1 flex justify-between px-1 text-[10px] text-[var(--text-muted)]">
        <span>
          {activity[0]?.date &&
            new Date(`${activity[0].date}T00:00:00Z`).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              timeZone: 'UTC',
            })}
        </span>
        <span>Last 7 days</span>
        <span>
          {activity.at(-1)?.date &&
            new Date(`${activity.at(-1)?.date}T00:00:00Z`).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              timeZone: 'UTC',
            })}
        </span>
      </div>
    </div>
  );
}

function GameKindIcon({ source, kind }: { source: AdminGameSource; kind: string }) {
  if (source === 'scribble') return <Palette className="h-4 w-4 text-[var(--accent)]" />;
  if (kind === 'uno') return <Layers className="h-4 w-4 text-rose-400" />;
  if (kind === 'ludo' || kind === 'dice' || kind === 'snakes') return <Dices className="h-4 w-4 text-emerald-400" />;
  if (source === 'live') return <Radio className="h-4 w-4 text-[var(--accent-text)]" />;
  return <Gamepad2 className="h-4 w-4 text-[var(--gz-accent-3)]" />;
}

const SOURCE_LABELS: Record<AdminGameSource, string> = {
  live: 'Live Room',
  scribble: 'Scribble',
  dm: 'Personal DM',
  room_msg: 'Chat Room',
};

const STATUS_BADGES: Record<AdminGameStatus, { label: string; cls: string; dot: string }> = {
  running: {
    label: 'Running',
    cls: 'border-[var(--success)]/35 bg-[var(--success)]/12 text-[var(--success)]',
    dot: 'bg-[var(--success)] animate-pulse',
  },
  stale: {
    label: 'Stale',
    cls: 'border-[var(--warning)]/35 bg-[var(--warning)]/12 text-[var(--warning)]',
    dot: 'bg-[var(--warning)]',
  },
  done: {
    label: 'Done',
    cls: 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)]',
    dot: 'bg-[var(--text-muted)]',
  },
};

export default function AdminPage() {
  const router = useRouter();
  const [adminId, setAdminId] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminCanEditIp, setAdminCanEditIp] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [reports, setReports] = useState<ManagementReport[]>([]);
  const [reportCounts, setReportCounts] = useState({ open: 0, escalated: 0, dismissed: 0, resolved: 0, total: 0 });
  const [reportStatusFilter, setReportStatusFilter] = useState<'all' | ReportStatus>('all');
  const [reportCategoryFilter, setReportCategoryFilter] = useState<'all' | ReportCategory>('all');
  const [reportSourceFilter, setReportSourceFilter] = useState<'all' | ReportSource>('all');
  const [reportBusyId, setReportBusyId] = useState<string | null>(null);
  const [reportUserTarget, setReportUserTarget] = useState<AdminUser | null>(null);
  const [reportUserCategory, setReportUserCategory] = useState<ReportCategory>('Harassment');
  const [reportUserDetails, setReportUserDetails] = useState('');
  const [reportUserSubmitting, setReportUserSubmitting] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [hasOpenedLiveBots, setHasOpenedLiveBots] = useState(false);
  const [liveBotsRevision, setLiveBotsRevision] = useState(0);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [ipDrafts, setIpDrafts] = useState<Record<string, string>>({});
  const [ipOverrideEditing, setIpOverrideEditing] = useState<Record<string, boolean>>({});
  const [ipOverrideErrors, setIpOverrideErrors] = useState<Record<string, string>>({});
  const [inactiveGuests, setInactiveGuests] = useState<InactiveGuest[]>([]);
  const [inactiveGuestCount, setInactiveGuestCount] = useState(0);
  const [clearingGuests, setClearingGuests] = useState(false);
  const [guestNotice, setGuestNotice] = useState('');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [activity, setActivity] = useState<ActivityDay[]>([]);
  const [locations, setLocations] = useState<CountryCount[]>([]);
  const [games, setGames] = useState<AdminGameEntry[]>([]);
  const [gamesSummary, setGamesSummary] = useState<AdminGamesSummary | null>(null);
  const [gameStatusFilter, setGameStatusFilter] = useState<'all' | AdminGameStatus>('all');
  const [gameSourceFilter, setGameSourceFilter] = useState<'all' | 'live' | 'scribble' | 'chat'>('all');
  const [gameSearch, setGameSearch] = useState('');
  const [gameBusyKey, setGameBusyKey] = useState<string | null>(null);
  const [bulkGamesConfirm, setBulkGamesConfirm] = useState<'stale' | 'done' | 'all' | null>(null);
  const [gamesNotice, setGamesNotice] = useState('');

  const [search, setSearch] = useState('');
  const [inactivityDays, setInactivityDays] = useState<'all' | '7' | '30' | '60' | '90'>('all');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [bulkDeletingUsers, setBulkDeletingUsers] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [clearingWall, setClearingWall] = useState(false);
  const [wallNotice, setWallNotice] = useState('');
  const [clearDmConfirmOpen, setClearDmConfirmOpen] = useState(false);
  const [clearingDm, setClearingDm] = useState(false);
  const [dmNotice, setDmNotice] = useState('');
  const [storage, setStorage] = useState<AdminStorage | null>(null);
  const [purgeStorageOpen, setPurgeStorageOpen] = useState(false);
  const [purgingStorage, setPurgingStorage] = useState(false);
  const [storageNotice, setStorageNotice] = useState('');
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [broadcastSending, setBroadcastSending] = useState(false);
  const [broadcastNotice, setBroadcastNotice] = useState('');
  const [siteThemeConfig, setSiteThemeConfig] = useState<SiteThemeConfig>(DEFAULT_SITE_THEME);
  const [themeLightDraft, setThemeLightDraft] = useState('');
  const [themeDarkDraft, setThemeDarkDraft] = useState('');
  const [themeWeatherDraft, setThemeWeatherDraft] = useState<SidebarWeatherPreset>('none');
  const [themeWeatherTargetDraft, setThemeWeatherTargetDraft] = useState<WeatherTarget>('both');
  const [themeSaving, setThemeSaving] = useState(false);
  const [themeNotice, setThemeNotice] = useState('');
  const [chatReturnHref, setChatReturnHref] = useState('/chat?tab=rooms');
  const [error, setError] = useState('');
  const token = typeof window !== 'undefined' ? localStorage.getItem('chatroom-token') : null;

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    const minDays = inactivityDays === 'all' ? 0 : Number(inactivityDays);
    const cutoffMs = minDays > 0 ? Date.now() - minDays * 24 * 60 * 60 * 1000 : 0;
    return users.filter(user => {
      if (query && !user.username.toLowerCase().includes(query)) return false;
      if (cutoffMs > 0) {
        const lastMs = new Date(user.lastActive || user.createdAt).getTime();
        if (!Number.isFinite(lastMs) || lastMs > cutoffMs) return false;
      }
      return true;
    });
  }, [inactivityDays, search, users]);

  const selectableFilteredIds = useMemo(
    () => filteredUsers.filter(user => user.id !== adminId).map(user => user.id),
    [adminId, filteredUsers]
  );
  const selectedVisibleCount = useMemo(
    () => selectableFilteredIds.filter(id => selectedUserIds.includes(id)).length,
    [selectableFilteredIds, selectedUserIds]
  );
  const editingUser = useMemo(
    () => users.find(user => user.id === editingUserId) || null,
    [editingUserId, users]
  );

  const filteredGames = useMemo(() => {
    const query = gameSearch.trim().toLowerCase();
    return games.filter(item => {
      if (gameStatusFilter !== 'all' && item.status !== gameStatusFilter) return false;
      if (gameSourceFilter === 'live' && item.source !== 'live') return false;
      if (gameSourceFilter === 'scribble' && item.source !== 'scribble') return false;
      if (gameSourceFilter === 'chat' && item.source !== 'dm' && item.source !== 'room_msg') return false;
      if (query) {
        const hay = `${item.title} ${item.subtitle} ${item.players.join(' ')} ${item.winnerName || ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [gameSearch, gameSourceFilter, gameStatusFilter, games]);

  const loadAdminData = useCallback(async (authToken: string) => {
    const guestsResponsePromise = fetch('/api/admin/guests', {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const themeResponsePromise = fetch('/api/admin/theme', {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const [usersResponse, overviewResponse, storageResponse, gamesResponse] = await Promise.all([
      fetch('/api/admin/users', { headers: { Authorization: `Bearer ${authToken}` } }),
      fetch('/api/admin/overview', { headers: { Authorization: `Bearer ${authToken}` } }),
      fetch('/api/admin/storage', { headers: { Authorization: `Bearer ${authToken}` } }),
      fetch('/api/admin/games', { headers: { Authorization: `Bearer ${authToken}` } }),
    ]);
    const [usersData, overviewData, storageData, gamesData] = await Promise.all([
      usersResponse.json(),
      overviewResponse.json(),
      storageResponse.json(),
      gamesResponse.json(),
    ]);
    const [guestsResponse, themeResponse, reportsResponse] = await Promise.all([
      guestsResponsePromise,
      themeResponsePromise,
      fetch('/api/management/reports', { headers: { Authorization: `Bearer ${authToken}` } }),
    ]);
    const guestsData = await guestsResponse.json();
    if (!usersResponse.ok || !overviewResponse.ok || !guestsResponse.ok) {
      throw new Error(usersData.error || overviewData.error || guestsData.error || 'Unable to load management console.');
    }
    setUsers(usersData.users);
    setInactiveGuests(guestsData.guests || []);
    setInactiveGuestCount(guestsData.totalInactive || 0);
    setStats(overviewData.stats);
    setActivity(overviewData.activity || []);
    setLocations(overviewData.locations || []);
    if (storageResponse.ok && storageData.success) setStorage(storageData.storage);
    if (gamesResponse.ok && gamesData.success) {
      setGames(gamesData.games || []);
      setGamesSummary(gamesData.summary || null);
    }
    if (reportsResponse.ok) {
      const reportsData = await reportsResponse.json().catch(() => null);
      if (reportsData?.success) {
        setReports(reportsData.reports || []);
        if (reportsData.counts) setReportCounts(reportsData.counts);
      }
    }
    if (themeResponse.ok) {
      const themeData = (await themeResponse.json().catch(() => null)) as { theme?: SiteThemeConfig } | null;
      if (themeData?.theme) {
        setSiteThemeConfig(themeData.theme);
        setThemeLightDraft(themeData.theme.chatBgLight);
        setThemeDarkDraft(themeData.theme.chatBgDark);
        setThemeWeatherDraft(themeData.theme.sidebarWeather);
        setThemeWeatherTargetDraft(themeData.theme.weatherTarget || 'both');
        writeCachedSiteTheme(themeData.theme);
      }
    }
  }, []);

  const saveSiteTheme = async (overrides?: {
    chatBgLight?: string;
    chatBgDark?: string;
    sidebarWeather?: SidebarWeatherPreset;
    weatherTarget?: WeatherTarget;
  }) => {
    if (!token || themeSaving) return;
    setThemeSaving(true);
    setThemeNotice('');
    setError('');
    try {
      const response = await fetch('/api/admin/theme', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          chatBgLight: overrides?.chatBgLight ?? themeLightDraft,
          chatBgDark: overrides?.chatBgDark ?? themeDarkDraft,
          sidebarWeather: overrides?.sidebarWeather ?? themeWeatherDraft,
          weatherTarget: overrides?.weatherTarget ?? themeWeatherTargetDraft,
        }),
      });
      const data = (await response.json()) as { theme?: SiteThemeConfig; error?: string };
      if (!response.ok || !data.theme) {
        throw new Error(data.error || 'Unable to save theme settings.');
      }
      setSiteThemeConfig(data.theme);
      setThemeLightDraft(data.theme.chatBgLight);
      setThemeDarkDraft(data.theme.chatBgDark);
      setThemeWeatherDraft(data.theme.sidebarWeather);
      setThemeWeatherTargetDraft(data.theme.weatherTarget || 'both');
      writeCachedSiteTheme(data.theme);
      setThemeNotice(`Saved theme settings (v${data.theme.version}) and pushed live to connected users.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save theme settings.');
    } finally {
      setThemeSaving(false);
    }
  };

  useEffect(() => {
    const resolveChatReturnHref = () => {
      try {
        const saved = sessionStorage.getItem('goszip-return-chat-url');
        if (saved && (saved.includes('tab=') || saved.includes('room=') || saved.includes('chat='))) {
          return saved;
        }
      } catch {
        // Ignore storage restrictions.
      }
      return '/chat?tab=rooms';
    };
    const nextHref = resolveChatReturnHref();

    const authToken = localStorage.getItem('chatroom-token');
    if (!authToken) {
      router.replace('/');
      return;
    }
    fetch('/api/auth/session', { headers: { Authorization: `Bearer ${authToken}` } })
      .then(async response => {
        const data = await response.json();
        if (!response.ok || !hasManagementAccess(data.user)) throw new Error('Management access required.');
        const adminViewer = hasAdminAccess(data.user);
        setAdminId(data.user.id);
        setIsAdmin(adminViewer);
        setAdminCanEditIp(adminViewer);
        setChatReturnHref(nextHref);
        await loadAdminData(authToken);
      })
      .catch(() => router.replace('/'))
      .finally(() => setLoading(false));

    let cameFromChat = false;
    try {
      cameFromChat = sessionStorage.getItem('goszip-from-chat') === '1';
    } catch {
      cameFromChat = false;
    }
    if (!cameFromChat) {
      window.history.pushState({ goszipAdminGuard: true }, '', window.location.href);
    }
    const onPopState = () => {
      router.replace(nextHref);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, [loadAdminData, router]);

  const handleRefresh = async () => {
    if (!token || refreshing) return;
    setRefreshing(true);
    setError('');
    try {
      await loadAdminData(token);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to refresh.');
    } finally {
      setRefreshing(false);
    }
  };

  const updateRole = async (person: AdminUser) => {
    const role = person.role === 'admin' ? 'user' : 'admin';
    setBusyId(person.id);
    setError('');
    try {
      const response = await fetch(`/api/admin/users/${person.id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to update role.');
      setUsers(current => current.map(user => (user.id === person.id ? { ...user, role } : user)));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Network error.');
    } finally {
      setBusyId(null);
    }
  };

  const saveBadges = async (person: AdminUser, badges: string[]) => {
    setBusyId(person.id);
    setError('');
    try {
      const response = await fetch(`/api/admin/users/${person.id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ badges }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to update badges.');
      setUsers(current => current.map(user => (user.id === person.id ? { ...user, badges: data.user.badges } : user)));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Network error.');
    } finally {
      setBusyId(null);
    }
  };

  const updateIpDisplay = async (person: AdminUser, patch: { adminIpOverride?: string; adminIpOverrideEnabled?: boolean }) => {
    if (!token || !adminCanEditIp || busyId === person.id) return false;
    setBusyId(person.id);
    setIpOverrideErrors(current => ({ ...current, [person.id]: '' }));
    try {
      const response = await fetch(`/api/admin/users/${person.id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to update profile IP display.');
      if (typeof data.user?.adminIpOverride !== 'string' || typeof data.user?.adminIpOverrideEnabled !== 'boolean') {
        throw new Error('The server did not confirm the saved IP display setting.');
      }
      const savedOverride = data.user.adminIpOverride;
      const savedOverrideEnabled = data.user.adminIpOverrideEnabled;
      setUsers(current => current.map(user => user.id === person.id ? {
        ...user,
        adminIpOverride: savedOverride,
        adminIpOverrideEnabled: savedOverrideEnabled,
      } : user));
      return true;
    } catch (requestError) {
      setIpOverrideErrors(current => ({
        ...current,
        [person.id]: requestError instanceof Error ? requestError.message : 'Network error.',
      }));
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const saveIpOverride = async (person: AdminUser) => {
    const address = (ipDrafts[person.id] ?? person.adminIpOverride ?? '').trim();
    if (!isValidIpAddress(address)) {
      setIpOverrideErrors(current => ({ ...current, [person.id]: 'Enter a valid IPv4 or IPv6 address.' }));
      return;
    }
    const saved = await updateIpDisplay(person, { adminIpOverride: address, adminIpOverrideEnabled: true });
    if (saved) {
      setIpDrafts(current => ({ ...current, [person.id]: address }));
      setIpOverrideEditing(current => ({ ...current, [person.id]: false }));
    }
  };

  const grantBadge = (person: AdminUser, value: string) => {
    if (!value || !MEMBER_BADGES.includes(value as MemberBadge) || person.badges[0] === value) return;
    void saveBadges(person, [value]);
  };

  const deleteUser = async (person: AdminUser) => {
    if (!window.confirm(`Permanently delete ${person.username} and all their messages, media, and conversation data?`)) return;
    setBusyId(person.id);
    setError('');
    try {
      const response = await fetch(`/api/admin/users/${person.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to delete user.');
      setUsers(current => current.filter(user => user.id !== person.id));
      setLiveBotsRevision(current => current + 1);
      await loadAdminData(token || '');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Network error.');
    } finally {
      setBusyId(null);
    }
  };

  const deleteSelectedUsers = async () => {
    const targetIds = selectedUserIds.filter(id => id !== adminId);
    if (!targetIds.length || bulkDeletingUsers) return;
    if (
      !window.confirm(
        `Permanently delete ${targetIds.length} selected account${targetIds.length === 1 ? '' : 's'} and all their messages, media, and conversation data?`
      )
    ) {
      return;
    }
    setBulkDeletingUsers(true);
    setError('');
    try {
      const response = await fetch('/api/admin/users', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ids: targetIds }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to delete selected accounts.');
      const deletedSet = new Set(targetIds);
      setUsers(current => current.filter(user => !deletedSet.has(user.id)));
      setSelectedUserIds([]);
      if (editingUserId && deletedSet.has(editingUserId)) setEditingUserId(null);
      setLiveBotsRevision(current => current + 1);
      await loadAdminData(token || '');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Network error.');
    } finally {
      setBulkDeletingUsers(false);
    }
  };

  const updateReportStatus = async (reportId: string, action: 'escalate' | 'dismiss' | 'resolve') => {
    if (!token || reportBusyId) return;
    setReportBusyId(reportId);
    setError('');
    try {
      const response = await fetch('/api/management/reports', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reportId, action }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to update report.');
      await loadAdminData(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update report.');
    } finally {
      setReportBusyId(null);
    }
  };

  const submitUserListReport = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !reportUserTarget || reportUserSubmitting) return;
    setReportUserSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/reports', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reportedUserId: reportUserTarget.id,
          reportedUsername: reportUserTarget.username,
          source: 'user_list',
          category: reportUserCategory,
          details: reportUserDetails.trim(),
          escalateNow: true,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to submit report.');
      setReportUserTarget(null);
      setReportUserDetails('');
      await loadAdminData(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setReportUserSubmitting(false);
    }
  };

  const deleteReportedAccount = async (userId: string, username: string) => {
    if (!isAdmin || !token) return;
    if (!window.confirm(`Permanently delete ${username} and all their messages, media, and conversation data?`)) return;
    setBusyId(userId);
    setError('');
    try {
      const response = await fetch(`/api/admin/users/${userId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to delete user.');
      await loadAdminData(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete user.');
    } finally {
      setBusyId(null);
    }
  };

  const clearInactiveGuests = async () => {
    if (!token || !inactiveGuestCount || clearingGuests) return;
    if (!window.confirm(`Permanently delete ${inactiveGuestCount} inactive guest account${inactiveGuestCount === 1 ? '' : 's'} and all associated chat data?`)) return;

    setClearingGuests(true);
    setGuestNotice('');
    try {
      const response = await fetch('/api/admin/guests', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to clear inactive guests.');
      const notice = `Deleted ${data.deletedUsers} inactive guest account${data.deletedUsers === 1 ? '' : 's'} and associated chat data.${data.remainingInactive ? ` ${data.remainingInactive} remain; run cleanup again to continue.` : ''}`;
      setGuestNotice(notice);
      try {
        await loadAdminData(token);
      } catch (refreshError) {
        setGuestNotice(`${notice} The guest list could not be refreshed: ${refreshError instanceof Error ? refreshError.message : 'unknown error'}`);
      }
    } catch (requestError) {
      setGuestNotice(requestError instanceof Error ? requestError.message : 'Unable to clear inactive guests.');
    } finally {
      setClearingGuests(false);
    }
  };

  const deleteGameItem = async (item: AdminGameEntry) => {
    const key = `${item.source}:${item.id}`;
    setGameBusyKey(key);
    setError('');
    setGamesNotice('');
    try {
      const response = await fetch(
        `/api/admin/games?source=${encodeURIComponent(item.source)}&id=${encodeURIComponent(item.id)}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to delete game.');
      setGames(data.games || []);
      setGamesSummary(data.summary || null);
      setStats(cur => (cur ? { ...cur, gamesSummary: data.summary } : cur));
      setGamesNotice(`Removed ${item.title}.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Network error.');
    } finally {
      setGameBusyKey(null);
    }
  };

  const bulkDeleteGames = async (scope: 'stale' | 'done' | 'all') => {
    setGameBusyKey(`scope:${scope}`);
    setError('');
    setGamesNotice('');
    try {
      const response = await fetch(`/api/admin/games?scope=${encodeURIComponent(scope)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to clean up games.');
      setBulkGamesConfirm(null);
      setGames(data.games || []);
      setGamesSummary(data.summary || null);
      setStats(cur => (cur ? { ...cur, gamesSummary: data.summary } : cur));
      setGamesNotice(`Cleaned up ${data.deletedCount ?? 0} ${scope === 'all' ? '' : `${scope} `}game item(s).`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Network error.');
    } finally {
      setGameBusyKey(null);
    }
  };

  const clearAllWallChats = async () => {
    setClearingWall(true);
    setError('');
    setWallNotice('');
    try {
      const response = await fetch('/api/admin/wall-messages', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to clear wall messages.');
      setClearConfirmOpen(false);
      setWallNotice(`Cleared ${data.deletedCount ?? 0} wall message${data.deletedCount === 1 ? '' : 's'} across all rooms.`);
      await loadAdminData(token || '');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Network error.');
    } finally {
      setClearingWall(false);
    }
  };

  const clearAllDirectChats = async () => {
    setClearingDm(true);
    setError('');
    setDmNotice('');
    try {
      const response = await fetch('/api/admin/direct-messages', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to clear personal chats.');
      setClearDmConfirmOpen(false);
      setDmNotice(`Cleared ${data.deletedCount ?? 0} personal direct message${data.deletedCount === 1 ? '' : 's'}.`);
      await loadAdminData(token || '');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Network error.');
    } finally {
      setClearingDm(false);
    }
  };

  const purgeAllStorageFiles = async (targetAppId?: string) => {
    setPurgingStorage(true);
    setError('');
    setStorageNotice('');
    try {
      const url = targetAppId ? `/api/admin/storage?appId=${encodeURIComponent(targetAppId)}` : '/api/admin/storage';
      const response = await fetch(url, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to purge stored media files.');
      setPurgeStorageOpen(false);
      if (data.storage) setStorage(data.storage);
      const removed = Number(data.deletedRemoteFiles ?? data.deletedAssets ?? 0);
      setStorageNotice(
        targetAppId
          ? `Cleaned up ${removed} file${removed === 1 ? '' : 's'} from App ${targetAppId}.`
          : `Deleted ${removed} stored media file${removed === 1 ? '' : 's'} from storage.`
      );
      await loadAdminData(token || '');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Network error.');
    } finally {
      setPurgingStorage(false);
    }
  };

  const sendBroadcast = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!broadcastBody.trim() || broadcastSending) return;
    setBroadcastSending(true);
    setBroadcastNotice('');
    setError('');
    try {
      const response = await fetch('/api/admin/broadcast', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: broadcastTitle.trim() || undefined,
          body: broadcastBody.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to send broadcast.');
      setBroadcastTitle('');
      setBroadcastBody('');
      setBroadcastNotice('Broadcast push notification sent to active members.');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Network error.');
    } finally {
      setBroadcastSending(false);
    }
  };

  if (loading) {
    return (
      <main className="gz-ambient-light min-h-[100dvh] bg-[var(--background)] px-4 py-6 text-[var(--text-primary)] sm:px-8 sm:py-8">
        <div className="mx-auto max-w-6xl space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="h-9 w-9 animate-pulse rounded-[9px] bg-[var(--surface-secondary)]" />
              <div className="space-y-1.5">
                <span className="block h-4 w-36 animate-pulse rounded bg-[var(--surface-secondary)]" />
                <span className="block h-3 w-24 animate-pulse rounded bg-[var(--surface-primary)]" />
              </div>
            </div>
            <span className="h-9 w-24 animate-pulse rounded-[9px] bg-[var(--surface-secondary)]" />
          </div>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {[0, 1, 2, 3].map(i => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)]"
              />
            ))}
          </div>
          <div className="h-72 animate-pulse rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)]" />
        </div>
      </main>
    );
  }

  const summary = gamesSummary ?? stats?.gamesSummary;
  const storagePct = storage ? Math.min(100, Math.round((storage.usedBytes / Math.max(1, storage.limitBytes)) * 1000) / 10) : 0;
  const ownerUser = users.find(user => user.id === adminId);
  const guestUsersCount = users.filter(person => person.isGuest).length;
  const onlineUsersCount = stats?.activeUsers ?? 0;
  const offlineMembersCount = Math.max(0, (stats?.users ?? users.length) - onlineUsersCount - guestUsersCount);
  const openOrEscalatedCount = reportCounts.open + reportCounts.escalated;
  const filteredReports = reports.filter(item => {
    if (reportStatusFilter !== 'all' && item.status !== reportStatusFilter) return false;
    if (reportCategoryFilter !== 'all' && item.category !== reportCategoryFilter) return false;
    if (reportSourceFilter !== 'all' && item.source !== reportSourceFilter) return false;
    return true;
  });
  const escalatedReports = reports.filter(item => item.status === 'escalated');

  const navItems = [
    { id: 'overview' as const, label: 'Overview', icon: Activity },
    { id: 'reports' as const, label: 'Reports', badge: openOrEscalatedCount, icon: Flag },
    { id: 'accounts' as const, label: 'Users & Badges', badge: users.length, icon: UsersRound },
    { id: 'games' as const, label: 'Games Tracker', badge: summary?.total ?? games.length, icon: Gamepad2 },
    { id: 'livebots' as const, label: 'Live Bots', icon: Bot },
    { id: 'broadcast' as const, label: 'Broadcast', icon: Bell },
    { id: 'guests' as const, label: 'Inactive Guests', badge: inactiveGuestCount, icon: UserRound },
    { id: 'moderation' as const, label: 'Cleanup & Storage', icon: HardDrive },
    { id: 'themes' as const, label: 'Themes & Weather', icon: Palette },
  ];
  const activeNavLabel = navItems.find(item => item.id === activeTab)?.label || 'Overview';

  const selectAdminTab = (tabId: AdminTab) => {
    if (tabId === 'livebots') setHasOpenedLiveBots(true);
    setActiveTab(tabId);
    setSidebarOpen(false);
  };

  const APP_SLICE_COLORS = ['var(--accent)', 'var(--success)', 'var(--warning)', '#8B5CF6', '#EC4899', '#06B6D4'];
  const storageAppSlices: PieSlice[] =
    storage?.apps && storage.apps.length > 0
      ? [
          ...storage.apps.map((app, index) => ({
            label: app.label,
            value: Math.round(app.usedBytes / (1024 * 1024)),
            color: APP_SLICE_COLORS[index % APP_SLICE_COLORS.length],
          })),
          {
            label: 'Free (MB)',
            value: Math.max(
              0,
              Math.round(((storage?.limitBytes ?? 0) - (storage?.usedBytes ?? 0)) / (1024 * 1024))
            ),
            color: 'var(--surface-elevated)',
          },
        ]
      : [
          { label: 'Used (MB)', value: Math.round((storage?.usedBytes ?? 0) / (1024 * 1024)), color: 'var(--accent)' },
          {
            label: 'Free (MB)',
            value: Math.max(
              0,
              Math.round(((storage?.limitBytes ?? 0) - (storage?.usedBytes ?? 0)) / (1024 * 1024))
            ),
            color: 'var(--surface-elevated)',
          },
        ];

  return (
    <main className="gz-ambient-light flex min-h-[100dvh] bg-[var(--background)] text-[var(--text-primary)]">
      {sidebarOpen && (
        <div
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
          className="profile-overlay fixed inset-0 z-40 md:hidden"
        />
      )}

      {/* Persistent Desktop Sidebar / Mobile Slide-Over Drawer */}
      <aside
        aria-label="Admin navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-[252px] shrink-0 flex-col border-r border-[var(--glass-border)] bg-[var(--surface-primary)] transition-transform duration-200 md:static md:translate-x-0 ${
          sidebarOpen ? 'translate-x-0 shadow-[0_16px_44px_rgba(0,0,0,0.42)]' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[var(--glass-border)] px-4 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <UserAvatar
              username={ownerUser?.username || 'Owner'}
              src={ownerUser?.profileImage}
              gender={ownerUser?.gender}
              size="sm"
              shape="squircle"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {ownerUser?.username || 'Management'}
              </p>
              <p className="truncate text-[11px] text-[var(--accent-text)]">
                {isAdmin ? 'Admin Console' : 'Moderator Console'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:hidden"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {navItems.map(item => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => selectAdminTab(item.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-[9px] px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--cta-bg)] text-[var(--cta-text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <item.icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && (
                  <span
                    className={`shrink-0 rounded-[6px] px-1.5 py-0.5 text-[10px] tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--surface-secondary)] text-[var(--text-muted)]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-[var(--glass-border)] p-3">
          <div className="flex items-center justify-between gap-2">
            <Link
              href={chatReturnHref}
              onClick={() => {
                try {
                  sessionStorage.removeItem('goszip-from-chat');
                } catch {
                  // Ignore storage restrictions.
                }
              }}
              className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Chat</span>
            </Link>
            <ThemeToggleButton compact />
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="min-w-0 flex-1 px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          {/* Compact Top Bar */}
          <header className="mb-6 flex items-center justify-between gap-3 border-b border-[var(--glass-border)] pb-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open admin menu"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] border border-[var(--glass-border)] bg-[var(--surface-primary)] text-[var(--text-primary)] md:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-semibold tracking-tight text-[var(--text-primary)] sm:text-xl">
                  {activeNavLabel}
                </h1>
                <p className="truncate text-[11px] text-[var(--text-muted)]">
                  Members, games, storage and access
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                className="inline-flex h-9 items-center gap-1.5 rounded-[9px] border border-[var(--glass-border-strong)] bg-[var(--surface-primary)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--surface-secondary)] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{refreshing ? 'Syncing…' : 'Refresh'}</span>
              </button>
            </div>
          </header>

          {error && (
            <p role="alert" className="mb-4 rounded-[10px] border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-3.5 py-2.5 text-xs text-[var(--danger)]">
              {error}
            </p>
          )}

          {/* Unified KPI Tracker Strip (Overview only) */}
          {activeTab === 'overview' && (
          <section className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <article className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-3.5 shadow-[var(--glass-highlight)] sm:p-4">
              <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <span>Members</span>
                <UsersRound className="h-3.5 w-3.5 text-[var(--accent-text)]" />
              </div>
              <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{stats?.users ?? '—'}</p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                <span className="font-semibold text-[var(--success)]">{stats?.activeUsers ?? 0} online</span> · +{stats?.newUsersToday ?? 0} today
              </p>
            </article>

            <article className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-3.5 shadow-[var(--glass-highlight)] sm:p-4">
              <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <span>Messages today</span>
                <MessageSquareText className="h-3.5 w-3.5 text-[var(--accent-text)]" />
              </div>
              <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{stats?.messagesToday ?? '—'}</p>
              <p className="mt-1 truncate text-[11px] text-[var(--text-secondary)]">
                {stats?.wallMessages ?? 0} wall · {stats?.directMessages ?? 0} DMs
              </p>
            </article>

            <button
              type="button"
              onClick={() => selectAdminTab('games')}
              aria-label={`Open games tracker, ${summary?.total ?? 0} games`}
              className="w-full rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-3.5 text-left shadow-[var(--glass-highlight)] transition-colors hover:border-[var(--accent-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:p-4"
            >
              <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <span>Games</span>
                <Gamepad2 className="h-3.5 w-3.5 text-[var(--accent-text)]" />
              </div>
              <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{summary?.total ?? 0}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                <span className="rounded-[5px] bg-[var(--success)]/12 px-1.5 py-0.5 text-[var(--success)]">{summary?.running ?? 0} live</span>
                <span className="rounded-[5px] bg-[var(--warning)]/12 px-1.5 py-0.5 text-[var(--warning)]">{summary?.stale ?? 0} stale</span>
                <span className="rounded-[5px] bg-[var(--surface-secondary)] px-1.5 py-0.5 text-[var(--text-secondary)]">{summary?.done ?? 0} done</span>
              </div>
            </button>

            <article className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-3.5 shadow-[var(--glass-highlight)] sm:p-4">
              <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)]">
                <span>Rooms &amp; storage</span>
                <HardDrive className="h-3.5 w-3.5 text-[var(--accent-text)]" />
              </div>
              <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{stats?.totalRooms ?? '—'}</p>
              <p className="mt-1 truncate text-[11px] text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--warning)]">{stats?.staleChatRooms ?? 0} stale</span> · {storagePct}% used
              </p>
            </article>
          </section>
          )}

        {hasOpenedLiveBots && (
          <div className={activeTab === 'livebots' ? 'space-y-4' : 'hidden'} aria-hidden={activeTab !== 'livebots'}>
            {isAdmin ? (
              <LiveBotsPanel key={liveBotsRevision} token={token || ''} />
            ) : (
              <section className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-6 text-center shadow-[var(--glass-highlight)]">
                <span className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-[11px] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
                  <ShieldAlert className="h-5 w-5" />
                </span>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Admins Page</h2>
                <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-[var(--text-secondary)]">
                  Live Bots management is restricted to Owners and Queen admins.
                </p>
              </section>
            )}
          </div>
        )}

        {/* BROADCAST ANNOUNCEMENT TAB (Admins & Moderators) */}
        {activeTab === 'broadcast' && (
          <section className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4 shadow-[var(--glass-highlight)] sm:p-5">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[var(--accent-text)]" />
              <h2 className="text-sm font-semibold">Broadcast announcement</h2>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Send an announcement to all members&apos; notification bell and push alerts (auto-expires after 1 day).
            </p>
            <form onSubmit={sendBroadcast} className="mt-3.5 space-y-2.5">
              <input
                value={broadcastTitle}
                onChange={event => setBroadcastTitle(event.target.value)}
                maxLength={80}
                placeholder="Title (optional, defaults to Goszip Announcement)"
                className="h-[38px] w-full rounded-[9px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)]"
              />
              <textarea
                required
                rows={3}
                maxLength={240}
                value={broadcastBody}
                onChange={event => setBroadcastBody(event.target.value)}
                placeholder="Write announcement (up to 240 characters)…"
                className="w-full resize-none rounded-[9px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-3 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)]"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                {broadcastNotice ? (
                  <p role="status" className="text-xs font-medium text-[var(--success)]">
                    {broadcastNotice}
                  </p>
                ) : (
                  <span className="text-[11px] text-[var(--text-muted)]">{broadcastBody.length}/240</span>
                )}
                <button
                  type="submit"
                  disabled={broadcastSending || !broadcastBody.trim()}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-[9px] bg-[var(--cta-bg)] px-4 text-xs font-semibold text-[var(--cta-text)] transition-opacity hover:opacity-90 disabled:opacity-45"
                >
                  {broadcastSending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  Send broadcast
                </button>
              </div>
            </form>
          </section>
        )}

        {/* REPORTS & ESCALATED VIOLATIONS TAB */}
        {activeTab === 'reports' && (
          <div className="space-y-5">
            {/* Admin Escalated Violations Section */}
            <section className="overflow-hidden rounded-[12px] border border-[var(--danger)]/30 bg-[var(--surface-primary)] shadow-[var(--glass-highlight)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-border)] bg-[var(--danger)]/8 px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-[var(--danger)]" />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Escalated Violations ({escalatedReports.length})
                  </h2>
                </div>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  {isAdmin ? 'Admin review & account deletion' : 'Flagged for Admin action'}
                </span>
              </div>
              {escalatedReports.length === 0 ? (
                <p className="px-5 py-6 text-center text-xs text-[var(--text-muted)]">
                  No escalated violations right now.
                </p>
              ) : (
                <div className="divide-y divide-[var(--glass-border)]">
                  {escalatedReports.map(item => (
                    <div key={item.id} className="flex flex-col justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-5">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-[5px] border border-[var(--danger)]/35 bg-[var(--danger)]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--danger)]">
                            {item.category}
                          </span>
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {item.reportedUsername}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            escalated by {item.escalatedByUsername || 'Moderator'} · {timeAgo(item.escalatedAt || item.createdAt)}
                          </span>
                        </div>
                        {(item.messageText || item.details || item.escalationNote) && (
                          <p className="line-clamp-2 text-xs text-[var(--text-secondary)]">
                            {item.messageText ? `"${item.messageText}"` : ''}
                            {item.messageText && (item.details || item.escalationNote) ? ' — ' : ''}
                            {item.escalationNote || item.details}
                          </p>
                        )}
                      </div>
                      {isAdmin && (
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={reportBusyId === item.id}
                            onClick={() => void updateReportStatus(item.id, 'resolve')}
                            className="h-8 rounded-[7px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent-border)] disabled:opacity-45"
                          >
                            Resolve
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.reportedUserId || item.reportedUserId === adminId}
                            onClick={() => void deleteReportedAccount(item.reportedUserId, item.reportedUsername)}
                            className="inline-flex h-8 items-center gap-1 rounded-[7px] border border-[var(--danger)]/35 bg-[var(--danger)]/12 px-2.5 text-[11px] font-semibold text-[var(--danger)] hover:bg-[var(--danger)]/20 disabled:opacity-45"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete User
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* All Reports + Classic Filters */}
            <section className="overflow-hidden rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] shadow-[var(--glass-highlight)]">
              <div className="flex flex-col gap-3 border-b border-[var(--glass-border)] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div>
                  <h2 className="text-sm font-semibold">All Reports ({filteredReports.length})</h2>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    {reportCounts.open} open · {reportCounts.escalated} escalated · {reportCounts.resolved} resolved · {reportCounts.dismissed} dismissed
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter reports by status"
                    value={reportStatusFilter}
                    onChange={event => setReportStatusFilter(event.target.value as 'all' | ReportStatus)}
                    className="h-8 rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)]"
                  >
                    <option value="all">All statuses</option>
                    <option value="open">Open</option>
                    <option value="escalated">Escalated</option>
                    <option value="dismissed">Dismissed</option>
                    <option value="resolved">Resolved</option>
                  </select>
                  <select
                    aria-label="Filter reports by category"
                    value={reportCategoryFilter}
                    onChange={event => setReportCategoryFilter(event.target.value as 'all' | ReportCategory)}
                    className="h-8 rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)]"
                  >
                    <option value="all">All categories</option>
                    {REPORT_CATEGORIES.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter reports by source"
                    value={reportSourceFilter}
                    onChange={event => setReportSourceFilter(event.target.value as 'all' | ReportSource)}
                    className="h-8 rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)]"
                  >
                    <option value="all">All sources</option>
                    <option value="room">Room messages</option>
                    <option value="dm">Personal DMs</option>
                    <option value="user_list">User list</option>
                  </select>
                </div>
              </div>

              <div className="divide-y divide-[var(--glass-border)]">
                {filteredReports.length === 0 ? (
                  <p className="px-5 py-10 text-center text-sm text-[var(--text-secondary)]">
                    No reports match the selected filters.
                  </p>
                ) : (
                  filteredReports.map(item => (
                    <div key={item.id} className="flex flex-col justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-5">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-[5px] border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                              item.status === 'escalated'
                                ? 'border-[var(--danger)]/35 bg-[var(--danger)]/12 text-[var(--danger)]'
                                : item.status === 'open'
                                  ? 'border-[var(--warning)]/35 bg-[var(--warning)]/12 text-[var(--warning)]'
                                  : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-muted)]'
                            }`}
                          >
                            {item.status}
                          </span>
                          <span className="rounded-[5px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                            {item.category}
                          </span>
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {item.reportedUsername}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            reported by {item.reporterUsername} · {item.source === 'dm' ? 'DM' : item.source === 'room' ? 'Room' : 'User list'} · {timeAgo(item.createdAt)}
                          </span>
                        </div>
                        {(item.messageText || item.details) && (
                          <p className="line-clamp-2 text-xs text-[var(--text-secondary)]">
                            {item.messageText ? `"${item.messageText}"` : ''}
                            {item.messageText && item.details ? ' — ' : ''}
                            {item.details}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {item.status === 'open' && (
                          <button
                            type="button"
                            disabled={reportBusyId === item.id}
                            onClick={() => void updateReportStatus(item.id, 'escalate')}
                            className="inline-flex h-8 items-center gap-1 rounded-[7px] border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-2.5 text-[11px] font-semibold text-[var(--danger)] hover:bg-[var(--danger)]/20 disabled:opacity-45"
                          >
                            <ShieldAlert className="h-3 w-3" />
                            Escalate
                          </button>
                        )}
                        {(item.status === 'open' || item.status === 'escalated') && (
                          <button
                            type="button"
                            disabled={reportBusyId === item.id}
                            onClick={() => void updateReportStatus(item.id, 'dismiss')}
                            className="h-8 rounded-[7px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45"
                          >
                            Dismiss
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'guests' && (
          <section className="overflow-hidden rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)]">
            <div className="flex flex-col gap-3 border-b border-[var(--glass-border)] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div>
                <h2 className="text-sm font-semibold">Inactive guest accounts</h2>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Guests inactive for at least 6 hours. Clearing them also removes their messages, media, and conversation data.
                </p>
              </div>
              <button
                type="button"
                disabled={clearingGuests || inactiveGuestCount === 0}
                onClick={() => void clearInactiveGuests()}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-[8px] border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-3 text-xs font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/20 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {clearingGuests ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                {clearingGuests ? 'Clearing…' : `Clear inactive (${inactiveGuestCount})`}
              </button>
            </div>
            {guestNotice && (
              <p role="status" className="border-b border-[var(--glass-border)] px-4 py-2.5 text-xs text-[var(--text-secondary)] sm:px-5">
                {guestNotice}
              </p>
            )}
            <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
              {inactiveGuests.length === 0 ? (
                <p className="col-span-full px-5 py-10 text-center text-sm text-[var(--text-secondary)]">
                  No inactive guest accounts to clear.
                </p>
              ) : (
                inactiveGuests.map(guest => (
                  <article key={guest.id} className="flex min-w-0 items-center justify-between gap-3 rounded-[10px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-3.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <UserAvatar username={guest.username} src={guest.profileImage} gender={guest.gender} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{guest.username}</p>
                          <span className="rounded-[5px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-text)]">Guest</span>
                        </div>
                        <p className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">
                          Inactive {timeAgo(guest.lastActive || guest.createdAt)} · Joined {new Date(guest.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                    <Clock className="h-4 w-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
                  </article>
                ))
              )}
              {inactiveGuestCount > inactiveGuests.length && (
                <p className="col-span-full px-2 text-center text-[10px] text-[var(--text-muted)]">
                  Showing {inactiveGuests.length} of {inactiveGuestCount} inactive guests. Large backlogs may need another cleanup run.
                </p>
              )}
            </div>
          </section>
        )}

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-4">
            {/* Lightweight SVG Pie / Donut Charts */}
            <section className="grid gap-4 md:grid-cols-3">
              <DonutPieChart
                title="Member Presence"
                subtitle="Live online, offline & guest mix"
                centerValue={stats?.users ?? users.length}
                centerLabel="Total"
                slices={[
                  { label: 'Online', value: onlineUsersCount, color: 'var(--success)' },
                  { label: 'Offline', value: offlineMembersCount, color: 'var(--accent)' },
                  { label: 'Guests', value: guestUsersCount, color: 'var(--warning)' },
                ]}
              />
              <DonutPieChart
                title="Activity Mix"
                subtitle="Wall messages, DMs & active games"
                centerValue={(stats?.wallMessages ?? 0) + (stats?.directMessages ?? 0)}
                centerLabel="Msgs"
                slices={[
                  { label: 'Wall', value: stats?.wallMessages ?? 0, color: 'var(--accent)' },
                  { label: 'Direct', value: stats?.directMessages ?? 0, color: 'var(--success)' },
                  { label: 'Games', value: summary?.running ?? 0, color: 'var(--warning)' },
                ]}
              />
              <DonutPieChart
                title="Storage Quota"
                subtitle={storage?.apps?.length ? `${storage.apps.length} UploadThing apps` : 'UploadThing storage'}
                centerValue={`${storagePct}%`}
                centerLabel="Used"
                slices={storageAppSlices}
              />
            </section>

            <section className="grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(240px,0.9fr)]">
              <article className="min-w-0 rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold">Community Activity</h2>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">7-day daily messages and signups</p>
                  </div>
                  <div className="flex gap-3 text-xs text-[var(--text-secondary)]">
                    <span className="flex items-center gap-1.5">
                      <i className="h-2 w-2 rounded-full bg-[var(--accent)]" /> Messages
                    </span>
                    <span className="flex items-center gap-1.5">
                      <i className="h-2 w-2 rounded-full bg-[var(--text-secondary)]" /> Signups
                    </span>
                  </div>
                </div>
                {activity.length ? (
                  <ActivityChart activity={activity} />
                ) : (
                  <p className="grid h-44 place-items-center text-xs text-[var(--text-muted)]">Activity appears as members chat.</p>
                )}
              </article>

              <article className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4 sm:p-5">
                <div className="mb-3.5">
                  <h2 className="text-sm font-semibold">Member Locations</h2>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">Latest sign-in country breakdown</p>
                </div>
                {locations.length ? (
                  <div className="space-y-2.5">
                    {locations.map(location => (
                      <div key={location.country}>
                        <div className="mb-1 flex justify-between gap-3 text-[11px]">
                          <span className="truncate text-[var(--text-primary)]">{location.country}</span>
                          <span className="tabular-nums text-[var(--text-muted)]">{location.users}</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-[4px] bg-[var(--surface-secondary)]">
                          <div
                            className="h-full rounded-[4px] bg-[var(--accent)]"
                            style={{ width: `${Math.max(4, (location.users / Math.max(1, locations[0].users)) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-8 text-center text-xs text-[var(--text-muted)]">Location data appears after members sign in.</p>
                )}
              </article>
            </section>

            {/* Quick System Health Breakdown */}
            <section className="grid gap-3 sm:grid-cols-3">
              <article className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4">
                <p className="text-[11px] font-semibold text-[var(--success)]">Running &amp; Live</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{summary?.running ?? 0} active games</p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {summary?.livePeers ?? 0} connected player(s) across {summary?.liveCount ?? 0} live &amp; {summary?.scribbleCount ?? 0} scribble rooms.
                </p>
              </article>
              <article className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4">
                <p className="text-[11px] font-semibold text-[var(--warning)]">Stale &amp; Idle</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {(summary?.stale ?? 0) + (stats?.staleChatRooms ?? 0)} stale items
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {summary?.stale ?? 0} orphaned games · {stats?.staleChatRooms ?? 0} custom rooms idle &gt;24h.
                </p>
              </article>
              <article className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4">
                <p className="text-[11px] font-semibold text-[var(--accent-text)]">Completed &amp; Chat</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{summary?.done ?? 0} finished</p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {summary?.chatCount ?? 0} embedded chat games · {stats?.directMessagesToday ?? 0} DMs sent today.
                </p>
              </article>
            </section>

            <section className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4 sm:p-5">
              <div className="mb-3">
                <h2 className="text-sm font-semibold">Quick actions</h2>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">Open common admin tasks</p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {[
                  { id: 'accounts' as const, label: 'Manage accounts', icon: UsersRound },
                  { id: 'guests' as const, label: `Guests (${inactiveGuestCount})`, icon: UserRound },
                  { id: 'games' as const, label: 'Games tracker', icon: Gamepad2 },
                  { id: 'livebots' as const, label: 'Live Bots', icon: Bot },
                  { id: 'moderation' as const, label: 'Cleanup & storage', icon: HardDrive },
                ].map(action => (
                  <button
                    key={action.id}
                    type="button"
                    onClick={() => {
                      if (action.id === 'livebots') setHasOpenedLiveBots(true);
                      setActiveTab(action.id);
                    }}
                    className="inline-flex min-h-10 items-center justify-start gap-2 rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--surface-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <action.icon className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                    <span className="truncate">{action.label}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: GAMES & LIVE ROOMS TRACKER */}
        {activeTab === 'games' && (
          <section className="space-y-4">
            <div className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                {/* Status Filter Controls */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'all' as const, label: `All (${summary?.total ?? games.length})` },
                    { id: 'running' as const, label: `Running (${summary?.running ?? 0})` },
                    { id: 'stale' as const, label: `Stale (${summary?.stale ?? 0})` },
                    { id: 'done' as const, label: `Done (${summary?.done ?? 0})` },
                  ].map(pill => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setGameStatusFilter(pill.id)}
                      className={`rounded-[8px] border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        gameStatusFilter === pill.id
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                          : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>

                {/* Bulk Cleanup Controls (Admin Only) */}
                {isAdmin && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(gameBusyKey) || (summary?.stale ?? 0) === 0}
                      onClick={() => setBulkGamesConfirm('stale')}
                      className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--warning)]/35 bg-[var(--warning)]/10 px-2.5 py-1.5 text-xs font-semibold text-[var(--warning)] transition-colors hover:bg-[var(--warning)]/20 disabled:opacity-40"
                    >
                      <Clock className="h-3.5 w-3.5" /> Purge Stale ({summary?.stale ?? 0})
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(gameBusyKey) || (summary?.done ?? 0) === 0}
                      onClick={() => setBulkGamesConfirm('done')}
                      className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] disabled:opacity-40"
                    >
                      <Trophy className="h-3.5 w-3.5" /> Clear Done ({summary?.done ?? 0})
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(gameBusyKey) || games.length === 0}
                      onClick={() => setBulkGamesConfirm('all')}
                      className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-2.5 py-1.5 text-xs font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/20 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete All
                    </button>
                  </div>
                )}
              </div>

              {/* Source Filter + Search */}
              <div className="mt-3 flex flex-col gap-2.5 border-t border-[var(--glass-border)] pt-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'all' as const, label: 'All sources' },
                    { id: 'live' as const, label: `Live (${summary?.liveCount ?? 0})` },
                    { id: 'scribble' as const, label: `Scribble (${summary?.scribbleCount ?? 0})` },
                    { id: 'chat' as const, label: `Chat (${summary?.chatCount ?? 0})` },
                  ].map(src => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => setGameSourceFilter(src.id)}
                      className={`rounded-[7px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        gameSourceFilter === src.id
                          ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {src.label}
                    </button>
                  ))}
                </div>

                <label className="relative block w-full sm:max-w-[260px]">
                  <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    value={gameSearch}
                    onChange={e => setGameSearch(e.target.value)}
                    placeholder="Filter by game, player, winner…"
                    className="h-9 w-full rounded-[9px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)]"
                  />
                </label>
              </div>

              {gamesNotice && (
                <p role="status" className="mt-3 text-xs font-medium text-[var(--success)]">
                  {gamesNotice}
                </p>
              )}
            </div>

            {filteredGames.length === 0 ? (
              <div className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] px-5 py-12 text-center">
                <Gamepad2 className="mx-auto h-8 w-8 text-[var(--text-muted)]" />
                <p className="mt-2.5 text-sm font-medium text-[var(--text-primary)]">No matching games or live rooms right now.</p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">Active Live games, Scribble rooms, and DM/Room games appear here automatically.</p>
              </div>
            ) : (
              <div className="grid gap-2.5 md:grid-cols-2">
                {filteredGames.map(item => {
                  const key = `${item.source}:${item.id}`;
                  const badge = STATUS_BADGES[item.status];
                  const isBusy = gameBusyKey === key;
                  return (
                    <article
                      key={key}
                      className="flex flex-col justify-between gap-3 rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-3.5 transition-colors hover:border-[var(--accent-border)]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] border border-[var(--glass-border)] bg-[var(--surface-secondary)]">
                            <GameKindIcon source={item.source} kind={item.kind} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">{item.title}</h3>
                              <span className="rounded-[5px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                                {SOURCE_LABELS[item.source]}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">{item.subtitle}</p>
                          </div>
                        </div>

                        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-[6px] border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
                          {badge.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--glass-border)] pt-2.5 text-[11px]">
                        <div className="min-w-0 flex-1 text-[var(--text-secondary)]">
                          <span className="block truncate">
                            {item.players.length > 0 ? item.players.join(', ') : `${item.playerCount} player(s)`}
                            {item.winnerName && <span className="ml-2 font-semibold text-[var(--success)]">· Winner: {item.winnerName}</span>}
                          </span>
                          <span className="text-[10px] text-[var(--text-muted)]">Updated {timeAgo(item.updatedAt)}</span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.href && (
                            <Link
                              href={item.href}
                              title="Open game room"
                              aria-label={`Open ${item.title}`}
                              className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-border)]"
                            >
                              <ExternalLink className="h-3 w-3" />
                              Open
                            </Link>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void deleteGameItem(item)}
                              title={`Delete ${item.title}`}
                              aria-label={`Delete ${item.title}`}
                              className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-2.5 text-[11px] font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/20 disabled:opacity-45"
                            >
                              {isBusy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: CLEANUP & STORAGE */}
        {activeTab === 'moderation' && (
          <div className="space-y-4">
            {/* Chat Cleanup Controls (Admin Only) */}
            {isAdmin && (
              <section className="grid gap-4 md:grid-cols-2">
              <article className="flex flex-col justify-between gap-4 rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4 sm:p-5">
                <div>
                  <div className="flex items-center gap-2">
                    <MessageSquareText className="h-4 w-4 text-[var(--danger)]" />
                    <h2 className="text-sm font-semibold">Clear all wall chats</h2>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-5 text-[var(--text-secondary)]">
                    Delete every message across Lounge and all chat rooms ({stats?.wallMessages ?? 0} active) along with room media.
                  </p>
                  {wallNotice && (
                    <p role="status" className="mt-2 text-xs font-medium text-[var(--success)]">
                      {wallNotice}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setClearConfirmOpen(true)}
                  disabled={clearingWall}
                  className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-[9px] border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-4 text-xs font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/20 disabled:opacity-45"
                >
                  {clearingWall ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  Delete all wall chats
                </button>
              </article>

              <article className="flex flex-col justify-between gap-4 rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4 sm:p-5">
                <div>
                  <div className="flex items-center gap-2">
                    <MessageSquareLock className="h-4 w-4 text-[var(--danger)]" />
                    <h2 className="text-sm font-semibold">Clear all personal chats</h2>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-5 text-[var(--text-secondary)]">
                    Permanently purge all 1-to-1 direct messages and DM media across every user ({stats?.directMessages ?? 0} active).
                  </p>
                  {dmNotice && (
                    <p role="status" className="mt-2 text-xs font-medium text-[var(--success)]">
                      {dmNotice}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setClearDmConfirmOpen(true)}
                  disabled={clearingDm}
                  className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-[9px] border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-4 text-xs font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/20 disabled:opacity-45"
                >
                  {clearingDm ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  Clear all personal chats
                </button>
              </article>
            </section>
            )}

            {/* Media Storage */}
            {storage && (
              <section className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4 sm:p-5">
                {(() => {
                  const limit = Math.max(1, storage.limitBytes);
                  const rawPct = Math.min(100, Math.round((storage.usedBytes / limit) * 1000) / 10);
                  const barPct = storage.usedBytes > 0 ? Math.max(1.5, rawPct) : 0;
                  const providerLabel =
                    storage.provider === 'uploadthing'
                      ? 'UploadThing · Free 2 GB tier'
                      : storage.provider === 'r2'
                        ? 'Cloudflare R2'
                        : 'MongoDB TTL fallback';
                  const barTone =
                    rawPct >= 85
                      ? 'bg-[var(--danger)]'
                      : rawPct >= 65
                        ? 'bg-[var(--warning)]'
                        : 'bg-[var(--accent)]';

                  return (
                    <>
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <HardDrive className="h-4 w-4 text-[var(--accent-text)]" />
                            <h2 className="text-sm font-semibold">
                              Media storage · {formatStorageSize(storage.usedBytes)} / {formatStorageSize(storage.limitBytes)} ({rawPct}%)
                            </h2>
                          </div>
                          <p className="mt-1 text-[11px] leading-5 text-[var(--text-secondary)]">
                            {providerLabel} · {storage.filesCount} file{storage.filesCount === 1 ? '' : 's'} ({storage.roomFilesCount} room ·{' '}
                            {storage.dmFilesCount} DM). Auto-prunes before {formatStorageSize(storage.capBytes)}.
                          </p>
                          {storageNotice && (
                            <p role="status" className="mt-2 text-xs font-medium text-[var(--success)]">
                              {storageNotice}
                            </p>
                          )}
                        </div>
                        {isAdmin ? (
                          <button
                            type="button"
                            onClick={() => setPurgeStorageOpen(true)}
                            disabled={purgingStorage}
                            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-[9px] border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-3.5 text-xs font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/20 disabled:opacity-45"
                          >
                            {purgingStorage ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                            Delete all stored files
                          </button>
                        ) : (
                          <span className="inline-flex h-8 shrink-0 items-center rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3 text-[11px] font-medium text-[var(--text-muted)]">
                            View only
                          </span>
                        )}
                      </div>

                      <div className="mt-3.5">
                        <div className="h-2 w-full overflow-hidden rounded-[4px] border border-[var(--glass-border)] bg-[var(--surface-secondary)]">
                          <div
                            role="progressbar"
                            aria-label="Media storage used"
                            aria-valuenow={Math.round(rawPct)}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            className={`h-full rounded-[4px] transition-[width] duration-300 ${barTone}`}
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                          <span>0 B</span>
                          <span>Auto-prune cap: {formatStorageSize(storage.capBytes)}</span>
                          <span>{formatStorageSize(storage.limitBytes)}</span>
                        </div>
                      </div>

                      {storage.apps && storage.apps.length > 0 && (
                        <div className="mt-5 space-y-4 border-t border-[var(--glass-border)] pt-5">
                          <DonutPieChart
                            title="All Storage Apps Combined"
                            subtitle={`${storage.apps.length} configured app${storage.apps.length === 1 ? '' : 's'} · auto-failover to lowest usage`}
                            centerValue={`${rawPct}%`}
                            centerLabel="Total"
                            slices={storageAppSlices}
                          />

                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {storage.apps.map((app, index) => {
                              const appPct = Math.min(100, Math.round((app.usedBytes / Math.max(1, app.limitBytes)) * 1000) / 10);
                              const usedMb = Math.round((app.usedBytes / (1024 * 1024)) * 10) / 10;
                              const freeMb = Math.max(0, Math.round(((app.limitBytes - app.usedBytes) / (1024 * 1024)) * 10) / 10);
                              const appColor = APP_SLICE_COLORS[index % APP_SLICE_COLORS.length];
                              return (
                                <div key={app.appId} className="flex flex-col justify-between gap-3 rounded-[11px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-3.5">
                                  <DonutPieChart
                                    title={app.label}
                                    subtitle={`${formatStorageSize(app.usedBytes)} / ${formatStorageSize(app.limitBytes)} · ${app.filesUploaded} file${app.filesUploaded === 1 ? '' : 's'}`}
                                    centerValue={`${appPct}%`}
                                    centerLabel="Used"
                                    slices={[
                                      { label: 'Used (MB)', value: usedMb, color: appColor },
                                      { label: 'Free (MB)', value: freeMb, color: 'var(--surface-elevated)' },
                                    ]}
                                  />
                                  {isAdmin && (
                                    <button
                                      type="button"
                                      disabled={purgingStorage}
                                      onClick={() => void purgeAllStorageFiles(app.appId)}
                                      className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-[7px] border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-2.5 text-[11px] font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/20 disabled:opacity-45"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                      Clean up {app.label}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </section>
            )}
          </div>
        )}

        {/* TAB 4: ACCOUNTS (Compact Single-Row List + Inactivity Filters + Multi-Select) */}
        {activeTab === 'accounts' && (
          <section className="overflow-hidden rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)]">
            <div className="space-y-3 border-b border-[var(--glass-border)] p-4 sm:px-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold">Accounts ({filteredUsers.length})</h2>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    Filter inactive accounts, edit badges/roles, or bulk delete.
                  </p>
                </div>
                <label className="relative block w-full sm:max-w-[260px]">
                  <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                    placeholder="Search accounts"
                    className="h-9 w-full rounded-[9px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] pl-9 pr-3 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)]"
                  />
                </label>
              </div>

              {/* Classic Inactivity Filter Dropdown + Bulk Select Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span className="font-medium">Filter:</span>
                  <select
                    aria-label="Filter accounts by inactivity"
                    value={inactivityDays}
                    onChange={event => {
                      setInactivityDays(event.target.value as 'all' | '7' | '30' | '60' | '90');
                      setSelectedUserIds([]);
                    }}
                    className="h-8 rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)]"
                  >
                    <option value="all">All accounts</option>
                    <option value="7">Inactive &gt; 7 days</option>
                    <option value="30">Inactive &gt; 30 days</option>
                    <option value="60">Inactive &gt; 60 days</option>
                    <option value="90">Inactive &gt; 90 days</option>
                  </select>
                </label>

                {isAdmin && (
                  <div className="flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={selectableFilteredIds.length > 0 && selectedVisibleCount === selectableFilteredIds.length}
                        onChange={event => {
                          if (event.target.checked) {
                            setSelectedUserIds(selectableFilteredIds);
                          } else {
                            setSelectedUserIds([]);
                          }
                        }}
                        className="h-3.5 w-3.5 accent-[var(--accent)]"
                      />
                      <span>Select all ({selectableFilteredIds.length})</span>
                    </label>

                    <button
                      type="button"
                      disabled={selectedUserIds.length === 0 || bulkDeletingUsers}
                      onClick={() => void deleteSelectedUsers()}
                      className="inline-flex h-7 items-center gap-1.5 rounded-[7px] border border-[var(--danger)]/35 bg-[var(--danger)]/12 px-2.5 text-[11px] font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/20 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {bulkDeletingUsers ? (
                        <LoaderCircle className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                      <span>Delete ({selectedUserIds.length})</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Compact Single-Row User List */}
            <div className="divide-y divide-[var(--glass-border)]">
              {filteredUsers.length === 0 ? (
                <p className="px-5 py-10 text-center text-sm text-[var(--text-secondary)]">No accounts match this filter.</p>
              ) : (
                filteredUsers.map(person => {
                  const isSelf = person.id === adminId;
                  const checked = selectedUserIds.includes(person.id);
                  return (
                    <div
                      key={person.id}
                      className="flex min-w-0 items-center justify-between gap-2.5 px-3 py-2.5 transition-colors hover:bg-[var(--surface-secondary)]/55 sm:px-5"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        {isAdmin && (
                          <input
                            type="checkbox"
                            disabled={isSelf || bulkDeletingUsers}
                            checked={checked}
                            aria-label={`Select ${person.username}`}
                            onChange={event => {
                              if (event.target.checked) {
                                setSelectedUserIds(curr => (curr.includes(person.id) ? curr : [...curr, person.id]));
                              } else {
                                setSelectedUserIds(curr => curr.filter(id => id !== person.id));
                              }
                            }}
                            className="h-3.5 w-3.5 shrink-0 accent-[var(--accent)] disabled:opacity-35"
                          />
                        )}
                        <UserAvatar
                          username={person.username}
                          src={person.profileImage}
                          gender={person.gender}
                          size="sm"
                          shape="squircle"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <MemberBadges badges={person.badges} role={person.role} size="xs" />
                            <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">{person.username}</p>
                            {person.isGuest && (
                              <span className="shrink-0 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1 py-0.5 text-[9px] font-semibold text-[var(--accent-text)]">
                                Guest
                              </span>
                            )}
                            <span
                              className={`hidden shrink-0 rounded-[4px] border px-1.5 py-0.5 text-[9px] font-semibold sm:inline-block ${
                                person.role === 'admin'
                                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                  : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-muted)]'
                              }`}
                            >
                              {person.role === 'admin' ? 'Owner' : hasAdminAccess(person) ? 'Staff' : 'Member'}
                            </span>
                          </div>
                          <p className="truncate text-[10px] text-[var(--text-muted)]">
                            Active {timeAgo(person.lastActive || person.createdAt)} · Joined {new Date(person.createdAt).toLocaleDateString()}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isAdmin ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setEditingUserId(person.id)}
                              aria-label={`Edit ${person.username}`}
                              title={`Edit ${person.username}`}
                              className="inline-flex h-8 items-center gap-1 rounded-[7px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)]"
                            >
                              <Pencil className="h-3 w-3" />
                              <span className="hidden sm:inline">Edit</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === person.id || isSelf}
                              onClick={() => void deleteUser(person)}
                              aria-label={`Delete ${person.username}`}
                              title={`Delete ${person.username}`}
                              className="inline-flex h-8 items-center gap-1 rounded-[7px] border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-2.5 text-[11px] font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/18 disabled:opacity-40"
                            >
                              {busyId === person.id ? (
                                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                              <span className="hidden sm:inline">Delete</span>
                            </button>
                          </>
                        ) : (
                          !isSelf && (
                            <button
                              type="button"
                              onClick={() => {
                                setReportUserTarget(person);
                                setReportUserCategory('Harassment');
                                setReportUserDetails('');
                              }}
                              aria-label={`Report ${person.username}`}
                              title={`Report ${person.username} to Admin`}
                              className="inline-flex h-8 items-center gap-1 rounded-[7px] border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-2.5 text-[11px] font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/18"
                            >
                              <Flag className="h-3 w-3" />
                              <span>Report</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        )}

        {/* Moderator Report & Escalate User Modal */}
        {reportUserTarget && (
          <div
            className="profile-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
            onClick={() => setReportUserTarget(null)}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-label={`Report ${reportUserTarget.username}`}
              onClick={event => event.stopPropagation()}
              className="ios-glass-panel w-full max-w-md space-y-4 rounded-[14px] p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--glass-border)] pb-3">
                <div className="flex items-center gap-2">
                  <Flag className="h-4 w-4 text-[var(--danger)]" />
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Report &amp; Escalate {reportUserTarget.username}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setReportUserTarget(null)}
                  aria-label="Close report dialog"
                  className="grid h-8 w-8 place-items-center rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form onSubmit={event => void submitUserListReport(event)} className="space-y-3">
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">Category</span>
                  <select
                    value={reportUserCategory}
                    onChange={event => setReportUserCategory(event.target.value as ReportCategory)}
                    className="h-9 w-full rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)]"
                  >
                    {REPORT_CATEGORIES.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">Reason for escalation</span>
                  <textarea
                    required
                    rows={3}
                    maxLength={400}
                    value={reportUserDetails}
                    onChange={event => setReportUserDetails(event.target.value)}
                    placeholder="Describe the violation for Admins…"
                    className="w-full resize-none rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)]"
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReportUserTarget(null)}
                    className="h-9 rounded-[8px] border border-[var(--glass-border)] px-3.5 text-xs font-medium text-[var(--text-primary)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={reportUserSubmitting || !reportUserDetails.trim()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-[var(--danger)] px-4 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {reportUserSubmitting && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                    Escalate to Admin
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}

        {/* Edit User Modal */}
        {isAdmin && editingUser && (
          <div
            className="profile-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
            onClick={() => setEditingUserId(null)}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-label={`Edit ${editingUser.username}`}
              onClick={event => event.stopPropagation()}
              className="ios-glass-panel w-full max-w-md space-y-4 rounded-[14px] p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-3 border-b border-[var(--glass-border)] pb-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <UserAvatar
                    username={editingUser.username}
                    src={editingUser.profileImage}
                    gender={editingUser.gender}
                    size="sm"
                    shape="squircle"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <MemberBadges badges={editingUser.badges} role={editingUser.role} size="xs" />
                      <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">{editingUser.username}</h3>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Active {timeAgo(editingUser.lastActive || editingUser.createdAt)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingUserId(null)}
                  aria-label="Close edit user dialog"
                  className="grid h-8 w-8 place-items-center rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Badge Assignment */}
              <div className="flex items-center justify-between gap-2 rounded-[9px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">Badge</span>
                  {editingUser.badges.length > 0 ? (
                    editingUser.badges.slice(0, 1).map(badge => (
                      <button
                        key={badge}
                        type="button"
                        disabled={busyId === editingUser.id}
                        onClick={() => void saveBadges(editingUser, [])}
                        title={`Remove ${BADGE_LABELS[badge as MemberBadge] || badge}`}
                        className="inline-flex items-center gap-1 rounded-[5px] transition-opacity hover:opacity-75 disabled:opacity-40"
                      >
                        <MemberBadges badges={[badge]} variant="pill" size="xs" />
                        <X className="h-3 w-3 text-[var(--text-muted)]" />
                      </button>
                    ))
                  ) : (
                    <span className="text-xs text-[var(--text-muted)]">None</span>
                  )}
                </div>
                <select
                  aria-label={`Grant a badge to ${editingUser.username}`}
                  value=""
                  disabled={busyId === editingUser.id}
                  onChange={event => grantBadge(editingUser, event.target.value)}
                  className="h-8 rounded-[7px] border border-[var(--glass-border)] bg-[var(--surface-primary)] px-2.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)] disabled:opacity-40"
                >
                  <option value="">{editingUser.badges.length ? 'Change badge' : 'Grant badge'}</option>
                  {MEMBER_BADGES.filter(badge => editingUser.badges[0] !== badge).map(badge => (
                    <option key={badge} value={badge}>
                      {BADGE_LABELS[badge]}
                    </option>
                  ))}
                </select>
              </div>

              {/* Profile IP Override */}
              {adminCanEditIp && (() => {
                const editing = Boolean(ipOverrideEditing[editingUser.id]);
                const usingLiveIp = !editingUser.adminIpOverrideEnabled && !editing;
                const address = ipDrafts[editingUser.id] ?? editingUser.adminIpOverride ?? '';
                const showSavedAddress = Boolean(editingUser.adminIpOverride) && !editing && !editingUser.adminIpOverrideEnabled;
                return (
                  <div className="space-y-2.5 rounded-[9px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-[var(--text-primary)]">Profile IP</p>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          {editing ? 'Set custom IP' : usingLiveIp ? 'Live IP active' : 'Custom IP active'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={usingLiveIp}
                        disabled={busyId === editingUser.id}
                        onClick={() => {
                          if (editing) {
                            setIpOverrideEditing(current => ({ ...current, [editingUser.id]: false }));
                            setIpOverrideErrors(current => ({ ...current, [editingUser.id]: '' }));
                          } else if (editingUser.adminIpOverrideEnabled) {
                            void updateIpDisplay(editingUser, { adminIpOverrideEnabled: false });
                          } else {
                            setIpDrafts(current => ({ ...current, [editingUser.id]: editingUser.adminIpOverride || '' }));
                            setIpOverrideEditing(current => ({ ...current, [editingUser.id]: true }));
                          }
                        }}
                        className={`relative h-7 w-12 shrink-0 rounded-full border p-0.5 transition-colors disabled:opacity-50 ${usingLiveIp ? 'border-[var(--success)]/45 bg-[var(--success)]/80' : 'border-[var(--accent-border)] bg-[var(--accent)]'}`}
                      >
                        <span className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${usingLiveIp ? 'translate-x-0' : 'translate-x-5'}`} />
                      </button>
                    </div>
                    {showSavedAddress && (
                      <div className="flex items-center justify-between gap-2 rounded-[7px] border border-[var(--glass-border)] bg-[var(--surface-primary)] px-2.5 py-1.5">
                        <span className="text-[10px] text-[var(--text-muted)]">Saved IP</span>
                        <code className="font-mono text-[10px] text-[var(--text-primary)]">{editingUser.adminIpOverride}</code>
                      </div>
                    )}
                    {(editing || editingUser.adminIpOverrideEnabled) && (
                      <form
                        className="space-y-2 border-t border-[var(--glass-border)] pt-2"
                        onSubmit={event => {
                          event.preventDefault();
                          void saveIpOverride(editingUser);
                        }}
                      >
                        <div className="flex gap-2">
                          <input
                            aria-label={`Custom IP address for ${editingUser.username}`}
                            value={address}
                            onChange={event => {
                              const value = event.currentTarget.value;
                              setIpDrafts(current => ({ ...current, [editingUser.id]: value }));
                              setIpOverrideErrors(current => ({ ...current, [editingUser.id]: '' }));
                            }}
                            placeholder="Enter IPv4 or IPv6"
                            maxLength={64}
                            autoComplete="off"
                            spellCheck={false}
                            className="gz-accent-ring h-9 min-w-0 flex-1 rounded-md border border-[var(--glass-border)] bg-[var(--surface-primary)] px-2.5 text-xs text-[var(--text-primary)] outline-none"
                          />
                          <button
                            type="submit"
                            disabled={busyId === editingUser.id || !address.trim()}
                            className="h-9 shrink-0 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 text-xs font-semibold text-[var(--accent-text)] disabled:opacity-40"
                          >
                            Save
                          </button>
                        </div>
                        {ipOverrideErrors[editingUser.id] && (
                          <p role="alert" className="text-[10px] text-[var(--danger)]">{ipOverrideErrors[editingUser.id]}</p>
                        )}
                      </form>
                    )}
                  </div>
                );
              })()}

              {/* Role & Delete */}
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyId === editingUser.id || editingUser.id === adminId}
                  onClick={() => void updateRole(editingUser)}
                  className="inline-flex h-9 items-center justify-center rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-border)] disabled:opacity-40"
                >
                  {editingUser.role === 'admin' ? 'Remove owner' : 'Make owner'}
                </button>
                <button
                  type="button"
                  disabled={busyId === editingUser.id || editingUser.id === adminId}
                  onClick={() => void deleteUser(editingUser)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-3.5 text-xs font-semibold text-[var(--danger)] hover:bg-[var(--danger)]/20 disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete account
                </button>
              </div>
            </section>
          </div>
        )}

        {/* Tab 6: Site Themes & Sidebar Weather */}
        {activeTab === 'themes' && (
          <section className="space-y-4">
            <div className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                    <Palette className="h-4 w-4 text-[var(--accent-text)]" />
                    Chat Wallpapers &amp; Occasion Themes
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Default WhatsApp &amp; weather presets use cached local SVGs. Only new custom wallpaper URLs bump the wallpaper cache version (currently{' '}
                    <span className="font-semibold text-[var(--text-primary)]">v{siteThemeConfig.version}</span>).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={themeSaving}
                  onClick={() => void saveSiteTheme({ chatBgLight: '', chatBgDark: '', sidebarWeather: 'none', weatherTarget: 'both' })}
                  className="rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  Reset all to defaults
                </button>
              </div>

              {themeNotice && (
                <p role="status" className="mt-3 rounded-[9px] border border-[var(--success)]/35 bg-[var(--success)]/10 px-3 py-2 text-xs text-[var(--success)]">
                  {themeNotice}
                </p>
              )}

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {/* Light Theme Background */}
                <div className="rounded-[11px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="theme-bg-light" className="text-xs font-semibold text-[var(--text-primary)]">
                      Light Theme Background
                    </label>
                    {themeLightDraft && (
                      <button
                        type="button"
                        onClick={() => setThemeLightDraft('')}
                        className="text-[11px] font-medium text-[var(--accent-text)] hover:underline"
                      >
                        Use default WhatsApp
                      </button>
                    )}
                  </div>
                  <div
                    className="mt-2.5 h-28 w-full overflow-hidden rounded-[9px] border border-[var(--glass-border)] bg-[#F4F2EE]"
                    style={{
                      backgroundImage: `url("${themeLightDraft.trim() || DEFAULT_CHAT_BG_LIGHT}")`,
                      backgroundRepeat: 'no-repeat',
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }}
                  />
                  <input
                    id="theme-bg-light"
                    type="url"
                    value={themeLightDraft}
                    onChange={event => setThemeLightDraft(event.target.value)}
                    placeholder="https://... (leave empty for default WhatsApp pattern)"
                    className="mt-2.5 h-9 w-full rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-primary)] px-2.5 text-base text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)] sm:text-xs"
                  />
                </div>

                {/* Dark Theme Background */}
                <div className="rounded-[11px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="theme-bg-dark" className="text-xs font-semibold text-[var(--text-primary)]">
                      Dark Theme Background
                    </label>
                    {themeDarkDraft && (
                      <button
                        type="button"
                        onClick={() => setThemeDarkDraft('')}
                        className="text-[11px] font-medium text-[var(--accent-text)] hover:underline"
                      >
                        Use default WhatsApp
                      </button>
                    )}
                  </div>
                  <div
                    className="mt-2.5 h-28 w-full overflow-hidden rounded-[9px] border border-[var(--glass-border)] bg-[#0B0D12]"
                    style={{
                      backgroundImage: `url("${themeDarkDraft.trim() || DEFAULT_CHAT_BG_DARK}")`,
                      backgroundRepeat: 'no-repeat',
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }}
                  />
                  <input
                    id="theme-bg-dark"
                    type="url"
                    value={themeDarkDraft}
                    onChange={event => setThemeDarkDraft(event.target.value)}
                    placeholder="https://... (leave empty for default WhatsApp pattern)"
                    className="mt-2.5 h-9 w-full rounded-[8px] border border-[var(--glass-border)] bg-[var(--surface-primary)] px-2.5 text-base text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)] sm:text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-[12px] border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4 shadow-[var(--glass-highlight)] sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">Sidebar &amp; Chat Wallpaper Weather Layer</h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Choose a GPU-accelerated weather effect and where it appears.
                  </p>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Apply weather to"
                  className="inline-flex shrink-0 flex-wrap items-center gap-1 rounded-[9px] border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-1"
                >
                  {(
                    [
                      { id: 'both', label: 'Sidebar & Chat Walls' },
                      { id: 'sidebar', label: 'Sidebar Only' },
                      { id: 'chat', label: 'Chat Walls Only' },
                    ] as const
                  ).map(option => {
                    const active = themeWeatherTargetDraft === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setThemeWeatherTargetDraft(option.id)}
                        className={`rounded-[7px] px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          active
                            ? 'bg-[var(--cta-bg)] text-[var(--cta-text)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {SIDEBAR_WEATHER_PRESETS.map(preset => {
                  const selected = themeWeatherDraft === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setThemeWeatherDraft(preset.id)}
                      className={`relative min-h-[88px] overflow-hidden rounded-[10px] border p-3.5 text-left transition-colors ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_0_0_1px_var(--accent)]'
                          : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] hover:border-[var(--accent-border)]'
                      }`}
                    >
                      {preset.id !== 'none' && <SidebarWeatherBackdrop preset={preset.id} />}
                      <div className="relative z-[1]">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[var(--text-primary)]">{preset.label}</p>
                          {selected && (
                            <span className="rounded-[5px] bg-[var(--cta-bg)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--cta-text)]">
                              Selected
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] leading-4 text-[var(--text-secondary)]">{preset.description}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  disabled={themeSaving}
                  onClick={() => void saveSiteTheme()}
                  className="inline-flex h-9 items-center gap-2 rounded-[9px] bg-[var(--cta-bg)] px-4 text-xs font-semibold text-[var(--cta-text)] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {themeSaving && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                  <span>{themeSaving ? 'Saving…' : 'Save & Push Live'}</span>
                </button>
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Confirm Clear Wall Chats */}
      {clearConfirmOpen && (
        <div
          className="profile-overlay fixed inset-0 z-50 grid place-items-center p-4"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !clearingWall) setClearConfirmOpen(false);
          }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="clear-wall-title"
            aria-describedby="clear-wall-description"
            className="w-full max-w-sm rounded-[14px] border border-[var(--glass-border-strong)] bg-[var(--surface-primary)] p-5 shadow-2xl"
          >
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-[9px] border border-[var(--danger)]/35 bg-[var(--danger)]/12 text-[var(--danger)]">
              <Trash2 className="h-4 w-4" />
            </div>
            <h2 id="clear-wall-title" className="text-base font-semibold">Delete all wall chats?</h2>
            <p id="clear-wall-description" className="mt-1.5 text-xs leading-5 text-[var(--text-secondary)]">
              This will permanently clear all {stats?.wallMessages ?? 0} wall message{stats?.wallMessages === 1 ? '' : 's'} from Lounge and all chat rooms.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={clearingWall}
                onClick={() => setClearConfirmOpen(false)}
                className="rounded-[9px] border border-[var(--glass-border)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-secondary)] disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingWall}
                onClick={() => void clearAllWallChats()}
                className="inline-flex items-center gap-2 rounded-[9px] bg-[var(--danger)] px-3.5 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-60"
              >
                {clearingWall && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                {clearingWall ? 'Clearing…' : 'Delete all'}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Confirm Clear Personal DMs */}
      {clearDmConfirmOpen && (
        <div
          className="profile-overlay fixed inset-0 z-50 grid place-items-center p-4"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !clearingDm) setClearDmConfirmOpen(false);
          }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="clear-dm-title"
            aria-describedby="clear-dm-description"
            className="w-full max-w-sm rounded-[14px] border border-[var(--glass-border-strong)] bg-[var(--surface-primary)] p-5 shadow-2xl"
          >
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-[9px] border border-[var(--danger)]/35 bg-[var(--danger)]/12 text-[var(--danger)]">
              <MessageSquareLock className="h-4 w-4" />
            </div>
            <h2 id="clear-dm-title" className="text-base font-semibold">Clear all personal chats?</h2>
            <p id="clear-dm-description" className="mt-1.5 text-xs leading-5 text-[var(--text-secondary)]">
              This will permanently delete all {stats?.directMessages ?? 0} direct message{stats?.directMessages === 1 ? '' : 's'} and DM attachments across all users.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={clearingDm}
                onClick={() => setClearDmConfirmOpen(false)}
                className="rounded-[9px] border border-[var(--glass-border)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-secondary)] disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingDm}
                onClick={() => void clearAllDirectChats()}
                className="inline-flex items-center gap-2 rounded-[9px] bg-[var(--danger)] px-3.5 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-60"
              >
                {clearingDm && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                {clearingDm ? 'Clearing…' : 'Clear all DMs'}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Confirm Bulk Game Cleanup */}
      {bulkGamesConfirm && (
        <div
          className="profile-overlay fixed inset-0 z-50 grid place-items-center p-4"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !gameBusyKey) setBulkGamesConfirm(null);
          }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="purge-games-title"
            aria-describedby="purge-games-description"
            className="w-full max-w-sm rounded-[14px] border border-[var(--glass-border-strong)] bg-[var(--surface-primary)] p-5 shadow-2xl"
          >
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-[9px] border border-[var(--danger)]/35 bg-[var(--danger)]/12 text-[var(--danger)]">
              <Gamepad2 className="h-4 w-4" />
            </div>
            <h2 id="purge-games-title" className="text-base font-semibold">
              {bulkGamesConfirm === 'stale'
                ? 'Purge stale games & rooms?'
                : bulkGamesConfirm === 'done'
                  ? 'Clear completed games?'
                  : 'Delete all created games?'}
            </h2>
            <p id="purge-games-description" className="mt-1.5 text-xs leading-5 text-[var(--text-secondary)]">
              {bulkGamesConfirm === 'stale'
                ? `Removes ${summary?.stale ?? 0} stale/idle games across Live rooms, Scribble lobbies, and chats.`
                : bulkGamesConfirm === 'done'
                  ? `Removes ${summary?.done ?? 0} finished games and ended Scribble rooms.`
                  : `Permanently deletes all ${summary?.total ?? 0} tracked Live games, Scribble rooms, and chat game messages.`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(gameBusyKey)}
                onClick={() => setBulkGamesConfirm(null)}
                className="rounded-[9px] border border-[var(--glass-border)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-secondary)] disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(gameBusyKey)}
                onClick={() => void bulkDeleteGames(bulkGamesConfirm)}
                className="inline-flex items-center gap-2 rounded-[9px] bg-[var(--danger)] px-3.5 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-60"
              >
                {gameBusyKey && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                Confirm
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Confirm Purge Storage */}
      {purgeStorageOpen && (
        <div
          className="profile-overlay fixed inset-0 z-50 grid place-items-center p-4"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !purgingStorage) setPurgeStorageOpen(false);
          }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="purge-storage-title"
            aria-describedby="purge-storage-description"
            className="w-full max-w-sm rounded-[14px] border border-[var(--glass-border-strong)] bg-[var(--surface-primary)] p-5 shadow-2xl"
          >
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-[9px] border border-[var(--danger)]/35 bg-[var(--danger)]/12 text-[var(--danger)]">
              <Trash2 className="h-4 w-4" />
            </div>
            <h2 id="purge-storage-title" className="text-base font-semibold">Delete all stored media files?</h2>
            <p id="purge-storage-description" className="mt-1.5 text-xs leading-5 text-[var(--text-secondary)]">
              This will permanently remove all {storage?.filesCount ?? 0} uploaded files ({formatStorageSize(storage?.usedBytes ?? 0)}) from storage.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={purgingStorage}
                onClick={() => setPurgeStorageOpen(false)}
                className="rounded-[9px] border border-[var(--glass-border)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-secondary)] disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={purgingStorage}
                onClick={() => void purgeAllStorageFiles()}
                className="inline-flex items-center gap-2 rounded-[9px] bg-[var(--danger)] px-3.5 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-60"
              >
                {purgingStorage && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                {purgingStorage ? 'Deleting…' : 'Delete all files'}
              </button>
            </div>
          </section>
        </div>
      )}
      </div>
    </main>
  );
}
