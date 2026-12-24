/**
 * Math that gives the same bits in every browser.
 *
 * In an online match every player's browser runs the whole simulation itself, so a difference in the last
 * digit of one number grows until two players see two different matches. JavaScript only promises exact
 * results for + - * / and Math.sqrt; Math.sin, cos, atan2, hypot, pow and ** may round differently from one
 * browser to the next. Code in src/sim must use these instead (tests/exact.test.ts checks that).
 *
 * The polynomials are the classic fdlibm ones (Sun Microsystems, freely usable with this notice kept).
 */

export function hypot(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

export function sq(x: number): number {
  return x * x;
}

// pi / 2 in two parts, so subtracting a few quarter turns stays accurate
const PIO2_HI = 1.57079632673412561417;
const PIO2_LO = 6.07710050650619224932e-11;

function sinKernel(x: number): number {
  const z = x * x;
  return x + x * z * (-1.66666666666666324348e-1 + z * (8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4 +
    z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10)))));
}

function cosKernel(x: number): number {
  const z = x * x;
  return 1 - 0.5 * z + z * z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * (2.48015872894767294178e-5 +
    z * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 - z * 1.13596475577881948265e-11)))));
}

/** Meant for angles of at most some thousands of turns, far more than the game uses. */
export function sin(a: number): number {
  const n = Math.round(a / (PIO2_HI + PIO2_LO));
  const r = a - n * PIO2_HI - n * PIO2_LO;
  const q = n & 3;
  const v = q & 1 ? cosKernel(r) : sinKernel(r);
  return q & 2 ? -v : v;
}

export function cos(a: number): number {
  const n = Math.round(a / (PIO2_HI + PIO2_LO));
  const r = a - n * PIO2_HI - n * PIO2_LO;
  const q = (n + 1) & 3;
  const v = q & 1 ? cosKernel(r) : sinKernel(r);
  return q & 2 ? -v : v;
}

const AT = [
  3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.11111104054623557880e-1,
  9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2,
  4.97687799461593236017e-2, -3.65315727442169155270e-2, 1.62858201153657823623e-2,
];

/** Arc tangent of a value from 0 up. */
function atanPositive(x: number): number {
  let base = 0;
  if (x >= 2.4375) {
    base = Math.PI / 2;
    x = -1 / x;
  } else if (x >= 1.1875) {
    base = 9.82793723247329054082e-1; // atan(1.5)
    x = (x - 1.5) / (1 + 1.5 * x);
  } else if (x >= 0.6875) {
    base = Math.PI / 4;
    x = (x - 1) / (x + 1);
  } else if (x >= 0.4375) {
    base = 4.63647609000806093515e-1; // atan(0.5)
    x = (2 * x - 1) / (2 + x);
  }
  const z = x * x;
  let s = 0;
  for (let i = AT.length - 1; i >= 0; i--) s = AT[i] + z * s;
  return base + (x - x * z * s);
}

export function atan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const a = x === 0 ? Math.PI / 2 : atanPositive(Math.abs(y / x));
  const upper = x < 0 ? Math.PI - a : a;
  return y < 0 ? -upper : upper;
}
