import { api } from './client';
import type { Template, TemplateSummary, ApiResponse } from '@/types';
import { resolveAssetUrl } from '@/utils/assetUrl';

function normalizeSummary(summary: TemplateSummary): TemplateSummary {
  const rawThumb = summary.thumbnailUrl ?? summary.thumbnail ?? null;
  const resolvedThumb = rawThumb ? resolveAssetUrl(rawThumb) : null;
  return {
    ...summary,
    thumbnail: resolvedThumb,
    thumbnailUrl: resolvedThumb,
  };
}

export const templateApi = {
  list: async (): Promise<ApiResponse<TemplateSummary[]>> => {
    const res = await api.get<ApiResponse<TemplateSummary[]>>('/api/templates');
    return {
      ...res,
      data: res.data ? res.data.map(normalizeSummary) : [],
    };
  },

  get: (id: string) =>
    api.get<ApiResponse<Template>>(`/api/templates/${id}`),

  create: (data: { name: string; settings?: Partial<Template['settings']> }) =>
    api.post<ApiResponse<Template>>('/api/templates', data),

  update: (id: string, data: Partial<Template>) =>
    api.put<ApiResponse<Template>>(`/api/templates/${id}`, data),

  delete: (id: string) =>
    api.delete<ApiResponse<void>>(`/api/templates/${id}`),

  getByApiName: (apiName: string) =>
    api.get<ApiResponse<Template>>(`/api/template/${apiName}/elements`),
};
