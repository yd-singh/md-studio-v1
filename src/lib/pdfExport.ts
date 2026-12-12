import { exportTitle, prepareDocument, type DocumentExport } from './exportContent';

const printStyle = `
  @page { margin: 17mm; }
  body { font: 11pt/1.55 Arial, sans-serif; color: #232235; }
  h1, h2, h3, h4, h5, h6 { line-height: 1.2; break-after: avoid; }
  h1 { font-size: 24pt; } h2 { font-size: 17pt; } h3 { font-size: 14pt; }
  p, li { orphans: 2; widows: 2; overflow-wrap: anywhere; }
  a { color: #342c80; }
  hr { border: 0; border-top: 1px solid #dddbe4; }
  pre, code { font-family: ui-monospace, monospace; font-size: 9pt; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; background: #f5f4f8; padding: 10pt; }
  blockquote { margin-left: 0; border-left: 2pt solid #a6a0bb; padding-left: 12pt; }
  table { border-collapse: collapse; width: 100%; }
  thead { display: table-header-group; }
  tr, figure { break-inside: avoid; }
  td, th { border: 1px solid #dddbe4; padding: 5pt; overflow-wrap: anywhere; }
  th { text-align: left; background: #f5f4f8; }
  figure { margin: 12pt 0; text-align: center; }
  img { max-width: 100%; max-height: 225mm; object-fit: contain; height: auto; }
  .export-diagram img { display: block; margin: auto; }
  .export-mermaid-caption { break-after: avoid; }
  .export-image-note { color: #635e70; }
`;

export async function printDocument(source: DocumentExport) {
  const { content, omissions } = await prepareDocument(source, 'svg');
  const frame = document.createElement('iframe');
  frame.title = 'Print document';
  frame.style.cssText = 'position:fixed;bottom:0;right:0;width:0;height:0;border:0;visibility:hidden';
  frame.setAttribute('aria-hidden', 'true');
  const loaded = new Promise<void>(resolve => frame.addEventListener('load', () => resolve(), { once: true }));
  const title = document.createElement('title');
  title.textContent = exportTitle(source.fileName);
  frame.srcdoc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><base href="about:srcdoc">${title.outerHTML}<style>${printStyle}</style></head><body>${content.innerHTML}</body></html>`;
  document.body.append(frame);
  try {
    await loaded;
    const target = frame.contentWindow;
    if (!target) throw new Error('The print view is unavailable.');
    target.addEventListener('afterprint', () => frame.remove(), { once: true });
    target.focus();
    target.print();
    // Some browsers do not dispatch afterprint on a nested window.
    setTimeout(() => frame.remove(), 120_000);
    return omissions;
  } catch (error) {
    frame.remove();
    throw error;
  }
}
