import { api } from './client';
import type { Asset, AssetType, ApiResponse } from '@/types';

export const assetApi = {
  list: (type?: AssetType) =>
    api.get<ApiResponse<Asset[]>>('/api/assets', type ? { type } : undefined),

  upload: (file: File, type: AssetType) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('type', type);
    return api.upload<ApiResponse<Asset>>('/api/assets/upload', formData);
  },

  delete: (id: string) =>
    api.delete<ApiResponse<void>>(`/api/assets/${id}`),
};
