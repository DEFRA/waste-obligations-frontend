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

  test('opens the search for the year, with no language for English, and this page to come back to', () => {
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
      returnUrl: `https://waste-obligations.test.cdp-int.defra.cloud${PAGE_PATH}?year=2026`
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
    expect(url.searchParams.has('lang')).toBe(false)
  })

  test('comes back through the reverse proxy path the user is on', () => {
    const url = new URL(
      packagingPrnSearchUrl(
        buildRequest({
          headers: {
            'x-forwarded-host': 'rwd-tst1.azure.defra.cloud',
            'x-forwarded-prefix': '/manage-recycling-obligations'
          }
        })
      )
    )

    expect(url.searchParams.get('returnUrl')).toBe(
      `https://rwd-tst1.azure.defra.cloud/manage-recycling-obligations${PAGE_PATH}`
    )
  })

  test('leaves out the way back when asked not to return here', () => {
    const url = new URL(
      packagingPrnSearchUrl(buildRequest({ search: '?year=2026' }), {
        year: 2026,
        returnHere: false
      })
    )

    expect(Object.fromEntries(url.searchParams)).toEqual({ year: '2026' })
  })

  test('leaves out the way back when the host is not one this service answers on', () => {
    const url = new URL(
      packagingPrnSearchUrl(buildRequest({ headers: { host: 'evil.example' } }))
    )

    expect(url.searchParams.has('returnUrl')).toBe(false)
  })

  test('copes with a trailing slash on the Packaging home URL', () => {
    config.set(
      'eprPackaging.homeUrl',
      'https://packaging.example/report-data//'
    )

    expect(packagingPrnSearchUrl(buildRequest())).toMatch(
      /^https:\/\/packaging\.example\/report-data\/view-awaiting-acceptance\?/
    )
  })
})
