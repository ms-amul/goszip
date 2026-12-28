'use client';

import { CirclePlay as Youtube, Play } from 'lucide-react';
import GlassDrawer from './GlassDrawer';
import { youtubeEmbedUrl, type SharedYouTube } from './types';

interface YouTubePreviewModalProps {
  video: SharedYouTube;
  onShare: (video: SharedYouTube) => void;
  onPlayFloating: (video: SharedYouTube) => void;
  onClose: () => void;
}

export default function YouTubePreviewModal({
  video,
  onShare,
  onPlayFloating,
  onClose,
}: YouTubePreviewModalProps) {
  return (
    <GlassDrawer
      title={video.title}
      eyebrow="YouTube Preview"
      ariaLabel={video.title}
      maxWidthClass="sm:max-w-2xl"
      leading={<Youtube className="h-4 w-4 shrink-0 text-red-400" />}
      onClose={onClose}
    >
      <div className="overflow-hidden rounded-2xl border border-[var(--glass-border)] bg-black">
        <div className="aspect-video bg-black">
          <iframe
            className="h-full w-full"
            src={youtubeEmbedUrl(video)}
            title="YouTube video preview"
            allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        </div>
      </div>
      <footer className="mt-4 flex flex-wrap justify-end gap-2">
        <button onClick={() => onShare(video)} className="h-9 rounded-xl border border-[var(--glass-border-strong)] px-3 text-[11px] text-[var(--text-primary)] hover:bg-[var(--accent-soft)]">
          Share to chat
        </button>
        <button
          onClick={() => onPlayFloating(video)}
          className="inline-flex h-9 items-center gap-2 rounded-xl bg-red-500 px-3 text-[11px] font-semibold text-white"
        >
          <Play className="h-3.5 w-3.5" />
          Play floating
        </button>
      </footer>
    </GlassDrawer>
  );
}
