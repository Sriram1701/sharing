import { Film, Image as ImageIcon, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getPatientMediaSignedUrl } from '@/lib/transfers';
import type { PatientMediaItem } from '@/types/domain';

export function SignedMediaThumbnail({
  media,
  onClick,
}: {
  media: PatientMediaItem;
  onClick: () => void;
}) {
  const containerRef = useRef<HTMLButtonElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || visible) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || media.mediaType !== 'photo') return;
    let cancelled = false;
    setLoading(true);
    getPatientMediaSignedUrl(media.id, 'inline')
      .then((res) => {
        if (!cancelled) setThumbUrl(res.url);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, media.id, media.mediaType]);

  return (
    <button
      ref={containerRef}
      type="button"
      onClick={onClick}
      className="group relative flex aspect-4/3 w-full items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100 text-slate-400 transition hover:border-teal-500 dark:border-slate-700 dark:bg-slate-800"
    >
      {media.mediaType === 'photo' ? (
        loading ? (
          <Loader2 className="h-5 w-5 animate-spin text-teal-600" />
        ) : thumbUrl ? (
          <img
            src={thumbUrl}
            alt={media.originalFilename}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
          />
        ) : (
          <ImageIcon className="h-7 w-7" />
        )
      ) : (
        <div className="flex flex-col items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-600/10 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
            <Film className="h-5 w-5" />
          </div>
          <span className="text-[11px] font-semibold uppercase">{media.fileExtension || 'VIDEO'}</span>
        </div>
      )}
      <span className="absolute top-2 left-2 rounded-md bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">
        {media.mediaType}
      </span>
    </button>
  );
}
