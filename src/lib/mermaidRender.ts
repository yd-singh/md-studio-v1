import type { MermaidConfig } from 'mermaid';

export type DiagramLayout = 'auto' | 'elk' | 'dagre';
export type DiagramDirection = 'source' | 'TB' | 'LR';
export interface DiagramOptions {
  isDark?: boolean;
  layout?: DiagramLayout;
  direction?: DiagramDirection;
}

interface StateNode {
  id: string;
  domId?: string;
  label?: string | string[];
  shape: string;
}
export interface StateTransition {
  id: string;
  start: string;
  end: string;
  label?: string;
  arrowTypeEnd?: string;
}
interface StateData {
  nodes: StateNode[];
  edges: StateTransition[];
}
export interface RenderedDiagram {
  svg: string;
  width: number;
  height: number;
  state?: StateData;
}

const stateHeader = /^[ \t]*stateDiagram(?:-v2)?\s*(?:%%[^\n]*)?$/m;
const erHeader = /^[ \t]*erDiagram\b/m;
let renderQueue: Promise<unknown> = Promise.resolve();
let elkRegistered = false;
let nextId = 0;

function withDirection(chart: string, direction: DiagramDirection): string {
  if (direction === 'source' || !stateHeader.test(chart)) return chart;
  const lines = chart.split('\n');
  const header = lines.findIndex(line => stateHeader.test(line));
  let depth = 0;
  for (let index = header + 1; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!depth && /^direction\s+(TB|BT|LR|RL)\b/.test(line)) {
      lines[index] = `    direction ${direction}`;
      return lines.join('\n');
    }
    if (/^(?:state\s+.+)\{\s*$/.test(line)) depth += 1;
    if (/^\}/.test(line)) depth = Math.max(0, depth - 1);
  }
  lines.splice(header + 1, 0, `    direction ${direction}`);
  return lines.join('\n');
}

export function renderMermaid(chart: string, options: DiagramOptions = {}): Promise<RenderedDiagram> {
  const task = renderQueue.then(async () => {
    const { default: mermaid } = await import('mermaid');
    const { isDark = false, layout = 'auto', direction = 'source' } = options;
    const source = withDirection(chart, direction);
    const isState = stateHeader.test(source);
    const useElk = layout === 'elk' || (layout === 'auto' && isState);
    if ((useElk || /\blayout\s*:\s*['"]?elk\b/.test(source)) && !elkRegistered) {
      const { default: layouts } = await import('@mermaid-js/layout-elk');
      mermaid.registerLayoutLoaders(layouts);
      elkRegistered = true;
    }

    const fontFamily = 'Arial, sans-serif';
    const config: MermaidConfig = {
      startOnLoad: false,
      securityLevel: 'strict',
      theme: isDark ? 'dark' : 'default',
      fontFamily,
      htmlLabels: false,
      layout: useElk ? 'elk' : 'dagre',
      elk: { cycleBreakingStrategy: 'DEPTH_FIRST', considerModelOrder: 'PREFER_EDGES' },
      state: { nodeSpacing: 56, rankSpacing: 76, padding: 14 },
      // Mermaid 11's shared edge renderer reads this flag, including for state diagrams.
      flowchart: { htmlLabels: false, useMaxWidth: false, nodeSpacing: 52, rankSpacing: 66 },
      themeVariables: {
        fontFamily,
        fontSize: '14px',
        primaryColor: isDark ? '#252b47' : '#eeecff',
        primaryBorderColor: isDark ? '#a6a0dc' : '#8174c3',
        primaryTextColor: isDark ? '#f3f1ff' : '#29233d',
        lineColor: isDark ? '#b9b5cf' : '#605b77',
        edgeLabelBackground: isDark ? '#181927' : '#ffffff',
      },
      suppressErrorRendering: true,
    };
    if (layout !== 'auto') config.secure = [...(mermaid.mermaidAPI.defaultConfig.secure || []), 'layout'];
    mermaid.initialize(config);

    const { svg } = await mermaid.render(`md-diagram-${++nextId}`, source);
    const parser = new DOMParser();
    const xml = parser.parseFromString(svg, 'image/svg+xml');
    const needsRecovery = xml.documentElement.localName !== 'svg' || Boolean(xml.querySelector('parsererror'));
    // Some Mermaid renderers emit HTML-compatible SVG with undeclared prefixes such as xlink.
    const root = needsRecovery ? parser.parseFromString(svg, 'text/html').querySelector('svg') : xml.documentElement;
    if (!root) throw new Error('The diagram did not render an SVG.');
    const [, , width, height] = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (!(width > 0 && height > 0)) throw new Error('The diagram has no drawable bounds.');

    if (erHeader.test(source)) {
      // ER diagrams inherit the node border color for both the relationship label and its background.
      const foreground = isDark ? '#f5f0ff' : '#29233d';
      const background = isDark ? '#302a44' : '#f3efff';
      root.querySelectorAll<SVGElement>('.edgeLabel text, .edgeLabel tspan').forEach(label => {
        label.style.setProperty('fill', foreground, 'important');
      });
      root.querySelectorAll<SVGElement>('.edgeLabel rect, .relationshipLabelBox').forEach(box => {
        box.style.setProperty('fill', background, 'important');
        box.style.setProperty('opacity', '1', 'important');
        if (box.parentElement?.querySelector(':scope > text')) box.parentElement.prepend(box);
      });
      root.querySelectorAll<HTMLElement>('.edgeLabel foreignObject .labelBkg').forEach(box => {
        box.style.setProperty('color', foreground, 'important');
        box.style.setProperty('background-color', background, 'important');
      });
    }

    let state: StateData | undefined;
    if (isState) {
      // Mermaid's state parser handles aliases, nested states, and start/end nodes.
      try {
        const diagram = await mermaid.mermaidAPI.getDiagramFromText(source.replace(/^\s*---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/, ''));
        const db = diagram.db as { getData?: () => StateData };
        if (db.getData) {
          const data = db.getData();
          state = { nodes: data.nodes, edges: data.edges.filter(edge => edge.arrowTypeEnd !== '') };
        }
      } catch (error) {
        console.warn('The diagram rendered but its transitions could not be listed.', error);
      }
    }
    const markup = needsRecovery || erHeader.test(source) ? new XMLSerializer().serializeToString(root) : svg;
    return { svg: markup, width, height, state };
  });
  renderQueue = task.catch(() => undefined);
  return task;
}

export function svgBlob(diagram: RenderedDiagram): Blob {
  const root = new DOMParser().parseFromString(diagram.svg, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
  root.removeAttribute('style');
  root.setAttribute('width', String(diagram.width));
  root.setAttribute('height', String(diagram.height));
  root.querySelectorAll('animate, animateMotion, animateTransform, set').forEach(element => element.remove());
  for (const element of root.querySelectorAll<SVGElement | HTMLElement>('[style*="animation"]')) {
    element.style.setProperty('animation', 'none', 'important');
  }
  const style = root.ownerDocument.createElementNS(root.namespaceURI, 'style');
  const scope = `#${CSS.escape(root.id)}`.repeat(2);
  style.textContent = `${scope}, ${scope} * { animation: none !important; }`;
  root.append(style);
  return new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' });
}

export function stateName(node: StateNode | undefined, id: string): string {
  if (!node) return id;
  if (node.shape === 'stateStart') return 'Start';
  if (node.shape === 'stateEnd') return 'End';
  return (Array.isArray(node.label) ? node.label.find(Boolean) : node.label) || id;
}
