/* ── Asset Types ── */
export type AssetType = 'image' | 'font';

export interface Asset {
  id: string;
  type: AssetType;
  name: string;
  url: string;
  filename?: string;
  mimeType?: string;
  sizeBytes?: number;
  createdAt?: string;
}
