import { create } from 'zustand';
import type { Template } from '@/types';
import { templateApi } from '@/api/templates';

interface TemplateStore {
  templates: Template[];
  loading: boolean;
  error: string | null;

  fetchTemplates: () => Promise<void>;
  createTemplate: (name: string) => Promise<Template>;
  deleteTemplate: (id: string) => Promise<void>;
  updateTemplateInList: (template: Template) => void;
}

export const useTemplateStore = create<TemplateStore>((set, get) => ({
  templates: [],
  loading: false,
  error: null,

  fetchTemplates: async () => {
    set({ loading: true, error: null });
    try {
      const res = await templateApi.list();
      set({ templates: res.data || [], loading: false });
    } catch (err) {
      set({ error: (err as Error).message, loading: false });
    }
  },

  createTemplate: async (name: string) => {
    const slug = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    const res = await templateApi.create({
      name,
      settings: {
        apiName: slug,
        backgroundColor: '#1A1D27',
        backgroundOpacity: 1,
        clipElements: true,
        canvasWidth: 1920,
        canvasHeight: 1080,
        canvasPreset: 'desktop',
      },
    });
    const template = res.data!;
    set(state => ({ templates: [template, ...state.templates] }));
    return template;
  },

  deleteTemplate: async (id: string) => {
    await templateApi.delete(id);
    set(state => ({ templates: state.templates.filter(t => t.id !== id) }));
  },

  updateTemplateInList: (template: Template) => {
    set(state => ({
      templates: state.templates.map(t => t.id === template.id ? template : t),
    }));
  },
}));
