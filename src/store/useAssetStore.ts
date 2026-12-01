import { create } from 'zustand';
import type { Asset, AssetType, Folder } from '@/types';
import { assetApi } from '@/api/assets';
import { folderApi } from '@/api/folders';

interface AssetStore {
  assets: Asset[];
  folders: Folder[];
  loading: boolean;

  fetchAssets: () => Promise<void>;
  fetchFolders: () => Promise<void>;
  createFolder: (name: string) => Promise<Folder>;
  deleteFolder: (id: string) => Promise<void>;
  uploadAsset: (file: File, type: AssetType, folderId?: string | null) => Promise<Asset>;
  deleteAsset: (id: string) => Promise<void>;
  addAssetLocal: (name: string, url: string, type: AssetType) => Asset;
  reset: () => void;
}

export const useAssetStore = create<AssetStore>((set) => ({
  assets: [],
  folders: [],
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

  fetchFolders: async () => {
    try {
      const res = await folderApi.list();
      set({ folders: res.data || [] });
    } catch {
      // ignore if unauthenticated
    }
  },

  createFolder: async (name: string) => {
    const res = await folderApi.create(name);
    const folder = res.data!;
    set(state => ({ folders: [...state.folders, folder] }));
    return folder;
  },

  deleteFolder: async (id: string) => {
    await folderApi.delete(id);
    set(state => ({
      folders: state.folders.filter(f => f.id !== id),
      assets: state.assets.map(a => (a.folderId === id ? { ...a, folderId: null } : a)),
    }));
  },

  uploadAsset: async (file, type, folderId) => {
    const res = await assetApi.upload(file, type, folderId);
    const asset = res.data!;
    set(state => ({ assets: [asset, ...state.assets] }));
    return asset;
  },

  deleteAsset: async (id) => {
    await assetApi.delete(id);
    set(state => ({ assets: state.assets.filter(a => a.id !== id) }));
  },

  /* For local URL references added in the modal */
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

  reset: () => set({ assets: [], folders: [], loading: false }),
}));
