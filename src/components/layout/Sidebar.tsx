import { Link, useLocation } from 'react-router-dom';
import { Layout, Image as ImageIcon, Sparkles, LogOut, ExternalLink } from 'lucide-react';

interface SidebarProps {
  onOpenLibrary?: () => void;
}

export function Sidebar({ onOpenLibrary }: SidebarProps) {
  const location = useLocation();
  const isActive = (path: string) => location.pathname === path || location.pathname.startsWith(`${path}/`);

  return (
    <div className="sidebar">
      {/* Logo */}
      <Link to="/" className="sidebar-logo">
        <div className="sidebar-logo-icon">C</div>
        <span className="sidebar-logo-text">Canvas</span>
      </Link>

      {/* Canvas Section */}
      <div style={{ flex: 1, overflowY: 'auto' }}>
        <div className="sidebar-section-label">Canvas</div>
        <nav className="sidebar-nav">
          <Link to="/" className={`sidebar-link ${isActive('/') && !location.pathname.includes('/editor') ? 'active' : ''}`}>
            <Layout size={18} />
            <span>Templates</span>
          </Link>
          <button className="sidebar-link" style={{ width: '100%', textAlign: 'left' }}>
            <Sparkles size={18} />
            <span>Template Library</span>
          </button>
        </nav>

        <div className="sidebar-section-label" style={{ marginTop: 'var(--space-6)' }}>Assets</div>
        <nav className="sidebar-nav">
          <button
            className="sidebar-link"
            style={{ width: '100%', textAlign: 'left' }}
            onClick={onOpenLibrary}
          >
            <ImageIcon size={18} />
            <span>Library</span>
          </button>
        </nav>
      </div>

      {/* Footer */}
      <div style={{ padding: 'var(--space-4)', borderTop: '1px solid var(--color-border)' }}>
        <a href="https://github.com" target="_blank" rel="noopener noreferrer" className="sidebar-link">
          <ExternalLink size={16} />
          <span style={{ fontSize: 'var(--text-xs)' }}>Documentation</span>
        </a>
        <button className="sidebar-link" style={{ width: '100%', textAlign: 'left', marginTop: '2px' }}>
          <LogOut size={16} />
          <span style={{ fontSize: 'var(--text-xs)' }}>Sign out</span>
        </button>
      </div>
    </div>
  );
}
