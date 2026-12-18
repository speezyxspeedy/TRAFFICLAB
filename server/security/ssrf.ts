import dns from 'node:dns/promises';
import net from 'node:net';
import { SENSITIVE_HEADER_NAMES } from '../core/config.js';

export class SsrfProtectionError extends Error {
  public readonly reason: string;
  constructor(message: string, reason = 'SSRF_BLOCKED') {
    super(message);
    this.name = 'SsrfProtectionError';
    this.reason = reason;
  }
}

export interface SsrfPolicyOptions {
  blockPrivateNetworks: boolean;
  approvedHosts?: string[];
}

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function isIpv4InCidr(ip: string, cidrBase: string, prefixLen: number): boolean {
  const ipInt = ipv4ToInt(ip);
  const baseInt = ipv4ToInt(cidrBase);
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

/**
 * Unconditionally blocked metadata and link-local ranges (never allowed even with overrides).
 */
export function isCloudMetadataOrLinkLocalIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (net.isIPv4(normalized)) {
    return (
      isIpv4InCidr(normalized, '169.254.0.0', 16) || // Link-local / Cloud metadata (AWS, GCP, Azure)
      isIpv4InCidr(normalized, '0.0.0.0', 8)
    );
  }
  if (net.isIPv6(normalized)) {
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIPv4(mapped)) return isCloudMetadataOrLinkLocalIp(mapped);
    }
    // fe80::/10 link-local, :: unspecified
    return normalized === '::' || normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb');
  }
  return true;
}

/**
 * Checks whether an IPv4 or IPv6 address belongs to loopback, private, CGNAT, multicast, or reserved networks.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase();

  if (net.isIPv4(normalized)) {
    const blockedCidrs: Array<[string, number]> = [
      ['0.0.0.0', 8],       // "This" network
      ['10.0.0.0', 8],      // RFC 1918 private
      ['100.64.0.0', 10],   // Carrier-grade NAT
      ['127.0.0.0', 8],     // Loopback
      ['169.254.0.0', 16],  // Link-local / Cloud metadata
      ['172.16.0.0', 12],   // RFC 1918 private
      ['192.0.0.0', 24],    // IETF protocol assignments
      ['192.0.2.0', 24],    // TEST-NET-1
      ['192.168.0.0', 16],  // RFC 1918 private
      ['198.18.0.0', 15],   // Benchmarking
      ['198.51.100.0', 24], // TEST-NET-2
      ['203.0.113.0', 24],  // TEST-NET-3
      ['224.0.0.0', 4],     // Multicast
      ['240.0.0.0', 4],     // Reserved / Broadcast
    ];
    return blockedCidrs.some(([base, prefix]) => isIpv4InCidr(normalized, base, prefix));
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIPv4(mapped)) {
        return isPrivateOrReservedIp(mapped);
      }
      // Check hex-encoded IPv4 in ::ffff:7f00:1 etc.
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const high = parseInt(hexParts[0], 16);
        const low = parseInt(hexParts[1], 16);
        if (!Number.isNaN(high) && !Number.isNaN(low)) {
          const ipv4 = `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
          return isPrivateOrReservedIp(ipv4);
        }
      }
      return true;
    }
    // Unique local addresses fc00::/7 (fc.. or fd..)
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    // Link-local fe80::/10
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) return true;
    // Multicast ff00::/8
    if (normalized.startsWith('ff')) return true;
    return false;
  }

  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
]);

export function isBlockedHostnameSyntax(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  if (!lower) return true;
  if (BLOCKED_HOSTNAMES.has(lower)) return true;
  if (lower.endsWith('.localhost') || lower.endsWith('.local') || lower.endsWith('.internal')) return true;
  return false;
}

/**
 * Validates a target URL and resolves its DNS addresses to ensure no SSRF into localhost,
 * private networks, link-local, or cloud metadata endpoints occurs.
 */
