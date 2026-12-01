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

/* ── Template ── */
export interface Template {
  id: string;
  name: string;
  thumbnailUrl?: string;
  settings: TemplateSettings;
  elements: CanvasElement[];
  createdAt?: string;
  updatedAt?: string;
}

export type { CanvasElement };
