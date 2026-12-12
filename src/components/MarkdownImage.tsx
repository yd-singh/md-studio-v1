import { useEffect, useState, type ComponentProps } from 'react';
import { ImageOff } from 'lucide-react';
import { resolveImageSource, type DocumentAssets } from '../lib/documentAssets';

interface MarkdownImageProps extends ComponentProps<'img'> {
  assets?: DocumentAssets;
  documentPath: string;
}

export function MarkdownImage({ assets, documentPath, src = '', alt = '', ...props }: MarkdownImageProps) {
  const [resolved, setResolved] = useState<{ original: string; url?: string }>();
  const [failed, setFailed] = useState<string>();
  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    resolveImageSource(src, documentPath, assets).then(source => {
      if (!active) return;
      if (source instanceof Blob) objectUrl = URL.createObjectURL(source);
      setResolved({ original: src, url: objectUrl || (typeof source === 'string' ? source : undefined) });
    }).catch(() => {
      if (active) setResolved({ original: src });
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [assets, documentPath, src]);

  if (resolved?.original !== src) {
    return <span className="markdown-image-status" data-image-source={src}>Loading image…</span>;
  }
  if (!resolved.url || failed === resolved.url) {
    return (
      <span className="markdown-image-status" data-image-source={src}>
        <ImageOff size={16} aria-hidden="true" />
        <span>Image unavailable · {alt && alt !== src ? `${alt} · ` : ''}{src}</span>
      </span>
    );
  }
  return <img {...props} src={resolved.url} alt={alt} decoding="async" data-image-source={src} onError={() => setFailed(resolved.url)} />;
}
