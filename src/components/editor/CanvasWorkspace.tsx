import { useRef, useCallback, useLayoutEffect, useEffect, useState } from 'react';
import { Rnd } from 'react-rnd';
import { useEditorStore } from '@/store/useEditorStore';
import { TextRenderer } from './TextRenderer';
import { resolveAssetUrl } from '@/utils/assetUrl';
import type { CanvasElement } from '@/types';

/*
  Module 2: CanvasWorkspace
  Reads: currentTemplate, zoom, pan, isPanning, selectedElementId
  Writes: setPan, setZoom, setIsPanning, selectElement, updateElement
*/
interface CanvasWorkspaceProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
}

/* Render image element content */
function ImageContent({ el }: { el: CanvasElement }) {
  const hasBg = el.backgroundColor && el.backgroundColor !== '';
  const hasFg = el.foregroundColor && el.foregroundColor !== '' && (el.foregroundOpacity ?? 0) > 0;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {/* Background color layer */}
      {hasBg && (
        <div style={{
          position: 'absolute', inset: 0,
          backgroundColor: el.backgroundColor,
          opacity: el.backgroundOpacity ?? 1,
          borderRadius: el.cornerRadius ? `${el.cornerRadius}px` : undefined,
        }} />
      )}

      {/* Image */}
      {el.src ? (
        <img
          src={resolveAssetUrl(el.src)} alt={el.name}
          style={{
            position: 'relative', zIndex: 1,
            width: '100%', height: '100%',
            objectFit: el.contain ? 'contain' : 'cover',
            objectPosition: `${el.imageHorizontalAlign || 'center'} ${el.imageVerticalAlign === 'middle' ? 'center' : el.imageVerticalAlign || 'center'}`,
            borderRadius: el.cornerRadius ? `${el.cornerRadius}px` : undefined,
            pointerEvents: 'none', userSelect: 'none',
          }}
          draggable={false}
        />
      ) : (
      <div style={{
          position: 'relative', zIndex: 1,
          width: '100%', height: '100%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: '#C8CCD4',
          borderRadius: el.cornerRadius ? `${el.cornerRadius}px` : undefined,
        }}>
          <svg
            width={Math.min(Math.max(el.width * 0.35, 24), 120)}
            height={Math.min(Math.max(el.height * 0.35, 24), 120)}
            viewBox="0 0 24 24" fill="none"
          >
            <rect x="2" y="2" width="20" height="20" rx="2" stroke="#8E939E" strokeWidth="1.5" fill="none" />
            <circle cx="8" cy="8" r="2" stroke="#8E939E" strokeWidth="1.5" fill="none" />
            <path d="M22 15l-4.5-4.5a1.5 1.5 0 0 0-2.12 0L5 21" stroke="#8E939E" strokeWidth="1.5" strokeLinecap="round" fill="none" />
            <path d="M14 14l-2-2a1.5 1.5 0 0 0-2.12 0L2 20" stroke="#8E939E" strokeWidth="1.5" strokeLinecap="round" fill="none" />
          </svg>
        </div>
      )}

      {/* Foreground overlay */}
      {hasFg && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 2,
          backgroundColor: el.foregroundColor,
          opacity: el.foregroundOpacity ?? 0,
          borderRadius: el.cornerRadius ? `${el.cornerRadius}px` : undefined,
          pointerEvents: 'none',
        }} />
      )}

      {/* Stroke border */}
      {(el.strokeWidth ?? 0) > 0 && el.strokeColor && el.strokeColor !== 'transparent' && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 3,
          border: `${el.strokeWidth}px solid ${el.strokeColor}`,
          borderRadius: el.cornerRadius ? `${el.cornerRadius}px` : undefined,
          pointerEvents: 'none',
          boxSizing: 'border-box',
        }} />
      )}
    </div>
  );
}

/* Render rectangle content */
function RectContent({ el }: { el: CanvasElement }) {
  return (
    <div style={{
      width: '100%', height: '100%',
      backgroundColor: el.rectFillColor || el.fillColor || '#4F6BF6',
      borderRadius: el.cornerRadius ? `${el.cornerRadius}px` : undefined,
      border: (el.strokeWidth ?? 0) > 0 ? `${el.strokeWidth}px solid ${el.strokeColor || '#000'}` : undefined,
      boxSizing: 'border-box',
    }} />
  );
}

