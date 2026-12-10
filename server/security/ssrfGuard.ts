import net from 'node:net';
import dns from 'node:dns';
import { URL } from 'node:url';

/**
 * SSRF (Server-Side Request Forgery) defence.
 *
 * Two layers:
 *  1. `isSafeUpstreamUrl()` – fast synchronous URL check (protocol, hostname, IP literal, port).
 *  2. `safeLookup()` – DNS lookup that refuses private/reserved results. Plugged into every
 *     outbound HTTP agent (see safeHttp.ts) so DNS-rebinding and "public name -> private IP"
 *     tricks are blocked at connect time.
 */

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata',
  'instance-data',
  'kube-dns',
  'kubernetes.default',
  'kubernetes.default.svc',
]);

const BLOCKED_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.lan',
  '.home',
  '.corp',
  '.intranet',
  '.invalid',
  '.test',
  '.localdomain',
];

/** Ports of common internal services; blocked even on public hosts. */
const BLOCKED_PORTS = new Set([
  22, 23, 25, 53, 110, 135, 139, 445, 1433, 1521, 2375, 2376, 3000, 3306, 5000, 5432, 6379, 8080,
  8443, 9000, 9200, 27017,
]);

function parseIPv4(ip: string): [number, number, number, number] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  return parts as [number, number, number, number];
}

function isPrivateIPv4Parts([a, b, c]: number[]): boolean {
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local + cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF protocol + TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

/** Expand any valid IPv6 text form into eight 16-bit groups. */
function parseIPv6(ip: string): number[] | null {
  if (!net.isIPv6(ip)) return null;
  let addr = ip;
  const zone = addr.indexOf('%');
  if (zone !== -1) addr = addr.slice(0, zone);

  // Embedded dotted IPv4 tail (e.g. ::ffff:127.0.0.1)
  const lastColon = addr.lastIndexOf(':');
  const tail = addr.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseIPv4(tail);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 0) return null;
  const groups = [...head, ...(halves.length === 2 ? Array(missing).fill('0') : []), ...rest];
  if (groups.length !== 8) return null;
  const nums = groups.map((g) => Number.parseInt(g, 16));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return null;
  return nums;
}

/**
 * True when `ip` is a private, loopback, link-local, multicast, reserved or otherwise
 * non-public address. Fails closed: anything that is not a valid IP literal returns true.
 */
export function isPrivateIp(ip: string): boolean {
  if (!ip || typeof ip !== 'string') return true;
  const clean = ip.replace(/^\[|\]$/g, '').trim().toLowerCase();

  const v4 = parseIPv4(clean);
  if (v4) return isPrivateIPv4Parts(v4);

  const g = parseIPv6(clean);
  if (!g) return true;

  const allZero = (from: number, to: number) => g.slice(from, to).every((n) => n === 0);
  const embeddedV4 = (hi: number, lo: number) => [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff];

  if (allZero(0, 7) && (g[7] === 0 || g[7] === 1)) return true; // :: and ::1
  if (allZero(0, 5) && g[5] === 0xffff) return isPrivateIPv4Parts(embeddedV4(g[6], g[7])); // ::ffff:a.b.c.d
  if (allZero(0, 6)) return isPrivateIPv4Parts(embeddedV4(g[6], g[7])); // deprecated ::a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b) {
    // NAT64 64:ff9b::/96 maps to an IPv4 address; 64:ff9b:1::/48 is local-use
    if (g[2] === 1) return true;
    return isPrivateIPv4Parts(embeddedV4(g[6], g[7]));
  }
  if (g[0] === 0x2002) return isPrivateIPv4Parts(embeddedV4(g[1], g[2])); // 6to4
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
  if (g[0] === 0x100 && allZero(1, 4)) return true; // discard-only 100::/64
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((g[0] & 0xffc0) === 0xfec0) return true; // deprecated site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

/**
 * Fast synchronous safety check for URLs that the server is about to fetch on behalf of a user.
 * Does NOT resolve DNS – pair it with `safeLookup` (via the shared agents) for that.
 */
export function isSafeUpstreamUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;

  // Strip IPv6 brackets and the trailing dot of fully-qualified names ("localhost." == "localhost").
  const host = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '')
    .trim();
  if (!host) return false;

  if (BLOCKED_HOSTNAMES.has(host)) return false;
  if (BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return false;

  if (net.isIP(host)) {
    if (isPrivateIp(host)) return false;
  } else if (!host.includes('.')) {
    // single-label names are internal service names
    return false;
  }

  if (parsed.port && BLOCKED_PORTS.has(Number(parsed.port))) return false;

  return true;
}

/**
 * Drop-in `lookup` for http/https agents and undici: resolves the name, then rejects the
 * connection if *any* answer is a private/reserved address (blocks DNS rebinding).
 */
export const safeLookup = ((hostname: string, options: any, callback: any) => {
  const opts = typeof options === 'number' ? { family: options } : options || {};
  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) return callback(err, opts.all ? [] : '', 4);
    const list = Array.isArray(addresses) ? addresses : [];
    if (list.length === 0 || list.some((a) => isPrivateIp(a.address))) {
      const blocked: NodeJS.ErrnoException = new Error(`Blocked upstream address for ${hostname}`);
      blocked.code = 'ESSRFBLOCKED';
      return callback(blocked, opts.all ? [] : '', 4);
    }
    if (opts.all) return callback(null, list);
    return callback(null, list[0].address, list[0].family);
  });
}) as net.LookupFunction;

/** Async helper for places that want an explicit pre-flight check. */
export async function verifyDnsSafety(rawUrl: string): Promise<boolean> {
  if (!isSafeUpstreamUrl(rawUrl)) return false;
  const host = new URL(rawUrl).hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) return !isPrivateIp(host);
  try {
    const records = await dns.promises.lookup(host, { all: true });
    return records.length > 0 && records.every((r) => !isPrivateIp(r.address));
  } catch {
    return false;
  }
}
