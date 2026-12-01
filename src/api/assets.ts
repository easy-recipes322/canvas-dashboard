import { api } from './client';
import type { Asset, AssetType, ApiResponse } from '@/types';
import { resolveAssetUrl } from '@/utils/assetUrl';

function normalizeAsset(asset: Asset): Asset {
  return {
    ...asset,
    url: resolveAssetUrl(asset.url),
  };
}

export const assetApi = {
  list: async (type?: AssetType, folderId?: string | null): Promise<ApiResponse<Asset[]>> => {
    const params: Record<string, string> = {};
    if (type) params.type = type;
    if (folderId) params.folderId = folderId;
    const res = await api.get<ApiResponse<Asset[]>>('/api/assets', Object.keys(params).length ? params : undefined);
    return {
      ...res,
      data: res.data ? res.data.map(normalizeAsset) : [],
    };
  },

  upload: async (file: File, type: AssetType, folderId?: string | null): Promise<ApiResponse<Asset>> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('type', type);
    if (folderId) {
      formData.append('folderId', folderId);
    }
    const res = await api.upload<ApiResponse<Asset>>('/api/assets/upload', formData);
    return {
      ...res,
      data: res.data ? normalizeAsset(res.data) : undefined,
    };
  },

  delete: (id: string) =>
    api.delete<ApiResponse<void>>(`/api/assets/${id}`),
};
