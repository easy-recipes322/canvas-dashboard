import { useState, useEffect, ChangeEvent, FormEvent } from 'react';
import { Upload, X, Check, Image as ImageIcon, Type as TypeIcon, Home, Plus, Search, Folder as FolderIcon, Trash2 } from 'lucide-react';
import { useEditorStore } from '@/store/useEditorStore';
import { useAssetStore } from '@/store/useAssetStore';
import { createImageElement } from '@/types';
import type { AssetType } from '@/types';
import { resolveAssetUrl } from '@/utils/assetUrl';
import { ensureFontLoaded } from '@/utils/fonts';

/*
  LibraryModal — Switchboard-style asset browser with user-isolated folders.
  
  Modes:
  - 'image': Opened from toolbar Image button → creates new element with selected image
  - 'image-swap': Opened from properties "choose image" → swaps image on selected element
  - 'font': Opened from properties font picker → sets font on selected element
  - 'browse': Browse-only mode from sidebar Library link (Images + Fonts)
*/
export function LibraryModal() {
  const { isLibraryOpen, libraryMode, closeLibrary, selectedElementId, updateElement, currentTemplate, addElement } = useEditorStore();
  const {
    assets,
    folders,
    loading,
    fetchAssets,
    fetchFolders,
    createFolder,
    deleteFolder,
    uploadAsset,
    addAssetLocal,
  } = useAssetStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [browseType, setBrowseType] = useState<AssetType>('image');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const isImageMode = libraryMode === 'image' || libraryMode === 'image-swap';
  const isFontMode = libraryMode === 'font';
  const isBrowseMode = libraryMode === 'browse';
  const filterType: AssetType = isFontMode ? 'font' : isBrowseMode ? browseType : 'image';

  // Fetch user's persisted images, fonts, and folders whenever modal opens
  useEffect(() => {
    if (isLibraryOpen) {
      setUploadError(null);
      fetchAssets();
      fetchFolders();
    }
  }, [isLibraryOpen, fetchAssets, fetchFolders]);

  // Preload custom fonts when viewing fonts so cards render with their real typeface
  useEffect(() => {
    if (!isLibraryOpen || filterType !== 'font') return;
    assets
      .filter(a => a.type === 'font' && a.url)
      .forEach(a => {
        const fontName = a.name.replace(/\.[^/.]+$/, '');
        ensureFontLoaded(fontName, a.url);
      });
  }, [isLibraryOpen, filterType, assets]);

  if (!isLibraryOpen) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>, type: AssetType) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    setUploadError(null);
    try {
      const asset = await uploadAsset(file, type, selectedFolderId);
      if (!isBrowseMode) setSelectedId(asset.id);
    } catch (err) {
      setUploadError((err as Error).message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleCreateFolder = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setUploadError(null);
    try {
      const folder = await createFolder(trimmed);
      setNewFolderName('');
      setShowNewFolder(false);
      setSelectedFolderId(folder.id);
    } catch (err) {
      setUploadError((err as Error).message || 'Failed to create folder');
    }
  };

  const handleDeleteFolder = async (folderId: string) => {
    setUploadError(null);
    try {
      await deleteFolder(folderId);
      if (selectedFolderId === folderId) {
        setSelectedFolderId(null);
      }
    } catch (err) {
      setUploadError((err as Error).message || 'Failed to delete folder');
    }
  };

  /* Add image from URL */
  const handleAddUrl = () => {
    if (!urlInput.trim()) return;
    const normalized = resolveAssetUrl(urlInput.trim());
    const name = normalized.split('/').pop()?.split('?')[0] || 'image-url.jpg';
    const asset = addAssetLocal(name, normalized, 'image');
    setSelectedId(asset.id);
    setUrlInput('');
    setShowUrlInput(false);
  };

  const handleSelect = () => {
    const asset = assets.find(a => a.id === selectedId);
    if (!asset) return;
    const assetUrl = resolveAssetUrl(asset.url);

    if (libraryMode === 'image') {
      if (!currentTemplate) return;
      const count = currentTemplate.elements.filter(e => e.type === 'image').length + 1;
      const el = createImageElement(count, currentTemplate.settings.canvasWidth, currentTemplate.settings.canvasHeight);
      el.assetId = asset.id;
      el.src = assetUrl;
      addElement(el);
    } else if (libraryMode === 'image-swap' && selectedElementId) {
      updateElement(selectedElementId, {
        assetId: asset.id,
        src: assetUrl,
      });
    } else if (libraryMode === 'font' && selectedElementId) {
      const fontName = asset.name.replace(/\.[^/.]+$/, '');
      updateElement(selectedElementId, {
        fontAssetId: asset.id,
        fontName,
        fontUrl: assetUrl,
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

  const filtered = assets.filter(a => {
    if (a.type !== filterType) return false;
    if (selectedFolderId) return a.folderId === selectedFolderId;
    return true;
  });
  const accept = filterType === 'image' ? 'image/*' : '.ttf,.otf,.woff,.woff2';

  return (
    <div className="modal-backdrop" onClick={closeLibrary}>
      <div className="modal library-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 1000, height: '80vh' }}>
        
        {/* Header */}
        <div className="modal-header" style={{ background: 'var(--color-bg-surface)' }}>
          <h2 className="modal-title" style={{ fontSize: 'var(--text-lg)' }}>{getTitle()}</h2>
          <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
            {isBrowseMode && (
              <div style={{ display: 'flex', gap: 'var(--space-1)', marginRight: 'var(--space-2)' }}>
                <button
                  type="button"
                  className={`btn ${browseType === 'image' ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => setBrowseType('image')}
                >
                  <ImageIcon size={14} />
                  Images
                </button>
                <button
                  type="button"
                  className={`btn ${browseType === 'font' ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => setBrowseType('font')}
                >
                  <TypeIcon size={14} />
                  Fonts
                </button>
              </div>
            )}
            {(isImageMode || (isBrowseMode && browseType === 'image')) && (
              <button className="btn library-btn-action" onClick={() => setShowUrlInput(!showUrlInput)}
                style={{ background: '#4A7FBF', color: 'white' }}>
                <Search size={14} />
                URL
              </button>
            )}
            <label className="btn library-btn-action" style={{ cursor: uploading ? 'wait' : 'pointer', background: '#4A7FBF', color: 'white', opacity: uploading ? 0.7 : 1 }}>
              <Upload size={14} />
              {uploading ? 'Uploading...' : 'Upload'}
              <input
                type="file"
                accept={accept}
                disabled={uploading}
                style={{ display: 'none' }}
                onChange={e => handleFileChange(e, filterType)}
              />
            </label>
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
            <button
              type="button"
              className={`library-folder-item ${selectedFolderId === null ? 'active' : ''}`}
              onClick={() => setSelectedFolderId(null)}
            >
              <Home size={15} />
              <span>All Assets</span>
            </button>

            <div className="library-folder-list">
              {folders.map(folder => (
                <div
                  key={folder.id}
                  className={`library-folder-item ${selectedFolderId === folder.id ? 'active' : ''}`}
                  onClick={() => setSelectedFolderId(folder.id)}
                >
                  <FolderIcon size={15} style={{ flexShrink: 0 }} />
                  <span className="truncate" style={{ flex: 1, textAlign: 'left' }}>{folder.name}</span>
                  <button
                    type="button"
                    className="library-folder-delete"
                    title="Delete folder"
                    onClick={e => {
                      e.stopPropagation();
                      handleDeleteFolder(folder.id);
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              {folders.length === 0 && !showNewFolder && (
                <div style={{ padding: 'var(--space-2) var(--space-1)', marginTop: 'var(--space-2)' }}>
                  <button
                    type="button"
                    style={{ color: 'var(--color-primary)', fontSize: 'var(--text-xs)', fontWeight: 'var(--font-semibold)' }}
                    onClick={() => setShowNewFolder(true)}
                  >
                    Create
                  </button>
                  <span style={{ color: '#666', fontSize: 'var(--text-xs)' }}> folders to organize your assets.</span>
                </div>
              )}
            </div>

            <div style={{ marginTop: 'auto', paddingTop: 'var(--space-3)' }}>
              {showNewFolder ? (
                <form onSubmit={handleCreateFolder} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  <input
                    className="input"
                    style={{ background: 'white', color: '#222', borderColor: '#CBD5E1', height: 32 }}
                    autoFocus
                    placeholder="Folder name"
                    value={newFolderName}
                    onChange={e => setNewFolderName(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 'var(--space-1)' }}>
                    <button type="submit" className="btn btn-primary" style={{ flex: 1, height: 30, fontSize: 'var(--text-xs)' }}>
                      Add
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ height: 30, padding: '0 8px', color: '#444', borderColor: '#CBD5E1' }}
                      onClick={() => {
                        setShowNewFolder(false);
                        setNewFolderName('');
                      }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%', borderRadius: 'var(--radius-lg)' }}
                  onClick={() => setShowNewFolder(true)}
                >
                  <Plus size={14} />
                  New Folder
                </button>
              )}
            </div>
          </div>

          {/* Main Content — Grid */}
          <div className="library-main">
            {uploadError && (
              <div style={{ padding: 'var(--space-2) var(--space-3)', marginBottom: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--color-danger-subtle)', color: 'var(--color-danger)', fontSize: 'var(--text-xs)' }}>
                {uploadError}
              </div>
            )}

            {/* URL Input Bar */}
            {showUrlInput && (isImageMode || (isBrowseMode && browseType === 'image')) && (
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
              {filtered.map(asset => {
                const resolvedUrl = resolveAssetUrl(asset.url);
                const fontFamily = asset.name.replace(/\.[^/.]+$/, '');
                return (
                  <button
                    key={asset.id}
                    className={`library-card ${selectedId === asset.id ? 'selected' : ''}`}
                    onClick={() => !isBrowseMode && setSelectedId(asset.id)}
                    onDoubleClick={() => { if (!isBrowseMode) { setSelectedId(asset.id); handleSelect(); } }}
                  >
                    {asset.type === 'image' ? (
                      <div className="library-card-preview">
                        <img src={resolvedUrl} alt={asset.name} loading="lazy" decoding="async" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                      </div>
                    ) : (
                      <div className="library-card-preview" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <span style={{ fontSize: 42, color: 'var(--color-text-primary)', fontFamily: `"${fontFamily}", serif` }}>Aa</span>
                      </div>
                    )}
                    <div className="library-card-name">{asset.name}</div>
                    {selectedId === asset.id && !isBrowseMode && (
                      <div className="library-card-check"><Check size={12} strokeWidth={3} /></div>
                    )}
                  </button>
                );
              })}
              {!loading && filtered.length === 0 && (
                <div className="library-empty">
                  No {filterType}s yet. Upload one above.
                </div>
              )}
              {loading && filtered.length === 0 && (
                <div className="library-empty">
                  Loading {filterType}s...
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
