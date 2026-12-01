/* ── Canvas Presets ── */
export type CanvasPreset = 'desktop' | 'mobile' | 'square' | 'instagram-story' | 'youtube-thumbnail' | 'facebook-cover' | 'pinterest' | 'custom';

/* ── Template Settings ── */
export interface TemplateSettings {
  apiName: string;
  backgroundColor: string;
  backgroundOpacity: number;
  clipElements: boolean;
  canvasWidth: number;
  canvasHeight: number;
  canvasPreset: CanvasPreset;
}

/* Import element type */
import type { CanvasElement } from './element';

/* ── Lightweight Template Summary (Dashboard list) ── */
export interface TemplateSummary {
  id: string;
  apiName?: string;
  name: string;
  width?: number;
  height?: number;
  thumbnail?: string | null;
  thumbnailUrl?: string | null;
  settings: TemplateSettings;
  createdAt?: string;
  updatedAt?: string;
}

/* ── Full Template (Editor) ── */
export interface Template extends TemplateSummary {
  elements: CanvasElement[];
}

export type { CanvasElement };
