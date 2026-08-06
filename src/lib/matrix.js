/* 2×3 affine matrices, in PDF order: [a, b, c, d, e, f].

   `compose(A, B)` is the matrix that applies A and then B — the order the `cm`
   operator wants when it concatenates onto the current transform. */

export function compose(a, b) {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

export const IDENTITY = [1, 0, 0, 1, 0, 0];

/** Length of the horizontal and vertical basis vectors — how big one unit gets. */
export function scaleOf(m) {
  return [Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])];
}

export function fmt(n) {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? "0" : String(r);
}

export function matrixToSvg(m) {
  return "matrix(" + m.map(fmt).join(" ") + ")";
}
