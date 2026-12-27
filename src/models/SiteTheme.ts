import mongoose, { Document, Model } from 'mongoose';
import { connectDB } from '@/lib/mongodb';
import {
  DEFAULT_SITE_THEME,
  isValidSidebarWeatherPreset,
  isValidWeatherTarget,
  type SidebarWeatherPreset,
  type SiteThemeConfig,
  type WeatherTarget,
} from '@/lib/siteTheme';

export interface ISiteTheme extends Document {
  key: string;
  chatBgLight: string;
  chatBgDark: string;
  sidebarWeather: SidebarWeatherPreset;
  weatherTarget: WeatherTarget;
  version: number;
  updatedAt: Date;
}

const SiteThemeSchema = new mongoose.Schema<ISiteTheme>(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    chatBgLight: { type: String, default: '' },
    chatBgDark: { type: String, default: '' },
    sidebarWeather: {
      type: String,
      enum: ['none', 'sunshine', 'snowfall', 'rainfall', 'thunderstorm', 'cloudy'],
      default: 'none',
    },
    weatherTarget: {
      type: String,
      enum: ['both', 'sidebar', 'chat'],
      default: 'both',
    },
    version: { type: Number, default: 1 },
  },
  { timestamps: true }
);

export const SiteTheme: Model<ISiteTheme> =
  (mongoose.models.SiteTheme as Model<ISiteTheme>) ||
  mongoose.model<ISiteTheme>('SiteTheme', SiteThemeSchema);

export async function getSiteTheme(): Promise<SiteThemeConfig> {
  await connectDB();
  const doc = await SiteTheme.findOne({ key: 'global' }).lean();
  if (!doc) {
    return { ...DEFAULT_SITE_THEME };
  }
  const rawVersion = typeof doc.version === 'number' ? doc.version : 1;
  const normalizedVersion = rawVersion >= 1 && rawVersion < 10 ? Math.round(rawVersion * 10) / 10 : 1;
  return {
    chatBgLight: typeof doc.chatBgLight === 'string' ? doc.chatBgLight : '',
    chatBgDark: typeof doc.chatBgDark === 'string' ? doc.chatBgDark : '',
    sidebarWeather: isValidSidebarWeatherPreset(doc.sidebarWeather) ? doc.sidebarWeather : 'none',
    weatherTarget: isValidWeatherTarget(doc.weatherTarget) ? doc.weatherTarget : 'both',
    version: normalizedVersion,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : '',
  };
}
