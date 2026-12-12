import React, { useRef, useState } from 'react';
import { FileUpload, FolderItem } from './components/FileUpload';
import { DocumentPreview } from './components/DocumentPreview';
import { AnimatedBackground } from './components/AnimatedBackground';
import { MotionControl } from './components/MotionControl';
import { FileText, Github, Linkedin } from 'lucide-react';
import type { DocumentAssets } from './lib/documentAssets';
import { documentFingerprint } from './lib/readingSettings';

interface LocalSource {
  handle: FileSystemFileHandle;
  baseline: string;
  refreshedAt: Date;
}

export default function App() {
  const [markdownContent, setMarkdownContent] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [folderFiles, setFolderFiles] = useState<FolderItem[] | null>(null);
  const [currentFilePath, setCurrentFilePath] = useState<string>('');
  const [assets, setAssets] = useState<DocumentAssets>();
  const [sourceKey, setSourceKey] = useState('');
  const [localSource, setLocalSource] = useState<LocalSource>();
  const [fileBusy, setFileBusy] = useState(false);
  const [fileStatus, setFileStatus] = useState('');
  const operation = useRef(0);
  const draft = useRef('');

  const handleFileLoaded = (content: string, name: string, handle?: FileSystemFileHandle) => {
    setLocalSource(handle ? { handle, baseline: content, refreshedAt: new Date() } : undefined);
    draft.current = content;
    setFolderFiles(null);
    setAssets(undefined);
    setSourceKey(`${name}/${documentFingerprint(content)}`);
    setCurrentFilePath('');
    setMarkdownContent(content);
    setFileName(name);
  };

  const handleFolderLoaded = (files: FolderItem[], title?: string, importedAssets?: DocumentAssets) => {
    if (!files.length) return;
    setFolderFiles(files);
    setAssets(importedAssets);
    
    // Auto-select root README.md if present, else first file
    const readmeFile = files.find(f => /(^|\/)readme\.md$/i.test(f.path)) || files[0];
    setSourceKey(importedAssets?.remoteBase || `${title || 'folder'}/${documentFingerprint(readmeFile.path + readmeFile.content)}`);
    setCurrentFilePath(readmeFile.path);
    setFileName(title ? `${title}/${readmeFile.name}` : readmeFile.name);
    setMarkdownContent(readmeFile.content);
  };

  const handleNavigateToFile = (path: string) => {
    if (!folderFiles) return;
    const target = folderFiles.find(
      f => f.path === path || f.path.toLowerCase() === path.toLowerCase()
    );
    if (target) {
      setCurrentFilePath(target.path);
      setFileName(target.name);
      setMarkdownContent(target.content);
    }
  };

  const handleContentChange = (newContent: string) => {
    draft.current = newContent;
    setMarkdownContent(newContent);
    if (folderFiles && currentFilePath) {
      setFolderFiles(prev => 
        prev ? prev.map(f => f.path === currentFilePath ? { ...f, content: newContent } : f) : null
      );
    }
  };

  const handleBack = () => {
    operation.current += 1;
    setLocalSource(undefined);
    setFileBusy(false);
    setFileStatus('');
    setMarkdownContent(null);
    setFileName('');
    setFolderFiles(null);
    setAssets(undefined);
    setCurrentFilePath('');
  };

  async function updateLocalFile(mode: 'refresh' | 'save') {
    if (!localSource || fileBusy) return;
    const { handle, baseline } = localSource;
    const snapshot = draft.current;
    if (mode === 'refresh' && snapshot !== baseline && !window.confirm('Refresh this file? Unsaved edits in MD Studio will be overwritten.')) return;
    const request = ++operation.current;
    setFileBusy(true);
    setFileStatus('');
    try {
      const onDisk = await (await handle.getFile()).text();
      if (request !== operation.current) return;
      if (mode === 'refresh') {
        if (draft.current !== snapshot) {
          setFileStatus('The draft changed during refresh. Refresh again to replace it.');
          return;
        }
        handleContentChange(onDisk);
        setLocalSource({ handle, baseline: onDisk, refreshedAt: new Date() });
        setFileStatus('File refreshed');
      } else {
        if (onDisk !== baseline && onDisk !== snapshot) {
          setFileStatus('The source changed on disk. Download your draft before refreshing the file.');
          return;
        }
        if (onDisk !== snapshot) {
          const writer = await handle.createWritable();
          try {
            if (request !== operation.current) { await writer.abort(); return; }
            if (await (await handle.getFile()).text() !== onDisk) {
              await writer.abort();
              if (request === operation.current) setFileStatus('The source changed on disk. Download your draft before refreshing the file.');
              return;
            }
            await writer.write(snapshot);
            await writer.close();
          } catch (error) {
            await writer.abort().catch(() => undefined);
            throw error;
          }
        }
        if (request === operation.current) {
          setLocalSource({ ...localSource, baseline: snapshot });
          setFileStatus('Saved to source file');
        }
      }
    } catch {
      if (request === operation.current) setFileStatus(mode === 'save' ? 'Could not save to the source file. Download Markdown to keep your edits.' : 'Could not read the source file. Reopen it to restore access.');
    } finally {
      if (request === operation.current) setFileBusy(false);
    }
  }

  if (markdownContent !== null) {
    return (
      <DocumentPreview 
        content={markdownContent} 
        fileName={fileName} 
        onBack={handleBack}
        folderFiles={folderFiles ?? undefined}
        documentKey={`${sourceKey}/${currentFilePath}`}
        assets={assets}
        fileActions={localSource && <div className="reader-source-actions">
          <span title={localSource.refreshedAt.toLocaleString()}>Last refreshed at <time dateTime={localSource.refreshedAt.toISOString()}>{localSource.refreshedAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time></span>
          <button type="button" className="diagram-button" disabled={fileBusy} onClick={() => updateLocalFile('refresh')}>Refresh now</button>
          <button type="button" className="diagram-button" disabled={fileBusy || markdownContent === localSource.baseline} onClick={() => updateLocalFile('save')}>Save to file</button>
          {markdownContent !== localSource.baseline && <span>Unsaved edits</span>}
          {fileStatus && <span className="reader-source-status" role="status">{fileStatus}</span>}
        </div>}
        currentFilePath={currentFilePath || undefined}
        onNavigateToFile={folderFiles ? handleNavigateToFile : undefined}
        onContentChange={handleContentChange}
      />
    );
  }

  return (
    <div className="relative min-h-screen flex flex-col justify-between p-4 sm:p-6 lg:p-8 overflow-hidden">
      <AnimatedBackground />

      {/* Top Bar */}
      <header className="home-header relative z-10 max-w-4xl w-full mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#5143aa] text-white flex items-center justify-center shadow-xs">
            <FileText size={17} aria-hidden="true" />
          </div>
          <span className="text-base font-bold text-slate-900 tracking-tight">
            Markdown Studio
          </span>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 text-xs sm:text-sm text-slate-500">
          <MotionControl />
          <nav className="home-social-links" aria-label="Developer links">
            <a href="https://www.linkedin.com/in/yashdeepsingh/" target="_blank" rel="noopener noreferrer" aria-label="Yash on LinkedIn">
              <Linkedin className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">LinkedIn</span>
            </a>
            <a href="https://github.com/yd-singh" target="_blank" rel="noopener noreferrer" aria-label="Yash on GitHub">
              <Github className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">GitHub</span>
            </a>
          </nav>
        </div>
      </header>

      {/* Main Simplified Card */}
      <main className="reader-home relative z-10 max-w-2xl w-full mx-auto my-auto py-8">
        <div className="mb-6">
          <h1 className="home-title text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 mb-2">
            Open Markdown
          </h1>
          <p className="home-summary text-sm sm:text-base text-slate-600 mb-1.5">
            Read, edit, and annotate Markdown. Explore diagrams and export to Google Docs, Notion, or PDF.
          </p>
        </div>

        {/* Upload panel */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-5 shadow-[0_20px_42px_-25px_rgba(32,23,54,0.27)] flex flex-col">
          <FileUpload 
            onFileLoaded={handleFileLoaded} 
            onFolderLoaded={handleFolderLoaded}
            initialMode="paste"
          />
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 max-w-4xl w-full mx-auto text-center text-xs text-slate-600 py-2">
        Local documents stay in your browser.
      </footer>
    </div>
  );
}
