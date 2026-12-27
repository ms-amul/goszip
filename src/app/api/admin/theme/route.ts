import { NextRequest, NextResponse } from 'next/server';
import { getManagementViewer } from '@/lib/admin';
import { connectDB } from '@/lib/mongodb';
import { broadcastThemeUpdated } from '@/lib/realtimeHub';
import {
  isValidSidebarWeatherPreset,
  isValidWeatherTarget,
  sanitizeThemeImageUrl,
  type SiteThemeConfig,
} from '@/lib/siteTheme';
import { SiteTheme, getSiteTheme } from '@/models/SiteTheme';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const viewer = await getManagementViewer(request);
  if (!viewer) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const theme = await getSiteTheme();
  return NextResponse.json({ theme });
}

export async function PATCH(request: NextRequest) {
  try {
    const viewer = await getManagementViewer(request);
    if (!viewer) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = (await request.json().catch(() => null)) as {
      chatBgLight?: unknown;
      chatBgDark?: unknown;
      sidebarWeather?: unknown;
      weatherTarget?: unknown;
    } | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid theme payload.' }, { status: 400 });
    }

    const lightResult = sanitizeThemeImageUrl(body.chatBgLight);
    if (!lightResult.ok) {
      return NextResponse.json({ error: `Light background: ${lightResult.error}` }, { status: 400 });
    }

    const darkResult = sanitizeThemeImageUrl(body.chatBgDark);
    if (!darkResult.ok) {
      return NextResponse.json({ error: `Dark background: ${darkResult.error}` }, { status: 400 });
    }

    const sidebarWeather = isValidSidebarWeatherPreset(body.sidebarWeather)
      ? body.sidebarWeather
      : 'none';
    const weatherTarget = isValidWeatherTarget(body.weatherTarget)
      ? body.weatherTarget
      : 'both';

    await connectDB();
    const existing = await SiteTheme.findOne({ key: 'global' }).lean();
    const rawExistingVersion = typeof existing?.version === 'number' ? existing.version : 1;
    const baseVersion =
      rawExistingVersion >= 1 && rawExistingVersion < 10
        ? Math.round(rawExistingVersion * 10) / 10
        : 1;

    const lightChangedToCustom =
      Boolean(lightResult.value) && lightResult.value !== (existing?.chatBgLight ?? '');
    const darkChangedToCustom =
      Boolean(darkResult.value) && darkResult.value !== (existing?.chatBgDark ?? '');
    const nextVersion =
      lightChangedToCustom || darkChangedToCustom
        ? Math.round((baseVersion + 0.1) * 10) / 10
        : baseVersion;

    const updated = await SiteTheme.findOneAndUpdate(
      { key: 'global' },
      {
        $set: {
          key: 'global',
          chatBgLight: lightResult.value,
          chatBgDark: darkResult.value,
          sidebarWeather,
          weatherTarget,
          version: nextVersion,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();

    const theme: SiteThemeConfig = {
      chatBgLight: updated?.chatBgLight ?? '',
      chatBgDark: updated?.chatBgDark ?? '',
      sidebarWeather: isValidSidebarWeatherPreset(updated?.sidebarWeather)
        ? updated.sidebarWeather
        : 'none',
      weatherTarget: isValidWeatherTarget(updated?.weatherTarget)
        ? updated.weatherTarget
        : 'both',
      version: typeof updated?.version === 'number' ? updated.version : 1,
      updatedAt: updated?.updatedAt ? new Date(updated.updatedAt).toISOString() : new Date().toISOString(),
    };

    broadcastThemeUpdated(theme);

    return NextResponse.json({ theme });
  } catch (error) {
    console.error('Admin theme update error:', error);
    return NextResponse.json({ error: 'Unable to update site theme.' }, { status: 500 });
  }
}
