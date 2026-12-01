import { useState } from 'react';
import { X, Copy, Check, Zap } from 'lucide-react';
import { useEditorStore } from '@/store/useEditorStore';
import { useAuthStore } from '@/store/useAuthStore';

/*
  CurlModal — Generates a curl command for the Switchboard-compatible render API.
  Automatically includes the logged-in user's personal API key.
*/

interface CurlModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CurlModal({ isOpen, onClose }: CurlModalProps) {
  const { currentTemplate } = useEditorStore();
  const { user } = useAuthStore();
  const [copied, setCopied] = useState(false);

  if (!isOpen || !currentTemplate) return null;

  const { settings, elements } = currentTemplate;
  const apiKey = user?.apiKey || 'YOUR_API_KEY';

  // Build element overrides from current template elements
  const elementOverrides: Record<string, any> = {};
  elements.forEach(el => {
    if (el.type === 'text') {
      elementOverrides[el.apiName] = {
        text: el.text || '',
        ...(el.textColor ? { textColor: el.textColor } : {}),
      };
    } else if (el.type === 'image') {
      elementOverrides[el.apiName] = {
        url: el.src || 'https://example.com/your-image.jpg',
      };
    } else if (el.type === 'rectangle') {
      elementOverrides[el.apiName] = {
        fillColor: el.rectFillColor || el.fillColor || '#4F6BF6',
      };
    }
  });

  const requestBody = {
    template: settings.apiName,
    sizes: [
      {
        width: settings.canvasWidth,
        height: settings.canvasHeight,
        elements: elementOverrides,
      },
    ],
  };

  const renderUrl = `${window.location.origin}/api/render`;
  const curlCommand = `curl -X POST \\
  ${renderUrl} \\
  -H 'Content-Type: application/json' \\
  -H 'X-API-Key: ${apiKey}' \\
  -d '${JSON.stringify(requestBody, null, 2)}'`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(curlCommand);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = curlCommand;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal curl-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Zap size={18} style={{ color: 'var(--color-warning)' }} />
            <h2 className="modal-title">API Curl Command</h2>
          </div>
          <button className="btn-icon" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="modal-body">
          <p className="text-sm text-secondary" style={{ marginBottom: 'var(--space-4)' }}>
            Use this curl command to generate an image from your template via the API.
            Your personal API key is pre-filled below (you may also pass{' '}
            <code style={{ color: 'var(--color-primary-text)', background: 'var(--color-bg-elevated)', padding: '2px 6px', borderRadius: 4 }}>
              Authorization: Bearer &lt;API_KEY&gt;
            </code>
            ).
          </p>

          <div style={{ position: 'relative' }}>
            <pre className="curl-code">{curlCommand}</pre>
            <button
              className="btn btn-outline curl-copy-btn"
              onClick={handleCopy}
              style={{ position: 'absolute', top: 'var(--space-2)', right: 'var(--space-2)' }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? 'Copied!' : 'Copy'}</span>
            </button>
          </div>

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
        </div>

        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
