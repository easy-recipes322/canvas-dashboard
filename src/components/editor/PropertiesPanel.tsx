import { useEditorStore } from '@/store/useEditorStore';
import { AlignLeft, AlignCenter, AlignRight, Pin } from 'lucide-react';
import { resolveAssetUrl } from '@/utils/assetUrl';
import type { TemplateSettings, HorizontalAlign, VerticalAlign, PinConfig, Pinning } from '@/types';

/*
  Module 5: PropertiesPanel — Switchboard-style right panel
  Reads: selectedElement, currentTemplate.settings
  Writes: updateElement, updateSettings
*/

/* Helper: update a nested pinning field */
function updatePin(pinning: Pinning, edge: keyof Pinning, field: keyof PinConfig, value: any): Pinning {
  return {
    ...pinning,
    [edge]: { ...pinning[edge], [field]: value },
  };
}

/* Section wrapper */
function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="panel-section">
      <div className="panel-section-header">
        <div className="text-sm font-semibold text-primary">{title}</div>
        {subtitle && <div className="text-xs text-tertiary" style={{ marginTop: 2 }}>{subtitle}</div>}
      </div>
      <div style={{ marginTop: 'var(--space-3)' }}>{children}</div>
    </div>
  );
}

/* Color field inline */
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="label">{label}</label>
      <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
        <input className="color-input" type="color" value={value || '#000000'} onChange={e => onChange(e.target.value)} />
        <input className="input input-mono" value={value || ''} placeholder="transparent"
          onChange={e => onChange(e.target.value)} style={{ textTransform: 'uppercase' }} />
      </div>
    </div>
  );
}

/* Number field with suffix */
function NumField({ label, value, onChange, min, max, step, suffix, disabled }: {
  label: string; value: number; onChange: (v: number) => void;
  min?: number; max?: number; step?: number; suffix?: string; disabled?: boolean;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
        <input className="input" type="number" value={value} min={min} max={max} step={step}
          disabled={disabled} onChange={e => onChange(parseFloat(e.target.value) || 0)} />
        {suffix && <span className="text-xs text-tertiary">{suffix}</span>}
      </div>
    </div>
  );
}

/* Slider with value display */
function SliderField({ label, value, onChange, min = 0, max = 1, step = 0.05, display }: {
  label: string; value: number; onChange: (v: number) => void;
  min?: number; max?: number; step?: number; display?: string;
}) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <label className="label">{label}</label>
        <span className="text-xs text-tertiary">{display ?? value}</span>
      </div>
      <input className="range-input" type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(parseFloat(e.target.value))} />
    </div>
  );
}

/* Pinning edge row */
function PinEdgeRow({ edge, pin, onUpdate }: {
  edge: string; pin: PinConfig; onUpdate: (field: keyof PinConfig, value: any) => void
}) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '20px 50px 1fr 50px 1fr 50px', gap: 'var(--space-2)', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
      <button
        className={`btn-icon ${pin.enabled ? 'active' : ''}`}
        style={{ width: 20, height: 20, padding: 0, fontSize: 10 }}
        onClick={() => onUpdate('enabled', !pin.enabled)}
        title={`Pin ${edge}`}
      >
        <Pin size={10} />
      </button>
      <span className="text-xs text-secondary" style={{ textTransform: 'capitalize' }}>{edge}</span>
      <select className="select" style={{ fontSize: 'var(--text-xs)', padding: '4px 6px', height: 28 }}
        value={pin.target} onChange={e => onUpdate('target', e.target.value)} disabled={!pin.enabled}>
        <option value="edge">(Edge)</option>
      </select>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <input className="input" type="number" style={{ fontSize: 'var(--text-xs)', padding: '4px 6px', height: 28, width: '100%' }}
          value={pin.px} onChange={e => onUpdate('px', parseInt(e.target.value) || 0)} disabled={!pin.enabled} />
      </div>
      <span className="text-xs text-tertiary">px</span>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <input className="input" type="number" style={{ fontSize: 'var(--text-xs)', padding: '4px 6px', height: 28, width: '100%' }}
          value={pin.pct} onChange={e => onUpdate('pct', parseInt(e.target.value) || 0)} disabled={!pin.enabled} />
      </div>
    </div>
  );
}

