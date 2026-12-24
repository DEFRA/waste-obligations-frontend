import { describe, expect, test } from 'vitest'

import { packagingLink } from './packaging-link.js'

describe('packagingLink', () => {
  test('tells Packaging to show English, so it does not keep an earlier Welsh choice', () => {
    expect(
      packagingLink('https://packaging.example/report-data', { locale: 'en' })
    ).toBe('https://packaging.example/report-data?lang=en')
  })

  test('tells Packaging to show Welsh', () => {
    expect(
      packagingLink('https://packaging.example/report-data', { locale: 'cy' })
    ).toBe('https://packaging.example/report-data?lang=cy')
  })

  test('adds no language for a language Packaging does not offer', () => {
    expect(
      packagingLink('https://packaging.example/report-data', { locale: 'fr' })
    ).toBe('https://packaging.example/report-data')
  })

  test('adds the obligation year when given', () => {
    expect(
      packagingLink(
        'https://packaging.example/report-data/manage-your-recycling-obligations',
        { locale: 'cy', year: 2026 }
      )
    ).toBe(
      'https://packaging.example/report-data/manage-your-recycling-obligations?year=2026&lang=cy'
    )
  })

  test('replaces a Welsh language already on the link for an English user, and replaces the year', () => {
    expect(
      packagingLink(
        'https://packaging.example/report-data/home?lang=cy&year=2025&x=1',
        { locale: 'en', year: 2026 }
      )
    ).toBe('https://packaging.example/report-data/home?lang=en&year=2026&x=1')
  })

  test('leaves a missing or relative link alone', () => {
    expect(packagingLink(undefined, { locale: 'cy' })).toBeUndefined()
    expect(packagingLink('/producer/abc/obligations', { locale: 'cy' })).toBe(
      '/producer/abc/obligations'
    )
  })
})
