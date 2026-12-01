import { api } from './client';
import type { Template, ApiResponse } from '@/types';

export const templateApi = {
  list: () =>
    api.get<ApiResponse<Template[]>>('/api/templates'),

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
