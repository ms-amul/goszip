import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { getAdmin, getManagementViewer } from '@/lib/admin';
import { deleteUsersAndChats } from '@/lib/deleteUserData';
import { connectDB } from '@/lib/mongodb';
import Report from '@/models/Report';
import User from '@/models/User';

export const dynamic = 'force-dynamic';

interface AdminUserRecord {
  _id: mongoose.Types.ObjectId;
  username: string;
  role: 'user' | 'admin';
  createdAt: Date;
  lastActive?: Date | null;
  profileImage?: string;
  gender?: string;
  isGuest?: boolean;
  badges?: string[];
  dateOfBirth?: Date | null;
  adminIpOverride?: string;
  adminIpOverrideEnabled?: boolean;
}

export async function GET(request: NextRequest) {
  try {
    const viewer = await getManagementViewer(request);
    if (!viewer) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    await connectDB();

    const search = new URL(request.url).searchParams.get('search')?.trim().slice(0, 40);
    const query: Record<string, unknown> = {};
    if (search) query.username = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const users = await User.find(query)
      .select('_id username role createdAt lastActive profileImage gender badges dateOfBirth isGuest adminIpOverride adminIpOverrideEnabled')
      .sort({ createdAt: -1 })
      .limit(250)
      .lean() as unknown as AdminUserRecord[];

    return NextResponse.json({
      success: true,
      users: users.map(user => ({
        id: user._id.toString(),
        username: user.username,
        role: user.role,
        createdAt: user.createdAt,
        lastActive: user.lastActive,
        profileImage: user.profileImage || '',
        gender: user.gender || '',
        isGuest: Boolean(user.isGuest),
        badges: user.badges || [],
        dateOfBirth: user.dateOfBirth || null,
        adminIpOverride: user.adminIpOverride || '',
        adminIpOverrideEnabled: Boolean(user.adminIpOverrideEnabled)
      }))
    });
  } catch (error) {
    console.error('Chatroom admin users error:', error);
    return NextResponse.json({ error: 'Unable to load users.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const admin = await getAdmin(request);
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const body = (await request.json().catch(() => ({}))) as { ids?: unknown };
    const rawIds = Array.isArray(body.ids) ? body.ids : [];
    const adminId = admin._id.toString();
    const validIds = Array.from(
      new Set(
        rawIds
          .filter((id): id is string => typeof id === 'string' && mongoose.isValidObjectId(id) && id !== adminId)
          .slice(0, 250)
      )
    );

    if (!validIds.length) {
      return NextResponse.json({ error: 'No valid accounts selected.' }, { status: 400 });
    }

    await connectDB();
    await deleteUsersAndChats(validIds);
    await Report.updateMany(
      { reportedUserId: { $in: validIds }, status: { $in: ['open', 'escalated'] } },
      {
        $set: {
          status: 'resolved',
          resolvedById: admin._id,
          resolvedByUsername: admin.username,
          resolvedAt: new Date(),
        },
      }
    );
    return NextResponse.json({ success: true, deletedCount: validIds.length });
  } catch (error) {
    console.error('Chatroom admin bulk delete users error:', error);
    return NextResponse.json({ error: 'Unable to delete selected accounts.' }, { status: 500 });
  }
}
