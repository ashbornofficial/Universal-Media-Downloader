import fs from 'node:fs';
import path from 'node:path';
import { log } from '../logger';
import { isSafeUpstreamUrl } from '../security/ssrfGuard';

export interface PushSubscriptionRecord {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
}

const MAX_SUBSCRIPTIONS = 5_000;

/** Validate + normalise a browser PushSubscription JSON. Returns null when it is not acceptable. */
export function parseSubscription(input: unknown): PushSubscriptionRecord | null {
  if (!input || typeof input !== 'object') return null;
  const { endpoint, keys, expirationTime } = input as Record<string, any>;
  if (typeof endpoint !== 'string' || endpoint.length > 1_000) return null;
  // The server later POSTs to this URL, so it must be a public https endpoint (no SSRF via push).
  if (!endpoint.startsWith('https://') || !isSafeUpstreamUrl(endpoint)) return null;
  if (!keys || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') return null;
  if (keys.p256dh.length > 200 || keys.auth.length > 100) return null;
  return {
    endpoint,
    expirationTime: typeof expirationTime === 'number' ? expirationTime : null,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
  };
}

/** Tiny JSON-file backed subscription store with atomic writes. */
export class PushStore {
  private subs: PushSubscriptionRecord[] = [];
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'push-subscriptions.json');
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      if (fs.existsSync(this.file)) {
        const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (Array.isArray(parsed)) {
          this.subs = parsed.map(parseSubscription).filter((s): s is PushSubscriptionRecord => s !== null);
        }
      }
    } catch (err) {
      log.warn('Could not load push subscriptions; starting empty', {}, err);
    }
  }

  get size(): number {
    return this.subs.length;
  }

  list(): PushSubscriptionRecord[] {
    return [...this.subs];
  }

  /** Returns false when the store is full. */
  add(sub: PushSubscriptionRecord): boolean {
    if (this.subs.some((s) => s.endpoint === sub.endpoint)) return true;
    if (this.subs.length >= MAX_SUBSCRIPTIONS) return false;
    this.subs.push(sub);
    this.persist();
    return true;
  }

  removeMany(endpoints: string[]): void {
    if (endpoints.length === 0) return;
    const drop = new Set(endpoints);
    this.subs = this.subs.filter((s) => !drop.has(s.endpoint));
    this.persist();
  }

  private persist(): void {
    try {
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.subs), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } catch (err) {
      log.error('Could not persist push subscriptions', {}, err);
    }
  }
}
