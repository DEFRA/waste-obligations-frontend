import { describe, expect, test } from 'vitest'

import { formatSubmissionDate, formatWholeTonnes } from './utils.js'

describe('formatSubmissionDate', () => {
  test('formats ISO timestamps as DD Month YYYY', () => {
    expect(formatSubmissionDate('2026-04-02T14:00:00+00:00')).toBe(
      '2 April 2026'
    )
  })

  test('formats Date objects', () => {
    expect(formatSubmissionDate(new Date('2026-04-02T14:00:00Z'))).toBe(
      '2 April 2026'
    )
  })

  test.each([
    ['01', 'Ionawr'],
    ['02', 'Chwefror'],
    ['03', 'Mawrth'],
    ['04', 'Ebrill'],
    ['05', 'Mai'],
    ['06', 'Mehefin'],
    ['07', 'Gorffennaf'],
    ['08', 'Awst'],
    ['09', 'Medi'],
    ['10', 'Hydref'],
    ['11', 'Tachwedd'],
    ['12', 'Rhagfyr']
  ])('names month %s as %s in Welsh', (month, name) => {
    expect(formatSubmissionDate(`2026-${month}-12T12:00:00Z`, 'cy')).toBe(
      `12 ${name} 2026`
    )
  })

  test('keeps the month in English when English is chosen', () => {
    expect(formatSubmissionDate('2026-11-12T12:00:00Z', 'en')).toBe(
      '12 November 2026'
    )
  })

  test('returns empty string for null or blank values', () => {
    expect(formatSubmissionDate(null)).toBe('')
    expect(formatSubmissionDate('', 'cy')).toBe('')
    expect(formatSubmissionDate('')).toBe('')
  })
})

describe('formatWholeTonnes', () => {
  test('formats whole numbers with grouping', () => {
    expect(formatWholeTonnes(9860)).toBe('9,860')
  })

  test('treats nullish values as zero', () => {
    expect(formatWholeTonnes(null)).toBe('0')
    expect(formatWholeTonnes(undefined)).toBe('0')
  })
})
