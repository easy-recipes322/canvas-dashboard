import { useState } from 'react';
import { X, Key, Copy, Check, Eye, EyeOff, RefreshCw, Shield } from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';

interface ApiKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ApiKeyModal({ isOpen, onClose }: ApiKeyModalProps) {
  const { user, regenerateApiKey } = useAuthStore();
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || !user) return null;

  const maskedKey = `${user.apiKey.slice(0, 7)}${'•'.repeat(24)}${user.apiKey.slice(-4)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(user.apiKey);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = user.apiKey;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRegenerate = async () => {
    setRegenerating(true);
    setError(null);
    setStatusMessage(null);
    try {
      await regenerateApiKey();
      setConfirmRegen(false);
      setRevealed(true);
      setStatusMessage('New API key generated. Your previous key is now revoked.');
    } catch (err) {
      setError((err as Error).message || 'Failed to regenerate API key');
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal-md" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Key size={18} style={{ color: 'var(--color-primary)' }} />
            <h2 className="modal-title">Workspace Settings &amp; API Key</h2>
          </div>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Account Info */}
          <div className="settings-account-row">
            <div>
              <div className="text-xs text-tertiary uppercase tracking-wide font-semibold">Signed in as</div>
              <div className="text-md font-semibold text-primary" style={{ marginTop: 2 }}>{user.email}</div>
            </div>
            <span className={`role-badge role-badge--${user.role}`}>
              <Shield size={12} />
              <span>{user.role === 'admin' ? 'Admin' : 'User'}</span>
            </span>
          </div>

          {/* Personal API Key */}
          <div style={{ marginTop: 'var(--space-5)' }}>
            <label className="label">Personal API Key</label>
            <p className="text-sm text-secondary" style={{ marginBottom: 'var(--space-3)' }}>
              Use this key to authenticate render API calls and automated integrations for your workspace only.
            </p>

            <div className="api-key-box">
              <code className="api-key-value" data-testid="api-key-display">
                {revealed ? user.apiKey : maskedKey}
              </code>
              <div style={{ display: 'flex', gap: 'var(--space-1)', flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn-icon"
                  title={revealed ? 'Hide API key' : 'Reveal API key'}
                  onClick={() => setRevealed(!revealed)}
                >
                  {revealed ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ height: 30, padding: '0 10px', fontSize: 'var(--text-xs)' }}
                  onClick={handleCopy}
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            {statusMessage && (
              <div className="settings-notice settings-notice--success">{statusMessage}</div>
            )}
            {error && (
              <div className="settings-notice settings-notice--error">{error}</div>
            )}
          </div>

          {/* Auth Headers Usage */}
          <div style={{ marginTop: 'var(--space-5)' }}>
            <label className="label">Authentication Headers</label>
            <pre className="curl-code" style={{ maxHeight: 110 }}>
{`# Either header is accepted on /api/render and workspace endpoints:
-H 'X-API-Key: ${revealed ? user.apiKey : 'ck_...'}'
-H 'Authorization: Bearer ${revealed ? user.apiKey : 'ck_...'}'`}
            </pre>
          </div>

          {/* Regenerate Section */}
          <div className="settings-danger-box">
            <div>
              <div className="text-sm font-semibold text-primary">Rotate API Key</div>
              <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
                Immediately invalidates your current key and creates a new random token.
              </div>
            </div>

            {!confirmRegen ? (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setConfirmRegen(true)}
              >
                <RefreshCw size={14} />
                <span>Regenerate</span>
              </button>
            ) : (
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setConfirmRegen(false)}
                  disabled={regenerating}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleRegenerate}
                  disabled={regenerating}
                >
                  {regenerating ? 'Rotating...' : 'Confirm Rotate'}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
