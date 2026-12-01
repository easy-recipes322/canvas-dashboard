import { useState } from 'react';
import { X, Copy, Check, Zap, Layers } from 'lucide-react';
import { useEditorStore } from '@/store/useEditorStore';
import { useAuthStore } from '@/store/useAuthStore';

/*
  CurlModal — Generates ready-to-copy cURL commands for:
  1. Single Render (POST /api/render)
  2. Batch Render (POST /api/render/batch + GET /api/render/batch/:batchId)
  Automatically includes the logged-in user's personal API key and current template ID.
*/

interface CurlModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CurlModal({ isOpen, onClose }: CurlModalProps) {
  const { currentTemplate } = useEditorStore();
  const { user } = useAuthStore();
  const [activeTab, setActiveTab] = useState<'single' | 'batch'>('single');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!isOpen || !currentTemplate) return null;

  const { settings, elements } = currentTemplate;
  const apiKey = user?.apiKey || 'YOUR_API_KEY';

  // Build element overrides for single render
  const elementOverrides: Record<string, any> = {};
  // Build shorthand variable examples for batch render items
  const sampleItem1: Record<string, any> = {};
  const sampleItem2: Record<string, any> = {};

  elements.forEach(el => {
    if (el.type === 'text') {
      elementOverrides[el.apiName] = {
        text: el.text || '',
        ...(el.textColor ? { textColor: el.textColor } : {}),
      };
      sampleItem1[el.apiName] = el.text || 'First headline';
      sampleItem2[el.apiName] = `${el.text || 'Second headline'} (Variant 2)`;
    } else if (el.type === 'image') {
      elementOverrides[el.apiName] = {
        url: el.src || 'https://example.com/your-image.jpg',
      };
      sampleItem1[el.apiName] = el.src || 'https://example.com/image-1.jpg';
      sampleItem2[el.apiName] = 'https://example.com/image-2.jpg';
    } else if (el.type === 'rectangle') {
      elementOverrides[el.apiName] = {
        fillColor: el.rectFillColor || el.fillColor || '#4F6BF6',
      };
      sampleItem1[el.apiName] = el.rectFillColor || el.fillColor || '#4F6BF6';
      sampleItem2[el.apiName] = '#16A34A';
    }
  });

  if (Object.keys(sampleItem1).length === 0) {
    sampleItem1.title = 'First Card Title';
    sampleItem2.title = 'Second Card Title';
  }

  const singleRequestBody = {
    template: settings.apiName,
    sizes: [
      {
        width: settings.canvasWidth,
        height: settings.canvasHeight,
        elements: elementOverrides,
      },
    ],
  };

  const batchRequestBody = {
    templateId: currentTemplate.id,
    format: 'png',
    items: [sampleItem1, sampleItem2],
    webhookUrl: 'https://your-site.com/webhooks/canvas-batch',
  };

  const origin = window.location.origin;
  const singleCurlCommand = `curl -X POST \\
  ${origin}/api/render \\
  -H 'Content-Type: application/json' \\
  -H 'X-API-Key: ${apiKey}' \\
  -d '${JSON.stringify(singleRequestBody, null, 2)}'`;

  const batchSubmitCurl = `curl -X POST \\
  ${origin}/api/render/batch \\
  -H 'Content-Type: application/json' \\
  -H 'X-API-Key: ${apiKey}' \\
  -d '${JSON.stringify(batchRequestBody, null, 2)}'`;

  const batchStatusCurl = `curl -X GET \\
  ${origin}/api/render/batch/<BATCH_ID> \\
  -H 'X-API-Key: ${apiKey}'`;

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 2000);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal curl-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Zap size={18} style={{ color: 'var(--color-warning)' }} />
            <h2 className="modal-title">API Curl Commands</h2>
          </div>
          <button className="btn-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="modal-body">
          {/* Tab Switcher */}
          <div className="auth-tabs" role="tablist" style={{ marginBottom: 'var(--space-4)' }}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'single'}
              className={`auth-tab ${activeTab === 'single' ? 'active' : ''}`}
              onClick={() => setActiveTab('single')}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-1-5)' }}
            >
              <Zap size={13} />
              <span>Single Render</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'batch'}
              className={`auth-tab ${activeTab === 'batch' ? 'active' : ''}`}
              onClick={() => setActiveTab('batch')}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-1-5)' }}
            >
              <Layers size={13} />
              <span>Batch Render</span>
            </button>
          </div>

          {activeTab === 'single' ? (
            <>
              <p className="text-sm text-secondary" style={{ marginBottom: 'var(--space-4)' }}>
                Generate a single image from your template via the API. Your personal API key is pre-filled below (you may also pass{' '}
                <code style={{ color: 'var(--color-primary-text)', background: 'var(--color-bg-elevated)', padding: '2px 6px', borderRadius: 4 }}>
                  Authorization: Bearer &lt;API_KEY&gt;
                </code>
                ).
              </p>

              <div style={{ position: 'relative' }}>
                <pre className="curl-code" data-testid="single-curl-code">{singleCurlCommand}</pre>
                <button
                  type="button"
                  className="btn btn-outline curl-copy-btn"
                  onClick={() => handleCopy(singleCurlCommand, 'single')}
                  style={{ position: 'absolute', top: 'var(--space-2)', right: 'var(--space-2)' }}
                >
                  {copiedId === 'single' ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedId === 'single' ? 'Copied!' : 'Copy'}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-secondary" style={{ marginBottom: 'var(--space-4)' }}>
                Render up to <strong>50 images</strong> in a single call. The API returns{' '}
                <code style={{ color: 'var(--color-primary-text)', background: 'var(--color-bg-elevated)', padding: '2px 6px', borderRadius: 4 }}>
                  202 Accepted
                </code>{' '}
                immediately with a <code style={{ color: 'var(--color-primary-text)' }}>batchId</code>, processes items in the background queue, and optionally posts results to your <code style={{ color: 'var(--color-primary-text)' }}>webhookUrl</code>.
              </p>

              <div style={{ marginBottom: 'var(--space-4)' }}>
                <div className="label">1. Submit Batch (POST /api/render/batch)</div>
                <div style={{ position: 'relative' }}>
                  <pre className="curl-code" data-testid="batch-submit-curl">{batchSubmitCurl}</pre>
                  <button
                    type="button"
                    className="btn btn-outline curl-copy-btn"
                    onClick={() => handleCopy(batchSubmitCurl, 'batch-submit')}
                    style={{ position: 'absolute', top: 'var(--space-2)', right: 'var(--space-2)' }}
                  >
                    {copiedId === 'batch-submit' ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedId === 'batch-submit' ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="label">2. Poll Batch Status (GET /api/render/batch/:batchId)</div>
                <div style={{ position: 'relative' }}>
                  <pre className="curl-code" data-testid="batch-status-curl">{batchStatusCurl}</pre>
                  <button
                    type="button"
                    className="btn btn-outline curl-copy-btn"
                    onClick={() => handleCopy(batchStatusCurl, 'batch-status')}
                    style={{ position: 'absolute', top: 'var(--space-2)', right: 'var(--space-2)' }}
                  >
                    {copiedId === 'batch-status' ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedId === 'batch-status' ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {elements.length > 0 && (
            <div style={{ marginTop: 'var(--space-4)' }}>
              <h3 className="text-sm font-semibold text-primary" style={{ marginBottom: 'var(--space-2)' }}>Template Elements</h3>
              <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
                {elements.map(el => (
                  <div key={el.id} className="curl-element-row">
                    <span className={`curl-element-type curl-element-type--${el.type}`}>{el.type}</span>
                    <span className="text-sm font-mono text-primary">{el.apiName}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
