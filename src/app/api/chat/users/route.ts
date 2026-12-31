import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/auth';
import { sortUsersByRank } from '@/lib/badges';
import { isLiveBotOnline } from '@/lib/liveBots';
import { connectDB } from '@/lib/mongodb';
import { getCachedUserRoster } from '@/lib/presenceCache';
import LiveBot from '@/models/LiveBot';
import User from '@/models/User';

export const dynamic = 'force-dynamic';

interface ContactRecord {
  _id: mongoose.Types.ObjectId;
  username: string;
  lastActive?: Date | null;
}

const BOT_CACHE_TTL_MS = 30_000;
const globalBotCache = globalThis as typeof globalThis & {
  __goszipLiveBotCache?: {
    botsByUserId: Map<string, { availability?: string; onlineUntil?: Date | null; dailyStart?: string; dailyEnd?: string; timezone?: string }>;
    cachedAt: number;
  } | null;
};

async function getCachedBotsMap() {
  const now = Date.now();
  const cached = globalBotCache.__goszipLiveBotCache;
  if (cached && now - cached.cachedAt < BOT_CACHE_TTL_MS) {
    return cached.botsByUserId;
  }
  const bots = await LiveBot.find({})
    .select('userId availability onlineUntil dailyStart dailyEnd timezone')
    .lean();
  const botsByUserId = new Map(bots.map(bot => [bot.userId.toString(), bot]));
  globalBotCache.__goszipLiveBotCache = { botsByUserId, cachedAt: now };
  return botsByUserId;
}

export async function GET(request: NextRequest) {
  try {
    const currentUser = await getRequestUser(request);
    if (!currentUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search')?.trim();
    const rawLimit = Number(searchParams.get('limit'));
    const rawOffset = Number(searchParams.get('offset'));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, Math.floor(rawLimit)) : 200;
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;

    await connectDB();
    if (!search && offset === 0 && limit >= 200) {
      const roster = await getCachedUserRoster(currentUser._id.toString());
      return NextResponse.json({
        success: true,
        users: roster.users,
        hasMore: false,
        nextOffset: null,
      }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const query: Record<string, unknown> = { _id: { $ne: currentUser._id } };
    if (search) query.username = { $regex: search.slice(0, 40), $options: 'i' };

    const users = await User.find(query)
      .select('_id username profileImage gender status badges dateOfBirth role lastActive')
      .sort({ username: 1 })
      .skip(offset)
      .limit(limit + 1)
      .lean() as unknown as Array<ContactRecord & { profileImage?: string; gender?: string; status?: 'free' | 'offline' | 'dnd'; badges?: string[]; dateOfBirth?: Date | null; role?: 'user' | 'admin' }>;

    const hasMore = users.length > limit;
    const pageUsers = hasMore ? users.slice(0, limit) : users;
    const botsByUserId = pageUsers.length > 0 ? await getCachedBotsMap() : new Map();
    const mapped = sortUsersByRank(pageUsers.map(user => ({
      id: user._id.toString(),
      username: user.username,
      profileImage: user.profileImage || '',
      gender: user.gender || '',
      status: botsByUserId.has(user._id.toString())
        ? (isLiveBotOnline(botsByUserId.get(user._id.toString())!) ? 'free' : 'offline')
        : user.status || 'free',
      online: botsByUserId.has(user._id.toString()) && isLiveBotOnline(botsByUserId.get(user._id.toString())!),
      badges: user.badges || [],
      role: user.role || 'user',
      lastActive: user.lastActive?.toISOString() || null,
      birthday: user.dateOfBirth ? new Date(user.dateOfBirth).toISOString().slice(5, 10) : null
    })));
    return NextResponse.json({
      success: true,
      users: mapped,
      hasMore,
      nextOffset: hasMore ? offset + limit : null,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Chatroom contacts error:', error);
    return NextResponse.json({ error: 'Unable to load people.' }, { status: 500 });
  }
}
