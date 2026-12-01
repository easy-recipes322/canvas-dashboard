import { create } from 'zustand';
import type { Template, TemplateSettings, CanvasElement } from '@/types';
import { createDefaultPinning } from '@/types';

export type LibraryMode = 'image' | 'image-swap' | 'font' | 'browse';

interface EditorState {
  /* Template being edited (local working copy — saved to API on explicit save) */
  currentTemplate: Template | null;

  /* Selection */
  selectedElementId: string | null;
  hoveredElementId: string | null;

  /* Viewport */
  zoom: number;
  pan: { x: number; y: number };
  isPanning: boolean;

  /* UI panels */
  isCanvasSizePanelOpen: boolean;
  isElementsPanelOpen: boolean;
  isLibraryOpen: boolean;
  libraryMode: LibraryMode;
  showSaveToast: boolean;

  /* Dirty flag */
  isDirty: boolean;

  /* ── Actions ── */
  setTemplate: (t: Template) => void;
  selectElement: (id: string | null) => void;
  hoverElement: (id: string | null) => void;

  updateElement: (id: string, updates: Partial<CanvasElement>) => void;
  addElement: (element: CanvasElement) => void;
  deleteElement: (id: string) => void;
  reorderElements: (newOrder: CanvasElement[]) => void;
  toggleLock: (id: string) => void;
  toggleVisibility: (id: string) => void;
  duplicateElement: (id: string) => void;

  updateSettings: (key: keyof TemplateSettings, value: string | number | boolean) => void;

  setZoom: (zoom: number) => void;
  setPan: (pan: { x: number; y: number }) => void;
  setIsPanning: (p: boolean) => void;

  toggleCanvasSizePanel: () => void;
  toggleElementsPanel: () => void;
  openLibrary: (mode: LibraryMode) => void;
  closeLibrary: () => void;
  flashSaveToast: () => void;

  markClean: () => void;
  reset: () => void;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  currentTemplate: null,
  selectedElementId: null,
  hoveredElementId: null,
  zoom: 1,
  pan: { x: 0, y: 0 },
  isPanning: false,
  isCanvasSizePanelOpen: true,
  isElementsPanelOpen: false,
  isLibraryOpen: false,
  libraryMode: 'image',
  showSaveToast: false,
  isDirty: false,

  setTemplate: (t) => {
    const copy = JSON.parse(JSON.stringify(t));
    // Migrate: ensure all elements have pinning field
    if (copy.elements) {
      copy.elements = copy.elements.map((el: any) => ({
        ...el,
        pinning: el.pinning || createDefaultPinning(),
      }));
    }
    set({ currentTemplate: copy, isDirty: false });
  },

  selectElement: (id) => set({ selectedElementId: id }),
  hoverElement: (id) => set({ hoveredElementId: id }),

  updateElement: (id, updates) => set(state => {
    if (!state.currentTemplate) return state;
    return {
      currentTemplate: {
        ...state.currentTemplate,
        elements: state.currentTemplate.elements.map(el =>
          el.id === id ? { ...el, ...updates } : el
        ),
      },
      isDirty: true,
    };
  }),

  addElement: (element) => set(state => {
    if (!state.currentTemplate) return state;
    return {
      currentTemplate: {
        ...state.currentTemplate,
        elements: [...state.currentTemplate.elements, element],
      },
      selectedElementId: element.id,
      isDirty: true,
    };
  }),

  deleteElement: (id) => set(state => {
    if (!state.currentTemplate) return state;
    const remaining = state.currentTemplate.elements.filter(el => el.id !== id);
    let newSelectedId = state.selectedElementId;
    if (state.selectedElementId === id) {
      newSelectedId = remaining.length > 0 ? remaining[remaining.length - 1].id : null;
    }
    return {
      currentTemplate: { ...state.currentTemplate, elements: remaining },
      selectedElementId: newSelectedId,
      isDirty: true,
    };
  }),

  reorderElements: (newOrder) => set(state => {
    if (!state.currentTemplate) return state;
    return {
      currentTemplate: { ...state.currentTemplate, elements: newOrder },
      isDirty: true,
    };
  }),

  toggleLock: (id) => set(state => {
    if (!state.currentTemplate) return state;
    return {
      currentTemplate: {
        ...state.currentTemplate,
        elements: state.currentTemplate.elements.map(el =>
          el.id === id ? { ...el, locked: !el.locked } : el
        ),
      },
    };
  }),

  toggleVisibility: (id) => set(state => {
    if (!state.currentTemplate) return state;
    return {
      currentTemplate: {
        ...state.currentTemplate,
        elements: state.currentTemplate.elements.map(el =>
          el.id === id ? { ...el, visible: !el.visible } : el
        ),
      },
    };
  }),

  duplicateElement: (id) => set(state => {
    if (!state.currentTemplate) return state;
    const el = state.currentTemplate.elements.find(e => e.id === id);
    if (!el) return state;
    const clone: CanvasElement = {
      ...JSON.parse(JSON.stringify(el)),
      id: crypto.randomUUID(),
      name: `${el.name} copy`,
      apiName: `${el.apiName}-copy`,
      x: el.x + 20,
      y: el.y + 20,
    };
    return {
      currentTemplate: {
        ...state.currentTemplate,
        elements: [...state.currentTemplate.elements, clone],
      },
      selectedElementId: clone.id,
      isDirty: true,
    };
  }),

  updateSettings: (key, value) => set(state => {
    if (!state.currentTemplate) return state;
    return {
      currentTemplate: {
        ...state.currentTemplate,
        settings: { ...state.currentTemplate.settings, [key]: value },
      },
      isDirty: true,
    };
  }),

  setZoom: (zoom) => set({ zoom: Math.min(3, Math.max(0.1, zoom)) }),
  setPan: (pan) => set({ pan }),
  setIsPanning: (p) => set({ isPanning: p }),

  toggleCanvasSizePanel: () => set(state => ({ isCanvasSizePanelOpen: !state.isCanvasSizePanelOpen })),
  toggleElementsPanel: () => set(state => ({ isElementsPanelOpen: !state.isElementsPanelOpen })),

  openLibrary: (mode) => set({ isLibraryOpen: true, libraryMode: mode }),
  closeLibrary: () => set({ isLibraryOpen: false }),

  flashSaveToast: () => {
    set({ showSaveToast: true });
    setTimeout(() => set({ showSaveToast: false }), 2500);
  },

  markClean: () => set({ isDirty: false }),

  reset: () => set({
    currentTemplate: null,
    selectedElementId: null,
    hoveredElementId: null,
    zoom: 1,
    pan: { x: 0, y: 0 },
    isPanning: false,
    isLibraryOpen: false,
    showSaveToast: false,
    isDirty: false,
  }),
}));
