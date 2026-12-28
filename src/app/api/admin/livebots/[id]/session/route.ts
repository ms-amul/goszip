import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { createManagedBotToken, getRequestUser } from '@/lib/auth';
import { connectDB } from '@/lib/mongodb';
import LiveBot from '@/models/LiveBot';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const caller = await getRequestUser(request);
    if (!caller) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: 'Invalid bot.' }, { status: 400 });
    await connectDB();
    const bot = await LiveBot.findById(id).select('userId ownerAdminId');
    if (!bot) return NextResponse.json({ error: 'Live bot not found.' }, { status: 404 });
    if (bot.ownerAdminId?.toString() !== caller._id.toString()) {
      return NextResponse.json({ error: 'Only the creator of this bot can impersonate it.' }, { status: 403 });
    }
    return NextResponse.json({
      success: true,
      userId: bot.userId.toString(),
      token: createManagedBotToken(bot.userId.toString(), caller._id.toString()),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Admin live bot session creation failed:', error);
    return NextResponse.json({ error: 'Unable to open bot session.' }, { status: 500 });
  }
}
