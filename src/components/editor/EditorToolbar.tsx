import { Save, Image as ImageIcon, Type, Square, ZoomOut, ZoomIn, Undo2, Redo2, Download } from 'lucide-react';
import { useEditorStore } from '@/store/useEditorStore';
import { useHistoryStore } from '@/store/useHistoryStore';
import { useTemplateStore } from '@/store/useTemplateStore';
import { templateApi } from '@/api/templates';
import { createTextElement, createRectangleElement } from '@/types';

/*
  Module 1: EditorToolbar
  Reads: currentTemplate, zoom, isDirty, canUndo, canRedo
  Writes: addElement, setZoom, openLibrary, save
*/
export function EditorToolbar() {
  const {
    currentTemplate, zoom, setZoom, isDirty,
    addElement, openLibrary, flashSaveToast, markClean,
    toggleCanvasSizePanel, isCanvasSizePanelOpen,
  } = useEditorStore();
  const { canUndo, canRedo, undo, redo } = useHistoryStore();
  const { updateTemplateInList } = useTemplateStore();

  if (!currentTemplate) return null;
  const { canvasWidth, canvasHeight } = currentTemplate.settings;

  const handleSave = async () => {
    try {
      const res = await templateApi.update(currentTemplate.id, {
        name: currentTemplate.name,
        settings: currentTemplate.settings,
        elements: currentTemplate.elements,
      });
      if (res.data) {
        updateTemplateInList(res.data);
        markClean();
        flashSaveToast();
      }
    } catch (err) {
      console.error('Save failed:', err);
    }
  };

  const handleAddText = () => {
    const count = currentTemplate.elements.filter(e => e.type === 'text').length + 1;
    addElement(createTextElement(count, canvasWidth, canvasHeight));
  };

  const handleAddRect = () => {
    const count = currentTemplate.elements.filter(e => e.type === 'rectangle').length + 1;
    addElement(createRectangleElement(count, canvasWidth, canvasHeight));
  };

  const handleUndo = () => {
    const template = undo();
    if (template) useEditorStore.getState().setTemplate(template);
  };

  const handleRedo = () => {
    const template = redo();
    if (template) useEditorStore.getState().setTemplate(template);
  };

  return (
    <div className="toolbar">
      <div className="toolbar-group">
        {/* Canvas size toggle */}
        <button
          className={`btn-icon ${isCanvasSizePanelOpen ? 'active' : ''}`}
          onClick={toggleCanvasSizePanel}
          title="Canvas size"
        >
          <span style={{ fontFamily: 'serif', fontStyle: 'italic', fontWeight: 700, fontSize: 'var(--text-md)' }}>C</span>
        </button>

        <div className="toolbar-divider" />

        {/* Undo / Redo */}
        <button className="btn-icon" onClick={handleUndo} disabled={!canUndo} title="Undo (Ctrl+Z)">
          <Undo2 size={16} />
        </button>
        <button className="btn-icon" onClick={handleRedo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)">
          <Redo2 size={16} />
        </button>
      </div>

      <div className="toolbar-group">
        {/* Add elements */}
        <button className="btn btn-outline" onClick={() => openLibrary('image')}>
          <ImageIcon size={14} />
          <span>Image</span>
        </button>
        <button className="btn btn-outline" onClick={handleAddText}>
          <Type size={14} />
          <span>Text</span>
        </button>
        <button className="btn btn-outline" onClick={handleAddRect}>
          <Square size={14} />
          <span>Rectangle</span>
        </button>

        <div className="toolbar-divider" />

        {/* Zoom */}
        <button className="btn-icon" onClick={() => setZoom(zoom - 0.1)} title="Zoom out">
          <ZoomOut size={16} />
        </button>
        <span className="text-xs font-medium text-secondary select-none" style={{ minWidth: 40, textAlign: 'center' }}>
          {Math.round(zoom * 100)}%
        </span>
        <button className="btn-icon" onClick={() => setZoom(zoom + 0.1)} title="Zoom in">
          <ZoomIn size={16} />
        </button>

        <div className="toolbar-divider" />

        {/* Save */}
        <button className="btn btn-primary" onClick={handleSave}>
          <Save size={14} />
          <span>{isDirty ? 'Save*' : 'Saved'}</span>
        </button>
      </div>
    </div>
  );
}
