/** An amount, quantity or rate: a number, or a string such as `'15000.50'`. */
export type Amount = number | string

const PLAIN = /^(\d+)(?:\.(\d{1,2}))?$/

/**
 * Convert an amount to hundredths as a bigint, or `null` if it is not a
 * non-negative value with at most two decimals.
 *
 * Numbers must be exactly a two-decimal value: `0.1 + 0.2` is rejected rather
 * than rounded, so a calculation error upstream is not hidden.
 */
export function toCents(value: Amount): bigint | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER / 100) return null
    const cents = Math.round(value * 100)
    return cents / 100 === value ? BigInt(cents) : null
  }
  if (typeof value !== 'string') return null
  const match = PLAIN.exec(value)
  if (!match) return null
  return BigInt(match[1] as string) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'))
}

/** Write hundredths back as a decimal string without trailing zeros. */
export function formatCents(cents: bigint): string {
  const whole = cents / 100n
  const fraction = (cents % 100n).toString().padStart(2, '0').replace(/0+$/, '')
  return fraction === '' ? whole.toString() : `${whole}.${fraction}`
}

/**
 * Multiply two non-negative values held in hundredths and return hundredths,
 * rounding half up (commercial rounding).
 */
export function mulHundredths(a: bigint, b: bigint): bigint {
  return (a * b * 2n + 100n) / 200n
}
