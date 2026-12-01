import { create } from 'zustand';
import type { Template, TemplateSummary } from '@/types';
import { templateApi } from '@/api/templates';

function toSummary(template: Template | TemplateSummary): TemplateSummary {
  const thumb = template.thumbnailUrl ?? template.thumbnail ?? null;
  return {
    id: template.id,
    apiName: template.apiName ?? template.settings?.apiName,
    name: template.name,
    width: template.width ?? template.settings?.canvasWidth ?? 1920,
    height: template.height ?? template.settings?.canvasHeight ?? 1080,
    thumbnail: thumb,
    thumbnailUrl: thumb,
    settings: template.settings,
    createdAt: template.createdAt,
    updatedAt: template.updatedAt,
  };
}

interface TemplateStore {
  templates: TemplateSummary[];
  loading: boolean;
  error: string | null;

  fetchTemplates: () => Promise<void>;
  createTemplate: (name: string) => Promise<Template>;
  deleteTemplate: (id: string) => Promise<void>;
  updateTemplateInList: (template: Template | TemplateSummary) => void;
  reset: () => void;
}

export const useTemplateStore = create<TemplateStore>((set) => ({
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
    set(state => ({ templates: [toSummary(template), ...state.templates] }));
    return template;
  },

  deleteTemplate: async (id: string) => {
    await templateApi.delete(id);
    set(state => ({ templates: state.templates.filter(t => t.id !== id) }));
  },

  updateTemplateInList: (template: Template | TemplateSummary) => {
    const summary = toSummary(template);
    set(state => ({
      templates: state.templates.map(t => t.id === summary.id ? summary : t),
    }));
  },

  reset: () => set({ templates: [], loading: false, error: null }),
}));
