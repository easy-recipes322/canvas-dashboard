import { useEffect, useState, useRef } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { CanvasElement } from '@/types';
import { TextRenderer } from './TextRenderer';
import { resolveAssetUrl } from '@/utils/assetUrl';

// Define a global variable for Puppeteer to watch
declare global {
  interface Window {
    __RENDER_READY: boolean;
  }
}

// A simple replica of ImageContent without interactions or placeholders
function HeadlessImageContent({ element }: { element: CanvasElement }) {
  const [loaded, setLoaded] = useState(false);
  const resolvedSrc = resolveAssetUrl(element.src);

  useEffect(() => {
    if (!resolvedSrc && !element.fillColor) {
      setLoaded(true); // Nothing to load
      return;
    }
    if (resolvedSrc) {
      const img = new Image();
      img.src = resolvedSrc;
      img.onload = () => setLoaded(true);
      img.onerror = () => setLoaded(true); // Don't hang forever on errors
    } else {
      setLoaded(true);
    }
  }, [resolvedSrc, element.fillColor]);

  // Data attribute allows parent to know when image is ready
  return (
    <div
      data-loaded={loaded}
      className="headless-asset"
      style={{
        width: '100%',
        height: '100%',
        backgroundColor: element.fillColor || undefined,
        backgroundImage: resolvedSrc ? `url("${encodeURI(resolvedSrc)}")` : undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    />
  );
}

function HeadlessRectangleContent({ element }: { element: CanvasElement }) {
  return (
    <div
      data-loaded="true"
      className="headless-asset"
      style={{
        width: '100%',
        height: '100%',
        backgroundColor: element.rectFillColor || element.fillColor || '#4F6BF6',
        borderRadius: element.cornerRadius ? `${element.cornerRadius}px` : undefined,
        border: (element.strokeWidth ?? 0) > 0 ? `${element.strokeWidth}px solid ${element.strokeColor || '#000'}` : undefined,
      }}
    />
  );
}

export function HeadlessRenderer() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const sizeIndex = parseInt(searchParams.get('sizeIndex') || '0', 10);
  const renderToken = searchParams.get('renderToken');

  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // 1. Fetch Job Configuration
  useEffect(() => {
    window.__RENDER_READY = false;

    const jobUrl = renderToken
      ? `/api/render-job/${id}?renderToken=${encodeURIComponent(renderToken)}`
      : `/api/render-job/${id}`;

    fetch(jobUrl, { credentials: 'include' })
      .then(res => res.json())
      .then(json => {
        if (!json.success) throw new Error(json.error);
        setData(json);
      })
      .catch(err => setError(err.message));
  }, [id, renderToken]);

  // 2. Wait for all assets (fonts, images) to load before snapping
  useEffect(() => {
    if (!data) return;

    // We only declare READY when all child image elements signal data-loaded=true
    // and Document fonts are loaded.
    const checkReady = () => {
      const images = containerRef.current?.querySelectorAll('.headless-asset[data-loaded="false"]');
      if (images && images.length === 0) {
        // Wait for web fonts if any
        document.fonts.ready.then(() => {
          setTimeout(() => {
            window.__RENDER_READY = true;
          }, 300); // Tiny buffer for CSS paints and clipping mask re-calculations
        });
      } else {
        setTimeout(checkReady, 100);
      }
    };
    
    checkReady();
  }, [data]);

  if (error) return <div style={{ color: 'red', background: 'white' }}>Render Error: {error}</div>;
  if (!data) return null;

  const { jobData, templateSettings, templateElements } = data;
  
  const sizeReq = jobData.sizes?.[sizeIndex];
  if (!sizeReq) return <div style={{ color: 'red', background: 'white' }}>Size specification missing for index {sizeIndex}</div>;

  // 3. Extract dimensions (Job overrides width/height, otherwise fallback to template)
  const width = sizeReq.width || templateSettings.canvasWidth;
  const height = sizeReq.height || templateSettings.canvasHeight;

  // Calculate ratio used for pinning/scaling overrides
  const originalWidth = templateSettings.canvasWidth;
  const originalHeight = templateSettings.canvasHeight;
  const scaleX = width / originalWidth;
  const scaleY = height / originalHeight;

  const globalOverrides = jobData.elements || {};
  const sizeOverrides = sizeReq.elements || {};

  // 4. Merge Elements (Template default -> Global API overwrite -> Sequence/Size override)
  const mergedElements: CanvasElement[] = templateElements.map((baseEl: CanvasElement) => {
    const globalEl = globalOverrides[baseEl.apiName] || {};
    const sizeEl = sizeOverrides[baseEl.apiName] || {};
    
    // Create new merged element
    const merged = { ...baseEl, ...globalEl, ...sizeEl };

    // Apply Switchboard text override text structure (e.g. elements: { title: { text: "Hello" } })
    if (globalEl.text) merged.text = globalEl.text;
    if (globalEl.url) merged.src = globalEl.url;
    
    if (sizeEl.text) merged.text = sizeEl.text;
    if (sizeEl.url) merged.src = sizeEl.url;

    // Apply scaling based on Pinning logic
    // This is a simplified version of the logic matching Switchboard's pinning API
    if (merged.pinning) {
      if (merged.pinning.width === 'scale') merged.width = merged.width * scaleX;
      if (merged.pinning.height === 'scale') merged.height = merged.height * scaleY;
      
      if (merged.pinning.x === 'scale') merged.x = merged.x * scaleX;
      if (merged.pinning.y === 'scale') merged.y = merged.y * scaleY;
    } else {
      // Default fallback if no pinned state
      merged.x = merged.x * scaleX;
      merged.y = merged.y * scaleY;
      merged.width = merged.width * scaleX;
      merged.height = merged.height * scaleY;
    }

    return merged;
  });

  return (
    <div style={{
      width: '100vw',
      height: '100vh',
      background: 'transparent',
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'flex-start',
      overflow: 'hidden',
    }}>
      {/* The actual Target DOM Element to Screenshot */}
      <div 
        ref={containerRef}
        id="headless-artboard"
        style={{
          width,
          height,
          backgroundColor: templateSettings.backgroundColor || '#FFFFFF',
          position: 'relative',
          overflow: templateSettings.clipElements ? 'hidden' : 'visible',
        }}
      >
        {mergedElements.filter(el => el.visible !== false).map((el, idx) => (
          <div
            key={el.id}
            style={{
              position: 'absolute',
              left: `${el.x}px`,
              top: `${el.y}px`,
              width: `${el.width}px`,
              height: `${el.height}px`,
              zIndex: idx + 1,
              opacity: el.opacity,
              transform: el.rotation ? `rotate(${el.rotation}deg)` : 'none',
              transformOrigin: 'center center',
            }}
          >
            {el.type === 'text' && <TextRenderer element={el} />}
            {el.type === 'image' && <HeadlessImageContent element={el} />}
            {el.type === 'rectangle' && <HeadlessRectangleContent element={el} />}
          </div>
        ))}
      </div>
    </div>
  );
}
