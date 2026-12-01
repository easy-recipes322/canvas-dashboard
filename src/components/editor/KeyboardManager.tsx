import { useEffect } from 'react';
import { useEditorStore } from '@/store/useEditorStore';
import { useHistoryStore } from '@/store/useHistoryStore';
import { templateApi } from '@/api/templates';
import { useTemplateStore } from '@/store/useTemplateStore';

/*
  Module 7: KeyboardManager
  Invisible component — registers global keyboard shortcuts.
  Reads from and writes to the store only.
*/
export function KeyboardManager() {
  const store = useEditorStore;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const state = store.getState();
      const { currentTemplate, selectedElementId } = state;
      if (!currentTemplate) return;

      // Ignore if typing in an input
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const isMod = e.ctrlKey || e.metaKey;

      // Delete
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedElementId) {
        e.preventDefault();
        state.deleteElement(selectedElementId);
        return;
      }

      // Ctrl+Z — Undo
      if (isMod && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        const template = useHistoryStore.getState().undo();
        if (template) state.setTemplate(template);
        return;
      }

      // Ctrl+Shift+Z — Redo
      if (isMod && e.key === 'z' && e.shiftKey) {
        e.preventDefault();
        const template = useHistoryStore.getState().redo();
        if (template) state.setTemplate(template);
        return;
      }

      // Ctrl+S — Save
      if (isMod && e.key === 's') {
        e.preventDefault();
        templateApi.update(currentTemplate.id, {
          name: currentTemplate.name,
          settings: currentTemplate.settings,
          elements: currentTemplate.elements,
        }).then(res => {
          if (res.data) {
            useTemplateStore.getState().updateTemplateInList(res.data);
            state.markClean();
            state.flashSaveToast();
          }
        });
        return;
      }

      // Ctrl+D — Duplicate
      if (isMod && e.key === 'd' && selectedElementId) {
        e.preventDefault();
        state.duplicateElement(selectedElementId);
        return;
      }

      // Escape — Deselect
      if (e.key === 'Escape') {
        state.selectElement(null);
        return;
      }

      // Arrow keys — Nudge
      if (selectedElementId && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const el = currentTemplate.elements.find(el => el.id === selectedElementId);
        if (!el || el.locked) return;
        const step = e.shiftKey ? 10 : 1;
        const updates: Record<string, number> = {};
        if (e.key === 'ArrowUp') updates.y = el.y - step;
        if (e.key === 'ArrowDown') updates.y = el.y + step;
        if (e.key === 'ArrowLeft') updates.x = el.x - step;
        if (e.key === 'ArrowRight') updates.x = el.x + step;
        state.updateElement(selectedElementId, updates);
        return;
      }

      // [ — Send backward, ] — Bring forward
      if (e.key === '[' && selectedElementId) {
        const idx = currentTemplate.elements.findIndex(el => el.id === selectedElementId);
        if (idx > 0) {
          const newOrder = [...currentTemplate.elements];
          [newOrder[idx - 1], newOrder[idx]] = [newOrder[idx], newOrder[idx - 1]];
          state.reorderElements(newOrder);
        }
        return;
      }
      if (e.key === ']' && selectedElementId) {
        const idx = currentTemplate.elements.findIndex(el => el.id === selectedElementId);
        if (idx < currentTemplate.elements.length - 1) {
          const newOrder = [...currentTemplate.elements];
          [newOrder[idx], newOrder[idx + 1]] = [newOrder[idx + 1], newOrder[idx]];
          state.reorderElements(newOrder);
        }
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return null; // Invisible component
}
