'use client';

import '@/app/styles/weather.css';
import type { SidebarWeatherPreset } from '@/lib/siteTheme';

export default function SidebarWeatherBackdrop({
  preset,
  variant = 'sidebar',
}: {
  preset: SidebarWeatherPreset;
  variant?: 'sidebar' | 'wallpaper';
}) {
  if (!preset || preset === 'none') {
    return null;
  }

  const variantClass =
    variant === 'wallpaper'
      ? 'chat-wallpaper-weather-layer z-[1]'
      : 'sidebar-weather-only z-0';

  return (
    <div
      aria-hidden="true"
      className={`sidebar-weather-backdrop ${variantClass} sidebar-weather-${preset} pointer-events-none absolute inset-0 overflow-hidden`}
    >
      {preset === 'sunshine' && (
        <>
          <span className="sidebar-sun-layer" />
          <span className="sidebar-sun-rays" />
          <span className="sidebar-sun-pulse" />
        </>
      )}

      {preset === 'snowfall' && (
        <>
          <span className="sidebar-snow-layer sidebar-snow-far" />
          <span className="sidebar-snow-layer sidebar-snow-near" />
          <span className="sidebar-snow-bokeh" />
        </>
      )}

      {preset === 'rainfall' && (
        <>
          <span className="sidebar-rain-mist" />
          <span className="sidebar-rain-layer sidebar-rain-far" />
          <span className="sidebar-rain-layer sidebar-rain-near" />
          <span className="sidebar-rain-drizzle" />
        </>
      )}

      {preset === 'thunderstorm' && (
        <>
          <span className="sidebar-storm-canopy" />
          <span className="sidebar-storm-canopy-b" />
          <span className="sidebar-storm-layer sidebar-storm-far" />
          <span className="sidebar-storm-layer sidebar-storm-near" />
          <span className="sidebar-thunder-flash" />
          <svg className="sidebar-thunder-bolt" viewBox="0 0 96 120" fill="none">
            <path
              d="M54 2L38 38h13L33 76l10 2-14 34"
              stroke="rgba(147, 197, 253, 0.55)"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M54 2L38 38h13L33 76l10 2-14 34M43 44l14 14-5 14"
              stroke="#F8FAFC"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </>
      )}

      {preset === 'cloudy' && (
        <>
          <span className="sidebar-cloud-band sidebar-cloud-band-a" />
          <span className="sidebar-cloud-band sidebar-cloud-band-b" />
          <span className="sidebar-cloud-haze" />
        </>
      )}
    </div>
  );
}
