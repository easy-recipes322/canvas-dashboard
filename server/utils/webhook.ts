import dns from 'dns/promises';
import net from 'net';

export const DEFAULT_WEBHOOK_TIMEOUT_MS = 10_000;

export interface BatchWebhookPayload {
  event: 'render.batch.finished';
  batchId: string;
  templateId: string;
  status: 'completed' | 'partial' | 'failed';
  total: number;
  completed: number;
  failed: number;
  imageUrls: string[];
  items: Array<{
    index: number;
    status: string;
    imageUrl: string | null;
    error: string | null;
  }>;
  completedAt: string;
}

export type WebhookSender = (webhookUrl: string, payload: BatchWebhookPayload) => Promise<void>;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  const version = net.isIP(clean);
  if (version === 4) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (version === 6) {
    if (clean === '::1' || clean === '::') return true;
    // IPv4-mapped IPv6 (e.g., ::ffff:127.0.0.1 or Node URL-normalized ::ffff:7f00:1)
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrReservedIpv4(mapped);
      }
      const hexParts = mapped.split(':');
      if (hexParts.length === 2 && hexParts.every((p) => /^[0-9a-f]{1,4}$/.test(p))) {
        const hi = Number.parseInt(hexParts[0], 16);
        const lo = Number.parseInt(hexParts[1], 16);
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIpv4(ipv4);
      }
      return true;
    }
    // Unique local (fc00::/7) and link-local (fe80::/10)
    if (/^(fc|fd|fe[89ab])/.test(clean)) return true;
    return false;
  }
  return true;
}

/**
 * Validates that a user-supplied webhook URL uses http(s) and does not point to
 * loopback, private LAN, link-local, or cloud metadata addresses.
 */
export function validateWebhookUrl(rawUrl: string): { valid: true; url: string } | { valid: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'webhookUrl must be a non-empty URL' };
  }
  if (trimmed.length > 2048) {
    return { valid: false, error: 'webhookUrl is too long' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'webhookUrl must be a valid URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'webhookUrl must use http or https protocol' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'webhookUrl must not include embedded credentials' };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return { valid: false, error: 'webhookUrl cannot target local or internal hosts' };
  }

  if (net.isIP(hostname) !== 0 && isPrivateOrReservedIp(hostname)) {
    return { valid: false, error: 'webhookUrl cannot target private, loopback, or link-local IP addresses' };
  }

  return { valid: true, url: parsed.toString() };
}

/**
 * Sends a single JSON POST notification to a validated webhook URL with a strict
 * 10-second timeout, DNS private-IP check, and no-redirect policy so a slow or
 * malicious webhook can never block the server or reach internal services.
 */
export async function sendBatchWebhook(
  webhookUrl: string,
  payload: BatchWebhookPayload,
  options: { timeoutMs?: number; skipDnsCheck?: boolean; fetchImpl?: typeof fetch } = {}
): Promise<void> {
  const checked = validateWebhookUrl(webhookUrl);
  if (!checked.valid) {
    return;
  }

  const parsed = new URL(checked.url);
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');

  if (!options.skipDnsCheck && net.isIP(hostname) === 0) {
    try {
      const addresses = await dns.lookup(hostname, { all: true });
      if (!addresses.length || addresses.some((a) => isPrivateOrReservedIp(a.address))) {
        console.warn('Skipped batch webhook: hostname resolved to a private or reserved address');
        return;
      }
    } catch {
      console.warn('Skipped batch webhook: DNS lookup failed');
      return;
    }
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_WEBHOOK_TIMEOUT_MS;
  const fetchFn = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    await fetchFn(checked.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Canvas-Dashboard-Webhook/1.0',
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: controller.signal,
    });
  } catch (err: any) {
    const reason = err?.name === 'AbortError' ? `timed out after ${timeoutMs}ms` : err?.message || 'network error';
    console.warn(`Batch webhook delivery failed for batch ${payload.batchId}: ${reason}`);
  } finally {
    clearTimeout(timer);
  }
}
