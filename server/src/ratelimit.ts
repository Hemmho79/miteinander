// In-memory limiter for passphrase attempts (N-06). Counts failures per key in a
// sliding window plus a global ceiling. Resets on process restart, which is fine
// for one process: a restart costs an attacker far more than it gains.

export interface LimiterOptions {
  perKey: number;
  global: number;
  windowMs: number;
  now?: () => number;
}

export class FailureLimiter {
  private byKey = new Map<string, number[]>();
  private all: number[] = [];
  constructor(private opts: LimiterOptions) {}

  private now(): number {
    return this.opts.now ? this.opts.now() : Date.now();
  }

  private prune(list: number[]): number[] {
    const from = this.now() - this.opts.windowMs;
    let i = 0;
    while (i < list.length && list[i]! < from) i++;
    return i ? list.slice(i) : list;
  }

  /** True when the key (or everyone) has used up the allowed failures. */
  blocked(key: string): boolean {
    this.all = this.prune(this.all);
    const own = this.prune(this.byKey.get(key) ?? []);
    if (own.length) this.byKey.set(key, own);
    else this.byKey.delete(key);
    return own.length >= this.opts.perKey || this.all.length >= this.opts.global;
  }

  fail(key: string): void {
    const t = this.now();
    this.all.push(t);
    const own = this.byKey.get(key) ?? [];
    own.push(t);
    this.byKey.set(key, own);
  }
}
