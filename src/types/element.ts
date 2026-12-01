/* ── Element Types ── */
export type ElementType = 'image' | 'text' | 'rectangle';

export type HorizontalAlign = 'left' | 'center' | 'right';
export type VerticalAlign = 'top' | 'middle' | 'bottom';

/* ── Pinning System ── */
export interface PinConfig {
  enabled: boolean;
  target: 'edge';       // 'edge' = pin to canvas edge (future: element apiName)
  px: number;           // fixed pixel offset from the pin target
  pct: number;          // percentage offset from the pin target
}

export interface Pinning {
  top: PinConfig;
  left: PinConfig;
  bottom: PinConfig;
  right: PinConfig;
}

function createDefaultPin(): PinConfig {
  return { enabled: false, target: 'edge', px: 0, pct: 0 };
}

export function createDefaultPinning(): Pinning {
  return {
    top: createDefaultPin(),
    left: createDefaultPin(),
    bottom: createDefaultPin(),
    right: createDefaultPin(),
  };
}

/* ── Canvas Element ── */
export interface CanvasElement {
  id: string;
  apiName: string;
  type: ElementType;
  name: string;
  locked: boolean;
  visible: boolean;

  /* Pinning / Responsive */
  pinning: Pinning;

  /* Transform */
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;

  /* Common visual */
  opacity: number;

  /* Common — stroke */
  strokeColor?: string;
  strokeWidth?: number;

  /* Common — corner radius */
  cornerRadius?: number;

  /* Image-specific */
  assetId?: string;
  src?: string;
  contain?: boolean;
  imageHorizontalAlign?: HorizontalAlign;
  imageVerticalAlign?: VerticalAlign;
  fillColor?: string;           // fill color (for SVG images)
  fillSvgSolidColor?: boolean;  // fill SVG with solid color flag
  foregroundColor?: string;     // foreground overlay color
  foregroundOpacity?: number;   // foreground overlay opacity
  useSmartFocus?: boolean;      // AI crop focus

  /* Text-specific */
  text?: string;
  textColor?: string;
  fillTextBox?: boolean;
  fontSize?: number;
  minFontSize?: number;
  maxFontSize?: number;
  letterSpacing?: number;
  lineSpacing?: number;
  horizontalAlign?: HorizontalAlign;
  verticalAlign?: VerticalAlign;
  fontAssetId?: string;
  fontFamily?: string;
  fontName?: string;
  fontUrl?: string;

  /* Text background & highlight */
  textBackgroundColor?: string;
  textBackgroundHeight?: number;
  textBackgroundPadding?: number;
  highlightColor?: string;

  /* Rectangle-specific */
  rectFillColor?: string;

  /* Shared appearance — element level bg */
  backgroundColor?: string;
  backgroundOpacity?: number;

  /* Visibility threshold */
  defaultVisible?: boolean;
  visibilityMaxWidth?: number;
  visibilityMaxHeight?: number;
}

/* ── Factory functions ── */
export function createImageElement(count: number, canvasWidth: number, canvasHeight: number): CanvasElement {
  const width = Math.min(canvasWidth * 0.6, 800);
  const height = width * 0.5625;
  return {
    id: crypto.randomUUID(),
    apiName: `image${count}`,
    name: `Image ${count}`,
    type: 'image',
    locked: false,
    visible: true,
    pinning: createDefaultPinning(),
    x: (canvasWidth - width) / 2,
    y: (canvasHeight - height) / 2,
    width,
    height,
    rotation: 0,
    opacity: 1,
    cornerRadius: 0,
    contain: false,
    imageHorizontalAlign: 'center',
    imageVerticalAlign: 'middle',
    strokeColor: 'transparent',
    strokeWidth: 0,
    fillColor: '',
    fillSvgSolidColor: false,
    foregroundColor: '',
    foregroundOpacity: 0,
    backgroundColor: '',
    backgroundOpacity: 1,
    useSmartFocus: false,
  };
}

export function createTextElement(count: number, canvasWidth: number, canvasHeight: number): CanvasElement {
  const width = 400;
  const height = 150;
  return {
    id: crypto.randomUUID(),
    apiName: `text${count}`,
    name: `Text ${count}`,
    type: 'text',
    locked: false,
    visible: true,
    pinning: createDefaultPinning(),
    x: (canvasWidth - width) / 2,
    y: (canvasHeight - height) / 2,
    width,
    height,
    rotation: 0,
    opacity: 1,
    text: 'Lorem ipsum dolor sit amet',
    textColor: '#FFFFFF',
    fillTextBox: true,
    fontSize: 32,
    minFontSize: 8,
    maxFontSize: 120,
    letterSpacing: 0,
    lineSpacing: 1.2,
    horizontalAlign: 'center',
    verticalAlign: 'middle',
    fontFamily: 'Inter',
    fontName: 'Inter',
    textBackgroundColor: '',
    textBackgroundHeight: 0,
    textBackgroundPadding: 0,
    highlightColor: '',
    strokeColor: 'transparent',
    strokeWidth: 0,
  };
}

export function createRectangleElement(count: number, canvasWidth: number, canvasHeight: number): CanvasElement {
  const width = 300;
  const height = 200;
  return {
    id: crypto.randomUUID(),
    apiName: `rect${count}`,
    name: `Rectangle ${count}`,
    type: 'rectangle',
    locked: false,
    visible: true,
    pinning: createDefaultPinning(),
    x: (canvasWidth - width) / 2,
    y: (canvasHeight - height) / 2,
    width,
    height,
    rotation: 0,
    opacity: 1,
    rectFillColor: '#4F6BF6',
    cornerRadius: 0,
    strokeColor: 'transparent',
    strokeWidth: 0,
  };
}
