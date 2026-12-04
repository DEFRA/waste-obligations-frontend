import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { config } from '#/config/config.js'
import { packagingPrnSearchUrl } from './packaging-prn-search-url.js'

const PAGE_PATH = '/producer/org-1/obligations'

function buildRequest({ query = {}, search = '', headers = {} } = {}) {
  return {
    path: PAGE_PATH,
    url: new URL(`http://internal${PAGE_PATH}${search}`),
    query,
    headers: {
      host: 'waste-obligations.test.cdp-int.defra.cloud',
      'x-forwarded-proto': 'https',
      ...headers
    },
    info: { host: 'waste-obligations.test.cdp-int.defra.cloud' },
    server: { info: { protocol: 'http' } },
    yar: { get: () => null, set: () => {} }
  }
}

describe('packagingPrnSearchUrl', () => {
  let previousHomeUrl

  beforeEach(() => {
    previousHomeUrl = config.get('eprPackaging.homeUrl')
    config.set('eprPackaging.homeUrl', 'https://packaging.example/report-data')
  })

  afterEach(() => {
    config.set('eprPackaging.homeUrl', previousHomeUrl)
  })

  test('opens the search for the year, in English, and with no way back', () => {
    const url = new URL(
      packagingPrnSearchUrl(buildRequest({ search: '?year=2026' }), {
        year: 2026
      })
    )

    expect(`${url.origin}${url.pathname}`).toBe(
      'https://packaging.example/report-data/view-awaiting-acceptance'
    )
    expect(Object.fromEntries(url.searchParams)).toEqual({
      year: '2026',
      lang: 'en'
    })
  })

  test('opens the search in Welsh for a Welsh user', () => {
    const url = new URL(
      packagingPrnSearchUrl(
        buildRequest({ query: { lang: 'cy' }, search: '?lang=cy' }),
        { year: 2027 }
      )
    )

    expect(url.searchParams.get('lang')).toBe('cy')
    expect(url.searchParams.get('year')).toBe('2027')
  })

  test('leaves the year out when none is given', () => {
    const url = new URL(packagingPrnSearchUrl(buildRequest()))

    expect(url.searchParams.has('year')).toBe(false)
    expect(url.searchParams.get('lang')).toBe('en')
  })

  test('copes with a trailing slash on the Packaging home URL', () => {
    config.set(
      'eprPackaging.homeUrl',
      'https://packaging.example/report-data//'
    )

    expect(packagingPrnSearchUrl(buildRequest())).toBe(
      'https://packaging.example/report-data/view-awaiting-acceptance?lang=en'
    )
  })
})
