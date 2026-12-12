import { dirname, normalizePath, resolveImageSource, type DocumentAssets } from './documentAssets';
import { rasterizeImage } from './imageExport';
import { renderMermaid, svgBlob, type DiagramDirection, type DiagramLayout } from './mermaidRender';

export interface DocumentExport {
  contentElement: HTMLElement;
  fileName: string;
  documentPath: string;
  assets?: DocumentAssets;
}

export function exportTitle(fileName: string) {
  return fileName.split('/').pop()?.replace(/\.(md|markdown|txt)$/i, '') || 'document';
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function decodePath(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

function prepareLinks(content: HTMLElement, source: DocumentExport, keepSectionLinks: boolean) {
  const targets = new Set(Array.from(content.querySelectorAll('[id]'), node => node.id));
  const documentPath = normalizePath(source.documentPath || source.fileName);
  const { repository } = source.assets || {};

  for (const link of content.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    // The href property resolves relative links against the preview's localhost URL.
    const href = link.getAttribute('href')?.trim() || '';
    if (/^(?:https?:|mailto:|tel:|sms:|ircs?:|xmpp:)/i.test(href)) continue;
    if (href.startsWith('//')) {
      link.setAttribute('href', `https:${href}`);
      continue;
    }
    const [, path, search = '', hash = ''] = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(href) || [];
    if (path === undefined || /^[a-z][\w+.-]*:/i.test(path)) {
      link.removeAttribute('href');
      continue;
    }

    const decodedPath = decodePath(path);
    const resolved = normalizePath(decodedPath.startsWith('/') ? decodedPath : dirname(documentPath) + decodedPath);
    const target = decodePath(hash.slice(1));
    if (!search && (!path || resolved === documentPath) && targets.has(target)) {
      if (keepSectionLinks) {
        link.setAttribute('href', `#${encodeURIComponent(target)}`);
        link.removeAttribute('target');
      } else {
        // The destination of a paste cannot be addressed using this document's fragments.
        link.removeAttribute('href');
      }
    } else if (repository && path) {
      const kind = path.endsWith('/') || !resolved ? 'tree' : 'blob';
      const encoded = resolved.split('/').map(encodeURIComponent).join('/');
      const location = encoded ? `/${encoded}` : '';
      link.setAttribute('href', `${repository.url}/${kind}/${repository.ref}${location}${search}${hash}`);
    } else {
      link.removeAttribute('href');
      if (path && link.textContent?.trim() !== href) link.append(` (${href})`);
    }
  }
}

export async function prepareDocument(
  source: DocumentExport,
  format: 'png' | 'svg',
  { keepSectionLinks = true } = {},
) {
  const content = source.contentElement.cloneNode(true) as HTMLElement;
  content.querySelectorAll('.no-print, button, dialog, input').forEach(node => {
    if (node instanceof HTMLInputElement && node.type === 'checkbox') {
      node.replaceWith(document.createTextNode(node.checked ? '☑ ' : '☐ '));
    } else {
      node.remove();
    }
  });

  const omissions = new Set<string>();
  const resources = new Map<string, Promise<string>>();
  const renderImage = (element: HTMLElement, image: HTMLImageElement, description: string, job: () => Promise<string>) =>
    job().then(url => {
      image.src = url;
      element.replaceWith(image);
    }).catch(() => {
      omissions.add(description);
      const note = document.createElement('span');
      note.className = 'export-image-note';
      note.textContent = `[Image unavailable: ${description}]`;
      element.replaceWith(note);
    });

  const imageJobs = Array.from(content.querySelectorAll<HTMLElement>('[data-image-source]')).map(element => {
    const path = element.dataset.imageSource || '';
    const image = document.createElement('img');
    image.alt = element.getAttribute('alt') || path;
    image.title = element.getAttribute('title') || '';
    if (!resources.has(path)) {
      resources.set(path, (async () => {
        const resolved = await resolveImageSource(path, source.documentPath, source.assets);
        if (!resolved) throw new Error('Image source is missing.');
        if (typeof resolved === 'string' && format === 'svg') return resolved;
        const blob = typeof resolved === 'string' ? await fetch(resolved, { signal: AbortSignal.timeout(10000) }).then(response => {
          if (!response.ok) throw new Error('Image download failed.');
          return response.blob();
        }) : resolved;
        if (format === 'svg') return dataUrl(blob);
        // Normalize formats like SVG, WebP and AVIF into an embeddable PNG.
        return dataUrl((await rasterizeImage(blob)).png);
      })());
    }
    return renderImage(element, image, path || image.alt || 'untitled image', () => resources.get(path)!);
  });

  const diagramJobs = Array.from(content.querySelectorAll<HTMLElement>('[data-role="mermaid-container"]')).map((container, index) => {
    const chart = container.dataset.mermaidCode || '';
    const image = document.createElement('img');
    const description = `Mermaid diagram ${index + 1}`;
    image.alt = description;
    const figure = document.createElement('figure');
    figure.className = 'export-diagram';
    figure.append(image);

    const caption = document.createElement('p');
    caption.className = 'export-mermaid-caption';
    const title = document.createElement('strong');
    title.textContent = 'Mermaid source';
    caption.append(title);

    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.className = 'language-mermaid';
    code.textContent = chart;
    pre.append(code);
    container.replaceWith(figure, '\n', caption, '\n', pre, '\n');

    return renderImage(image, image, description, async () => {
      const diagram = await renderMermaid(chart, {
        layout: container.dataset.layout as DiagramLayout,
        direction: container.dataset.direction as DiagramDirection,
      });
      const svg = svgBlob(diagram);
      if (format === 'svg') {
        image.width = Math.round(diagram.width);
        image.height = Math.round(diagram.height);
        return dataUrl(svg);
      }
      return dataUrl((await rasterizeImage(svg, 2, '#ffffff')).png);
    });
  });

  prepareLinks(content, source, keepSectionLinks);
  await Promise.all([...imageJobs, ...diagramJobs]);
  return { content, omissions: Array.from(omissions) };
}
