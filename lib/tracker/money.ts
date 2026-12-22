/**
 * Money formatting for the new UI.
 *
 * - Indian digit grouping (₹1,00,000)
 * - Paise only when non-zero (₹1,06,958.24 but ₹4,000)
 * - A real minus sign "−", never a hyphen
 */

const INR = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const INR_2DP = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Round to paise so float noise (e.g. 0.1 + 0.2) never leaks into the display. */
function toPaise(n: number): number {
  return Math.round(Math.abs(n) * 100) / 100;
}

/** ₹4,000 / ₹1,06,958.24. Negative values get "−" in front of the ₹. */
export function formatMoney(n: number): string {
  const v = toPaise(n);
  const hasPaise = Math.round(v * 100) % 100 !== 0;
  const body = hasPaise ? INR_2DP.format(v) : INR.format(v);
  return `${n < 0 && v !== 0 ? "−" : ""}₹${body}`;
}

/** Like formatMoney but always with an explicit sign: +₹500 / −₹500. */
export function formatSigned(n: number): string {
  const v = toPaise(n);
  if (v === 0) return formatMoney(0);
  return `${n > 0 ? "+" : "−"}${formatMoney(v)}`;
}

/** Short amounts for chart labels: 26k, 3.77L, 1.2Cr. */
export function formatShort(n: number): string {
  const v = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  const trim = (x: number, dp: number) => String(parseFloat(x.toFixed(dp)));
  if (v >= 1e7) return `${sign}${trim(v / 1e7, 2)}Cr`;
  if (v >= 1e5) return `${sign}${trim(v / 1e5, 2)}L`;
  if (v >= 1e3) return `${sign}${trim(v / 1e3, v >= 1e4 ? 0 : 1)}k`;
  return `${sign}${trim(v, 0)}`;
}
