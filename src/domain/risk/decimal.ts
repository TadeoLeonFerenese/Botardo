export const DECIMAL_PRECISION = 8;
export const DECIMAL_SCALE = 100_000_000n;

export type Decimal = bigint & { readonly __brand: 'Decimal' };

const DECIMAL_RE = /^(-)?(\d+)(?:\.(\d+))?$/;

export class DomainMathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainMathError';
  }
}

function asDecimal(value: bigint): Decimal {
  return value as Decimal;
}

export const ZERO_DECIMAL: Decimal = asDecimal(0n);

function floorDivBigInt(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return remainder < 0n ? quotient - 1n : quotient;
}

function ceilDivBigInt(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return remainder > 0n ? quotient + 1n : quotient;
}

export function parseDecimal(input: string): Decimal {
  const match = DECIMAL_RE.exec(input);
  const intPart = match?.[2];
  if (match === null || intPart === undefined) {
    throw new DomainMathError(`Invalid decimal string: "${input}"`);
  }

  const sign = match[1];
  const fracPart = match[3] ?? '';

  if (fracPart.length > DECIMAL_PRECISION) {
    throw new DomainMathError(
      `Decimal precision exceeds ${String(DECIMAL_PRECISION)} fractional digits`,
    );
  }

  const paddedFrac = fracPart.padEnd(DECIMAL_PRECISION, '0');
  const magnitude = BigInt(intPart) * DECIMAL_SCALE + BigInt(paddedFrac);
  const signed = sign === '-' && magnitude !== 0n ? -magnitude : magnitude;
  return asDecimal(signed);
}

export function formatDecimal(value: Decimal): string {
  const raw: bigint = value;
  const isNegative = raw < 0n;
  const abs = isNegative ? -raw : raw;
  const intPart = abs / DECIMAL_SCALE;
  const fracRaw = (abs % DECIMAL_SCALE).toString().padStart(DECIMAL_PRECISION, '0');
  const fracTrimmed = fracRaw.replace(/0+$/, '');
  const prefix = isNegative ? '-' : '';
  return fracTrimmed.length > 0
    ? `${prefix}${intPart.toString()}.${fracTrimmed}`
    : `${prefix}${intPart.toString()}`;
}

export function add(a: Decimal, b: Decimal): Decimal {
  return asDecimal(a + b);
}

export function sub(a: Decimal, b: Decimal): Decimal {
  return asDecimal(a - b);
}

export function mulFloor(a: Decimal, b: Decimal): Decimal {
  return asDecimal(floorDivBigInt(a * b, DECIMAL_SCALE));
}

export function mulCeil(a: Decimal, b: Decimal): Decimal {
  return asDecimal(ceilDivBigInt(a * b, DECIMAL_SCALE));
}

export function divFloor(a: Decimal, b: Decimal): Decimal {
  const rawA: bigint = a;
  const rawB: bigint = b;
  if (rawB === 0n) {
    throw new DomainMathError('Division by zero');
  }
  const numerator = rawB < 0n ? -rawA * DECIMAL_SCALE : rawA * DECIMAL_SCALE;
  const denominator = rawB < 0n ? -rawB : rawB;
  return asDecimal(floorDivBigInt(numerator, denominator));
}

export function floorToStep(value: Decimal, stepSize: Decimal): Decimal {
  if (stepSize <= 0n) {
    throw new DomainMathError('Step size must be strictly positive');
  }
  return asDecimal(floorDivBigInt(value, stepSize) * stepSize);
}

export function minDecimal(a: Decimal, b: Decimal): Decimal {
  return a <= b ? a : b;
}
