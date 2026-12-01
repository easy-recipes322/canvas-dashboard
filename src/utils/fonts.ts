import { resolveAssetUrl } from './assetUrl';

const loadedFonts = new Map<string, Promise<void>>();

export function ensureFontLoaded(fontName: string, fontUrl: string): Promise<void> {
  const resolvedUrl = resolveAssetUrl(fontUrl);
  if (!fontName || !resolvedUrl) return Promise.resolve();

  const key = `${fontName}::${resolvedUrl}`;
  if (loadedFonts.has(key)) return loadedFonts.get(key)!;

  const promise = (async () => {
    try {
      const safeUrl = resolvedUrl.startsWith('data:') ? resolvedUrl : encodeURI(resolvedUrl);
      const font = new FontFace(fontName, `url("${safeUrl}")`);
      const loaded = await font.load();
      document.fonts.add(loaded);
      await document.fonts.ready;
    } catch (err) {
      loadedFonts.delete(key);
      console.error(`Failed to load font ${fontName} from ${resolvedUrl}`, err);
    }
  })();

  loadedFonts.set(key, promise);
  return promise;
}
