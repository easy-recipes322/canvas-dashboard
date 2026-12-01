import { create } from 'zustand';
import type { Template } from '@/types';

const MAX_HISTORY = 50;

interface HistoryStore {
  past: string[];       // JSON-serialized template snapshots
  future: string[];
  canUndo: boolean;
  canRedo: boolean;

  push: (template: Template) => void;
  undo: () => Template | null;
  redo: () => Template | null;
  clear: () => void;
}

export const useHistoryStore = create<HistoryStore>((set, get) => ({
  past: [],
  future: [],
  canUndo: false,
  canRedo: false,

  push: (template) => {
    const snapshot = JSON.stringify(template);
    set(state => {
      const newPast = [...state.past, snapshot].slice(-MAX_HISTORY);
      return {
        past: newPast,
        future: [],  // clear redo on new action
        canUndo: newPast.length > 0,
        canRedo: false,
      };
    });
  },

  undo: () => {
    const state = get();
    if (state.past.length === 0) return null;

    const newPast = [...state.past];
    const snapshot = newPast.pop()!;

    set({
      past: newPast,
      future: [snapshot, ...state.future],
      canUndo: newPast.length > 0,
      canRedo: true,
    });

    return JSON.parse(snapshot);
  },

  redo: () => {
    const state = get();
    if (state.future.length === 0) return null;

    const newFuture = [...state.future];
    const snapshot = newFuture.shift()!;

    set(state => ({
      past: [...state.past, snapshot],
      future: newFuture,
      canUndo: true,
      canRedo: newFuture.length > 0,
    }));

    return JSON.parse(snapshot);
  },

  clear: () => set({ past: [], future: [], canUndo: false, canRedo: false }),
}));
