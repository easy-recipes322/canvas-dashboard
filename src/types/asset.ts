/* ── Asset Types ── */
export type AssetType = 'image' | 'font';

export interface Asset {
  id: string;
  type: AssetType;
  name: string;
  url: string;
  filename?: string;
  folderId?: string | null;
  mimeType?: string;
  sizeBytes?: number;
  createdAt?: string;
}

export interface Folder {
  id: string;
  name: string;
  createdAt?: string;
}
