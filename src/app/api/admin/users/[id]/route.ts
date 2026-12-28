import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { getAdmin } from '@/lib/admin';
import { canViewIpInfo } from '@/lib/badges';
import { getRequestUser } from '@/lib/auth';
import { connectDB } from '@/lib/mongodb';
import { deleteUsersAndChats } from '@/lib/deleteUserData';
import Report from '@/models/Report';
import User from '@/models/User';
import { MEMBER_BADGES } from '@/lib/badges';
import { computeAge } from '@/lib/profile';
import { hasLocationDetails, lookupIpLocation, type IpLocationDetails } from '@/lib/networkInfo';
import LiveBot from '@/models/LiveBot';
import { isIP } from 'node:net';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const viewer = await getRequestUser(request);
    if (!viewer || (!getAdminForViewer(viewer) && !canViewIpInfo(viewer))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { id } = await params;
    if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: 'Invalid account.' }, { status: 400 });
    await connectDB();
    const fullAccess = Boolean(getAdminForViewer(viewer));
    const liveBot = fullAccess ? await LiveBot.findOne({ userId: id }).select('_id ownerAdminId').lean() : null;
    const canImpersonateBot = Boolean(liveBot && liveBot.ownerAdminId?.toString() === viewer._id.toString());
    const person = await User.findById(id).select('_id username role createdAt lastActive profileImage gender status bio badges dateOfBirth isGuest adminTweaked lastIpLocation +lastIp').lean() as {
      _id: mongoose.Types.ObjectId;
      username: string;
      role: 'user' | 'admin';
      createdAt: Date;
      lastActive?: Date | null;
      profileImage?: string;
      gender?: string;
      isGuest?: boolean;
      status?: 'free' | 'offline' | 'dnd';
      bio?: string;
      badges?: string[];
      dateOfBirth?: Date | null;
      lastIp?: string;
      adminTweaked?: boolean;
      lastIpLocation?: Partial<IpLocationDetails>;
    } | null;
    if (!person) return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    const isGuest = Boolean(person.isGuest);
    const effectiveIp = person.lastIp || '';
    let resolvedLocation: Partial<IpLocationDetails> = person.lastIpLocation || {};
    if (person.adminTweaked && effectiveIp && !hasLocationDetails(resolvedLocation)) {
      const lookedUp = await lookupIpLocation(effectiveIp);
      if (lookedUp) {
        resolvedLocation = lookedUp;
        await User.collection.updateOne({ _id: person._id }, { $set: { lastIpLocation: lookedUp } });
      }
    }
    return NextResponse.json({
      success: true,
      user: {
        id: person._id.toString(), username: person.username, role: person.role,
        ...(fullAccess ? { isGuest, isLiveBot: Boolean(liveBot), canImpersonateBot, liveBotId: canImpersonateBot ? liveBot!._id.toString() : null } : {}),
        createdAt: person.createdAt, lastActive: person.lastActive,
        profileImage: person.profileImage || '', gender: person.gender || '', status: person.status || 'free', bio: person.bio || '', badges: person.badges || [],
        ...(fullAccess ? { age: computeAge(person.dateOfBirth), dateOfBirth: person.dateOfBirth || null } : {}),
        ip: effectiveIp,
        location: {
          city: resolvedLocation.city || '',
          region: resolvedLocation.region || '',
          country: resolvedLocation.country || '',
          latitude: resolvedLocation.latitude || '',
          longitude: resolvedLocation.longitude || '',
          organization: resolvedLocation.organization || ''
        }
      }
    }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
  } catch (error) {
    console.error('Chatroom admin profile details error:', error);
    return NextResponse.json({ error: 'Unable to load account details.' }, { status: 500 });
  }
}

