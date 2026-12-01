import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { UPLOADS_DIR, normalizeAssetUrl } from './paths.js';

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
  'image/x-icon': '.ico',
  'font/ttf': '.ttf',
  'application/x-font-ttf': '.ttf',
  'font/sfnt': '.ttf',
  'font/otf': '.otf',
  'application/x-font-opentype': '.otf',
  'font/woff': '.woff',
  'application/font-woff': '.woff',
  'font/woff2': '.woff2',
  'application/font-woff2': '.woff2',
};

const DATA_URI_REGEX = /^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/;

export interface ExtractedUpload {
  url: string;
  filename: string;
  filePath: string;
  mimeType: string;
  sizeBytes: number;
}

export function isBase64DataUri(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('data:') && DATA_URI_REGEX.test(value.trim());
}

/**
 * Decodes a base64 data URI and writes it atomically to `uploadsDir`,
 * verifying the written file exists with the exact expected byte size.
 * Uses a content hash so identical embedded assets are deduplicated across templates.
 */
export function extractDataUriToUploadFile(
  dataUri: string,
  uploadsDir: string = UPLOADS_DIR,
  prefix: string = 'media',
  userSubdir?: string
): ExtractedUpload | null {
  if (typeof dataUri !== 'string') return null;
  const trimmed = dataUri.trim();
  const match = trimmed.match(DATA_URI_REGEX);
  if (!match) return null;

  const mimeType = match[1].toLowerCase();
  const ext = MIME_TO_EXT[mimeType];
  if (!ext) return null;

  const base64Payload = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Payload, 'base64');
  if (buffer.length === 0) return null;

  const safeSubdir = userSubdir ? userSubdir.replace(/[^a-zA-Z0-9_-]/g, '') : '';
  const baseDir = path.resolve(uploadsDir);
  const targetDir = safeSubdir ? path.resolve(baseDir, safeSubdir) : baseDir;
  if (safeSubdir && !targetDir.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid upload directory');
  }

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 20);
  const filename = `${prefix}-${hash}${ext}`;
  const finalPath = path.resolve(targetDir, filename);
  if (!finalPath.startsWith(targetDir + path.sep)) {
    throw new Error('Invalid upload file path');
  }

  // Only write if not already present with matching byte length
  let alreadyValid = false;
  if (fs.existsSync(finalPath)) {
    try {
      const stat = fs.statSync(finalPath);
      if (stat.isFile() && stat.size === buffer.length) {
        alreadyValid = true;
      }
    } catch {
      alreadyValid = false;
    }
  }

  if (!alreadyValid) {
    const tmpPath = path.join(
      targetDir,
      `.${filename}.${process.pid}.${Date.now()}.tmp`
    );
    try {
      fs.writeFileSync(tmpPath, buffer);
      const tmpStat = fs.statSync(tmpPath);
      if (!tmpStat.isFile() || tmpStat.size !== buffer.length) {
        throw new Error(`Written file size mismatch for ${filename}`);
      }
      fs.renameSync(tmpPath, finalPath);
    } catch (err) {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
      throw err;
    }
  }

  // Final verification on disk before callers ever replace the DB value
  const verifiedStat = fs.statSync(finalPath);
  if (!verifiedStat.isFile() || verifiedStat.size !== buffer.length) {
    throw new Error(`Failed to verify upload file on disk: ${finalPath}`);
  }

  const relativeFilename = safeSubdir ? `${safeSubdir}/${filename}` : filename;
  return {
    url: `/uploads/${relativeFilename}`,
    filename: relativeFilename,
    filePath: finalPath,
    mimeType,
    sizeBytes: buffer.length,
  };
}

export interface ExternalizeResult<T> {
  elements?: T[];
  thumbnailUrl?: string | null;
  extractedFiles: ExtractedUpload[];
  changed: boolean;
}

/**
 * Extracts any embedded `data:image/...` or `data:font/...` base64 strings from
 * a template's `thumbnailUrl` and `elements` into `uploadsDir` (optionally scoped
 * inside a user-specific subfolder), replacing them with relative `/uploads/...` URLs.
 */
export function externalizeTemplateMedia<T extends Record<string, any>>(
  input: {
    elements?: T[];
    thumbnailUrl?: string | null;
    existingThumbnailUrl?: string | null;
  },
  uploadsDir: string = UPLOADS_DIR,
  userSubdir?: string
): ExternalizeResult<T> {
  const extractedFiles: ExtractedUpload[] = [];
  let changed = false;

  let nextThumbnailUrl = input.thumbnailUrl;
  if (typeof nextThumbnailUrl === 'string' && nextThumbnailUrl.trim()) {
    if (isBase64DataUri(nextThumbnailUrl)) {
      const extracted = extractDataUriToUploadFile(nextThumbnailUrl, uploadsDir, 'thumb', userSubdir);
      if (extracted) {
        nextThumbnailUrl = extracted.url;
        extractedFiles.push(extracted);
        changed = true;
      }
    } else {
      const normalized = normalizeAssetUrl(nextThumbnailUrl);
      if (normalized !== nextThumbnailUrl) {
        nextThumbnailUrl = normalized;
        changed = true;
      }
    }
  }

  let nextElements: T[] | undefined = undefined;
  let firstImageSrc: string | null = null;

  if (Array.isArray(input.elements)) {
    nextElements = input.elements.map((el) => {
      if (!el || typeof el !== 'object') return el;
      const copy: Record<string, any> = { ...el };

      if (typeof copy.src === 'string' && copy.src.trim()) {
        if (isBase64DataUri(copy.src)) {
          const extracted = extractDataUriToUploadFile(copy.src, uploadsDir, 'img', userSubdir);
          if (extracted) {
            copy.src = extracted.url;
            extractedFiles.push(extracted);
            changed = true;
          }
        } else {
          const normalized = normalizeAssetUrl(copy.src);
          if (normalized !== copy.src) {
            copy.src = normalized;
            changed = true;
          }
        }

        if (!firstImageSrc && copy.type === 'image' && typeof copy.src === 'string' && !copy.src.startsWith('data:')) {
          firstImageSrc = copy.src;
        }
      }

      if (typeof copy.fontUrl === 'string' && copy.fontUrl.trim()) {
        if (isBase64DataUri(copy.fontUrl)) {
          const extracted = extractDataUriToUploadFile(copy.fontUrl, uploadsDir, 'font', userSubdir);
          if (extracted) {
            copy.fontUrl = extracted.url;
            extractedFiles.push(extracted);
            changed = true;
          }
        } else {
          const normalized = normalizeAssetUrl(copy.fontUrl);
          if (normalized !== copy.fontUrl) {
            copy.fontUrl = normalized;
            changed = true;
          }
        }
      }

      return copy as T;
    });
  }

  // If no explicit thumbnailUrl exists yet, populate it from the first image element
  // so GET /api/templates can show card thumbnails without querying heavy `elements`.
  const effectiveExistingThumb =
    typeof nextThumbnailUrl === 'string' && nextThumbnailUrl.trim()
      ? nextThumbnailUrl
      : typeof input.existingThumbnailUrl === 'string' && input.existingThumbnailUrl.trim()
        ? input.existingThumbnailUrl
        : null;

  if (!effectiveExistingThumb && firstImageSrc) {
    nextThumbnailUrl = firstImageSrc;
    changed = true;
  }

  return {
    elements: nextElements,
    thumbnailUrl: nextThumbnailUrl,
    extractedFiles,
    changed,
  };
}
