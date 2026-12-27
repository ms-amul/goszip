import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/auth';
import { hasManagementAccess } from '@/lib/badges';
import { connectDB } from '@/lib/mongodb';
import Report, { REPORT_CATEGORIES, type ReportCategory, type ReportSource } from '@/models/Report';
import User from '@/models/User';

export const dynamic = 'force-dynamic';

const VALID_SOURCES = new Set<ReportSource>(['dm', 'room', 'user_list']);

export async function POST(request: NextRequest) {
  try {
    const reporter = await getRequestUser(request);
    if (!reporter) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      reportedUserId?: unknown;
      reportedUsername?: unknown;
      source?: unknown;
      roomId?: unknown;
      messageId?: unknown;
      messageText?: unknown;
      category?: unknown;
      details?: unknown;
      escalateNow?: unknown;
    };

    const reportedUserId = typeof body.reportedUserId === 'string' ? body.reportedUserId.trim() : '';
    if (!mongoose.isValidObjectId(reportedUserId)) {
      return NextResponse.json({ error: 'Invalid reported user.' }, { status: 400 });
    }
    if (reportedUserId === reporter._id.toString()) {
      return NextResponse.json({ error: 'You cannot report yourself.' }, { status: 400 });
    }

    const source = typeof body.source === 'string' && VALID_SOURCES.has(body.source as ReportSource)
      ? (body.source as ReportSource)
      : 'room';

    if (source === 'user_list' && !hasManagementAccess(reporter)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const category = typeof body.category === 'string' && REPORT_CATEGORIES.includes(body.category as ReportCategory)
      ? (body.category as ReportCategory)
      : null;
    if (!category) {
      return NextResponse.json({ error: 'Please select a valid report category.' }, { status: 400 });
    }

    const details = typeof body.details === 'string' ? body.details.trim().slice(0, 400) : '';
    const messageId = typeof body.messageId === 'string' ? body.messageId.trim().slice(0, 80) : '';
    const messageText = typeof body.messageText === 'string' ? body.messageText.trim().slice(0, 500) : '';
    const roomIdRaw = typeof body.roomId === 'string' && mongoose.isValidObjectId(body.roomId) ? body.roomId : null;

    await connectDB();
    const targetUser = await User.findById(reportedUserId).select('_id username').lean() as {
      _id: mongoose.Types.ObjectId;
      username: string;
    } | null;
    if (!targetUser) {
      return NextResponse.json({ error: 'Reported user not found.' }, { status: 404 });
    }

    const shouldEscalate = Boolean(body.escalateNow) && hasManagementAccess(reporter);
    const created = await Report.create({
      reporterId: reporter._id,
      reporterUsername: reporter.username,
      reportedUserId: targetUser._id,
      reportedUsername: targetUser.username,
      source,
      roomId: roomIdRaw,
      messageId,
      messageText,
      category,
      details,
      status: shouldEscalate ? 'escalated' : 'open',
      ...(shouldEscalate
        ? {
            escalatedById: reporter._id,
            escalatedByUsername: reporter.username,
            escalatedAt: new Date(),
            escalationNote: details || 'Reported from management user list.',
          }
        : {}),
    });

    return NextResponse.json(
      {
        success: true,
        reportId: created._id.toString(),
        status: created.status,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Chatroom submit report error:', error);
    return NextResponse.json({ error: 'Unable to submit report.' }, { status: 500 });
  }
}
