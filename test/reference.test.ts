import { describe, expect, test } from 'vitest'
import {
  ADDITIONAL_INFO,
  BUYER_ID_TYPES,
  COUNTRIES,
  FACILITY_STAMPS,
  GOODS_SERVICES,
  TRANSACTION_CODES,
  UNITS,
} from '../src/reference/index'

describe('reference data from the DJP template', () => {
  test('units', () => {
    expect(UNITS.size).toBe(39)
    expect(UNITS.get('UM.0001')).toBe('Metrik Ton')
    expect(UNITS.get('UM.0039')).toBe('Roll')
    for (const code of UNITS.keys()) expect(code).toMatch(/^UM\.\d{4}$/)
  })

  test('transaction codes', () => {
    expect([...TRANSACTION_CODES.keys()]).toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'])
  })

  test('goods or services, and buyer id types', () => {
    expect([...GOODS_SERVICES.keys()]).toEqual(['A', 'B'])
    expect([...BUYER_ID_TYPES.keys()]).toEqual(['TIN', 'National ID', 'Passport', 'Other ID'])
  })

  test('countries', () => {
    expect(COUNTRIES.size).toBe(254)
    expect(COUNTRIES.get('IDN')).toBe('Indonesia')
    expect(COUNTRIES.has('ID')).toBe(false)
    // The DJP sheet lists 16 countries by two-letter code; they are kept as published.
    expect(COUNTRIES.get('MM')).toBe('Myanmar')
  })

  test('additional info differs by transaction code', () => {
    expect(ADDITIONAL_INFO['07'].size).toBe(31)
    expect(ADDITIONAL_INFO['08'].size).toBe(10)
    expect(ADDITIONAL_INFO['07'].get('TD.00501')).toBe('1 - untuk Kawasan Bebas')
    expect(ADDITIONAL_INFO['08'].get('TD.00501')).toBe('1 - untuk BKP dan JKP Tertentu')
    expect(ADDITIONAL_INFO['08'].has('TD.00531')).toBe(false)
  })

  test('facility stamps differ by transaction code', () => {
    expect(FACILITY_STAMPS['07'].size).toBe(31)
    expect(FACILITY_STAMPS['08'].size).toBe(10)
    for (const code of FACILITY_STAMPS['07'].keys()) expect(code).toMatch(/^TD\.011\d{2}$/)
    expect(FACILITY_STAMPS['08'].has('TD.01131')).toBe(false)
  })

  test('cannot be changed by the caller', () => {
    expect(() => (UNITS as Map<string, string>).set('UM.9999', 'x')).toThrow(TypeError)
    expect(() => (COUNTRIES as Map<string, string>).clear()).toThrow(TypeError)
    expect(Object.isFrozen(ADDITIONAL_INFO)).toBe(true)
    expect(UNITS.size).toBe(39)
  })
})
