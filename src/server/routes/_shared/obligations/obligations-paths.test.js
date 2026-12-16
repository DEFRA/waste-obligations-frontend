import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  backToYearPage,
  csoComplianceRecordPath,
  csoObligationMaterialPath,
  csoObligationsChooseYearPath,
  csoObligationsHomePath,
  producerComplianceRecordPath,
  producerObligationMaterialPath,
  producerObligationsChooseYearPath,
  producerObligationsHomePath
} from './obligations-paths.js'

describe('obligations paths', () => {
  test('csoObligationsChooseYearPath builds the CSO Choose a year route', () => {
    expect(csoObligationsChooseYearPath('scheme-1')).toBe(
      '/cso/scheme-1/obligations/choose-year'
    )
  })

  test('producerObligationsChooseYearPath builds the producer Choose a year route', () => {
    expect(producerObligationsChooseYearPath('org-1')).toBe(
      '/producer/org-1/obligations/choose-year'
    )
  })

  test('csoObligationsHomePath builds the CSO obligations home route', () => {
    expect(csoObligationsHomePath('scheme-1')).toBe('/cso/scheme-1/obligations')
  })

  test('csoObligationsHomePath appends the year query when provided', () => {
    expect(csoObligationsHomePath('scheme-1', 2024)).toBe(
      '/cso/scheme-1/obligations?year=2024'
    )
  })

  test('producerObligationsHomePath builds the producer obligations home route', () => {
    expect(producerObligationsHomePath('org-1')).toBe(
      '/producer/org-1/obligations'
    )
  })

  test('producerObligationsHomePath appends the year query when provided', () => {
    expect(producerObligationsHomePath('org-1', 2024)).toBe(
      '/producer/org-1/obligations?year=2024'
    )
  })

  test.each([
    ['undefined', undefined],
    ['null', null],
    ['an empty string', '']
  ])('omits the year query when the year is %s', (_label, year) => {
    expect(csoObligationsHomePath('scheme-1', year)).toBe(
      '/cso/scheme-1/obligations'
    )
    expect(producerObligationsHomePath('org-1', year)).toBe(
      '/producer/org-1/obligations'
    )
  })

  test('producerObligationMaterialPath builds the producer material route with the year', () => {
    expect(producerObligationMaterialPath('org-1', 'aluminium', 2026)).toBe(
      '/producer/org-1/obligations/aluminium?year=2026'
    )
  })

  test('csoObligationMaterialPath builds the CSO material route with the year', () => {
    expect(csoObligationMaterialPath('scheme-1', 'glass', 2026)).toBe(
      '/cso/scheme-1/obligations/glass?year=2026'
    )
  })

  test('producerComplianceRecordPath builds the producer compliance record route', () => {
    expect(producerComplianceRecordPath('org-1')).toBe(
      '/producer/org-1/obligations/compliance-record'
    )
  })

  test('csoComplianceRecordPath builds the CSO compliance record route', () => {
    expect(csoComplianceRecordPath('scheme-1')).toBe(
      '/cso/scheme-1/obligations/compliance-record'
    )
  })
})

describe('backToYearPage', () => {
  const back = backToYearPage(
    (id, year) => `/home/${id}?year=${year}`,
    (id, year) => `/previous/${id}?year=${year}`
  )

  afterEach(() => {
    vi.useRealTimers()
  })

  test.each([
    ['2027-01-31T12:00:00Z', '/home/o-1?year=2026'],
    ['2027-02-01T12:00:00Z', '/previous/o-1?year=2026']
  ])('on %s goes back to %s', (date, expected) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(date))

    expect(back('o-1', 2026)).toBe(expected)
  })

  test('goes back to the home page for 2025, which has its own record page', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))

    expect(back('o-1', 2025)).toBe('/home/o-1?year=2025')
  })
})