export function CanvasWorkspace({ containerRef }: CanvasWorkspaceProps) {
  const {
    currentTemplate, zoom, pan, isPanning,
    selectedElementId, hoveredElementId,
    setZoom, setPan, setIsPanning,
    selectElement, hoverElement, updateElement,
  } = useEditorStore();

  const panStartRef = useRef<{ x: number; y: number } | null>(null);
  const [snapGuides, setSnapGuides] = useState<{type: 'vertical' | 'horizontal', pos: number, text: string, textX: number, textY: number}[]>([]);

  /* ── Fit canvas to workspace ── */
  const fitToWorkspace = useCallback(() => {
    if (!containerRef.current || !currentTemplate) return;
    const { canvasWidth, canvasHeight } = currentTemplate.settings;
    const rect = containerRef.current.getBoundingClientRect();
    const margin = 64;
    const sx = (rect.width - margin) / canvasWidth;
    const sy = (rect.height - margin) / canvasHeight;
    setZoom(Math.min(sx, sy, 1));
    setPan({ x: 0, y: 0 });
  }, [currentTemplate?.settings.canvasWidth, currentTemplate?.settings.canvasHeight, containerRef, setZoom, setPan]);

  useLayoutEffect(() => { fitToWorkspace(); }, [fitToWorkspace]);
  useEffect(() => {
    window.addEventListener('resize', fitToWorkspace);
    return () => window.removeEventListener('resize', fitToWorkspace);
  }, [fitToWorkspace]);

  if (!currentTemplate) return null;
  const { settings, elements } = currentTemplate;

  /* ── Zoom ── */
  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      setZoom(zoom + (-e.deltaY * 0.0015));
    }
  };

  /* ── Pan ── */
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsPanning(true);
    panStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  };
  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isPanning || !panStartRef.current) return;
    setPan({ x: e.clientX - panStartRef.current.x, y: e.clientY - panStartRef.current.y });
  };
  const stopPan = () => { setIsPanning(false); panStartRef.current = null; };

  const handleElementDrag = (id: string, d: any, width: number, height: number) => {
    updateElement(id, { x: d.x, y: d.y }); // Live update

    const threshold = 10;
    const guides: any[] = [];
    const centerX = d.x + width / 2;
    const centerY = d.y + height / 2;

    // Distances to canvas bounds
    const distLeft = d.x;
    const distRight = settings.canvasWidth - (d.x + width);
    const distTop = d.y;
    const distBottom = settings.canvasHeight - (d.y + height);

    // Canvas Centers
    const canvasCenterX = settings.canvasWidth / 2;
    const canvasCenterY = settings.canvasHeight / 2;

    // Vertical Center Snap
    if (Math.abs(centerX - canvasCenterX) < threshold) {
      guides.push({ type: 'vertical', pos: canvasCenterX, text: 'Center', textX: canvasCenterX, textY: centerY - 20 });
    } else {
      // If not centered, show nearest edge distance
      if (distLeft < distRight) {
        guides.push({ type: 'vertical', pos: 0, text: `${Math.round(distLeft)}px`, textX: d.x / 2, textY: centerY });
      } else {
        guides.push({ type: 'vertical', pos: settings.canvasWidth, text: `${Math.round(distRight)}px`, textX: d.x + width + distRight / 2, textY: centerY });
      }
    }

    // Horizontal Center Snap
    if (Math.abs(centerY - canvasCenterY) < threshold) {
      guides.push({ type: 'horizontal', pos: canvasCenterY, text: 'Center', textX: centerX + 20, textY: canvasCenterY });
    } else {
      if (distTop < distBottom) {
        guides.push({ type: 'horizontal', pos: 0, text: `${Math.round(distTop)}px`, textX: centerX, textY: d.y / 2 });
      } else {
        guides.push({ type: 'horizontal', pos: settings.canvasHeight, text: `${Math.round(distBottom)}px`, textX: centerX, textY: d.y + height + distBottom / 2 });
      }
    }
    setSnapGuides(guides);
  };

  /* ── Render element content ── */
  const renderContent = (el: CanvasElement) => {
    if (!el.visible) return null;

    if (el.type === 'image') {
      return <ImageContent el={el} />;
    }

    if (el.type === 'text') {
      return <TextRenderer element={el} />;
    }

    if (el.type === 'rectangle') {
      return <RectContent el={el} />;
    }

    return <div style={{ width: '100%', height: '100%', background: 'var(--color-bg-canvas)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>Element</div>;
  };

  const isSelected = (id: string) => id === selectedElementId;
  const isHovered = (id: string) => id === hoveredElementId;

  return (
    <div
      className={`workspace ${isPanning ? 'panning' : ''}`}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={stopPan}
      onMouseLeave={stopPan}
    >
      <div style={{
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        transformOrigin: 'center center',
        transition: isPanning ? 'none' : 'transform 200ms cubic-bezier(0.25,1,0.5,1)',
      }}>
        <div style={{ position: 'relative' }}>
          {/* Resolution badge */}
          <div className="artboard-badge" style={{ transform: `scale(${1/zoom})`, transformOrigin: 'bottom left' }}>
            {settings.canvasWidth} × {settings.canvasHeight}
          </div>

          {/* Canvas Mask Overlay */}
          {settings.clipElements && (
            <div 
              style={{
                position: 'absolute',
                top: 0, left: 0,
                width: settings.canvasWidth,
                height: settings.canvasHeight,
                boxShadow: '0 0 0 99999px rgba(26, 29, 39, 0.65)',
                pointerEvents: 'none',
                zIndex: 9999,
              }} 
            />
          )}

          {/* Artboard */}
          <div
            className="artboard"
            style={{
              width: settings.canvasWidth,
              height: settings.canvasHeight,
              backgroundColor: settings.backgroundColor,
              opacity: settings.backgroundOpacity,
              overflow: 'visible',
            }}
            onMouseDown={e => e.stopPropagation()}
            onClick={e => { e.stopPropagation(); selectElement(null); }}
          >
            {elements.map((el, idx) => {
              if (!el.visible) return null;
              const selected = isSelected(el.id);
              const hovered = isHovered(el.id);

              return (
                <Rnd
                  key={el.id}
                  size={{ width: el.width, height: el.height }}
                  position={{ x: el.x, y: el.y }}
                  scale={zoom}
                  onDrag={(e, d) => handleElementDrag(el.id, d, el.width, el.height)}
                  onDragStop={(_e, d) => {
                    setSnapGuides([]);
                    updateElement(el.id, { x: d.x, y: d.y });
                  }}
                  onResize={(e, dir, ref, delta, pos) => {
                    handleElementDrag(el.id, pos, parseInt(ref.style.width), parseInt(ref.style.height));
                  }}
                  onResizeStop={(_e, _dir, ref, _delta, pos) => {
                    setSnapGuides([]);
                    updateElement(el.id, {
                      width: parseInt(ref.style.width),
                      height: parseInt(ref.style.height),
                      ...pos,
                    });
                  }}
                  onClick={(e: any) => { e.stopPropagation(); selectElement(el.id); }}
                  onMouseEnter={() => hoverElement(el.id)}
                  onMouseLeave={() => hoverElement(null)}
                  disableDragging={el.locked}
                  enableResizing={el.locked ? false : undefined}
                  style={{
                    zIndex: idx + 1,
                    cursor: el.locked ? 'default' : 'move',
                    opacity: el.opacity,
                    transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                  }}
                  resizeHandleClasses={selected ? {
                    top: 'rnd-handle rnd-handle-t',
                    bottom: 'rnd-handle rnd-handle-b',
                    left: 'rnd-handle rnd-handle-l',
                    right: 'rnd-handle rnd-handle-r',
                    topLeft: 'rnd-handle rnd-handle-tl',
                    topRight: 'rnd-handle rnd-handle-tr',
                    bottomLeft: 'rnd-handle rnd-handle-bl',
                    bottomRight: 'rnd-handle rnd-handle-br',
                  } : undefined}
                  className={`${selected ? 'element-selected' : ''} ${hovered && !selected ? 'element-hover' : ''}`}
                >
                  {renderContent(el)}
                </Rnd>
              );
            })}

            {/* Render Snap & Distance Guides */}
            {snapGuides.map((guide, i) => (
              <div key={i}>
                <div className={`snap-guide-line snap-guide-${guide.type}`} style={{ [guide.type === 'vertical' ? 'left' : 'top']: guide.pos }} />
                <div className="snap-guide-distance" style={{ left: guide.textX, top: guide.textY }}>
                  {guide.text}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Save Toast */}
      {useEditorStore.getState().showSaveToast && (
        <div className="save-toast">
          <div className="save-toast-icon">✓</div>
          <div>
            <div className="text-sm font-semibold">Canvas Dashboard</div>
            <div className="text-xs text-secondary">Template saved successfully</div>
          </div>
        </div>
      )}
    </div>
  );
}
