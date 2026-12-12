export interface DocumentAssets {
  files?: ReadonlyMap<string, Blob | (() => Promise<Blob>)>;
  remoteBase?: string;
  repository?: { url: string; ref: string };
}

export function normalizePath(path: string): string {
  const segments: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '..') segments.pop();
    else if (part && part !== '.') segments.push(part);
  }
  return segments.join('/');
}

export function dirname(path: string): string {
  return path.slice(0, path.lastIndexOf('/') + 1);
}

export function isRelativePath(path: string): boolean {
  return Boolean(path) && !/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(path);
}

const imageTypes: Record<string, string> = {
  avif: 'image/avif', bmp: 'image/bmp', gif: 'image/gif', jpeg: 'image/jpeg', jpg: 'image/jpeg',
  png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp', ico: 'image/x-icon',
};

export function imageType(path: string): string | undefined {
  return imageTypes[path.split('.').pop()?.toLowerCase() || ''];
}

export async function resolveImageSource(
  source: string, documentPath: string, assets?: DocumentAssets,
): Promise<string | Blob | undefined> {
  if (!isRelativePath(source)) return source || undefined;

  const [rawPath] = source.split(/[?#]/);
  let path = rawPath;
  try { path = decodeURIComponent(path); } catch { /* Keep the literal filename. */ }
  const resolved = normalizePath(path.startsWith('/') ? path : `${dirname(documentPath)}${path}`);
  const file = assets?.files?.get(resolved);
  if (file) return typeof file === 'function' ? file() : file;
  if (assets?.remoteBase && resolved) {
    return assets.remoteBase + resolved.split('/').map(encodeURIComponent).join('/');
  }
  return undefined;
}
