import JSZip from 'jszip';
import { exportTitle, prepareDocument, type DocumentExport } from './exportContent';
import { downloadFile } from './imageExport';

export async function downloadNotionZip(source: DocumentExport) {
  const { content, omissions } = await prepareDocument(source, 'png');
  const zip = new JSZip();
  const folder = zip.folder('Notion import')!;
  const images = Array.from(content.querySelectorAll('img'));
  await Promise.all(images.map(async (image, index) => {
    const name = `image-${index + 1}.png`;
    const blob = await fetch(image.src).then(response => response.arrayBuffer());
    folder.file(name, blob);
    image.setAttribute('src', name);
  }));

  const title = document.createElement('title');
  title.textContent = exportTitle(source.fileName);
  folder.file('Document.html', `<!doctype html><html lang="en"><head><meta charset="utf-8">${title.outerHTML}</head><body>${content.innerHTML}</body></html>`);
  downloadFile(await zip.generateAsync({ type: 'blob' }), `${exportTitle(source.fileName)}-notion.zip`);
  return omissions;
}
