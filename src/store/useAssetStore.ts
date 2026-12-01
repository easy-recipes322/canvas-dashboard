import { create } from 'zustand';
import type { Asset, AssetType } from '@/types';
import { assetApi } from '@/api/assets';

interface AssetStore {
  assets: Asset[];
  loading: boolean;

  fetchAssets: () => Promise<void>;
  uploadAsset: (file: File, type: AssetType) => Promise<Asset>;
  deleteAsset: (id: string) => Promise<void>;
  addAssetLocal: (name: string, url: string, type: AssetType) => Asset;
}

export const useAssetStore = create<AssetStore>((set) => ({
  assets: [],
  loading: false,

  fetchAssets: async () => {
    set({ loading: true });
    try {
      const res = await assetApi.list();
      set({ assets: res.data || [], loading: false });
    } catch {
      set({ loading: false });
    }
  },

  uploadAsset: async (file, type) => {
    const res = await assetApi.upload(file, type);
    const asset = res.data!;
    set(state => ({ assets: [asset, ...state.assets] }));
    return asset;
  },

  deleteAsset: async (id) => {
    await assetApi.delete(id);
    set(state => ({ assets: state.assets.filter(a => a.id !== id) }));
  },

  /* For local file uploads (base64 / data URL) when API is not available */
  addAssetLocal: (name, url, type) => {
    const asset: Asset = {
      id: crypto.randomUUID(),
      type,
      name,
      url,
      createdAt: new Date().toISOString(),
    };
    set(state => ({ assets: [asset, ...state.assets] }));
    return asset;
  },
}));
