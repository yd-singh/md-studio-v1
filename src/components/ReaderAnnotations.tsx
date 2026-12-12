import { useEffect, useState, type RefObject } from 'react';
import { Copy, Highlighter, MessageSquare, X } from 'lucide-react';
import { readSetting, writeSetting } from '../lib/readingSettings';

interface HighlightAnchor {
  start: number;
  text: string;
}

interface IndexedText {
  node: Text;
  start: number;
  end: number;
}

function documentText(article: HTMLElement) {
  const nodes: IndexedText[] = [];
  let text = '';
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.parentElement?.closest('button, .no-print, [data-role="mermaid-container"]')
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const start = text.length;
    text += node.textContent || '';
    if (text.length > start) nodes.push({ node: node as Text, start, end: text.length });
  }
  return { nodes, text };
}

function locateAnchor(anchor: HighlightAnchor, text: string) {
  if (text.slice(anchor.start, anchor.start + anchor.text.length) === anchor.text) return anchor.start;
  const start = text.indexOf(anchor.text);
  return start >= 0 && start === text.lastIndexOf(anchor.text) ? start : -1;
}

function collectRange(nodes: IndexedText[], start: number, end: number) {
  const first = nodes.find(node => node.end > start);
  const final = nodes.find(node => node.end >= end);
  if (!first || !final) return undefined;
  const range = document.createRange();
  range.setStart(first.node, start - first.start);
  range.setEnd(final.node, end - final.start);
  return range;
}

export function ReaderAnnotations({ article, documentKey, content, onComment }: {
  article: RefObject<HTMLElement | null>;
  documentKey: string;
  content: string;
  onComment: (line: number, comment: string) => void;
}) {
  const key = `highlight:${documentKey}`;
  const [records, setRecords] = useState<HighlightAnchor[]>(() => readSetting<HighlightAnchor[]>(key) || []);
  const [selection, setSelection] = useState<{ anchor?: HighlightAnchor; copy: string; line: number; x: number; y: number }>();
  const [writing, setWriting] = useState(false);
  const [comment, setComment] = useState('');
  const [status, setStatus] = useState('');
  const canHighlight = typeof Highlight !== 'undefined' && Boolean(globalThis.CSS?.highlights);

  useEffect(() => {
    if (!article.current || !canHighlight) return;
    const { nodes, text } = documentText(article.current);
    const ranges = records.flatMap(anchor => {
      const start = locateAnchor(anchor, text);
      const range = start >= 0 ? collectRange(nodes, start, start + anchor.text.length) : undefined;
      return range ? [range] : [];
    });
    CSS.highlights.set('reader-highlight', new Highlight(...ranges));
    return () => { CSS.highlights.delete('reader-highlight'); };
  }, [article, canHighlight, content, records]);

  useEffect(() => {
    if (writing) return;
    function update() {
      const current = document.getSelection();
      const root = article.current;
      if (!current || current.isCollapsed || !root || !current.rangeCount) {
        setSelection(undefined);
        return;
      }
      const range = current.getRangeAt(0);
      if (!root.contains(range.startContainer) || !root.contains(range.endContainer) ||
        [range.startContainer, range.endContainer].some(node => node.parentElement?.closest('[data-role="mermaid-container"]'))) {
        setSelection(undefined);
        return;
      }
      const copy = current.toString().trim();
      if (!copy) return;
      const { nodes, text } = documentText(root);
      const selected = nodes.filter(entry => range.intersectsNode(entry.node));
      const first = selected[0];
      const last = selected.at(-1);
      if (!first || !last) return;
      const start = first.start + (range.startContainer === first.node ? range.startOffset : 0);
      const end = range.endContainer === last.node ? last.start + range.endOffset : last.end;
      const bounds = range.getBoundingClientRect();
      const block = first.node.parentElement?.closest<HTMLElement>('[data-source-line]');
      setSelection({
        anchor: end > start ? { start, text: text.slice(start, end) } : undefined,
        copy, line: Number(block?.dataset.sourceLine || 1),
        x: Math.max(8, Math.min(bounds.left + bounds.width / 2 - 132, window.innerWidth - 280)),
        y: bounds.top > 165 ? Math.min(bounds.top - 43, window.innerHeight - 50) : Math.min(bounds.bottom + 6, window.innerHeight - 50),
      });
      setStatus('');
    }
    document.addEventListener('selectionchange', update);
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      document.removeEventListener('selectionchange', update);
      window.removeEventListener('scroll', update);
    };
  }, [article, writing]);

  const active = selection?.anchor;
  const overlap = active && records.some(anchor => anchor.start < active.start + active.text.length && active.start < anchor.start + anchor.text.length);
  function changeHighlight() {
    if (!active) return;
    const next = overlap
      ? records.filter(anchor => anchor.start >= active.start + active.text.length || active.start >= anchor.start + anchor.text.length)
      : [...records, active];
    setRecords(next);
    writeSetting(key, next);
    document.getSelection()?.removeAllRanges();
    setSelection(undefined);
  }

  if (!selection) return null;
  return (
    <div className="reader-annotation no-print" style={{ left: selection.x, top: writing ? Math.max(8, Math.min(selection.y, window.innerHeight - 220)) : selection.y }}
      onKeyDown={event => {
        if (event.key === 'Escape') { setWriting(false); setSelection(undefined); document.getSelection()?.removeAllRanges(); }
      }}>
      {writing ? (
        <form onSubmit={event => {
          event.preventDefault();
          if (!comment.trim()) return;
          onComment(selection.line, comment.trim());
          setComment('');
          setWriting(false);
          setSelection(undefined);
          document.getSelection()?.removeAllRanges();
        }}>
          <label>Add a section comment <textarea autoFocus value={comment} onChange={event => setComment(event.target.value)} rows={3} /></label>
          <div>
            <button className="diagram-button" type="button" onClick={() => setWriting(false)}>Cancel</button>
            <button className="reader-export-button" type="submit" disabled={!comment.trim()}>Add comment</button>
          </div>
        </form>
      ) : (
        <div role="group" aria-label="Selected text actions" onPointerDown={event => event.preventDefault()}>
          <button type="button" className="diagram-button" onClick={async () => {
            try { await navigator.clipboard.writeText(selection.copy); setStatus('Copied'); }
            catch { setStatus('Use your browser’s copy shortcut'); }
          }}><Copy size={15} /><span>{status === 'Copied' ? 'Copied' : 'Copy'}</span></button>
          {canHighlight && active && <button type="button" className="diagram-button" onClick={changeHighlight}><Highlighter size={15} /><span>{overlap ? 'Remove highlight' : 'Highlight'}</span></button>}
          <button type="button" className="diagram-button" onClick={() => setWriting(true)}><MessageSquare size={15} /><span>Comment</span></button>
          <button type="button" className="diagram-button" aria-label="Dismiss selected text actions" onClick={() => { setSelection(undefined); document.getSelection()?.removeAllRanges(); }}><X size={15} /></button>
          <span role="status" className="sr-only">{status}</span>
        </div>
      )}
    </div>
  );
}
