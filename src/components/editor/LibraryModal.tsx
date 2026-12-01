import { useState, ChangeEvent } from 'react';
import { Upload, X, Check, Image as ImageIcon, Type as TypeIcon, FolderOpen, Home, Plus, Search } from 'lucide-react';
import { useEditorStore, LibraryMode } from '@/store/useEditorStore';
import { useAssetStore } from '@/store/useAssetStore';
import { createImageElement } from '@/types';
import type { Asset, AssetType } from '@/types';

/*
  LibraryModal — Switchboard-style asset browser.
  
  Layout: Full-screen modal with left sidebar (folders) + main grid.
  Top-right: Unsplash, Upload, OK, Cancel buttons.
  
  Modes:
  - 'image': Opened from toolbar Image button → creates new element with selected image
  - 'image-swap': Opened from properties "choose image" → swaps image on selected element
  - 'font': Opened from properties font picker → sets font on selected element
  - 'browse': Browse-only mode from sidebar Library link
*/
export function LibraryModal() {
  const { isLibraryOpen, libraryMode, closeLibrary, selectedElementId, updateElement, currentTemplate, addElement } = useEditorStore();
  const { assets, addAssetLocal } = useAssetStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);

  if (!isLibraryOpen) return null;

  const isImageMode = libraryMode === 'image' || libraryMode === 'image-swap';
  const isFontMode = libraryMode === 'font';
  const isBrowseMode = libraryMode === 'browse';

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>, type: AssetType) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      const asset = addAssetLocal(file.name, url, type);
      if (!isBrowseMode) setSelectedId(asset.id);
    };
    reader.readAsDataURL(file);
  };

  /* Add image from URL */
  const handleAddUrl = () => {
    if (!urlInput.trim()) return;
    const name = urlInput.split('/').pop()?.split('?')[0] || 'image-url.jpg';
    const asset = addAssetLocal(name, urlInput.trim(), 'image');
    setSelectedId(asset.id);
    setUrlInput('');
    setShowUrlInput(false);
  };

  const handleSelect = () => {
    const asset = assets.find(a => a.id === selectedId);
    if (!asset) return;

    if (libraryMode === 'image') {
      // Create new image element with this image
      if (!currentTemplate) return;
      const count = currentTemplate.elements.filter(e => e.type === 'image').length + 1;
      const el = createImageElement(count, currentTemplate.settings.canvasWidth, currentTemplate.settings.canvasHeight);
      el.assetId = asset.id;
      el.src = asset.url;
      addElement(el);
    } else if (libraryMode === 'image-swap' && selectedElementId) {
      // Swap image on existing selected element
      updateElement(selectedElementId, {
        assetId: asset.id,
        src: asset.url,
      });
    } else if (libraryMode === 'font' && selectedElementId) {
      const fontName = asset.name.split('.')[0];
      updateElement(selectedElementId, {
        fontAssetId: asset.id,
        fontName,
        fontUrl: asset.url,
        fontFamily: fontName,
      });
    }

    setSelectedId(null);
    closeLibrary();
  };

  const getTitle = () => {
    if (isFontMode) return 'Font Library';
    return 'Library';
  };

  const filterType: AssetType = isFontMode ? 'font' : 'image';
  const filtered = assets.filter(a => a.type === filterType);
  const accept = filterType === 'image' ? 'image/*' : '.ttf,.otf,.woff,.woff2';

  return (
    <div className="modal-backdrop" onClick={closeLibrary}>
      <div className="modal library-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 1000, height: '80vh' }}>
        
        {/* Header */}
        <div className="modal-header" style={{ background: 'var(--color-bg-surface)' }}>
          <h2 className="modal-title" style={{ fontSize: 'var(--text-lg)' }}>{getTitle()}</h2>
          <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
            {isImageMode && (
              <>
                <button className="btn library-btn-action" onClick={() => setShowUrlInput(!showUrlInput)}
                  style={{ background: '#4A7FBF', color: 'white' }}>
                  <Search size={14} />
                  URL
                </button>
                <label className="btn library-btn-action" style={{ cursor: 'pointer', background: '#4A7FBF', color: 'white' }}>
                  <Upload size={14} />
                  Upload
                  <input type="file" accept={accept} style={{ display: 'none' }} onChange={e => handleFileChange(e, 'image')} />
                </label>
              </>
            )}
            {isFontMode && (
              <label className="btn library-btn-action" style={{ cursor: 'pointer', background: '#4A7FBF', color: 'white' }}>
                <Upload size={14} />
                Upload
                <input type="file" accept={accept} style={{ display: 'none' }} onChange={e => handleFileChange(e, 'font')} />
              </label>
            )}
            {!isBrowseMode && (
              <button className="btn library-btn-action" disabled={!selectedId} onClick={handleSelect}
                style={{ background: selectedId ? '#4A7FBF' : undefined, color: selectedId ? 'white' : undefined }}>
                <Check size={14} />
                OK
              </button>
            )}
            <button className="btn library-btn-action" onClick={() => { setSelectedId(null); closeLibrary(); }}>
              <X size={14} />
              Cancel
            </button>
          </div>
        </div>

        {/* Body — 2-column layout */}
        <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
          
          {/* Left Sidebar — Folders */}
          <div className="library-sidebar">
            <button className="library-folder-btn active">
              <Home size={16} />
            </button>
            <div style={{ padding: 'var(--space-3)', marginTop: 'var(--space-4)' }}>
              <span style={{ color: 'var(--color-primary)', cursor: 'pointer', fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)' }}>Create</span>
              <span className="text-sm text-tertiary"> folders to help organize your assets.</span>
            </div>
            <div style={{ marginTop: 'auto', padding: 'var(--space-3)' }}>
              <button className="btn btn-primary" style={{ width: '100%', borderRadius: 'var(--radius-lg)' }}>
                <Plus size={14} />
                New Folder
              </button>
            </div>
          </div>

          {/* Main Content — Grid */}
          <div className="library-main">
            {/* URL Input Bar */}
            {showUrlInput && isImageMode && (
              <div className="library-url-bar">
                <input className="input" placeholder="Paste image URL (https://...)" value={urlInput}
                  onChange={e => setUrlInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleAddUrl()}
                  style={{ flex: 1 }} />
                <button className="btn btn-primary" onClick={handleAddUrl} disabled={!urlInput.trim()}>Add</button>
              </div>
            )}

            <div className="library-grid-header">
              <span className="text-sm font-semibold text-secondary">
                {filterType === 'image' ? `Images (${filtered.length})` : `Fonts (${filtered.length})`}
              </span>
            </div>

            <div className="library-grid">
              {filtered.map(asset => (
                <button
                  key={asset.id}
                  className={`library-card ${selectedId === asset.id ? 'selected' : ''}`}
                  onClick={() => !isBrowseMode && setSelectedId(asset.id)}
                  onDoubleClick={() => { setSelectedId(asset.id); handleSelect(); }}
                >
                  {asset.type === 'image' ? (
                    <div className="library-card-preview">
                      <img src={asset.url} alt={asset.name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                    </div>
                  ) : (
                    <div className="library-card-preview" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <span style={{ fontSize: 42, color: 'var(--color-text-primary)', fontFamily: 'serif' }}>Aa</span>
                    </div>
                  )}
                  <div className="library-card-name">{asset.name}</div>
                  {selectedId === asset.id && !isBrowseMode && (
                    <div className="library-card-check"><Check size={12} strokeWidth={3} /></div>
                  )}
                </button>
              ))}
              {filtered.length === 0 && (
                <div className="library-empty">
                  No {filterType}s yet. Upload one above.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
