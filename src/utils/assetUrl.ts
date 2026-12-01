/**
 * Normalizes asset, image, font, and render URLs to relative paths so they work
 * consistently behind Nginx, Cloudflare, and local dev without hardcoded localhost origins.
 */
export function resolveAssetUrl(url?: string | null): string {
  if (!url) return '';
  const raw = url.trim();
  if (!raw) return '';

  if (raw.startsWith('data:') || raw.startsWith('blob:')) {
    return raw;
  }

  // Strip hardcoded localhost / 127.0.0.1 / 0.0.0.0 origin prefixes
  const localOriginMatch = raw.match(
    /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?(\/.*)$/i
  );
  if (localOriginMatch) {
    const localPath = localOriginMatch[1];
    if (localPath.startsWith('/api/uploads/')) {
      return localPath.replace(/^\/api/, '');
    }
    return localPath;
  }

  // Ensure relative upload/render paths have a leading slash
  if (raw.startsWith('uploads/') || raw.startsWith('renders/')) {
    return `/${raw}`;
  }
  if (raw.startsWith('api/uploads/')) {
    return `/${raw.slice(4)}`;
  }

  return raw;
}
