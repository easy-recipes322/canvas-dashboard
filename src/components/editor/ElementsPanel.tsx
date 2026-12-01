import { useState } from 'react';
import { Lock, Unlock, Trash2, GripVertical, ChevronUp, ChevronDown, Eye, EyeOff, Image as ImageIcon, Type, Square } from 'lucide-react';
import { useEditorStore } from '@/store/useEditorStore';

/*
  Module 6: ElementsPanel — Switchboard-style bottom-left element list.
  White cards, type icons, lock icons, toggle header.
*/

function TypeIcon({ type }: { type: string }) {
  if (type === 'text') return <Type size={14} style={{ color: '#6B7280' }} />;
  if (type === 'image') return <ImageIcon size={14} style={{ color: '#6B7280' }} />;
  if (type === 'rectangle') return <Square size={14} style={{ color: '#6B7280' }} />;
  return <Square size={14} style={{ color: '#6B7280' }} />;
}

export function ElementsPanel() {
  const {
    currentTemplate, selectedElementId,
    selectElement, toggleLock, toggleVisibility, deleteElement, reorderElements,
    isElementsPanelOpen, toggleElementsPanel,
  } = useEditorStore();

  const [dragIndex, setDragIndex] = useState<number | null>(null);

  if (!currentTemplate) return null;
  const { elements } = currentTemplate;
  const selected = elements.find(el => el.id === selectedElementId);

  const handleDropOn = (targetIndex: number) => {
    if (dragIndex === null || dragIndex === targetIndex) return;
    const newOrder = [...elements];
    const [moved] = newOrder.splice(dragIndex, 1);
    newOrder.splice(targetIndex, 0, moved);
    setDragIndex(null);
    reorderElements(newOrder);
  };

  return (
    <div className="sw-elements-panel">
      {/* Toggle Header */}
      <button className="sw-elements-toggle" onClick={toggleElementsPanel}>
        <span className="sw-elements-title">ELEMENTS</span>
        <span className="sw-elements-arrow">
          {isElementsPanelOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </span>
      </button>

      {/* Element List */}
      {isElementsPanelOpen && (
        <div className="sw-elements-list">
          {elements.length === 0 && (
            <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: '#999', fontStyle: 'italic', fontSize: 'var(--text-xs)' }}>
              No elements yet
            </div>
          )}

          {elements.map((el, idx) => (
            <div
              key={el.id}
              draggable
              onDragStart={() => setDragIndex(idx)}
              onDragOver={e => e.preventDefault()}
              onDrop={() => handleDropOn(idx)}
              onClick={() => selectElement(el.id)}
              className={`sw-element-item ${el.id === selectedElementId ? 'selected' : ''}`}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', overflow: 'hidden', flex: 1 }}>
                <TypeIcon type={el.type} />
                <span className="sw-element-name">{el.name || el.apiName}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}>
                <Lock size={12} style={{ color: el.locked ? '#6B7280' : '#D1D5DB', cursor: 'pointer' }}
                  onClick={e => { e.stopPropagation(); toggleLock(el.id); }} />
              </div>
            </div>
          ))}

          {selected && (
            <div style={{ marginTop: 'var(--space-2)', paddingTop: 'var(--space-2)', borderTop: '1px solid #E5E7EB', display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
              <button className="btn btn-outline" style={{ height: 28, fontSize: 'var(--text-xs)', padding: '0 var(--space-2)', color: '#6B7280', borderColor: '#D1D5DB' }}
                onClick={() => toggleLock(selected.id)}>
                {selected.locked ? <><Unlock size={12} /> Unlock</> : <><Lock size={12} /> Lock</>}
              </button>
              <button className="btn" style={{ height: 28, fontSize: 'var(--text-xs)', padding: '0 var(--space-2)', color: '#EF4444', border: '1px solid #FCA5A5' }}
                onClick={() => deleteElement(selected.id)}>
                <Trash2 size={12} /> Delete
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
