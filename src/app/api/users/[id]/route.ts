import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { getRequestUser } from '@/lib/auth';
import { canViewIpInfo, hasAdminAccess } from '@/lib/badges';
import { connectDB } from '@/lib/mongodb';
import { computeAge, dateOnly } from '@/lib/profile';
import { hasLocationDetails, lookupIpLocation, type IpLocationDetails } from '@/lib/networkInfo';
import LiveBot from '@/models/LiveBot';
import User from '@/models/User';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const current = await getRequestUser(request);
    if (!current) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: 'Invalid profile.' }, { status: 400 });
    await connectDB();
    const canViewIp = canViewIpInfo(current);
    const person = await User.findById(id).select(
      'username role profileImage gender status bio badges dateOfBirth createdAt isGuest' +
        (canViewIp ? ' adminTweaked lastIpLocation +lastIp' : '')
    );
    if (!person) return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    const isSelf = person._id.toString() === current._id.toString();
    const ownedBot = !isSelf
      ? await LiveBot.findOne({ userId: id, ownerAdminId: current._id }).select('_id').lean()
      : null;
    const dob = dateOnly(person.dateOfBirth);
    let privateNetwork: Record<string, unknown> = {};
    if (canViewIp) {
      const effectiveIp = (person.get('lastIp') as string | undefined) || '';
      let resolvedLocation: Partial<IpLocationDetails> =
        (person.get('lastIpLocation') as Partial<IpLocationDetails> | undefined) || {};
      if (person.adminTweaked && effectiveIp && !hasLocationDetails(resolvedLocation)) {
        const lookedUp = await lookupIpLocation(effectiveIp);
        if (lookedUp) {
          resolvedLocation = lookedUp;
          await User.collection.updateOne({ _id: person._id }, { $set: { lastIpLocation: lookedUp } });
        }
      }
      privateNetwork = {
        ip: effectiveIp,
        location: resolvedLocation,
      };
    }
    return NextResponse.json({
      success: true,
      profile: {
        id: person._id.toString(), username: person.username, role: person.role,
        isGuest: Boolean(person.isGuest),
        ...(ownedBot ? { isLiveBot: true, canImpersonateBot: true, liveBotId: ownedBot._id.toString() } : {}),
        profileImage: person.profileImage || '', gender: person.gender || '', status: person.status || 'free', bio: person.bio || '', badges: person.badges || [],
        birthday: dob ? dob.slice(5) : null,
        age: computeAge(person.dateOfBirth),
        dateOfBirth: isSelf || hasAdminAccess(current) ? dob : null,
        createdAt: person.createdAt,
        ...privateNetwork
      }
    }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
  } catch {
    return NextResponse.json({ error: 'Unable to load profile.' }, { status: 500 });
  }
}
