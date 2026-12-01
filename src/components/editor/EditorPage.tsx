import { useEffect, useRef, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Sidebar } from '../layout/Sidebar';
import { EditorToolbar } from './EditorToolbar';
import { CanvasWorkspace } from './CanvasWorkspace';
import { PropertiesPanel } from './PropertiesPanel';
import { ElementsPanel } from './ElementsPanel';
import { CanvasSizePanel } from './CanvasSizePanel';
import { LibraryModal } from './LibraryModal';
import { CurlModal } from './CurlModal';
import { KeyboardManager } from './KeyboardManager';
import { useEditorStore } from '@/store/useEditorStore';
import { useAssetStore } from '@/store/useAssetStore';
import { templateApi } from '@/api/templates';
import { Download, Zap, Hash } from 'lucide-react';
import { toPng } from 'html-to-image';

/*
  EditorPage — The orchestrator.
  This is the ONLY file that knows about all editor modules.
  It loads data, renders the layout, and lets modules communicate via the store.
*/
export function EditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { setTemplate, currentTemplate, isCanvasSizePanelOpen } = useEditorStore();
  const { fetchAssets } = useAssetStore();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const [isCurlOpen, setIsCurlOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  /* Load template on mount */
  useEffect(() => {
    if (!id) return;
    templateApi.get(id).then(res => {
      if (res.data) {
        setTemplate(res.data);
      } else {
        navigate('/');
      }
    }).catch(() => navigate('/'));
  }, [id, setTemplate, navigate]);

  /* Load assets on mount */
  useEffect(() => { fetchAssets(); }, [fetchAssets]);

  /* Download canvas as PNG */
  const handleDownload = useCallback(async () => {
    if (!currentTemplate || !workspaceRef.current) return;
    setIsDownloading(true);
    try {
      const artboard = workspaceRef.current.querySelector('.artboard') as HTMLElement;
      if (!artboard) return;

      const dataUrl = await toPng(artboard, {
        width: currentTemplate.settings.canvasWidth,
        height: currentTemplate.settings.canvasHeight,
        pixelRatio: 2,
        style: {
          transform: 'none',
          opacity: '1',
        },
      });

      const link = document.createElement('a');
      link.download = `${currentTemplate.settings.apiName || 'canvas'}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Download failed:', err);
    } finally {
      setIsDownloading(false);
    }
  }, [currentTemplate]);

  if (!currentTemplate) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', color: 'var(--color-text-tertiary)' }}>
        Loading editor...
      </div>
    );
  }

  return (
    <div className="app-layout">
      <Sidebar onOpenLibrary={() => useEditorStore.getState().openLibrary('browse')} />
      <div className="main-content">
        <EditorToolbar />
        <div className="editor-layout">
          {isCanvasSizePanelOpen && <CanvasSizePanel />}
          <div className="editor-center" ref={workspaceRef}>
            <CanvasWorkspace containerRef={workspaceRef} />
            <ElementsPanel />

            {/* ── Bottom Bar ── */}
            <div className="editor-bottom-bar">
              <button className="btn btn-outline" onClick={handleDownload} disabled={isDownloading}>
                <Download size={14} />
                <span>{isDownloading ? 'Exporting...' : 'Download'}</span>
              </button>
              <button className="btn btn-outline" onClick={() => setIsCurlOpen(true)}>
                <Zap size={14} />
                <span>Curl</span>
              </button>
            </div>
          </div>
          <PropertiesPanel />
        </div>
      </div>
      <LibraryModal />
      <CurlModal isOpen={isCurlOpen} onClose={() => setIsCurlOpen(false)} />
      <KeyboardManager />
    </div>
  );
}
