import jwt from 'jsonwebtoken';
import type mongoose from 'mongoose';
import type { NextRequest } from 'next/server';
import { hasAdminAccess } from '@/lib/badges';
import { connectDB } from '@/lib/mongodb';
import { isGuestInactive } from '@/lib/guestAccountPolicy';
import LiveBot from '@/models/LiveBot';
import User from '@/models/User';

const jwtSecret = process.env.JWT_SECRET ?? '';

export function createToken(userId: string) {
  if (!jwtSecret) throw new Error('JWT_SECRET must be configured in the project environment.');
  return jwt.sign({ userId }, jwtSecret, { expiresIn: '30d' });
}

export function createManagedBotToken(userId: string, adminId: string) {
  if (!jwtSecret) throw new Error('JWT_SECRET must be configured in the project environment.');
  return jwt.sign({ userId, managedByAdminId: adminId }, jwtSecret, { expiresIn: '12h' });
}

export function verifyToken(token: string): { userId: string; managedByAdminId?: string } | null {
  if (!jwtSecret) return null;
  try {
    const payload = jwt.verify(token, jwtSecret);
    if (typeof payload === 'string' || typeof payload.userId !== 'string') return null;
    if (payload.managedByAdminId !== undefined && typeof payload.managedByAdminId !== 'string') return null;
    return {
      userId: payload.userId,
      ...(typeof payload.managedByAdminId === 'string' ? { managedByAdminId: payload.managedByAdminId } : {}),
    };
  } catch {
    return null;
  }
}

export interface AuthenticatedRequestUser {
  _id: mongoose.Types.ObjectId;
  username: string;
  role: string;
  badges?: string[];
  isGuest?: boolean;
  lastActive?: Date | null;
  createdAt?: Date | null;
}

const AUTH_USER_CACHE_TTL_MS = 10_000;
const globalAuthCache = globalThis as typeof globalThis & {
  __goszipAuthUserCache?: Map<string, { user: AuthenticatedRequestUser; cachedAt: number }>;
};

export function invalidateAuthUserCache(userId?: string) {
  const cache = globalAuthCache.__goszipAuthUserCache;
  if (!cache) return;
  if (userId) cache.delete(userId);
  else cache.clear();
}

export async function getRequestUser(request: NextRequest): Promise<AuthenticatedRequestUser | null> {
  const authorization = request.headers.get('authorization');
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
  const payload = token ? verifyToken(token) : null;
  if (!payload) return null;

  const cache = (globalAuthCache.__goszipAuthUserCache ??= new Map());
  const now = Date.now();
  const cached = !payload.managedByAdminId ? cache.get(payload.userId) : undefined;
  let user: AuthenticatedRequestUser | null = null;

  if (cached && now - cached.cachedAt < AUTH_USER_CACHE_TTL_MS) {
    user = cached.user;
  } else {
    await connectDB();
    if (payload.managedByAdminId) {
      const [admin, managedBot] = await Promise.all([
        User.findById(payload.managedByAdminId).select('role badges').lean(),
        LiveBot.exists({ userId: payload.userId }),
      ]);
      if (!hasAdminAccess(admin) || !managedBot) return null;
    }
    const found = (await User.findById(payload.userId)
      .select('_id username role badges isGuest lastActive createdAt')
      .lean()) as AuthenticatedRequestUser | null;
    if (!found) return null;
    user = found;
    if (!payload.managedByAdminId) {
      if (cache.size > 1000) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
      }
      cache.set(payload.userId, { user: found, cachedAt: now });
    }
  }

  if (!user) return null;
  if (user.isGuest && isGuestInactive(user.lastActive, user.createdAt)) {
    cache.delete(payload.userId);
    const { deleteUsersAndChats } = await import('@/lib/deleteUserData');
    await deleteUsersAndChats([user._id.toString()]);
    return null;
  }
  return user;
}
