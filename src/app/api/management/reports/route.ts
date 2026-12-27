import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { getManagementViewer } from '@/lib/admin';
import { connectDB } from '@/lib/mongodb';
import Report, { REPORT_CATEGORIES, type ReportCategory, type ReportSource, type ReportStatus } from '@/models/Report';

export const dynamic = 'force-dynamic';

interface LeanReport {
  _id: mongoose.Types.ObjectId;
  reporterId: mongoose.Types.ObjectId;
  reporterUsername: string;
  reportedUserId: mongoose.Types.ObjectId;
  reportedUsername: string;
  source: ReportSource;
  roomId?: mongoose.Types.ObjectId | null;
  messageId?: string;
  messageText?: string;
  category: ReportCategory;
  details?: string;
  status: ReportStatus;
  escalatedByUsername?: string;
  escalatedAt?: Date | null;
  escalationNote?: string;
  resolvedByUsername?: string;
  resolvedAt?: Date | null;
  createdAt: Date;
}

export async function GET(request: NextRequest) {
  try {
    const viewer = await getManagementViewer(request);
    if (!viewer) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    await connectDB();
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status')?.trim() || 'all';
    const category = searchParams.get('category')?.trim() || 'all';
    const source = searchParams.get('source')?.trim() || 'all';

    const query: Record<string, unknown> = {};
    if (status === 'open' || status === 'escalated' || status === 'dismissed' || status === 'resolved') {
      query.status = status;
    }
    if (category !== 'all' && REPORT_CATEGORIES.includes(category as ReportCategory)) {
      query.category = category;
    }
    if (source === 'dm' || source === 'room' || source === 'user_list') {
      query.source = source;
    }

    const [reports, statusAgg] = await Promise.all([
      Report.find(query).sort({ createdAt: -1 }).limit(200).lean() as unknown as Promise<LeanReport[]>,
      Report.aggregate<{ _id: ReportStatus; count: number }>([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const counts = { open: 0, escalated: 0, dismissed: 0, resolved: 0, total: 0 };
    for (const row of statusAgg) {
      if (row._id in counts) {
        counts[row._id] = row.count;
        counts.total += row.count;
      }
    }

    return NextResponse.json({
      success: true,
      counts,
      reports: reports.map(item => ({
        id: item._id.toString(),
        reporterId: item.reporterId.toString(),
        reporterUsername: item.reporterUsername,
        reportedUserId: item.reportedUserId.toString(),
        reportedUsername: item.reportedUsername,
        source: item.source,
        roomId: item.roomId ? item.roomId.toString() : null,
        messageId: item.messageId || '',
        messageText: item.messageText || '',
        category: item.category,
        details: item.details || '',
        status: item.status,
        escalatedByUsername: item.escalatedByUsername || '',
        escalatedAt: item.escalatedAt ? item.escalatedAt.toISOString() : null,
        escalationNote: item.escalationNote || '',
        resolvedByUsername: item.resolvedByUsername || '',
        resolvedAt: item.resolvedAt ? item.resolvedAt.toISOString() : null,
        createdAt: item.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Chatroom management reports GET error:', error);
    return NextResponse.json({ error: 'Unable to load reports.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const viewer = await getManagementViewer(request);
    if (!viewer) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const body = (await request.json().catch(() => ({}))) as {
      reportId?: unknown;
      action?: unknown;
      note?: unknown;
    };

    const reportId = typeof body.reportId === 'string' ? body.reportId.trim() : '';
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';

    if (!mongoose.isValidObjectId(reportId)) {
      return NextResponse.json({ error: 'Invalid report.' }, { status: 400 });
    }
    if (action !== 'escalate' && action !== 'dismiss' && action !== 'resolve') {
      return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });
    }
    if (action === 'resolve' && !viewer.isAdmin) {
      return NextResponse.json({ error: 'Only admins can resolve escalated reports.' }, { status: 403 });
    }

    await connectDB();
    const now = new Date();
    const update: Record<string, unknown> =
      action === 'escalate'
        ? {
            status: 'escalated',
            escalatedById: viewer.user._id,
            escalatedByUsername: viewer.user.username,
            escalatedAt: now,
            ...(note ? { escalationNote: note } : {}),
          }
        : {
            status: action === 'dismiss' ? 'dismissed' : 'resolved',
            resolvedById: viewer.user._id,
            resolvedByUsername: viewer.user.username,
            resolvedAt: now,
          };

    const updated = await Report.findByIdAndUpdate(reportId, { $set: update }, { new: true }).lean() as LeanReport | null;
    if (!updated) {
      return NextResponse.json({ error: 'Report not found.' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      report: {
        id: updated._id.toString(),
        status: updated.status,
        escalatedByUsername: updated.escalatedByUsername || '',
        escalatedAt: updated.escalatedAt ? updated.escalatedAt.toISOString() : null,
        resolvedByUsername: updated.resolvedByUsername || '',
        resolvedAt: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
      },
    });
  } catch (error) {
    console.error('Chatroom management reports PATCH error:', error);
    return NextResponse.json({ error: 'Unable to update report.' }, { status: 500 });
  }
}
