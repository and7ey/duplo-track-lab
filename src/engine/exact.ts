/**
 * Точная арифметика для геометрии DUPLO.
 *
 * Стандартные детали живут в поле ℚ(√2, √3):
 *   a + b√2 + c√3 + d√6,  a,b,c,d ∈ ℚ.
 *
 * Этого достаточно и для 30°-деталей, и для будущих 15°-деталей.
 * Замыкание проверяется равенством коэффициентов, а не допуском.
 */

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1n;
}

export class Fraction {
  readonly n: bigint;
  readonly d: bigint;

  constructor(n: bigint, d: bigint = 1n) {
    if (d === 0n) throw new Error('Деление на ноль');
    let nn = n;
    let dd = d;
    if (dd < 0n) {
      nn = -nn;
      dd = -dd;
    }
    const g = gcd(nn, dd);
    this.n = nn / g;
    this.d = dd / g;
  }

  add(o: Fraction): Fraction {
    return new Fraction(this.n * o.d + o.n * this.d, this.d * o.d);
  }
  sub(o: Fraction): Fraction {
    return new Fraction(this.n * o.d - o.n * this.d, this.d * o.d);
  }
  mul(o: Fraction): Fraction {
    return new Fraction(this.n * o.n, this.d * o.d);
  }
  div(o: Fraction): Fraction {
    if (o.n === 0n) throw new Error('Деление на ноль');
    return new Fraction(this.n * o.d, this.d * o.n);
  }
  neg(): Fraction {
    return new Fraction(-this.n, this.d);
  }
  isZero(): boolean {
    return this.n === 0n;
  }
  equals(o: Fraction): boolean {
    return this.n === o.n && this.d === o.d;
  }
  toNumber(): number {
    return Number(this.n) / Number(this.d);
  }
}

export const frac = (n: bigint | number, d: bigint | number = 1n) =>
  new Fraction(BigInt(n), BigInt(d));

export class Alg {
  constructor(
    readonly a: Fraction,
    readonly b: Fraction,
    readonly c: Fraction,
    readonly d: Fraction,
  ) {}

  static zero = new Alg(frac(0), frac(0), frac(0), frac(0));
  static one = new Alg(frac(1), frac(0), frac(0), frac(0));
  static sqrt2 = new Alg(frac(0), frac(1), frac(0), frac(0));
  static sqrt3 = new Alg(frac(0), frac(0), frac(1), frac(0));
  static sqrt6 = new Alg(frac(0), frac(0), frac(0), frac(1));

  static rat(n: bigint | number, d: bigint | number = 1n): Alg {
    return new Alg(frac(n, d), frac(0), frac(0), frac(0));
  }

  add(o: Alg): Alg {
    return new Alg(
      this.a.add(o.a),
      this.b.add(o.b),
      this.c.add(o.c),
      this.d.add(o.d),
    );
  }
  sub(o: Alg): Alg {
    return new Alg(
      this.a.sub(o.a),
      this.b.sub(o.b),
      this.c.sub(o.c),
      this.d.sub(o.d),
    );
  }
  neg(): Alg {
    return new Alg(this.a.neg(), this.b.neg(), this.c.neg(), this.d.neg());
  }
  scale(f: Fraction): Alg {
    return new Alg(
      this.a.mul(f),
      this.b.mul(f),
      this.c.mul(f),
      this.d.mul(f),
    );
  }
  mul(o: Alg): Alg {
    const a = this.a;
    const b = this.b;
    const c = this.c;
    const d = this.d;
    const e = o.a;
    const f = o.b;
    const g = o.c;
    const h = o.d;
    return new Alg(
      // ae + 2bf + 3cg + 6dh
      a.mul(e).add(b.mul(f).mul(frac(2))).add(c.mul(g).mul(frac(3))).add(d.mul(h).mul(frac(6))),
      // af + be + 3ch + 3dg
      a.mul(f).add(b.mul(e)).add(c.mul(h).mul(frac(3))).add(d.mul(g).mul(frac(3))),
      // ag + ce + 2bh + 2df
      a.mul(g).add(c.mul(e)).add(b.mul(h).mul(frac(2))).add(d.mul(f).mul(frac(2))),
      // ah + bg + cf + de
      a.mul(h).add(b.mul(g)).add(c.mul(f)).add(d.mul(e)),
    );
  }
  isZero(): boolean {
    return this.a.isZero() && this.b.isZero() && this.c.isZero() && this.d.isZero();
  }
  equals(o: Alg): boolean {
    return (
      this.a.equals(o.a) &&
      this.b.equals(o.b) &&
      this.c.equals(o.c) &&
      this.d.equals(o.d)
    );
  }
  toNumber(): number {
    return (
      this.a.toNumber() +
      this.b.toNumber() * Math.SQRT2 +
      this.c.toNumber() * Math.sqrt(3) +
      this.d.toNumber() * Math.sqrt(6)
    );
  }
  toString(): string {
    const parts: string[] = [];
    const push = (f: Fraction, suffix: string) => {
      if (!f.isZero()) parts.push(`${f.n}/${f.d}${suffix}`);
    };
    push(this.a, '');
    push(this.b, '√2');
    push(this.c, '√3');
    push(this.d, '√6');
    return parts.length ? parts.join(' + ') : '0';
  }
}

/** Косинус и синус угла 15°·step, точно. */
const quarter = frac(1, 4);
const cos15 = new Alg(frac(0), quarter, frac(0), quarter);
const sin15 = new Alg(frac(0), quarter.neg(), frac(0), quarter);

export const ROTATIONS: { cos: Alg; sin: Alg }[] = (() => {
  const out: { cos: Alg; sin: Alg }[] = [{ cos: Alg.one, sin: Alg.zero }];
  for (let i = 1; i < 24; i++) {
    const prev = out[i - 1];
    out.push({
      cos: prev.cos.mul(cos15).sub(prev.sin.mul(sin15)),
      sin: prev.sin.mul(cos15).add(prev.cos.mul(sin15)),
    });
  }
  return out;
})();

export const normHeading = (h: number) => ((h % 24) + 24) % 24;
