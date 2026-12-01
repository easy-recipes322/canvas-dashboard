import { useEditorStore } from '@/store/useEditorStore';
import type { CanvasPreset } from '@/types';

/*
  CanvasSizePanel — Left panel with canvas presets and custom dimensions.
  Matches Switchboard's Canvas Size panel.
*/

interface PresetOption {
  label: string;
  width: number;
  height: number;
  preset: CanvasPreset;
  icon: 'landscape' | 'portrait' | 'square';
}

interface PresetGroup {
  label: string;
  icon?: string;
  presets: PresetOption[];
}

const PRESET_GROUPS: PresetGroup[] = [
  {
    label: 'Standard',
    presets: [
      { label: '1920×1080', width: 1920, height: 1080, preset: 'desktop', icon: 'landscape' },
      { label: '1080×1920', width: 1080, height: 1920, preset: 'mobile', icon: 'portrait' },
      { label: '1080×1080', width: 1080, height: 1080, preset: 'square', icon: 'square' },
    ],
  },
  {
    label: 'Instagram',
    icon: '📷',
    presets: [
      { label: 'Profile photo', width: 320, height: 320, preset: 'square', icon: 'square' },
      { label: 'Grid post (Landscape)', width: 1080, height: 566, preset: 'custom', icon: 'landscape' },
      { label: 'Grid post (Portrait)', width: 1080, height: 1350, preset: 'custom', icon: 'portrait' },
      { label: 'Grid post (Square)', width: 1080, height: 1080, preset: 'square', icon: 'square' },
      { label: 'Story / Reel', width: 1080, height: 1920, preset: 'instagram-story', icon: 'portrait' },
    ],
  },
  {
    label: 'Facebook',
    icon: '📘',
    presets: [
      { label: 'Cover Photo', width: 820, height: 312, preset: 'facebook-cover', icon: 'landscape' },
      { label: 'Post', width: 1200, height: 630, preset: 'custom', icon: 'landscape' },
      { label: 'Story', width: 1080, height: 1920, preset: 'custom', icon: 'portrait' },
    ],
  },
  {
    label: 'YouTube',
    icon: '▶️',
    presets: [
      { label: 'Thumbnail', width: 1280, height: 720, preset: 'youtube-thumbnail', icon: 'landscape' },
      { label: 'Channel Banner', width: 2560, height: 1440, preset: 'custom', icon: 'landscape' },
    ],
  },
  {
    label: 'Pinterest',
    icon: '📌',
    presets: [
      { label: 'Standard Pin', width: 1000, height: 1500, preset: 'pinterest', icon: 'portrait' },
      { label: 'Long Pin', width: 1000, height: 2100, preset: 'custom', icon: 'portrait' },
    ],
  },
  {
    label: 'Twitter / X',
    icon: '🐦',
    presets: [
      { label: 'Post Image', width: 1200, height: 675, preset: 'custom', icon: 'landscape' },
      { label: 'Header', width: 1500, height: 500, preset: 'custom', icon: 'landscape' },
    ],
  },
  {
    label: 'LinkedIn',
    icon: '💼',
    presets: [
      { label: 'Post', width: 1200, height: 627, preset: 'custom', icon: 'landscape' },
      { label: 'Cover Image', width: 1584, height: 396, preset: 'custom', icon: 'landscape' },
    ],
  },
];

function PresetThumb({ icon, active }: { icon: string; active: boolean }) {
  const w = icon === 'landscape' ? 48 : icon === 'portrait' ? 32 : 40;
  const h = icon === 'landscape' ? 32 : icon === 'portrait' ? 48 : 40;
  return (
    <div style={{
      width: w, height: h,
      border: `2px solid ${active ? 'var(--color-primary)' : 'var(--color-border)'}`,
      borderRadius: 4,
      background: active ? 'var(--color-primary-subtle)' : 'var(--color-bg-elevated)',
      transition: 'all var(--transition-fast)',
    }} />
  );
}

export function CanvasSizePanel() {
  const { currentTemplate, updateSettings } = useEditorStore();
  if (!currentTemplate) return null;

  const { canvasWidth, canvasHeight } = currentTemplate.settings;

  const applyPreset = (p: PresetOption) => {
    updateSettings('canvasWidth', p.width);
    updateSettings('canvasHeight', p.height);
    updateSettings('canvasPreset', p.preset);
  };

  const isActive = (p: PresetOption) => canvasWidth === p.width && canvasHeight === p.height;

  return (
    <div className="panel canvas-size-panel" style={{ width: 'var(--panel-width)', overflowY: 'auto' }}>
      <div className="panel-header">
        <div className="panel-title">Canvas Size</div>
        <div className="panel-subtitle">Preview and design your template for the ideal resolution.</div>
      </div>

      <div className="panel-body">
        {/* Standard presets — top row thumbnails */}
        <div className="panel-section">
          <div style={{ display: 'flex', gap: 'var(--space-3)', justifyContent: 'center', marginBottom: 'var(--space-3)' }}>
            {PRESET_GROUPS[0].presets.map(p => (
              <button key={p.label} onClick={() => applyPreset(p)}
                className="canvas-preset-btn"
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--space-2)', cursor: 'pointer', background: 'none', border: 'none', padding: 'var(--space-2)' }}>
                <PresetThumb icon={p.icon} active={isActive(p)} />
                <span className="text-xs text-secondary">{p.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Custom dimensions */}
        <div className="panel-section">
          <div className="text-xs font-semibold text-secondary" style={{ marginBottom: 'var(--space-2)' }}>
            Custom Template (min 300×300)
          </div>
          <div className="form-grid-2">
            <div>
              <label className="label">Width:</label>
              <input className="input" type="number" min={300} value={canvasWidth}
                onChange={e => {
                  updateSettings('canvasWidth', Math.max(300, parseInt(e.target.value) || 300));
                  updateSettings('canvasPreset', 'custom');
                }} />
            </div>
            <div>
              <label className="label">Height:</label>
              <input className="input" type="number" min={300} value={canvasHeight}
                onChange={e => {
                  updateSettings('canvasHeight', Math.max(300, parseInt(e.target.value) || 300));
                  updateSettings('canvasPreset', 'custom');
                }} />
            </div>
          </div>
        </div>

        {/* Social media preset groups */}
        {PRESET_GROUPS.slice(1).map(group => (
          <div key={group.label} className="panel-section">
            <div className="text-xs font-semibold text-secondary" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-3)' }}>
              {group.icon && <span>{group.icon}</span>}
              {group.label}
            </div>
            <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
              {group.presets.map(p => (
                <button key={p.label} onClick={() => applyPreset(p)}
                  className="canvas-preset-item"
                  style={{
                    display: 'flex', alignItems: 'center', gap: 'var(--space-3)',
                    padding: 'var(--space-2) var(--space-3)',
                    background: isActive(p) ? 'var(--color-primary-subtle)' : 'var(--color-bg-elevated)',
                    border: `1px solid ${isActive(p) ? 'var(--color-primary)' : 'var(--color-border)'}`,
                    borderRadius: 'var(--radius-md)',
                    cursor: 'pointer', width: '100%', textAlign: 'left',
                    transition: 'all var(--transition-fast)',
                  }}>
                  <PresetThumb icon={p.icon} active={isActive(p)} />
                  <div>
                    <div className="text-sm text-primary">{p.label}</div>
                    <div className="text-xs text-tertiary">{p.width}×{p.height}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
