import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TransformWrapper, TransformComponent, type ReactZoomPanPinchRef } from 'react-zoom-pan-pinch';
import { ArrowDownToLine, Check, Copy, Expand, Scan, X, ZoomIn, ZoomOut } from 'lucide-react';
import { downloadFile, rasterizeImage } from '../lib/imageExport';
import { renderMermaid, stateName, svgBlob, type DiagramDirection, type DiagramLayout, type RenderedDiagram } from '../lib/mermaidRender';
import { MotionControl } from './MotionControl';

interface MermaidProps {
  chart: string;
  isDark?: boolean;
}

function architectureArrowDirections(edge: SVGGeometryElement, length: number) {
  // Architecture diagrams draw arrowheads as separate polygons instead of SVG markers.
  const arrows = edge.parentElement?.querySelectorAll(':scope > polygon.arrow');
  const matrix = edge.getScreenCTM();
  if (!arrows?.length || !matrix) return { forward: false, reverse: false };
  if (arrows.length > 1) return { forward: true, reverse: true };

  const { x, y, width, height } = arrows[0].getBoundingClientRect();
  const distanceToArrow = (point: DOMPoint) => Math.hypot(point.x - x - width / 2, point.y - y - height / 2);
  const start = edge.getPointAtLength(0).matrixTransform(matrix);
  const end = edge.getPointAtLength(length).matrixTransform(matrix);
  const reverse = distanceToArrow(start) < distanceToArrow(end);
  return { forward: !reverse, reverse };
}

function DiagramGraphic({ diagram, selected, onSelect }: {
  diagram: RenderedDiagram;
  selected?: string;
  onSelect?: (id: string | undefined) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const markup = useMemo(() => ({ __html: diagram.svg }), [diagram.svg]);

  useLayoutEffect(() => {
    const svg = ref.current?.querySelector('svg');
    if (!svg) return;
    const cleanup: Array<() => void> = [];
    const edges = svg.querySelectorAll<SVGGeometryElement>(
      ':is(path,line,polyline)[marker-start], :is(path,line,polyline)[marker-end], path[data-edge], .messageLine0, .messageLine1, .architecture-edges > g > path.edge',
    );
    for (const edge of edges) {
      if (edge.closest('defs, marker') || typeof edge.getTotalLength !== 'function') continue;
      const length = edge.getTotalLength();
      if (!(length > 0)) continue;
      const { markerStart, markerEnd } = getComputedStyle(edge);
      const { reverse, forward } = edge.matches('.architecture-edges > g > path.edge')
        ? architectureArrowDirections(edge, length)
        : { reverse: markerStart.startsWith('url('), forward: markerEnd.startsWith('url(') };
      if (!forward && !reverse) continue;

      // Paint moving pulses above the original stroke so a solid or dashed connection keeps its meaning.
      const layer = document.createElementNS(svg.namespaceURI, 'g');
      layer.setAttribute('class', 'diagram-edge-motion');
      layer.setAttribute('aria-hidden', 'true');
      const pulse = document.createElementNS(svg.namespaceURI, edge.localName);
      for (const name of ['d', 'x1', 'x2', 'y1', 'y2', 'points', 'transform', 'pathLength', 'clip-path']) {
        const value = edge.getAttribute(name);
        if (value !== null) pulse.setAttribute(name, value);
      }
      if (forward) layer.append(pulse.cloneNode());
      if (reverse) {
        pulse.setAttribute('class', 'diagram-edge-reverse');
        layer.append(pulse);
      }
      edge.classList.add('diagram-motion-source');
      edge.after(layer);
      cleanup.push(() => {
        layer.remove();
        edge.classList.remove('diagram-motion-source');
      });
    }
    return () => cleanup.forEach(remove => remove());
  }, [markup]);

  useEffect(() => {
    const root = ref.current;
    const state = diagram.state;
    if (!root || !onSelect || !state) return;
    const connected = state.edges.filter(edge => edge.start === selected || edge.end === selected);
    const nodes = new Set(connected.flatMap(edge => [edge.start, edge.end]));
    const edges = new Set(connected.map(edge => edge.id));
    const nodeElements = Array.from(root.querySelectorAll<SVGGElement>('g.node, g.cluster'));
    const edgeElements = Array.from(root.querySelectorAll('[data-edge][data-id], .edgeLabels [data-id]'));
    const cleanup: Array<() => void> = [];

    for (const element of nodeElements) {
      const nodeId = /^state-(.+)-\d+$/.exec(element.id)?.[1];
      const node = state.nodes.find(item => item.domId === element.id || item.id === (element.dataset.id || nodeId));
      const id = node?.id || '';
      if (!node || !state.edges.some(edge => edge.start === id || edge.end === id)) continue;
      const toggle = () => onSelect(selected === id ? undefined : id);
      const handleKey = (event: KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggle();
        }
      };
      const handleClick = (event: MouseEvent) => {
        if (!(event.target instanceof Element && event.target.closest('a'))) toggle();
      };
      element.setAttribute('tabindex', '0');
      element.setAttribute('role', 'button');
      element.setAttribute('aria-label', `Highlight transitions for ${stateName(node, id)}`);
      element.setAttribute('aria-pressed', String(id === selected));
      element.classList.toggle('diagram-dimmed', Boolean(selected) && !nodes.has(id));
      element.classList.toggle('diagram-selected', id === selected);
      element.addEventListener('click', handleClick);
      element.addEventListener('keydown', handleKey);
      cleanup.push(() => {
        element.removeEventListener('click', handleClick);
        element.removeEventListener('keydown', handleKey);
      });
    }

    for (const element of edgeElements) {
      const id = element.getAttribute('data-id') || '';
      const isConnected = edges.has(id) || edges.has(id.replace(/_\d+$/, ''));
      element.classList.toggle('diagram-dimmed', Boolean(selected) && !isConnected);
      if (element.matches('path[data-edge]')) {
        element.classList.toggle('diagram-connected-edge', isConnected);
      }
    }
    return () => cleanup.forEach(fn => fn());
  }, [diagram, onSelect, selected]);

  return (
    <div className="mermaid-diagram" ref={ref}
      style={{ width: diagram.width }}
      dangerouslySetInnerHTML={markup} />
  );
}

