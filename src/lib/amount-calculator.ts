// Evaluate only decimal amounts and the four keypad operators. Keep exact
// fractions until the final rounding to the nearest cent.
export function calculateAmount(expression: string): number | null {
  if (expression.length > 96 || !/^\d+(?:\.\d{1,2})?(?:[+−×÷]\d+(?:\.\d{1,2})?)*$/.test(expression))
    return null;
  const tokens = expression.split(/([+−×÷])/);
  function cents(s: string) {
    const [major, minor = ''] = s.split('.');
    return BigInt(major + minor.padEnd(2, '0'));
  }
  let total = 0n,
    base = 1n,
    term = cents(tokens[0]),
    scale = 1n;
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i],
      value = cents(tokens[i + 1]);
    if (op === '×') {
      term *= value;
      scale *= 100n;
    } else if (op === '÷') {
      if (value === 0n) return null;
      term *= 100n;
      scale *= value;
    } else {
      total = total * scale + term * base;
      base *= scale;
      term = op === '+' ? value : -value;
      scale = 1n;
    }
  }
  const numerator = total * scale + term * base,
    denominator = base * scale;
  if (numerator <= 0n) return null;
  const result = (numerator + denominator / 2n) / denominator;
  return result > 0n && result <= 100000000000n ? Number(result) : null;
}
