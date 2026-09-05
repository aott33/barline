// Exact rationals for musical time. Positions and durations are fractions
// of a whole note; never use floats for these.

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));

export class Frac {
  readonly n: number;
  readonly d: number;
  constructor(n: number, d = 1) {
    if (!Number.isInteger(n) || !Number.isInteger(d) || d === 0) throw new Error(`bad fraction ${n}/${d}`);
    if (d < 0) { n = -n; d = -d; }
    const g = gcd(n, d) || 1;
    this.n = n / g;
    this.d = d / g;
  }
  static parse(s: string): Frac {
    const m = /^(\d+)\/(\d+)$/.exec(s);
    if (!m) throw new Error(`bad duration ${s}`);
    return new Frac(Number(m[1]), Number(m[2]));
  }
  static zero = new Frac(0, 1);
  add(o: Frac): Frac { return new Frac(this.n * o.d + o.n * this.d, this.d * o.d); }
  sub(o: Frac): Frac { return new Frac(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o: Frac | number): Frac { return typeof o === "number" ? new Frac(this.n * o, this.d) : new Frac(this.n * o.n, this.d * o.d); }
  div(o: Frac | number): Frac { return typeof o === "number" ? new Frac(this.n, this.d * o) : new Frac(this.n * o.d, this.d * o.n); }
  cmp(o: Frac): number { const l = this.n * o.d, r = o.n * this.d; return l < r ? -1 : l > r ? 1 : 0; }
  eq(o: Frac): boolean { return this.cmp(o) === 0; }
  lt(o: Frac): boolean { return this.cmp(o) < 0; }
  lte(o: Frac): boolean { return this.cmp(o) <= 0; }
  gte(o: Frac): boolean { return this.cmp(o) >= 0; }
  toNumber(): number { return this.n / this.d; }
  toString(): string { return `${this.n}/${this.d}`; }
}

export const F = (n: number, d = 1) => new Frac(n, d);
