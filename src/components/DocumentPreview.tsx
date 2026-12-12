import React, { useRef, useState, useEffect, useMemo, useCallback, useLayoutEffect, useDeferredValue } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { 
  ArrowLeft, Download, Printer, FileCode, Edit2, Eye, Copy, Check, 
  Share2, Maximize2, Minimize2, FileText, AlignJustify,
  Columns, ChevronLeft, ChevronRight, PanelLeftClose, PanelLeftOpen,
  Search, FolderArchive, Loader2, ListOrdered
} from 'lucide-react';
import 'highlight.js/styles/github.css';
import { themes, Theme, ThemeConfig, fontOptions } from '../lib/themes';
import { clsx } from 'clsx';
import { Mermaid } from './Mermaid';
import { CodeBlock } from './CodeBlock';
import { CustomThemeEditor } from './CustomThemeEditor';
import { TableOfContents } from './TableOfContents';
import { ReadingTimeBadge } from './ReadingTimeBadge';
import { ThemeDropdown } from './ThemeDropdown';
import { FontDropdown } from './FontDropdown';
import { calculateMetrics, markMarkdownStructure, matchDocument, extractText, type HeadingItem } from '../lib/markdownUtils';
import { dirname, normalizePath, type DocumentAssets } from '../lib/documentAssets';
import { MarkdownImage } from './MarkdownImage';
import { readSetting, writeSetting, type ReadingPosition } from '../lib/readingSettings';
import { exportTitle, prepareDocument, type DocumentExport } from '../lib/exportContent';
import { downloadFile } from '../lib/imageExport';
import { ReaderAnnotations } from './ReaderAnnotations';
import { MotionContext, MotionControl } from './MotionControl';

export interface FolderFileInfo {
  path: string;
  name: string;
  content: string;
}

interface DocumentPreviewProps {
  content: string;
  fileName: string;
  documentKey: string;
  assets?: DocumentAssets;
  fileActions?: React.ReactNode;
  onBack: () => void;
  folderFiles?: FolderFileInfo[];
  currentFilePath?: string;
  onNavigateToFile?: (path: string) => void;
  onContentChange?: (content: string) => void;
}

interface ReaderPreferences {
  theme: Theme;
  font: string;
  wide: boolean;
  custom?: ThemeConfig | null;
}

function scrollMotion(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
}