export function PropertiesPanel() {
  const { currentTemplate, selectedElementId, updateElement, updateSettings } = useEditorStore();
  if (!currentTemplate) return null;

  const el = currentTemplate.elements.find(e => e.id === selectedElementId);

  const upd = (updates: Record<string, any>) => {
    if (el) updateElement(el.id, updates);
  };

  const updPin = (edge: keyof Pinning, field: keyof PinConfig, value: any) => {
    if (!el) return;
    const newPinning = updatePin(el.pinning, edge, field, value);
    updateElement(el.id, { pinning: newPinning });
  };

  const pinToAllEdges = () => {
    if (!el || !currentTemplate) return;
    const { canvasWidth, canvasHeight } = currentTemplate.settings;
    updateElement(el.id, {
      pinning: {
        top: { enabled: true, target: 'edge', px: Math.round(el.y), pct: 0 },
        left: { enabled: true, target: 'edge', px: Math.round(el.x), pct: 0 },
        bottom: { enabled: true, target: 'edge', px: Math.round(canvasHeight - el.y - el.height), pct: 0 },
        right: { enabled: true, target: 'edge', px: Math.round(canvasWidth - el.x - el.width), pct: 0 },
      },
    });
  };

  return (
    <div className="panel" style={{ width: 'var(--panel-width)', overflowY: 'auto' }}>
      {el ? (
        <>
          {/* ═══ ELEMENT SELECTED ═══ */}

          {/* ── Name & Position ── */}
          <div className="panel-header">
            <div className="panel-title">Name & Position</div>
            <div className="panel-subtitle">Set your element's API name and pinning properties.</div>
          </div>

          <div className="panel-body">
            {/* API Name */}
            <div className="panel-section">
              <label className="label">API Name</label>
              <input className="input input-mono" value={el.apiName} onChange={e => upd({ apiName: e.target.value })} />
            </div>

            {/* Pinning */}
            <div className="panel-section">
              <PinEdgeRow edge="top" pin={el.pinning.top} onUpdate={(f, v) => updPin('top', f, v)} />
              <PinEdgeRow edge="left" pin={el.pinning.left} onUpdate={(f, v) => updPin('left', f, v)} />
              <PinEdgeRow edge="bottom" pin={el.pinning.bottom} onUpdate={(f, v) => updPin('bottom', f, v)} />
              <PinEdgeRow edge="right" pin={el.pinning.right} onUpdate={(f, v) => updPin('right', f, v)} />
              <button className="text-xs font-medium" style={{ color: 'var(--color-primary)', cursor: 'pointer', background: 'none', border: 'none', padding: 0, marginTop: 'var(--space-2)' }}
                onClick={pinToAllEdges}>pin to edges</button>
            </div>

            {/* Width & Height */}
            <div className="panel-section">
              <div className="form-grid-2">
                <NumField label="Width" value={Math.round(el.width)} onChange={v => upd({ width: v })} suffix="px" min={10} />
                <NumField label="Height" value={Math.round(el.height)} onChange={v => upd({ height: v })} suffix="px" min={10} />
              </div>
            </div>

            {/* Angle */}
            <div className="panel-section">
              <NumField label="Angle" value={el.rotation} onChange={v => upd({ rotation: v })} suffix="deg" />
            </div>

            {/* Corner Radius (Image + Rectangle) */}
            {(el.type === 'image' || el.type === 'rectangle') && (
              <div className="panel-section">
                <SliderField label="Corner Radius" value={el.cornerRadius || 0} onChange={v => upd({ cornerRadius: v })} min={0} max={200} step={1} display={`${el.cornerRadius || 0}`} />
              </div>
            )}

            {/* ═══ TYPE-SPECIFIC SECTIONS ═══ */}

            {/* ── IMAGE PROPERTIES ── */}
            {el.type === 'image' && (
              <>
                {/* Image source */}
                <Section title="Image" subtitle="Manage the appearance of this element.">
                  <div style={{ background: '#C8CCD4', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', overflow: 'hidden', textAlign: 'center', marginBottom: 'var(--space-3)', minHeight: 100 }}>
                    {el.src ? (
                      <img src={resolveAssetUrl(el.src)} alt={el.name} style={{ width: '100%', maxHeight: 140, objectFit: 'contain' }} />
                    ) : (
                      <div style={{ height: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <svg width="48" height="48" viewBox="0 0 24 24" fill="none">
                          <rect x="2" y="2" width="20" height="20" rx="2" stroke="#8E939E" strokeWidth="1.5" />
                          <circle cx="8" cy="8" r="2" stroke="#8E939E" strokeWidth="1.5" />
                          <path d="M22 15l-4.5-4.5a1.5 1.5 0 0 0-2.12 0L5 21" stroke="#8E939E" strokeWidth="1.5" strokeLinecap="round" />
                          <path d="M14 14l-2-2a1.5 1.5 0 0 0-2.12 0L2 20" stroke="#8E939E" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                      </div>
                    )}
                  </div>
                  <button className="text-xs font-medium" style={{ color: 'var(--color-primary)', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}
                    onClick={() => useEditorStore.getState().openLibrary('image-swap')}>choose image</button>
                  <ColorField label="Fill Color" value={el.fillColor || ''} onChange={v => upd({ fillColor: v })} />
                  <label style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center', cursor: 'pointer', marginTop: 'var(--space-3)' }}>
                    <input className="checkbox" type="checkbox" checked={el.fillSvgSolidColor || false}
                      onChange={e => upd({ fillSvgSolidColor: e.target.checked })} />
                    <span className="text-xs text-primary">Fill SVG with solid color</span>
                  </label>
                </Section>

                {/* Stroke */}
                <Section title="Stroke">
                  <ColorField label="Stroke Color" value={el.strokeColor || ''} onChange={v => upd({ strokeColor: v })} />
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <SliderField label="Stroke Width" value={el.strokeWidth || 0} onChange={v => upd({ strokeWidth: v })} min={0} max={20} step={1} display={`${el.strokeWidth || 0}`} />
                  </div>
                </Section>

                {/* Alignment */}
                <Section title="Alignment">
                  <div className="form-grid-2">
                    <div>
                      <label className="label">Horizontal</label>
                      <select className="select" value={el.imageHorizontalAlign || 'center'}
                        onChange={e => upd({ imageHorizontalAlign: e.target.value })}>
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </div>
                    <div>
                      <label className="label">Vertical</label>
                      <select className="select" value={el.imageVerticalAlign || 'middle'}
                        onChange={e => upd({ imageVerticalAlign: e.target.value })}>
                        <option value="top">Top</option>
                        <option value="middle">Middle</option>
                        <option value="bottom">Bottom</option>
                      </select>
                    </div>
                  </div>
                </Section>

                {/* Smart Focus + Contain */}
                <Section title="Image Options">
                  <label style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start', cursor: 'pointer', marginBottom: 'var(--space-3)' }}>
                    <input className="checkbox" type="checkbox" checked={el.useSmartFocus || false}
                      onChange={e => upd({ useSmartFocus: e.target.checked })} />
                    <div>
                      <span className="text-sm font-medium text-primary" style={{ display: 'block' }}>Use Smart Focus</span>
                      <span className="text-xs text-tertiary">Focus on the most important part of the image.</span>
                    </div>
                  </label>
                  <label style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start', cursor: 'pointer' }}>
                    <input className="checkbox" type="checkbox" checked={el.contain || false}
                      onChange={e => upd({ contain: e.target.checked })} />
                    <div>
                      <span className="text-sm font-medium text-primary" style={{ display: 'block' }}>Contain image in bounding box</span>
                      <span className="text-xs text-tertiary">Fit the image inside the bounding box or zoom to fill.</span>
                    </div>
                  </label>
                </Section>

                {/* Foreground & Background */}
                <Section title="Foreground & Background" subtitle="Control other design properties such as background and highlighting.">
                  <div className="form-grid-2">
                    <ColorField label="Background Color" value={el.backgroundColor || ''} onChange={v => upd({ backgroundColor: v })} />
                    <div>
                      <SliderField label="Background Opacity" value={el.backgroundOpacity ?? 1}
                        onChange={v => upd({ backgroundOpacity: v })} display={`${Math.round((el.backgroundOpacity ?? 1) * 100)}%`} />
                    </div>
                  </div>
                  <div className="form-grid-2" style={{ marginTop: 'var(--space-3)' }}>
                    <ColorField label="Foreground Color" value={el.foregroundColor || ''} onChange={v => upd({ foregroundColor: v })} />
                    <div>
                      <SliderField label="Foreground Opacity" value={el.foregroundOpacity ?? 0}
                        onChange={v => upd({ foregroundOpacity: v })} display={`${Math.round((el.foregroundOpacity ?? 0) * 100)}%`} />
                    </div>
                  </div>
                </Section>
              </>
            )}

            {/* ── TEXT PROPERTIES ── */}
            {el.type === 'text' && (
              <>
                {/* Text Content */}
                <Section title="Text Content">
                  <textarea className="textarea" rows={3} value={el.text || ''}
                    onChange={e => upd({ text: e.target.value })} />
                </Section>

                {/* Font */}
                <Section title="Font">
                  <div style={{ background: 'var(--color-bg-input)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: 'var(--space-3)', textAlign: 'center', marginBottom: 'var(--space-3)' }}>
                    <div style={{ fontSize: 32, fontFamily: el.fontName || el.fontFamily, color: 'var(--color-text-primary)', marginBottom: 'var(--space-2)' }}>Aa</div>
                    <div className="text-xs text-tertiary mb-2">{el.fontName || 'Inter'}</div>
                    <button className="text-xs font-medium" style={{ color: 'var(--color-primary)', cursor: 'pointer', background: 'none', border: 'none' }}
                      onClick={() => useEditorStore.getState().openLibrary('font')}>choose font</button>
                  </div>
                  <NumField label="Font Size" value={el.fontSize || 32} onChange={v => upd({ fontSize: v })} min={1} suffix="px" />
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <ColorField label="Text Color" value={el.textColor || '#FFFFFF'} onChange={v => upd({ textColor: v })} />
                  </div>
                </Section>

                {/* Fill Text Box */}
                <Section title="Fill text box">
                  <label style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start', cursor: 'pointer' }}>
                    <input className="checkbox" type="checkbox" checked={el.fillTextBox || false}
                      onChange={e => upd({ fillTextBox: e.target.checked })} />
                    <div>
                      <span className="text-sm font-medium text-primary" style={{ display: 'block' }}>Fill text box</span>
                      <span className="text-xs text-tertiary">Always try to fill the text box container.</span>
                    </div>
                  </label>
                  <div className="form-grid-2" style={{ marginTop: 'var(--space-3)' }}>
                    <NumField label="Min Size" value={el.minFontSize || 8} onChange={v => upd({ minFontSize: v })} min={1} disabled={!el.fillTextBox} />
                    <NumField label="Max Size" value={el.maxFontSize || 120} onChange={v => upd({ maxFontSize: v })} min={1} disabled={!el.fillTextBox} />
                  </div>
                </Section>

                {/* Spacing */}
                <Section title="Spacing">
                  <div>
                    <SliderField label="Letter Spacing" value={el.letterSpacing || 0} onChange={v => upd({ letterSpacing: v })} min={-5} max={20} step={0.5} display={`${el.letterSpacing || 0}`} />
                    <button className="text-xs font-medium" style={{ color: 'var(--color-primary)', cursor: 'pointer', background: 'none', border: 'none', padding: 0, marginTop: 2 }}
                      onClick={() => upd({ letterSpacing: 0 })}>reset</button>
                  </div>
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <SliderField label="Line Spacing" value={el.lineSpacing || 1.2} onChange={v => upd({ lineSpacing: v })} min={0.5} max={4} step={0.1} display={`${(el.lineSpacing || 1.2).toFixed(1)}`} />
                    <button className="text-xs font-medium" style={{ color: 'var(--color-primary)', cursor: 'pointer', background: 'none', border: 'none', padding: 0, marginTop: 2 }}
                      onClick={() => upd({ lineSpacing: 1.2 })}>reset</button>
                  </div>
                </Section>

                {/* Alignment */}
                <Section title="Alignment">
                  <div className="form-grid-2">
                    <div>
                      <label className="label">Horizontal</label>
                      <div style={{ display: 'flex', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
                        {(['left', 'center', 'right'] as const).map(align => (
                          <button key={align} className="btn-icon"
                            style={{
                              flex: 1, borderRadius: 0,
                              background: el.horizontalAlign === align ? 'var(--color-primary-subtle)' : undefined,
                              color: el.horizontalAlign === align ? 'var(--color-primary)' : undefined,
                            }}
                            onClick={() => upd({ horizontalAlign: align as HorizontalAlign })}
                          >
                            {align === 'left' && <AlignLeft size={14} />}
                            {align === 'center' && <AlignCenter size={14} />}
                            {align === 'right' && <AlignRight size={14} />}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="label">Vertical</label>
                      <select className="select" value={el.verticalAlign || 'middle'}
                        onChange={e => upd({ verticalAlign: e.target.value as VerticalAlign })}>
                        <option value="top">Top</option>
                        <option value="middle">Middle</option>
                        <option value="bottom">Bottom</option>
                      </select>
                    </div>
                  </div>
                </Section>

                {/* Background */}
                <Section title="Background" subtitle="Control other design properties such as background and highlighting.">
                  <ColorField label="Background Color" value={el.textBackgroundColor || ''} onChange={v => upd({ textBackgroundColor: v })} />
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <SliderField label="Background Height" value={el.textBackgroundHeight || 0}
                      onChange={v => upd({ textBackgroundHeight: v })} min={0} max={200} step={1} display={`${el.textBackgroundHeight || 0}`} />
                  </div>
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <SliderField label="Background Padding" value={el.textBackgroundPadding || 0}
                      onChange={v => upd({ textBackgroundPadding: v })} min={0} max={100} step={1} display={`${el.textBackgroundPadding || 0}`} />
                  </div>
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <ColorField label="Highlight Color" value={el.highlightColor || ''} onChange={v => upd({ highlightColor: v })} />
                  </div>
                </Section>
              </>
            )}

            {/* ── RECTANGLE PROPERTIES ── */}
            {el.type === 'rectangle' && (
              <>
                <Section title="Fill">
                  <ColorField label="Fill Color" value={el.rectFillColor || '#4F6BF6'} onChange={v => upd({ rectFillColor: v })} />
                </Section>

                <Section title="Stroke">
                  <ColorField label="Stroke Color" value={el.strokeColor || ''} onChange={v => upd({ strokeColor: v })} />
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <SliderField label="Stroke Width" value={el.strokeWidth || 0} onChange={v => upd({ strokeWidth: v })} min={0} max={20} step={1} display={`${el.strokeWidth || 0}`} />
                  </div>
                </Section>
              </>
            )}

            {/* ── VISIBILITY (all types) ── */}
            <Section title="Visibility" subtitle="Set your element's opacity and visibility.">
              <SliderField label="Element Opacity" value={el.opacity} onChange={v => upd({ opacity: v })} display={`${Math.round(el.opacity * 100)}%`} />
              <label style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start', cursor: 'pointer', marginTop: 'var(--space-3)' }}>
                <input className="checkbox" type="checkbox" checked={el.defaultVisible !== false}
                  onChange={e => upd({ defaultVisible: e.target.checked })} />
                <div>
                  <span className="text-sm font-medium text-primary" style={{ display: 'block' }}>Default Visibility</span>
                  <span className="text-xs text-tertiary">Element defaults to being <strong>visible</strong>.</span>
                </div>
              </label>
            </Section>
          </div>
        </>
      ) : (
        /* ═══ TEMPLATE SETTINGS (no element selected) ═══ */
        <>
          <div className="panel-header">
            <div className="panel-title">Template</div>
            <div className="panel-subtitle">Set your template's API name and background properties.</div>
          </div>
          <div className="panel-body">
            <div className="panel-section">
              <label className="label">API Name</label>
              <input className="input input-mono" value={currentTemplate.settings.apiName}
                onChange={e => updateSettings('apiName', e.target.value)} />
            </div>

            <div className="panel-section">
              <label className="label">Background Color</label>
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <input className="color-input" type="color" value={currentTemplate.settings.backgroundColor}
                  onChange={e => updateSettings('backgroundColor', e.target.value)} />
                <input className="input input-mono" value={currentTemplate.settings.backgroundColor}
                  onChange={e => updateSettings('backgroundColor', e.target.value)}
                  style={{ textTransform: 'uppercase' }} />
              </div>
            </div>

            <div className="panel-section">
              <SliderField label="Background Opacity" value={currentTemplate.settings.backgroundOpacity}
                onChange={v => updateSettings('backgroundOpacity', v)}
                display={`${Math.round(currentTemplate.settings.backgroundOpacity * 100)}%`} />
            </div>

            <div className="panel-section">
              <label style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start', cursor: 'pointer' }}>
                <input className="checkbox" type="checkbox" checked={currentTemplate.settings.clipElements}
                  onChange={e => updateSettings('clipElements', e.target.checked)} />
                <div>
                  <span className="text-sm font-medium text-primary" style={{ display: 'block' }}>Toggle element clipping</span>
                  <span className="text-xs text-tertiary">Show overlap outside of the canvas bounds.</span>
                </div>
              </label>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