export async function validateTargetUrl(
  rawUrl: string,
  policy: SsrfPolicyOptions = { blockPrivateNetworks: true, approvedHosts: [] },
  dnsResolver: (hostname: string) => Promise<Array<{ address: string; family: number }>> = (h) =>
    dns.lookup(h, { all: true })
): Promise<{ parsedUrl: URL; resolvedIps: string[] }> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl.trim());
  } catch {
    throw new SsrfProtectionError(`Invalid URL syntax: "${rawUrl}"`, 'INVALID_URL');
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new SsrfProtectionError(
      `Unsupported URL scheme "${parsedUrl.protocol}". Only http:// and https:// are permitted.`,
      'INVALID_SCHEME'
    );
  }

  if (parsedUrl.username || parsedUrl.password) {
    throw new SsrfProtectionError(
      'Embedded credentials in URLs are blocked for security. Use explicit request headers instead.',
      'EMBEDDED_CREDENTIALS'
    );
  }

  const hostname = parsedUrl.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const approvedSet = new Set((policy.approvedHosts ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean));
  const isExplicitlyApproved = approvedSet.has(hostname) || approvedSet.has(parsedUrl.host.toLowerCase());

  if (isBlockedHostnameSyntax(hostname) && (!isExplicitlyApproved || policy.blockPrivateNetworks)) {
    throw new SsrfProtectionError(
      `Blocked target host "${hostname}": loopback, local, and cloud metadata hosts are restricted.`,
      'BLOCKED_HOST'
    );
  }

  // Direct IP literal check
  if (net.isIP(hostname)) {
    if (isCloudMetadataOrLinkLocalIp(hostname)) {
      throw new SsrfProtectionError(
        `Blocked IP "${hostname}": link-local and cloud metadata addresses are unconditionally prohibited.`,
        'BLOCKED_METADATA_IP'
      );
    }
    if (policy.blockPrivateNetworks && isPrivateOrReservedIp(hostname) && !isExplicitlyApproved) {
      throw new SsrfProtectionError(
        `Blocked private/reserved IP "${hostname}" by SSRF protection policy.`,
        'BLOCKED_PRIVATE_IP'
      );
    }
    return { parsedUrl, resolvedIps: [hostname] };
  }

  // Resolve DNS records and validate every resolved IP
  let records: Array<{ address: string; family: number }>;
  try {
    records = await dnsResolver(hostname);
  } catch (err) {
    throw new SsrfProtectionError(
      `DNS resolution failed for "${hostname}": ${err instanceof Error ? err.message : 'Unknown error'}`,
      'DNS_RESOLUTION_FAILED'
    );
  }

  if (!records || records.length === 0) {
    throw new SsrfProtectionError(`No DNS records resolved for "${hostname}".`, 'DNS_EMPTY');
  }

  const resolvedIps = records.map((r) => r.address);
  for (const ip of resolvedIps) {
    if (isCloudMetadataOrLinkLocalIp(ip)) {
      throw new SsrfProtectionError(
        `Host "${hostname}" resolved to restricted link-local/metadata IP "${ip}".`,
        'BLOCKED_METADATA_IP'
      );
    }
    if (policy.blockPrivateNetworks && isPrivateOrReservedIp(ip) && !isExplicitlyApproved) {
      throw new SsrfProtectionError(
        `Host "${hostname}" resolved to private/loopback IP "${ip}", which is blocked by SSRF policy.`,
        'BLOCKED_PRIVATE_IP'
      );
    }
  }

  return { parsedUrl, resolvedIps };
}

/**
 * Redacts sensitive header values before persisting or displaying logs.
 */
export function redactHeaders(
  headers: Record<string, string>,
  enabled = true
): Record<string, string> {
  if (!enabled) return { ...headers };
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (SENSITIVE_HEADER_NAMES.has(key.toLowerCase())) {
      sanitized[key] = value ? '[REDACTED]' : '';
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

/**
 * Strips captured authentication secrets from imported headers and reports count stripped.
 */
export function stripCapturedSecrets(
  headers: Array<{ key: string; value: string; enabled: boolean }>
): { cleaned: Array<{ key: string; value: string; enabled: boolean }>; strippedCount: number } {
  let strippedCount = 0;
  const cleaned = headers.map((h) => {
    if (SENSITIVE_HEADER_NAMES.has(h.key.trim().toLowerCase()) && h.value.trim() !== '') {
      strippedCount += 1;
      return {
        key: h.key,
        value: '',
        enabled: false,
      };
    }
    return h;
  });
  return { cleaned, strippedCount };
}
