import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Layout, Image as ImageIcon, Sparkles, LogOut, ExternalLink, Key } from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';

interface SidebarProps {
  onOpenLibrary?: () => void;
  onOpenApiKey?: () => void;
}

export function Sidebar({ onOpenLibrary, onOpenApiKey }: SidebarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const isActive = (path: string) => location.pathname === path || location.pathname.startsWith(`${path}/`);

  const handleSignOut = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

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
          {onOpenApiKey && (
            <button
              className="sidebar-link"
              style={{ width: '100%', textAlign: 'left' }}
              onClick={onOpenApiKey}
            >
              <Key size={18} />
              <span>API Key &amp; Settings</span>
            </button>
          )}
        </nav>
      </div>

      {/* Footer */}
      <div style={{ padding: 'var(--space-4)', borderTop: '1px solid var(--color-border)' }}>
        {user && (
          <div className="sidebar-user-info" title={user.email}>
            <div className="sidebar-user-email truncate">{user.email}</div>
            <span className={`role-badge role-badge--${user.role}`}>{user.role}</span>
          </div>
        )}
        <a href="https://github.com" target="_blank" rel="noopener noreferrer" className="sidebar-link">
          <ExternalLink size={16} />
          <span style={{ fontSize: 'var(--text-xs)' }}>Documentation</span>
        </a>
        <button
          type="button"
          className="sidebar-link"
          style={{ width: '100%', textAlign: 'left', marginTop: '2px' }}
          onClick={handleSignOut}
        >
          <LogOut size={16} />
          <span style={{ fontSize: 'var(--text-xs)' }}>Sign out</span>
        </button>
      </div>
    </div>
  );
}
