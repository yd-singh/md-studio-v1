import {
  AlignmentType, Bookmark, Document, ExternalHyperlink, HeadingLevel, ImageRun, InternalHyperlink,
  LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import type { IRunOptions, ParagraphChild } from 'docx';
import { exportTitle, prepareDocument, type DocumentExport } from './exportContent';
import { downloadFile } from './imageExport';

type Block = Paragraph | Table;
const headingLevels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

async function imageRun(element: HTMLImageElement, maxWidth: number): Promise<ParagraphChild> {
  const image = new Image();
  image.src = element.src;
  await image.decode();
  const scale = Math.min(1, maxWidth / image.naturalWidth, 760 / image.naturalHeight);
  return new ImageRun({
    type: 'png',
    data: await fetch(element.src).then(response => response.arrayBuffer()),
    transformation: {
      width: Math.max(1, Math.round(image.naturalWidth * scale)),
      height: Math.max(1, Math.round(image.naturalHeight * scale)),
    },
    altText: { title: element.alt, description: element.alt, name: element.alt || 'Image' },
  });
}

export async function downloadDocx(source: DocumentExport) {
  const { content, omissions } = await prepareDocument(source, 'png');
  const numbering: Array<{ reference: string; levels: Array<{ level: number; format: typeof LevelFormat.DECIMAL | typeof LevelFormat.BULLET; text: string; start: number }> }> = [];
  let listCount = 0;

  const bookmarks = new Map<string, string>();
  for (const link of content.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
    const id = decodeURIComponent(link.getAttribute('href')!.slice(1));
    if (!bookmarks.has(id)) bookmarks.set(id, `Section_${bookmarks.size + 1}`);
  }

  function bookmarkAt(element: HTMLElement): Bookmark[] {
    const id = bookmarks.get(element.id);
    return id ? [new Bookmark({ id, children: [] })] : [];
  }

  async function inline(nodes: Iterable<Node>, style: IRunOptions = {}, maxWidth = 610): Promise<ParagraphChild[]> {
    const output: ParagraphChild[] = [];
    for (const node of nodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        output.push(new TextRun({ ...style, text: (node.textContent || '').replace(/\s+/g, ' ') }));
        continue;
      }
      if (!(node instanceof HTMLElement)) continue;
      output.push(...bookmarkAt(node));
      if (node instanceof HTMLImageElement) {
        output.push(await imageRun(node, maxWidth));
      } else if (node.tagName === 'BR') {
        output.push(new TextRun({ break: 1 }));
      } else if (node instanceof HTMLAnchorElement) {
        const href = node.getAttribute('href');
        if (!href) {
          output.push(...await inline(node.childNodes, style, maxWidth));
          continue;
        }
        const children = await inline(node.childNodes, { ...style, style: 'Hyperlink' }, maxWidth);
        if (href.startsWith('#')) {
          const anchor = bookmarks.get(decodeURIComponent(href.slice(1)));
          if (anchor) output.push(new InternalHyperlink({ children, anchor }));
        } else {
          output.push(new ExternalHyperlink({ children, link: href }));
        }
      } else {
        const styles: Record<string, IRunOptions> = {
          STRONG: { bold: true }, EM: { italics: true }, DEL: { strike: true },
          CODE: { font: 'Courier New', size: 20 }, SUP: { superScript: true }, SUB: { subScript: true },
        };
        output.push(...await inline(node.childNodes, { ...style, ...styles[node.tagName] }, maxWidth));
      }
    }
    return output;
  }

  async function blocks(nodes: Iterable<Node>, maxWidth = 610, depth = 0): Promise<Block[]> {
    const output: Block[] = [];
    let pending: Node[] = [];
    async function flush() {
      if (!pending.some(node => node.nodeType !== Node.TEXT_NODE || node.textContent?.trim())) {
        pending = [];
        return;
      }
      output.push(new Paragraph({ children: await inline(pending, {}, maxWidth) }));
      pending = [];
    }
    for (const node of nodes) {
      if (!(node instanceof HTMLElement)) {
        pending.push(node);
        continue;
      }
      const tag = node.tagName;
      if (!/^H[1-6]$|^(P|PRE|TABLE|OL|UL|BLOCKQUOTE|FIGURE|DIV|SECTION|HR)$/.test(tag)) {
        pending.push(node);
        continue;
      }
      await flush();
      if (/^H[1-6]$/.test(tag)) {
        output.push(new Paragraph({
          heading: headingLevels[Number(tag[1]) - 1], keepNext: true,
          children: [...bookmarkAt(node), ...await inline(node.childNodes, {}, maxWidth)],
        }));
      } else if (tag === 'PRE') {
        const lines = (node.textContent || '').replace(/\n$/, '').split('\n');
        for (const line of lines) {
          output.push(new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: line, font: 'Courier New', size: 19 })] }));
        }
      } else if (tag === 'TABLE' && node instanceof HTMLTableElement) {
        const rows: TableRow[] = [];
        for (const row of Array.from(node.rows)) {
          const cells = await Promise.all(Array.from(row.cells).map(async cell => new TableCell({
            columnSpan: cell.colSpan,
            children: [new Paragraph({ children: await inline(cell.childNodes, { bold: cell.tagName === 'TH' }, maxWidth / row.cells.length) })],
          })));
          rows.push(new TableRow({ children: cells, tableHeader: row.parentElement?.tagName === 'THEAD' }));
        }
        if (rows.length) output.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }));
      } else if (tag === 'UL' || tag === 'OL') {
        const ordered = node instanceof HTMLOListElement;
        const reference = `list-${++listCount}`;
        const level = Math.min(depth, 8);
        numbering.push({ reference, levels: [{
          level, start: ordered ? node.start : 1, format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
          text: ordered ? `%${level + 1}.` : '•',
        }] });
        for (const item of Array.from(node.children)) {
          if (item.tagName !== 'LI') continue;
          let first = true;
          let itemNodes: Node[] = [];
          const pushItem = async () => {
            if (!itemNodes.some(child => child.nodeType !== Node.TEXT_NODE || child.textContent?.trim())) return;
            output.push(new Paragraph({
              numbering: first ? { reference, level } : undefined,
              indent: { left: 360 * (level + 1), hanging: first ? 260 : 0 },
              children: [...(first ? bookmarkAt(item as HTMLElement) : []), ...await inline(itemNodes, {}, maxWidth - 20 * depth)],
            }));
            itemNodes = [];
            first = false;
          };
          for (const child of Array.from(item.childNodes)) {
            if (child instanceof HTMLElement && /^(UL|OL|TABLE|PRE|BLOCKQUOTE|FIGURE)$/.test(child.tagName)) {
              await pushItem();
              output.push(...await blocks([child], maxWidth, /^(UL|OL)$/.test(child.tagName) ? depth + 1 : depth));
            } else if (child instanceof HTMLElement && child.tagName === 'P') {
              await pushItem();
              itemNodes = Array.from(child.childNodes);
              await pushItem();
            } else itemNodes.push(child);
          }
          await pushItem();
        }
      } else if (tag === 'P' || tag === 'FIGURE') {
        output.push(new Paragraph({
          alignment: tag === 'FIGURE' ? AlignmentType.CENTER : undefined,
          keepNext: node.classList.contains('export-mermaid-caption'),
          children: [...bookmarkAt(node), ...await inline(node.childNodes, {}, maxWidth)],
        }));
      } else if (tag === 'HR') {
        output.push(new Paragraph({ thematicBreak: true }));
      } else if (tag === 'BLOCKQUOTE') {
        output.push(new Paragraph({ indent: { left: 400 }, children: await inline(node.childNodes, { italics: true }, maxWidth - 30) }));
      } else {
        output.push(...await blocks(node.childNodes, maxWidth, depth));
      }
    }
    await flush();
    return output;
  }

  const children = await blocks(content.childNodes);
  const title = exportTitle(source.fileName);
  const document = new Document({
    title,
    numbering: { config: numbering },
    styles: { default: { document: { run: { font: 'Arial', size: 22 }, paragraph: { spacing: { after: 140 } } } } },
    sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1080, right: 1080 } } }, children: children.length ? children : [new Paragraph('')] }],
  });
  downloadFile(await Packer.toBlob(document), `${title}.docx`);
  return omissions;
}