export function DocumentPreview({ 
  content,
  fileName,
  documentKey,
  assets,
  fileActions,
  onBack,
  folderFiles,
  currentFilePath,
  onNavigateToFile,
  onContentChange
}: DocumentPreviewProps) {
  const contentRef = useRef<HTMLElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const pendingLine = useRef<number | undefined>(undefined);
  const [preferences] = useState(() => readSetting<ReaderPreferences>('reader-preferences'));
  const [headings, setHeadings] = useState<HeadingItem[]>([]);
  const [currentTheme, setCurrentTheme] = useState<Theme>(() => preferences?.theme === 'custom' && preferences.custom ? 'custom' : themes.find(theme => theme.id === preferences?.theme)?.id || 'light');
  const [isEditing, setIsEditing] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isWide, setIsWide] = useState(() => preferences?.wide ?? false);
  const [isExplorerCollapsed, setIsExplorerCollapsed] = useState(false);
  const [isTocOpen, setIsTocOpen] = useState(false);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [explorerSearch, setExplorerSearch] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportNotice, setExportNotice] = useState<{ message: string; details?: string[] }>();
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [showThemeEditor, setShowThemeEditor] = useState(false);
  const [customThemeConfig, setCustomThemeConfig] = useState<ThemeConfig | null>(preferences?.custom || null);
  const [selectedFontId, setSelectedFontId] = useState<string>(preferences?.font || 'jakarta');
  const motion = React.useContext(MotionContext);

  const activeFont = useMemo(() => {
    return fontOptions.find(f => f.id === selectedFontId) || fontOptions[0];
  }, [selectedFontId]);

  useEffect(() => {
    writeSetting('reader-preferences', { theme: currentTheme, font: selectedFontId, wide: isWide, custom: customThemeConfig } satisfies ReaderPreferences);
  }, [currentTheme, selectedFontId, isWide, customThemeConfig]);

  const isFolderMode = Boolean(folderFiles?.length && onNavigateToFile);

  // Calculate word count, char count, reading time
  const metrics = useMemo(() => calculateMetrics(content), [content]);

  // Lookup map for fast internal file linking
  const folderPathLookup = useMemo(() => {
    const map = new Map<string, string>();
    if (!folderFiles) return map;
    for (const file of folderFiles) {
      const normalized = normalizePath(file.path).replace(/^\//, '');
      map.set(normalized, file.path);
      map.set(normalized.toLowerCase(), file.path);
      const basename = normalized.split('/').pop() || normalized;
      if (!map.has(basename.toLowerCase())) {
        map.set(basename.toLowerCase(), file.path);
      }
    }
    return map;
  }, [folderFiles]);

  const resolveInternalFile = useCallback((rawHref: string): string | null => {
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('http://') || rawHref.startsWith('https://') || rawHref.startsWith('mailto:')) {
      return null;
    }
    let cleanHref = rawHref.split(/[?#]/)[0];
    try { cleanHref = decodeURIComponent(cleanHref); } catch { /* Use the original path. */ }
    if (!cleanHref) return null;

    const normalized = normalizePath(cleanHref.startsWith('/') ? cleanHref : dirname(currentFilePath || '') + cleanHref);
    const exact = folderPathLookup.get(normalized) || folderPathLookup.get(normalized.toLowerCase());
    if (exact) return exact;
    const rootPath = normalizePath(cleanHref);
    const root = folderPathLookup.get(rootPath) || folderPathLookup.get(rootPath.toLowerCase());
    if (root) return root;

    const basename = cleanHref.split('/').pop() || cleanHref;
    if (folderPathLookup.has(basename.toLowerCase())) return folderPathLookup.get(basename.toLowerCase())!;

    return null;
  }, [folderPathLookup, currentFilePath]);

  const activeThemeConfig: ThemeConfig = useMemo(() => {
    let base: ThemeConfig;
    if (currentTheme === 'custom' && customThemeConfig) {
      base = customThemeConfig;
    } else {
      base = themes.find(t => t.id === currentTheme) || themes[0];
    }
    return {
      ...base,
      variables: {
        ...base.variables,
        '--md-font-body': activeFont.fontBody,
        '--md-font-heading': activeFont.fontHeading,
      }
    };
  }, [currentTheme, customThemeConfig, activeFont]);

  // Set CSS variables on body
  useEffect(() => {
    const root = document.documentElement;
    Object.entries(activeThemeConfig.variables).forEach(([key, value]) => {
      root.style.setProperty(key, value);
    });

    if (activeThemeConfig.isDark) {
      document.body.classList.add('dark');
    } else {
      document.body.classList.remove('dark');
    }

    return () => {
      Object.keys(activeThemeConfig.variables).forEach(([key]) => {
        root.style.removeProperty(key);
      });
      document.body.classList.remove('dark');
    };
  }, [activeThemeConfig]);

  const handleSelectHeading = (id: string) => {
    const element = document.getElementById(id);
    if (!element || !contentRef.current?.contains(element)) return;
    setActiveHeadingId(id);
    element.scrollIntoView({ behavior: scrollMotion(), block: 'start' });
  };

  function showSearchLine(line: number) {
    const article = contentRef.current;
    if (!article) return;
    const blocks = Array.from(article.querySelectorAll<HTMLElement>('[data-source-line]'));
    const match = blocks.reverse().find(node => Number(node.dataset.sourceLine) <= line) || blocks.at(-1);
    if (!match) return;
    article.querySelector('.reader-search-hit')?.classList.remove('reader-search-hit');
    match.classList.add('reader-search-hit');
    match.setAttribute('tabindex', '-1');
    match.focus({ preventScroll: true });
    match.scrollIntoView({ behavior: scrollMotion(), block: 'center' });
  }

  useLayoutEffect(() => {
    const article = contentRef.current;
    if (!article) return;
    const items = Array.from(article.querySelectorAll<HTMLElement>('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]'))
      .map(element => ({ id: element.id, text: element.textContent || '', level: Number(element.tagName[1]) }));
    setHeadings(items);
  }, [content, currentFilePath]);

  useLayoutEffect(() => {
    if (pendingLine.current !== undefined) {
      const line = pendingLine.current;
      pendingLine.current = undefined;
      showSearchLine(line);
      return;
    }
    const position = readSetting<ReadingPosition>(`position:${documentKey}`);
    const anchor = position?.heading && document.getElementById(position.heading);
    const top = anchor ? window.scrollY + anchor.getBoundingClientRect().top : 0;
    window.scrollTo({ top: Math.max(0, top + (position?.offset || 0)), behavior: 'instant' });
  }, [documentKey]);

  useEffect(() => {
    if (isEditing) return;
    let frame = 0;
    let pending: ReadingPosition | undefined;
    const save = () => {
      if (pending) writeSetting(`position:${documentKey}`, pending);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const scrollY = window.scrollY;
      const height = document.documentElement.scrollHeight - window.innerHeight;
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${height > 0 ? scrollY / height : 0})`;
      let anchor: HTMLElement | null = null;
      for (const heading of headings) {
        const element = document.getElementById(heading.id);
        if (element && element.getBoundingClientRect().top <= 160) anchor = element;
      }
      setActiveHeadingId(anchor?.id || headings[0]?.id || null);
      pending = { heading: anchor?.id, offset: anchor ? -anchor.getBoundingClientRect().top : scrollY };
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
      clearTimeout(timer);
      timer = setTimeout(save, 200);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    window.addEventListener('pagehide', save);
    update();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('pagehide', save);
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      save();
    };
  }, [headings, documentKey, isEditing]);

  const handleThemeChange = (themeId: Theme) => {
    setCurrentTheme(themeId);
    if (themeId !== 'custom') {
      setCustomThemeConfig(null);
    }
  };

  const handleCustomThemeSave = (config: ThemeConfig) => {
    setCustomThemeConfig(config);
    setCurrentTheme('custom');
  };

  const deferredSearch = useDeferredValue(explorerSearch);
  const filteredFolderFiles = useMemo(() => {
    if (!folderFiles) return [];
    const query = deferredSearch.trim().toLowerCase();
    return folderFiles.map(file => ({
      file,
      matches: query ? matchDocument(file.content, query) : [],
      matchesName: file.path.toLowerCase().includes(query) || file.name.toLowerCase().includes(query),
    })).filter(result => result.matchesName || result.matches.length > 0);
  }, [folderFiles, deferredSearch]);

  const openSearchResult = (path: string, line: number) => {
    if (path === currentFilePath) showSearchLine(line);
    else {
      pendingLine.current = line;
      onNavigateToFile?.(path);
    }
  };

  function addSectionComment(line: number, comment: string) {
    const lines = content.split(/\r?\n/);
    const headings = Array.from(contentRef.current?.querySelectorAll<HTMLElement>('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]') || []);
    const next = headings.map(element => Number(element.dataset.sourceLine)).find(start => start > line);
    let end = next ? next - 1 : lines.length;
    while (end > 0 && !lines[end - 1].trim()) end -= 1;
    const note = comment.split(/\r?\n/).map(value => `> ${value.replace(/[\\<>`*_\[\]]/g, '\\$&')}`);
    lines.splice(end, 0, '', '> **Comment** #comment', '>', ...note, '');
    onContentChange?.(lines.join(content.includes('\r\n') ? '\r\n' : '\n'));
  }

  const currentFolderIndex = useMemo(() => {
    if (!folderFiles || !currentFilePath) return -1;
    return folderFiles.findIndex(f => f.path === currentFilePath);
  }, [folderFiles, currentFilePath]);

  const goToPrevFile = () => {
    if (folderFiles && currentFolderIndex > 0 && onNavigateToFile) {
      onNavigateToFile(folderFiles[currentFolderIndex - 1].path);
    }
  };

  const goToNextFile = () => {
    if (folderFiles && currentFolderIndex >= 0 && currentFolderIndex < folderFiles.length - 1 && onNavigateToFile) {
      onNavigateToFile(folderFiles[currentFolderIndex + 1].path);
    }
  };

  const isDarkMode = activeThemeConfig.isDark;

  const markdownComponents = useMemo<Components>(() => ({
    img: ({ node: _node, ...props }) => <MarkdownImage {...props} assets={assets} documentPath={currentFilePath || ''} />,
    a({ href, children, node: _node, ...props }) {
      const targetPath = href && resolveInternalFile(href);
      if (targetPath && onNavigateToFile) {
        return <a href={href} {...props} onClick={event => { event.preventDefault(); onNavigateToFile(targetPath); }}>{children}</a>;
      }
      const external = Boolean(href && /^(?:https?:)?\/\//i.test(href));
      return <a href={href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined} {...props}>{children}</a>;
    },
    pre({ children, node, ...props }) {
      const code = React.isValidElement<{ className?: string; children?: React.ReactNode }>(children) ? children.props : undefined;
      const language = /language-([\w-]+)/.exec(code?.className || '')?.[1];
      if (language === 'mermaid') {
        return <div data-source-line={node?.position?.start.line}><Mermaid chart={extractText(code?.children).replace(/\n$/, '')} isDark={isDarkMode} /></div>;
      }
      if (language) return <CodeBlock className={code?.className} data-source-line={node?.position?.start.line}>{code?.children}</CodeBlock>;
      return <pre {...props}>{children}</pre>;
    },
  }), [assets, currentFilePath, resolveInternalFile, onNavigateToFile, isDarkMode]);

  const sourceForExport = (): DocumentExport | undefined => contentRef.current ? ({
    contentElement: contentRef.current, fileName, documentPath: currentFilePath || '', assets,
  }) : undefined;

  async function runExport(task: (source: DocumentExport) => Promise<string[]>, done: string) {
    const source = sourceForExport();
    if (!source || exportBusy) return;
    setShowShareMenu(false);
    setExportNotice(undefined);
    setExportBusy(true);
    try {
      const details = await task(source);
      setExportNotice({ message: details.length ? `${done} · Images unavailable` : done, details });
    } catch (error) {
      console.warn('Export failed.', error);
      setExportNotice({ message: 'Export failed. Try again.' });
    } finally {
      setExportBusy(false);
    }
  }

  async function copyHtmlSource(source: DocumentExport) {
    const prepared = prepareDocument(source, 'svg');
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': prepared.then(({ content }) => new Blob([content.innerHTML], { type: 'text/plain' })),
      })]);
    } else {
      await navigator.clipboard.writeText((await prepared).content.innerHTML);
    }
    return (await prepared).omissions;
  }

  async function copyForGoogleDocs(source: DocumentExport) {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      throw new Error('Rich clipboard access is unavailable.');
    }
    const prepared = prepareDocument(source, 'png', { keepSectionLinks: false });
    await navigator.clipboard.write([new ClipboardItem({
      'text/html': prepared.then(({ content }) => new Blob([content.innerHTML], { type: 'text/html' })),
      'text/plain': prepared.then(({ content }) => new Blob([content.textContent || ''], { type: 'text/plain' })),
    })]);
    return (await prepared).omissions;
  }

  async function downloadHtml(source: DocumentExport) {
    const { content: documentContent, omissions } = await prepareDocument(source, 'svg');
    const variables = Object.entries(activeThemeConfig.variables).map(([key, value]) => `${key}:${value}`).join(';');
    const title = document.createElement('title');
    title.textContent = exportTitle(fileName);
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">${title.outerHTML}
      <style>:root{${variables}}body{margin:2rem auto;padding:0 1rem;max-width:52rem;background:var(--md-bg);color:var(--md-text);font:1rem/1.6 var(--md-font-body)}
      a{color:var(--md-link)}img{max-width:100%;height:auto}figure{margin:1.5rem 0;text-align:center}
      pre{overflow:auto;padding:1rem;background:var(--md-code-bg)}table{border-collapse:collapse}th,td{padding:.5rem;border:1px solid var(--md-border)}
      blockquote{margin-inline:0;padding-inline:1rem;border-inline-start:3px solid var(--md-blockquote-border)}</style></head>
      <body><main>${documentContent.innerHTML}</main></body></html>`;
    downloadFile(new Blob([html], { type: 'text/html;charset=utf-8' }), `${exportTitle(fileName)}.html`);
    return omissions;
  }

  return (
    <div 
      className={clsx(
        "reader-document min-h-screen flex flex-col transition-colors duration-200",
        activeThemeConfig.className
      )}
      data-diagram-motion={motion?.playing ? 'on' : 'off'}
      style={{
        background: activeThemeConfig.variables['--md-stage-bg'] || activeThemeConfig.variables['--md-bg'],
        color: activeThemeConfig.variables['--md-text'],
      }}
    >
      {/* Top Navigation & Toolbar */}
      <div 
        className="reader-toolbar sticky top-0 z-20 border-b backdrop-blur-md px-3 sm:px-6 py-2.5 no-print transition-colors"
        style={{
          backgroundColor: activeThemeConfig.isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.88)',
          borderColor: activeThemeConfig.variables['--md-border'],
        }}
      >
        <div className="reader-progress" ref={progressRef} aria-hidden="true" />
        <div className={clsx("mx-auto w-full flex flex-col md:flex-row items-center justify-between gap-3", (isWide || isFolderMode || isTocOpen) ? "max-w-7xl" : "max-w-5xl")}>
          <div className="flex items-center gap-2 w-full md:w-auto flex-wrap">
            <button 
              onClick={onBack}
              className="flex items-center gap-1.5 transition-colors font-medium text-xs sm:text-sm px-2.5 py-1.5 rounded-lg hover:bg-black/5"
              style={{ color: activeThemeConfig.variables['--md-text'] }}
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            
            <div className="h-4 w-px" style={{ backgroundColor: activeThemeConfig.variables['--md-border'] }} />
            
            {/* Folder Explorer Toggle */}
            {isFolderMode && (
              <button
                onClick={() => setIsExplorerCollapsed(!isExplorerCollapsed)}
                className={clsx(
                  "flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors border",
                  !isExplorerCollapsed
                    ? "bg-indigo-50 text-indigo-700 border-indigo-200" 
                    : "hover:bg-black/5 border-transparent"
                )}
                style={isExplorerCollapsed ? { color: activeThemeConfig.variables['--md-text'] } : {}}
                title={isExplorerCollapsed ? "Open Folder Explorer" : "Hide Folder Explorer"}
              >
                {isExplorerCollapsed ? <PanelLeftOpen className="w-3.5 h-3.5" /> : <PanelLeftClose className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">Files</span>
              </button>
            )}

            {/* Prev / Next navigation for folder mode */}
            {isFolderMode && folderFiles && (
              <div className="flex items-center gap-1">
                <button
                  onClick={goToPrevFile}
                  disabled={currentFolderIndex <= 0}
                  className="p-1.5 rounded-lg border text-xs font-medium disabled:opacity-30 disabled:cursor-not-allowed hover:bg-black/5 transition-colors"
                  style={{ borderColor: activeThemeConfig.variables['--md-border'], color: activeThemeConfig.variables['--md-text'] }}
                  title="Previous Markdown File"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono px-1.5 opacity-60" style={{ color: activeThemeConfig.variables['--md-text'] }}>
                  {currentFolderIndex + 1}/{folderFiles.length}
                </span>
                <button
                  onClick={goToNextFile}
                  disabled={currentFolderIndex < 0 || currentFolderIndex >= folderFiles.length - 1}
                  className="p-1.5 rounded-lg border text-xs font-medium disabled:opacity-30 disabled:cursor-not-allowed hover:bg-black/5 transition-colors"
                  style={{ borderColor: activeThemeConfig.variables['--md-border'], color: activeThemeConfig.variables['--md-text'] }}
                  title="Next Markdown File"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Table of Contents (TOC) Toggle */}
            <button
              onClick={() => setIsTocOpen(!isTocOpen)}
              className={clsx(
                "flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors border",
                isTocOpen 
                  ? "bg-indigo-50 text-indigo-700 border-indigo-200" 
                  : "hover:bg-black/5 border-transparent"
              )}
              style={!isTocOpen ? { color: activeThemeConfig.variables['--md-text'] } : {}}
              title={isTocOpen ? "Hide Outline (TOC)" : "Show Outline (TOC)"}
            >
              <ListOrdered className="w-3.5 h-3.5 text-indigo-600" />
              <span>Outline</span>

            </button>

            {/* Reading Time & Word Count Badge */}
            <ReadingTimeBadge 
              metrics={metrics} 
              textColor={activeThemeConfig.variables['--md-text']}
              borderColor={activeThemeConfig.variables['--md-border']}
              bgColor={activeThemeConfig.variables['--md-code-bg']}
            />

            <div className="h-4 w-px hidden sm:block" style={{ backgroundColor: activeThemeConfig.variables['--md-border'] }} />

            {/* Edit Mode Toggle */}
            <button
              onClick={() => {
                setIsEditing((prev) => {
                  const next = !prev;
                  return next;
                });
              }}
              className={clsx(
                "flex items-center gap-1.5 px-2.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors border",
                isEditing 
                  ? "bg-indigo-50 text-indigo-700 border-indigo-200" 
                  : "hover:bg-black/5 border-transparent"
              )}
              style={!isEditing ? { color: activeThemeConfig.variables['--md-text'] } : {}}
            >
              {isEditing ? <Eye className="w-3.5 h-3.5" /> : <Edit2 className="w-3.5 h-3.5" />}
              <span>{isEditing ? 'Preview' : 'Edit'}</span>
            </button>

            {isEditing && (
              <button
                onClick={() => setIsFullScreen(!isFullScreen)}
                className={clsx(
                  "flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors border",
                  isFullScreen
                    ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                    : "hover:bg-black/5 border-transparent"
                )}
                style={!isFullScreen ? { color: activeThemeConfig.variables['--md-text'] } : {}}
                title={isFullScreen ? "Exit Full Screen" : "Full Screen Editor"}
              >
                {isFullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                <span className="hidden md:inline">{isFullScreen ? 'Exit' : 'Full Screen'}</span>
              </button>
            )}

            <button
              onClick={() => setIsWide(!isWide)}
              className={clsx(
                "flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors border",
                isWide
                  ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                  : "hover:bg-black/5 border-transparent"
              )}
              style={!isWide ? { color: activeThemeConfig.variables['--md-text'] } : {}}
              title={isWide ? "Switch to Narrow View" : "Switch to Wide View"}
            >
              {isWide ? <AlignJustify className="w-3.5 h-3.5" /> : <Columns className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">{isWide ? 'Wide' : 'Narrow'}</span>
            </button>
          </div>

          {/* Typography, Theme Dropdowns, Badge, and Export */}
          <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap justify-end w-full md:w-auto">
            <MotionControl />
            {/* Font Dropdown */}
            <FontDropdown 
              selectedFontId={selectedFontId}
              onSelectFont={setSelectedFontId}
              textColor={activeThemeConfig.variables['--md-text']}
              borderColor={activeThemeConfig.variables['--md-border']}
              bgColor={activeThemeConfig.variables['--md-code-bg']}
            />

            {/* Theme Dropdown */}
            <ThemeDropdown 
              currentTheme={currentTheme}
              onSelectTheme={handleThemeChange}
              onOpenCustomEditor={() => setShowThemeEditor(true)}
              textColor={activeThemeConfig.variables['--md-text']}
              borderColor={activeThemeConfig.variables['--md-border']}
              bgColor={activeThemeConfig.variables['--md-code-bg']}
            />

            <div className="relative">
              <button type="button" onClick={() => setShowShareMenu(value => !value)} disabled={exportBusy}
                aria-expanded={showShareMenu} className="reader-export-button">
                {exportBusy ? <Loader2 size={16} className="animate-spin" /> : <Share2 size={16} />}
                <span>{exportBusy ? 'Preparing…' : 'Export'}</span>
              </button>
              {showShareMenu && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setShowShareMenu(false)} />
                  <div className="reader-export-menu z-30" onKeyDown={event => {
                    if (event.key === 'Escape') setShowShareMenu(false);
                  }}>
                    <button onClick={() => runExport(async source => (await import('../lib/docxExport')).downloadDocx(source), 'Word file downloaded')}>
                      <FileText size={17} /> <span>Download for Google Docs <small>Word file with embedded images</small></span>
                    </button>
                    <button onClick={() => runExport(copyForGoogleDocs, 'Copied for Google Docs')}><Copy size={16} /> Copy for Google Docs</button>
                    <button onClick={() => runExport(async source => (await import('../lib/notionExport')).downloadNotionZip(source), 'Notion ZIP downloaded')}>
                      <FolderArchive size={17} /> <span>Download for Notion <small>HTML and images in one ZIP</small></span>
                    </button>
                    <button onClick={() => runExport(async source => (await import('../lib/pdfExport')).printDocument(source), 'Print view opened')}>
                      <Printer size={17} /> Print or save as PDF
                    </button>
                    <div className="reader-export-divider" />
                    <button onClick={() => runExport(async () => {
                      downloadFile(new Blob([content], { type: 'text/markdown;charset=utf-8' }), `${exportTitle(fileName)}.md`);
                      return [];
                    }, 'Markdown downloaded')}><Download size={16} /> Download Markdown</button>
                    <button onClick={() => runExport(downloadHtml, 'HTML downloaded')}><FileCode size={16} /> Download HTML</button>
                    <button onClick={() => runExport(copyHtmlSource, 'HTML source copied')}><Copy size={16} /> Copy HTML source</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      {exportNotice && <div className="reader-notice no-print">
        <div role="status">
          {exportNotice.message}
          {Boolean(exportNotice.details?.length) && <ul>{exportNotice.details?.map(detail => <li key={detail}>{detail}</li>)}</ul>}
        </div>
        <button type="button" className="diagram-button" aria-label="Dismiss export message" onClick={() => setExportNotice(undefined)}>Dismiss</button>
      </div>}

      <div className="reader-filebar no-print">
        <FileText size={16} aria-hidden="true" />
        <span title={currentFilePath || fileName}>{currentFilePath || fileName}</span>
        {fileActions}
      </div>

      {/* Main Content Layout */}
      <div className={clsx(
        "flex-1 w-full mx-auto print:p-0 print:block transition-all duration-300",
        isEditing
          ? (isFullScreen ? "max-w-none h-[calc(100vh-60px)] p-0" : "max-w-7xl h-[calc(100vh-90px)] p-3 sm:p-5")
          : ((isWide || isFolderMode || isTocOpen) ? "max-w-7xl p-3 sm:p-5 lg:p-6" : "max-w-4xl p-3 sm:p-6 lg:p-8")
      )}>
        <div className={clsx(
          "h-full min-h-0",
          // Determine grid layout based on sidebars: Outline on the left
          isFolderMode && isTocOpen && !isEditing
            ? (isExplorerCollapsed 
                ? "grid grid-cols-1 lg:grid-cols-[56px_260px_minmax(0,1fr)] gap-4 items-start" 
                : "grid grid-cols-1 lg:grid-cols-[240px_240px_minmax(0,1fr)] gap-4 items-start")
            : isFolderMode && !isEditing
            ? (isExplorerCollapsed
                ? "grid grid-cols-1 lg:grid-cols-[56px_minmax(0,1fr)] gap-4 items-start"
                : "grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4 items-start")
            : isTocOpen && !isEditing
            ? "grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-5 items-start"
            : ""
        )}>
          {/* File Explorer Sidebar in Folder Mode */}
          {isFolderMode && folderFiles && !isEditing && (
            <aside
              className="no-print rounded-2xl border flex flex-col overflow-hidden shadow-xs lg:sticky lg:top-16 max-h-[calc(100vh-100px)]"
              style={{ 
                borderColor: activeThemeConfig.variables['--md-border'], 
                backgroundColor: activeThemeConfig.variables['--md-bg'] 
              }}
            >
              {/* Explorer Header */}
              <div
                className="p-3 border-b text-xs font-semibold uppercase tracking-wider flex items-center justify-between gap-2 shrink-0"
                style={{ 
                  borderColor: activeThemeConfig.variables['--md-border'], 
                  color: activeThemeConfig.variables['--md-text'],
                  backgroundColor: activeThemeConfig.variables['--md-code-bg']
                }}
              >
                {!isExplorerCollapsed && (
                  <div className="flex items-center gap-2 truncate">
                    <FolderArchive className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span className="truncate text-[11px]">Files ({folderFiles.length})</span>
                  </div>
                )}
                <button
                  onClick={() => setIsExplorerCollapsed((prev) => !prev)}
                  className="p-1 rounded-md hover:bg-black/5 transition-colors"
                  title={isExplorerCollapsed ? 'Expand File Explorer' : 'Collapse File Explorer'}
                  style={{ color: activeThemeConfig.variables['--md-text'] }}
                >
                  {isExplorerCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
                </button>
              </div>

              {!isExplorerCollapsed && (
                <>
                  {/* Search / Filter input */}
                  <div className="p-2 border-b shrink-0" style={{ borderColor: activeThemeConfig.variables['--md-border'] }}>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-40" />
                      <input
                        type="text"
                        value={explorerSearch}
                        onChange={(e) => setExplorerSearch(e.target.value)}
                        aria-label="Search file names and contents"
                        placeholder="Search file names and contents"
                        className="w-full pl-8 pr-2 py-1 rounded-lg border text-xs outline-none focus:ring-1 focus:ring-indigo-500"
                        style={{
                          borderColor: activeThemeConfig.variables['--md-border'],
                          backgroundColor: activeThemeConfig.variables['--md-bg'],
                          color: activeThemeConfig.variables['--md-text']
                        }}
                      />
                    </div>
                  </div>

                  {/* File List */}
                  <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                    {filteredFolderFiles.map(({ file, matches }) => {
                      const isActive = file.path === currentFilePath;
                      return (
                        <div key={file.path}>
                          <button
                            type="button" onClick={() => onNavigateToFile?.(file.path)}
                            className={clsx('reader-file-button', isActive && 'reader-file-active')}
                            aria-current={isActive ? 'page' : undefined} title={file.path}
                          >
                            <FileText size={14} aria-hidden="true" /><span>{file.path}</span>
                          </button>
                          {matches.map(match => (
                            <button type="button" className="reader-file-match" key={match.line}
                              onClick={() => openSearchResult(file.path, match.line)}
                              title={`${file.path}, line ${match.line}`}>
                              <span>{match.line}</span>{match.snippet}
                            </button>
                          ))}
                        </div>
                      );
                    })}
                    {filteredFolderFiles.length === 0 && (
                      <p className="p-3 text-center text-xs opacity-50">No matching markdown files</p>
                    )}
                  </div>
                </>
              )}
            </aside>
          )}

          {/* Table of Contents (TOC) Sidebar on the LEFT in Preview Mode */}
          {isTocOpen && !isEditing && (
            <aside 
              className="no-print lg:sticky lg:top-16 max-h-[calc(100vh-100px)]"
            >
              <TableOfContents
                headings={headings}
                activeId={activeHeadingId}
                onSelectHeading={handleSelectHeading}
                onClose={() => setIsTocOpen(false)}
                textColor={activeThemeConfig.variables['--md-text']}
                borderColor={activeThemeConfig.variables['--md-border']}
                bgColor={activeThemeConfig.variables['--md-bg']}
                codeBgColor={activeThemeConfig.variables['--md-code-bg']}
              />
            </aside>
          )}

          {/* Main Content Area: Split Editor or Document View */}
          <div className={clsx(
            "min-h-0 min-w-0", 
            isEditing ? "grid grid-cols-1 lg:grid-cols-2 gap-4 h-full" : ""
          )}>
            {/* Editor Pane */}
            {isEditing && (
              <div className="h-full flex flex-col no-print">
                <div 
                  className="rounded-t-xl border-b-0 p-2.5 flex justify-between items-center"
                  style={{ 
                    backgroundColor: activeThemeConfig.variables['--md-code-bg'],
                    borderColor: activeThemeConfig.variables['--md-border'],
                    borderWidth: '1px',
                    borderBottom: 'none'
                  }}
                >
                  <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: activeThemeConfig.variables['--md-text'], opacity: 0.7 }}>
                    Markdown Source
                  </span>
                  <span className="text-[11px] font-mono opacity-50" style={{ color: activeThemeConfig.variables['--md-text'] }}>
                    {metrics.wordCount} words • {content.length} chars
                  </span>
                </div>
                <textarea
                  value={content}
                  onChange={(e) => onContentChange?.(e.target.value)}
                  aria-label="Markdown source"
                  className={clsx(
                    "flex-1 w-full p-4 font-mono text-xs sm:text-sm focus:outline-none resize-none leading-relaxed",
                    isFullScreen ? "rounded-none border-0" : "rounded-b-xl border"
                  )}
                  style={{ 
                    backgroundColor: activeThemeConfig.variables['--md-bg'],
                    color: activeThemeConfig.variables['--md-text'],
                    borderColor: activeThemeConfig.variables['--md-border']
                  }}
                  placeholder="Type your markdown here..."
                />
              </div>
            )}

            {/* Preview Pane */}
            <div className={clsx(
              "print:w-full min-w-0",
              isEditing ? "h-full overflow-y-auto" : ""
            )}>
              {isEditing && (
                <div 
                  className={clsx("border-b-0 p-2.5 mb-0 sticky top-0 z-10", isFullScreen ? "border-0 border-b" : "rounded-t-xl border")}
                  style={{ 
                    backgroundColor: activeThemeConfig.variables['--md-code-bg'],
                    borderColor: activeThemeConfig.variables['--md-border']
                  }}
                >
                  <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: activeThemeConfig.variables['--md-text'], opacity: 0.7 }}>
                    Live Preview
                  </span>
                </div>
              )}
              
              <article 
                ref={contentRef}
                className={clsx(
                  "reader-paper border p-5 sm:p-10 md:p-12 print:shadow-none print:border-0 print:p-0 markdown-content",
                  themes.find(t => t.id === currentTheme)?.className,
                  isEditing ? (isFullScreen ? "rounded-none border-0 min-h-full" : "rounded-b-xl border-t-0 min-h-[calc(100%-40px)]") : isWide ? "rounded-2xl" : "rounded-2xl reader-paper-narrow"
                )}
                style={{
                  backgroundColor: activeThemeConfig.variables['--md-bg'],
                  color: activeThemeConfig.variables['--md-text'],
                  borderColor: activeThemeConfig.variables['--md-border'],
                  fontFamily: activeFont.fontBody,
                }}
              >
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  rehypePlugins={[markMarkdownStructure, [rehypeHighlight, { plainText: ['mermaid'] }]]}
                  components={markdownComponents}
                >
                  {content}
                </ReactMarkdown>
              </article>
            </div>
          </div>
        </div>
      </div>

      {showThemeEditor && (
        <CustomThemeEditor
          onClose={() => setShowThemeEditor(false)}
          onSave={handleCustomThemeSave}
          initialConfig={customThemeConfig || undefined}
        />
      )}
      {!isEditing && onContentChange && <ReaderAnnotations key={documentKey} article={contentRef} documentKey={documentKey} content={content} onComment={addSectionComment} />}
    </div>
  );
}
