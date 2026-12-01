import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import type { CanvasElement } from '@/types';
import { ensureFontLoaded } from '@/utils/fonts';

/*
  TextRenderer — auto-fit text with binary search + background/highlight.
  Pure presentational component: receives element data, renders text.
  Does NOT import from the store or any other editor module.
*/
interface TextRendererProps {
  element: CanvasElement;
}

const mapVAlign = (align?: string) => {
  if (align === 'top') return 'flex-start';
  if (align === 'bottom') return 'flex-end';
  return 'center';
};

export function TextRenderer({ element }: TextRendererProps) {
  const [autoFontSize, setAutoFontSize] = useState(element.fontSize || 32);
  const [fontLoaded, setFontLoaded] = useState(false);
  const measureRef = useRef<HTMLDivElement>(null);
  const padding = 8;

  const fontFamily = element.fontName || element.fontFamily || 'Inter, sans-serif';

  /* Load font */
  useEffect(() => {
    if (element.fontName && element.fontUrl) {
      ensureFontLoaded(element.fontName, element.fontUrl).then(() => setFontLoaded(true));
    } else {
      setFontLoaded(true);
    }
  }, [element.fontName, element.fontUrl]);

  const effectiveFontSize = element.fillTextBox ? autoFontSize : (element.fontSize || 32);

  /* Binary search auto-fit */
  useLayoutEffect(() => {
    if (!element.fillTextBox) {
      setAutoFontSize(element.fontSize || 32);
      return;
    }

    const cw = element.width - padding * 2;
    const ch = element.height - padding * 2;
    if (!measureRef.current || cw <= 0 || ch <= 0) return;

    const node = measureRef.current;
    node.style.width = `${cw}px`;
    node.style.lineHeight = `${element.lineSpacing ?? 1.2}`;
    node.style.letterSpacing = `${element.letterSpacing ?? 0}px`;
    node.style.fontFamily = fontFamily;

    const minSize = element.minFontSize || 8;
    const maxSize = element.maxFontSize || 120;
    let low = minSize, high = maxSize, best = minSize;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      node.style.fontSize = `${mid}px`;
      if (node.scrollHeight <= ch + 1 && node.scrollWidth <= cw + 1) {
        best = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    setAutoFontSize(best);
  }, [element.text, element.width, element.height, element.fillTextBox, element.maxFontSize, element.minFontSize, element.fontSize, element.lineSpacing, element.letterSpacing, fontFamily, fontLoaded]);

  const hasTextBg = element.textBackgroundColor && element.textBackgroundColor !== '';
  const hasHighlight = element.highlightColor && element.highlightColor !== '';

  return (
    <>
      {/* Text background color layer */}
      {hasTextBg && (
        <div style={{
          position: 'absolute', inset: 0,
          backgroundColor: element.textBackgroundColor,
          height: element.textBackgroundHeight ? `${element.textBackgroundHeight}px` : '100%',
          padding: element.textBackgroundPadding ? `${element.textBackgroundPadding}px` : undefined,
          boxSizing: 'border-box',
          pointerEvents: 'none',
        }} />
      )}

      <div style={{
        width: '100%', height: '100%',
        display: 'flex', flexDirection: 'column',
        justifyContent: mapVAlign(element.verticalAlign),
        padding, overflow: 'hidden', boxSizing: 'border-box',
        position: 'relative', zIndex: 1,
      }}>
        <div style={{
          fontSize: effectiveFontSize,
          color: element.textColor || '#FFFFFF',
          textAlign: (element.horizontalAlign || 'center') as any,
          letterSpacing: `${element.letterSpacing ?? 0}px`,
          lineHeight: element.lineSpacing ?? 1.2,
          fontFamily,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          width: '100%',
          opacity: element.opacity,
          transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
          /* Highlight effect using box-decoration-break */
          ...(hasHighlight ? {
            backgroundColor: element.highlightColor,
            display: 'inline',
            padding: '2px 6px',
            boxDecorationBreak: 'clone' as any,
            WebkitBoxDecorationBreak: 'clone' as any,
          } : {}),
        }}>
          {element.text}
        </div>
      </div>
      {/* Hidden measurement node */}
      <div
        ref={measureRef}
        aria-hidden="true"
        style={{
          position: 'fixed', top: -9999, left: -9999,
          visibility: 'hidden', whiteSpace: 'pre-wrap',
          wordBreak: 'break-word', pointerEvents: 'none',
          fontFamily,
        }}
      >
        {element.text}
      </div>
    </>
  );
}
