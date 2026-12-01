/* ── API Request/Response Types (Switchboard-compatible) ── */

/* Image generation request */
export interface RenderSizeRequest {
  width: number;
  height: number;
  elements?: Record<string, Record<string, unknown>>;
}

export interface RenderRequest {
  template: string; // API name
  sizes: RenderSizeRequest[];
  elements?: Record<string, Record<string, unknown>>; // global overrides
}

/* Image generation response */
export interface RenderSizeResult {
  size: { width: number; height: number };
  success: boolean;
  url?: string;
  warnings: string[];
  error?: string;
}

export interface RenderResponse {
  success: boolean;
  duration: number;
  sizes: RenderSizeResult[];
  warnings: string[];
}

/* Template elements response (GET /template/:apiName/elements) */
export interface TemplateElementInfo {
  name: string;
  type: 'text' | 'image' | 'rectangle';
}

export interface TemplateElementsResponse {
  success: boolean;
  fields: TemplateElementInfo[];
}

/* Generic API response wrapper */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}
