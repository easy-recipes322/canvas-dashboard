const loadedFonts = new Map<string, Promise<void>>();

export function ensureFontLoaded(fontName: string, fontUrl: string): Promise<void> {
  const key = `${fontName}::${fontUrl}`;
  if (loadedFonts.has(key)) return loadedFonts.get(key)!;

  const promise = (async () => {
    try {
      const font = new FontFace(fontName, `url(${fontUrl})`);
      const loaded = await font.load();
      document.fonts.add(loaded);
      await document.fonts.ready;
    } catch (err) {
      console.error(`Failed to load font ${fontName} from ${fontUrl}`, err);
    }
  })();

  loadedFonts.set(key, promise);
  return promise;
}
