import { api } from './client';
import type { Folder, ApiResponse } from '@/types';

export const folderApi = {
  list: () => api.get<ApiResponse<Folder[]>>('/api/folders'),
  create: (name: string) => api.post<ApiResponse<Folder>>('/api/folders', { name }),
  delete: (id: string) => api.delete<ApiResponse<void>>(`/api/folders/${id}`),
};
