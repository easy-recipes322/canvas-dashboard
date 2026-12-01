import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Key, Trash2, Copy, X } from 'lucide-react';
import { Sidebar } from '../layout/Sidebar';
import { LibraryModal } from '../editor/LibraryModal';
import { ApiKeyModal } from '../settings/ApiKeyModal';
import { useTemplateStore } from '@/store/useTemplateStore';
import { useEditorStore } from '@/store/useEditorStore';
import { resolveAssetUrl } from '@/utils/assetUrl';
import type { TemplateSummary } from '@/types';

export function DashboardPage() {
  const navigate = useNavigate();
  const { templates, loading, fetchTemplates, createTemplate, deleteTemplate } = useTemplateStore();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isApiKeyOpen, setIsApiKeyOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => { fetchTemplates(); }, [fetchTemplates]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const template = await createTemplate(newName.trim());
    setNewName('');
    setIsCreateOpen(false);
    navigate(`/editor/${template.id}`);
  };

  const handleDelete = async (id: string) => {
    await deleteTemplate(id);
    setDeletingId(null);
  };

  return (
    <div className="app-layout">
      <Sidebar
        onOpenLibrary={() => useEditorStore.getState().openLibrary('browse')}
        onOpenApiKey={() => setIsApiKeyOpen(true)}
      />
      <div className="main-content">
        {/* Header */}
        <div className="toolbar">
          <div />
          <div className="toolbar-group">
            <button className="btn btn-success" onClick={() => setIsCreateOpen(true)}>
              <Plus size={16} />
              <span>New Template</span>
            </button>
            <button className="btn btn-outline" onClick={() => setIsApiKeyOpen(true)}>
              <Key size={14} />
              <span>API Key</span>
            </button>
          </div>
        </div>

        {/* Main */}
        <div className="dashboard-main">
          <div className="dashboard-header">
            <h1 className="dashboard-title">Templates</h1>
            <span className="text-secondary text-sm">{templates.length} template{templates.length !== 1 ? 's' : ''}</span>
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', padding: 'var(--space-16)', color: 'var(--color-text-tertiary)' }}>
              Loading templates...
            </div>
          ) : (
            <div className="template-grid">
              {templates.map(template => (
                <TemplateCard
                  key={template.id}
                  template={template}
                  onClick={() => navigate(`/editor/${template.id}`)}
                  onDelete={() => setDeletingId(template.id)}
                />
              ))}
              <button className="template-card-create" onClick={() => setIsCreateOpen(true)}>
                <div style={{
                  width: 48, height: 48, borderRadius: '50%',
                  background: 'var(--color-primary-subtle)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  marginBottom: 'var(--space-3)',
                }}>
                  <Plus size={24} style={{ color: 'var(--color-primary)' }} />
                </div>
                <span className="text-sm font-medium text-secondary">Create Template</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Create Modal */}
      {isCreateOpen && (
        <div className="modal-backdrop" onClick={() => setIsCreateOpen(false)}>
          <div className="modal modal-sm" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Create Template</h2>
              <button className="btn-icon" onClick={() => setIsCreateOpen(false)}><X size={18} /></button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="modal-body">
                <label className="label">Template Name</label>
                <input
                  className="input"
                  autoFocus
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  placeholder="e.g. Instagram Story"
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-ghost" onClick={() => setIsCreateOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={!newName.trim()}>Create</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirm */}
      {deletingId && (
        <div className="modal-backdrop" onClick={() => setDeletingId(null)}>
          <div className="modal modal-sm" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Delete Template</h2>
              <button className="btn-icon" onClick={() => setDeletingId(null)}><X size={18} /></button>
            </div>
            <div className="modal-body">
              <p className="text-secondary">Are you sure you want to delete this template? This cannot be undone.</p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setDeletingId(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={() => handleDelete(deletingId)}>Delete</button>
            </div>
          </div>
        </div>
      )}

      <ApiKeyModal isOpen={isApiKeyOpen} onClose={() => setIsApiKeyOpen(false)} />
      <LibraryModal />
    </div>
  );
}

/* ── Template Card sub-component ── */
function TemplateCard({ template, onClick, onDelete }: { template: TemplateSummary; onClick: () => void; onDelete: () => void }) {
  const rawThumbnailSrc = template.thumbnailUrl ?? template.thumbnail ?? null;
  const thumbnailSrc = rawThumbnailSrc ? resolveAssetUrl(rawThumbnailSrc) : null;
  const width = template.width ?? template.settings?.canvasWidth ?? 1920;
  const height = template.height ?? template.settings?.canvasHeight ?? 1080;

  return (
    <div className="template-card" onClick={onClick}>
      <div className="template-card-thumbnail">
        {thumbnailSrc ? (
          <img src={thumbnailSrc} alt={template.name} loading="lazy" decoding="async" />
        ) : (
          <div style={{
            width: '100%', height: '100%',
            background: template.settings?.backgroundColor || 'var(--color-bg-canvas)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <span className="text-tertiary text-sm">{width}×{height}</span>
          </div>
        )}
        <div className="template-card-overlay">
          <button className="btn btn-ghost" style={{ color: 'white' }} onClick={e => { e.stopPropagation(); }}>
            <Copy size={16} /> Duplicate
          </button>
          <button className="btn btn-ghost" style={{ color: '#EF4444' }} onClick={e => { e.stopPropagation(); onDelete(); }}>
            <Trash2 size={16} /> Delete
          </button>
        </div>
      </div>
      <div className="template-card-body">
        <div>
          <div className="template-card-name">{template.name}</div>
          <div className="template-card-meta">{template.settings?.canvasPreset || 'custom'}</div>
        </div>
      </div>
    </div>
  );
}