function getAdminForViewer(viewer: { role?: string | null; badges?: string[] | null }) {
  return viewer.role === 'admin' || Boolean(viewer.badges?.includes('queen'));
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await getAdmin(request);
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { id } = await params;
    if (!mongoose.isValidObjectId(id) || id === admin._id.toString()) {
      return NextResponse.json({ error: 'Invalid account.' }, { status: 400 });
    }

    const body = await request.json();
    await connectDB();
    const updates: Record<string, unknown> = {};
    const managesIpOverride = body.ip !== undefined || body.adminTweaked !== undefined;
    if (managesIpOverride && admin.role !== 'admin' && !admin.badges?.includes('queen')) {
      return NextResponse.json({ error: 'Admin access is required to change profile IP display.' }, { status: 403 });
    }
    if (body.adminTweaked !== undefined && typeof body.adminTweaked !== 'boolean') {
      return NextResponse.json({ error: 'IP display toggle must be enabled or disabled.' }, { status: 400 });
    }
    if (body.ip !== undefined) {
      if (typeof body.ip !== 'string' || body.ip.length > 64) {
        return NextResponse.json({ error: 'Enter a valid IPv4 or IPv6 address.' }, { status: 400 });
      }
      const nextIp = body.ip.trim();
      if (nextIp && isIP(nextIp) === 0) return NextResponse.json({ error: 'Enter a valid IPv4 or IPv6 address.' }, { status: 400 });
      updates.lastIp = nextIp;
    }
    if (managesIpOverride) {
      const nextTweaked = body.adminTweaked !== undefined ? body.adminTweaked : Boolean(updates.lastIp);
      if (nextTweaked) {
        const ipForLookup = typeof updates.lastIp === 'string'
          ? updates.lastIp
          : ((await User.collection.findOne(
              { _id: new mongoose.Types.ObjectId(id) },
              { projection: { lastIp: 1 } }
            ) as { lastIp?: string } | null)?.lastIp || '');
        if (!ipForLookup) {
          return NextResponse.json({ error: 'Set an IP address before enabling the display override.' }, { status: 400 });
        }
        updates.adminTweaked = true;
        updates.lastIp = ipForLookup;
        const lookedUp = await lookupIpLocation(ipForLookup);
        updates.lastIpLocation = lookedUp || {
          city: '',
          region: '',
          country: '',
          latitude: '',
          longitude: '',
          organization: '',
        };
      } else {
        updates.adminTweaked = false;
        updates.lastIp = '';
        updates.lastIpLocation = {
          city: '',
          region: '',
          country: '',
          latitude: '',
          longitude: '',
          organization: '',
        };
      }
    }
    if (body.role !== undefined) {
      if (body.role !== 'admin' && body.role !== 'user') return NextResponse.json({ error: 'Role must be user or admin.' }, { status: 400 });
      updates.role = body.role;
    }
    if (body.badges !== undefined) {
      if (!Array.isArray(body.badges) || body.badges.length > 1 || body.badges.some((badge: unknown) => typeof badge !== 'string' || !MEMBER_BADGES.includes(badge as typeof MEMBER_BADGES[number]))) {
        return NextResponse.json({ error: 'Choose at most one valid badge.' }, { status: 400 });
      }
      updates.badges = [...new Set(body.badges)];
    }
    if (!Object.keys(updates).length) return NextResponse.json({ error: 'No account changes provided.' }, { status: 400 });
    const targetId = new mongoose.Types.ObjectId(id);
    const writeResult = await User.collection.updateOne({ _id: targetId }, { $set: updates });
    if (!writeResult.matchedCount) return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    const updatedUser = await User.collection.findOne(
      { _id: targetId },
      { projection: { username: 1, role: 1, badges: 1, adminTweaked: 1, lastIp: 1 } }
    ) as {
      _id: mongoose.Types.ObjectId;
      username: string;
      role: 'user' | 'admin';
      badges?: string[];
      adminTweaked?: boolean;
      lastIp?: string;
    } | null;
    if (!updatedUser) return NextResponse.json({ error: 'User update could not be confirmed.' }, { status: 500 });
    const savedAdminTweaked = updatedUser.adminTweaked === true;
    const savedLastIp = savedAdminTweaked ? (updatedUser.lastIp || '') : '';
    return NextResponse.json({
      success: true,
      user: {
        id: updatedUser._id.toString(),
        username: updatedUser.username,
        role: updatedUser.role,
        badges: updatedUser.badges,
        adminTweaked: savedAdminTweaked,
        lastIp: savedLastIp,
      },
    });
  } catch (error) {
    console.error('Chatroom admin role update error:', error);
    return NextResponse.json({ error: 'Unable to update account.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await getAdmin(request);
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { id } = await params;
    if (!mongoose.isValidObjectId(id) || id === admin._id.toString()) {
      return NextResponse.json({ error: 'You cannot delete the account currently in use.' }, { status: 400 });
    }

    await connectDB();
    const deletedCount = await deleteUsersAndChats([id]);
    if (!deletedCount) return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    await Report.updateMany(
      { reportedUserId: id, status: { $in: ['open', 'escalated'] } },
      {
        $set: {
          status: 'resolved',
          resolvedById: admin._id,
          resolvedByUsername: admin.username,
          resolvedAt: new Date(),
        },
      }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Chatroom admin delete error:', error);
    return NextResponse.json({ error: 'Unable to delete account.' }, { status: 500 });
  }
}
