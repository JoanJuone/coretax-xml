import { describe, expect, test } from 'vitest'
import { formatCents, mulHundredths, toCents } from '../src/money'

describe('toCents', () => {
  test('accepts whole numbers and up to two decimals', () => {
    expect(toCents(15000)).toBe(1500000n)
    expect(toCents('15000')).toBe(1500000n)
    expect(toCents('15000.5')).toBe(1500050n)
    expect(toCents('15000.50')).toBe(1500050n)
    expect(toCents(15000.5)).toBe(1500050n)
    expect(toCents(0.07)).toBe(7n)
    expect(toCents(0)).toBe(0n)
    expect(toCents('0')).toBe(0n)
    expect(toCents(1234567890123.45)).toBe(123456789012345n)
  })

  test('rejects more than two decimals and float noise', () => {
    expect(toCents('1.234')).toBeNull()
    expect(toCents(1.234)).toBeNull()
    expect(toCents(0.1 + 0.2)).toBeNull()
  })

  test('rejects anything that is not a plain non-negative amount', () => {
    for (const bad of ['', ' ', '-1', '+1', '1e3', '1,000', '1.000,50', '.5', '5.', 'abc', '١٢']) {
      expect(toCents(bad)).toBeNull()
    }
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, 1e21]) {
      expect(toCents(bad)).toBeNull()
    }
    expect(toCents(null as unknown as string)).toBeNull()
    expect(toCents(true as unknown as string)).toBeNull()
  })

  test('strings keep full precision beyond what a number can hold', () => {
    expect(toCents('99999999999999999999.99')).toBe(9999999999999999999999n)
  })
})

describe('formatCents', () => {
  test('writes no trailing zeros', () => {
    expect(formatCents(1500000n)).toBe('15000')
    expect(formatCents(1500050n)).toBe('15000.5')
    expect(formatCents(1500055n)).toBe('15000.55')
    expect(formatCents(5n)).toBe('0.05')
    expect(formatCents(0n)).toBe('0')
  })
})

describe('mulHundredths', () => {
  test('multiplies two amounts held in hundredths', () => {
    // 15000.00 × 200.00
    expect(mulHundredths(1500000n, 20000n)).toBe(300000000n)
    // 2,900,000.00 × 11.00 %  →  /100 again for the percent
    expect(mulHundredths(290000000n, 1100n) / 100n).toBe(31900000n)
  })

  test('rounds half away from zero', () => {
    // 0.05 × 0.50 = 0.025 → 0.03
    expect(mulHundredths(5n, 50n)).toBe(3n)
    // 0.05 × 0.30 = 0.015 → 0.02
    expect(mulHundredths(5n, 30n)).toBe(2n)
    // 0.03 × 0.30 = 0.009 → 0.01
    expect(mulHundredths(3n, 30n)).toBe(1n)
    // 0.01 × 0.40 = 0.004 → 0
    expect(mulHundredths(1n, 40n)).toBe(0n)
  })
})