function DiagramCanvas({ diagram, inline }: { diagram: RenderedDiagram; inline?: boolean }) {
  const controls = useRef<ReactZoomPanPinchRef>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<string>();

  function center(scale?: number) {
    const space = viewport.current;
    if (!space || !controls.current) return;
    const fit = Math.max(0.02, Math.min(1, (space.clientWidth - 36) / diagram.width, (space.clientHeight - 54) / diagram.height));
    const next = scale ?? fit;
    controls.current.setTransform((space.clientWidth - diagram.width * next) / 2, (space.clientHeight - diagram.height * next) / 2, next, 0);
  }

  useLayoutEffect(() => {
    if (!viewport.current) return;
    const observer = new ResizeObserver(() => center());
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, [diagram]);

  return (
    <div className={inline ? 'diagram-canvas diagram-canvas-inline' : 'diagram-canvas'}>
      <div className="diagram-navigation no-print" role="group" aria-label="Diagram controls">
        <div className="diagram-actions">
          <button type="button" className="diagram-button" onClick={() => controls.current?.zoomOut(0.24, 0)} aria-label="Zoom out"><ZoomOut size={17} /></button>
          <output aria-label="Zoom level">{Math.round(zoom * 100)}%</output>
          <button type="button" className="diagram-button" onClick={() => controls.current?.zoomIn(0.24, 0)} aria-label="Zoom in"><ZoomIn size={17} /></button>
          <button type="button" className="diagram-button" onClick={() => center(1)} aria-label="Actual size">100%</button>
        </div>
        {inline && Boolean(diagram.state?.edges.length) && (
          <span className="diagram-navigation-hint">Select a state to highlight its connections</span>
        )}
        <div className="diagram-actions">
          {selected && <button type="button" className="diagram-button" onClick={() => setSelected(undefined)}>Clear highlight</button>}
          <button type="button" className="diagram-button diagram-reset" onClick={() => { center(); setSelected(undefined); }}>
            <Scan size={16} /> Reset view
          </button>
        </div>
      </div>
      <div className="diagram-viewport" ref={viewport} tabIndex={0}
        style={inline ? { aspectRatio: diagram.width / diagram.height } : undefined}
        aria-label="Diagram canvas. Use arrow keys to pan."
        onKeyDown={event => {
          if (event.target !== event.currentTarget || !controls.current) return;
          const direction = { ArrowUp: [0, 48], ArrowDown: [0, -48], ArrowLeft: [48, 0], ArrowRight: [-48, 0] }[event.key];
          if (!direction) return;
          event.preventDefault();
          const { positionX, positionY, scale } = controls.current.state;
          controls.current.setTransform(positionX + direction[0], positionY + direction[1], scale, 0);
        }}
      >
        <TransformWrapper
          ref={controls}
          minScale={0.02}
          maxScale={5}
          limitToBounds={false}
          doubleClick={{ disabled: true }}
          onTransformed={(_, state) => setZoom(state.scale)}
        >
          <TransformComponent wrapperClass="!w-full !h-full" contentClass="diagram-canvas-content">
            <DiagramGraphic key={diagram.svg} diagram={diagram} selected={selected} onSelect={setSelected} />
          </TransformComponent>
        </TransformWrapper>
      </div>
    </div>
  );
}

export function Mermaid({ chart, isDark = false }: MermaidProps) {
  const [view, setView] = useState<'diagram' | 'transitions' | 'source'>('diagram');
  const [diagram, setDiagram] = useState<RenderedDiagram>();
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [layout, setLayout] = useState<DiagramLayout>('auto');
  const [direction, setDirection] = useState<DiagramDirection>('source');
  const [expanded, setExpanded] = useState(false);
  const [copyState, setCopyState] = useState<'copied' | 'failed'>();
  const dialog = useRef<HTMLDialogElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let current = true;
    setStatus('loading');
    renderMermaid(chart, { isDark, layout, direction }).then(result => {
      if (!current) return;
      setDiagram(result);
      setStatus('ready');
      if (!result.state?.edges.length) setView(value => value === 'transitions' ? 'diagram' : value);
    }).catch(error => {
      if (!current) return;
      console.warn('Mermaid diagram could not render.', error);
      setStatus('error');
    });
    return () => { current = false; };
  }, [chart, isDark, layout, direction]);

  useLayoutEffect(() => {
    if (expanded && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [expanded]);

  async function downloadDiagram() {
    if (!diagram) return;
    try {
      const { png } = await rasterizeImage(svgBlob(diagram), 2, isDark ? '#181927' : '#fff');
      downloadFile(png, 'diagram.png');
    } catch {
      downloadFile(svgBlob(diagram), 'diagram.svg');
    }
  }

  async function copySource() {
    try {
      await navigator.clipboard.writeText(chart);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
      setView('source');
    }
    setTimeout(() => setCopyState(undefined), 1800);
  }

  const state = diagram?.state;
  const stateNames = new Map(state?.nodes.map(node => [node.id, stateName(node, node.id)]));
  const views = state?.edges.length ? ['diagram', 'transitions', 'source'] as const : ['diagram', 'source'] as const;

  return (
    <figure className="mermaid-card" data-role="mermaid-container" data-mermaid-code={chart} data-layout={layout} data-direction={direction}>
      <div className="diagram-toolbar no-print">
        <div className="diagram-views" role="group" aria-label="Diagram view">
          {views.map(tab => (
            <button type="button" key={tab} className="diagram-tab" aria-pressed={view === tab} onClick={() => setView(tab)}>
              {tab === 'diagram' ? 'Diagram' : tab === 'source' ? 'Source' : 'Transitions'}
            </button>
          ))}
        </div>
        <div className="diagram-actions">
          <button type="button" className="diagram-button" aria-label="Copy Mermaid code" title="Copy Mermaid code" onClick={copySource}>
            {copyState === 'copied' ? <Check size={17} /> : <Copy size={17} />}
          </button>
          <span className="sr-only" role="status">{copyState === 'copied' ? 'Mermaid code copied' : copyState === 'failed' ? 'Select the Mermaid code to copy it' : ''}</span>
          <button type="button" className="diagram-button" aria-label="Download diagram image" title="Download diagram image" disabled={status !== 'ready'} onClick={downloadDiagram}>
            <ArrowDownToLine size={17} />
          </button>
          <button type="button" className="diagram-button diagram-expand" ref={expandButton} disabled={status !== 'ready'} onClick={() => setExpanded(true)}>
            <Expand size={16} /> Expand
          </button>
        </div>
      </div>
      {view === 'diagram' && (
        <div className="diagram-settings no-print">
          <div className="diagram-views" role="group" aria-label="Diagram layout">
            <span>Layout</span>
            {(['auto', 'elk', 'dagre'] as const).map(value => (
              <button type="button" key={value} className="diagram-tab" aria-pressed={layout === value} onClick={() => setLayout(value)}>
                {value === 'auto' ? 'Auto' : value === 'elk' ? 'ELK' : 'Dagre'}
              </button>
            ))}
          </div>
          {state && <div className="diagram-views" role="group" aria-label="Diagram direction">
            <span>Direction</span>
            {(['source', 'TB', 'LR'] as const).map(value => (
              <button type="button" key={value} className="diagram-tab" aria-pressed={direction === value} onClick={() => setDirection(value)}>
                {value === 'source' ? 'Source' : value === 'TB' ? 'Vertical' : 'Horizontal'}
              </button>
            ))}
          </div>}
        </div>
      )}
      {view === 'source' ? (
        <pre className="diagram-source"><code>{chart}</code></pre>
      ) : view === 'transitions' && state ? (
        <div className="diagram-transitions" tabIndex={0} aria-label="State transitions">
          <table>
            <thead><tr><th scope="col">From</th><th scope="col">Action</th><th scope="col">To</th></tr></thead>
            <tbody>{state.edges.map(edge => (
              <tr key={edge.id}><td>{stateNames.get(edge.start) || edge.start}</td><td>{edge.label || '—'}</td><td>{stateNames.get(edge.end) || edge.end}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div className="diagram-preview" aria-busy={status === 'loading'}>
          {status === 'error' ? (
            <div className="diagram-message" role="alert">
              This diagram couldn’t render. <button type="button" onClick={() => setView('source')}>View source</button>
            </div>
          ) : diagram && !expanded ? (
            <DiagramCanvas key={diagram.svg} diagram={diagram} inline />
          ) : (
            <span className="diagram-message" role="status">{expanded ? 'Diagram expanded' : 'Rendering diagram…'}</span>
          )}
        </div>
      )}
      {expanded && diagram && (
        <dialog ref={dialog} className="diagram-dialog no-print" aria-label="Diagram explorer"
          onClose={() => { setExpanded(false); expandButton.current?.focus(); }}>
          <header>
            <div><strong>Diagram explorer</strong><p>Drag to pan · Pinch or scroll to zoom{state ? ' · Select a state to highlight its connections' : ''}</p></div>
            <div className="diagram-actions">
              <MotionControl />
              <button type="button" className="diagram-button" aria-label="Close diagram explorer" onClick={() => dialog.current?.close()} autoFocus><X size={20} /></button>
            </div>
          </header>
          <DiagramCanvas diagram={diagram} />
        </dialog>
      )}
    </figure>
  );
}
