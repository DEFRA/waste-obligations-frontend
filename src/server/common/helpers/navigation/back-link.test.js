import { describe, expect, test, vi } from 'vitest'

import { config } from '#/config/config.js'
import {
  getCurrentRequestPath,
  recordNavigationHistory,
  resolveBackLinkHref,
  resolvePackagingEntryBackLink,
  shouldRecordNavigationHistory
} from './back-link.js'
import * as navigationHistoryStore from './navigation-history-store.js'
import { setStoredNavigationPreviousUrl } from './navigation-history-store.js'

function mockRequest(overrides = {}) {
  const yarStore = new Map()
  const sessionId = 'test-session-id'

  return {
    method: 'get',
    path: '/producer/org/compliance/certificate/submit',
    url: { search: '?year=2026' },
    info: { host: 'localhost:8010' },
    headers: {},
    response: { statusCode: 200 },
    state: {
      session: { id: sessionId }
    },
    yar: {
      id: sessionId,
      get(key) {
        return yarStore.get(key)
      },
      set(key, value) {
        yarStore.set(key, value)
      },
      clear(key) {
        yarStore.delete(key)
      }
    },
    ...overrides
  }
}

describe('resolveBackLinkHref', () => {
  test('returns previous in-app path from session history', () => {
    const request = mockRequest()

    setStoredNavigationPreviousUrl(
      request,
      '/producer/org/compliance/certificate?year=2026'
    )
    setStoredNavigationPreviousUrl(
      request,
      '/producer/org/compliance/certificate/submit?year=2026'
    )

    expect(resolveBackLinkHref(request)).toBe(
      '/producer/org/compliance/certificate?year=2026'
    )
  })

  test('prefixes the previous in-app path for a reverse proxy', () => {
    const request = mockRequest({
      headers: { 'x-forwarded-prefix': '/manage-recycling-obligations' }
    })

    setStoredNavigationPreviousUrl(
      request,
      '/producer/org/compliance/certificate?year=2026'
    )
    setStoredNavigationPreviousUrl(
      request,
      '/producer/org/compliance/certificate/submit?year=2026'
    )

    expect(resolveBackLinkHref(request)).toBe(
      '/manage-recycling-obligations/producer/org/compliance/certificate?year=2026'
    )
  })

  test('returns same-host referer when session history is missing', () => {
    const request = mockRequest({
      headers: {
        referer:
          'http://localhost:8010/producer/org/compliance/certificate?year=2026'
      }
    })

    expect(resolveBackLinkHref(request)).toBe(
      '/producer/org/compliance/certificate?year=2026'
    )
  })

  test('returns allowed external referer when session history is missing', () => {
    const request = mockRequest({
      headers: {
        referer:
          'https://localhost:7084/report-data/manage-your-recycling-obligations'
      }
    })

    expect(resolveBackLinkHref(request)).toBe(
      'https://localhost:7084/report-data/manage-your-recycling-obligations?lang=en'
    )
  })

  test('adds no language to an address outside Packaging', () => {
    expect(
      resolveBackLinkHref(mockRequest(), {
        fallbackUrl: 'https://elsewhere.example/page'
      })
    ).toBe('https://elsewhere.example/page')
  })

  test('takes a Welsh user back to Packaging in Welsh', () => {
    expect(resolveBackLinkHref(mockRequest({ query: { lang: 'cy' } }))).toBe(
      'https://localhost:7084/report-data?lang=cy'
    )
  })

  test('falls back to EPR packaging home when no safe previous page exists', () => {
    expect(resolveBackLinkHref(mockRequest())).toBe(
      'https://localhost:7084/report-data?lang=en'
    )
  })

  test('does not loop via referer after returning to an earlier page', () => {
    const request = mockRequest({
      path: '/producer/org/compliance/certificate',
      url: { search: '?year=2026' }
    })

    setStoredNavigationPreviousUrl(
      request,
      '/producer/org/compliance/certificate?year=2026'
    )
    setStoredNavigationPreviousUrl(
      request,
      '/producer/org/compliance/certificate/submit?year=2026'
    )
    setStoredNavigationPreviousUrl(
      request,
      '/producer/org/compliance/certificate?year=2026'
    )

    expect(
      resolveBackLinkHref(
        mockRequest({
          path: '/producer/org/compliance/certificate',
          url: { search: '?year=2026' },
          headers: {
            referer:
              'http://localhost:8010/producer/org/compliance/certificate/submit?year=2026'
          },
          yar: request.yar
        })
      )
    ).toBe('https://localhost:7084/report-data?lang=en')
  })

  test('keeps the external landing page as back after in-app navigation', () => {
    const entryReferer =
      'https://localhost:7084/report-data/manage-your-recycling-obligations'
    const request = mockRequest({
      path: '/producer/org/compliance/certificate',
      url: { search: '?year=2026' },
      headers: { referer: entryReferer }
    })

    recordNavigationHistory(request)
    recordNavigationHistory(
      mockRequest({
        path: '/producer/org/compliance/certificate/submit',
        url: { search: '?year=2026' },
        yar: request.yar
      })
    )
    recordNavigationHistory(
      mockRequest({
        path: '/producer/org/compliance/certificate',
        url: { search: '?year=2026' },
        headers: {
          referer:
            'http://localhost:8010/producer/org/compliance/certificate/submit?year=2026'
        },
        yar: request.yar
      })
    )

    expect(
      resolveBackLinkHref(
        mockRequest({
          path: '/producer/org/compliance/certificate',
          url: { search: '?year=2026' },
          headers: {
            referer:
              'http://localhost:8010/producer/org/compliance/certificate/submit?year=2026'
          },
          yar: request.yar
        })
      )
    ).toBe(`${entryReferer}?lang=en`)
  })

  test('falls back when navigation history lookup throws', () => {
    vi.spyOn(
      navigationHistoryStore,
      'getNavigationHistoryState'
    ).mockImplementation(() => {
      throw new Error('session unavailable')
    })

    const request = mockRequest({
      headers: {
        referer:
          'http://localhost:8010/producer/org/compliance/certificate?year=2026'
      }
    })

    expect(resolveBackLinkHref(request)).toBe(
      '/producer/org/compliance/certificate?year=2026'
    )

    vi.restoreAllMocks()
  })

  test('ignores malformed referer header values', () => {
    const request = mockRequest({
      headers: {
        referer: '::::not-a-valid-url'
      }
    })

    expect(resolveBackLinkHref(request)).toBe(
      'https://localhost:7084/report-data?lang=en'
    )
  })

  test('ignores external referer when configured allow-list URL is invalid', () => {
    const originalGet = config.get.bind(config)
    vi.spyOn(config, 'get').mockImplementation((key) => {
      if (key === 'eprPackaging.manageAccountUrl') {
        return 'not-a-valid-url'
      }

      return originalGet(key)
    })

    const request = mockRequest({
      headers: {
        referer: 'https://localhost:7084/manage-account'
      }
    })

    expect(resolveBackLinkHref(request)).toBe(
      'https://localhost:7084/report-data?lang=en'
    )

    vi.restoreAllMocks()
  })

  test('uses a proxy-prefixed same-host referer', () => {
    const request = mockRequest({
      headers: {
        'x-forwarded-prefix': '/manage-recycling-obligations',
        referer:
          'http://localhost:8010/manage-recycling-obligations/producer/org/compliance/certificate?year=2026'
      }
    })

    expect(resolveBackLinkHref(request)).toBe(
      '/manage-recycling-obligations/producer/org/compliance/certificate?year=2026'
    )
  })

  test('ignores referer that points to the current page', () => {
    const request = mockRequest({
      headers: {
        referer:
          'http://localhost:8010/producer/org/compliance/certificate/submit?year=2026'
      }
    })

    expect(resolveBackLinkHref(request)).toBe(
      'https://localhost:7084/report-data?lang=en'
    )
  })

  test('ignores disallowed absolute URLs stored in history', () => {
    const request = mockRequest({
      path: '/producer/org/compliance/certificate',
      url: { search: '?year=2026' }
    })

    request.yar.set('navigationHistory', [
      'https://evil.example/phish',
      '/producer/org/compliance/certificate?year=2026'
    ])

    expect(resolveBackLinkHref(request)).toBe(
      'https://localhost:7084/report-data?lang=en'
    )
  })

  test('ignores invalid absolute URLs when formatting history entries', () => {
    const request = mockRequest({
      path: '/producer/org/compliance/certificate',
      url: { search: '?year=2026' }
    })

    request.yar.set('navigationHistory', [
      'https://[::1',
      '/producer/org/compliance/certificate?year=2026'
    ])

    expect(resolveBackLinkHref(request)).toBe(
      'https://localhost:7084/report-data?lang=en'
    )
  })

  test('falls back when history previous path is not a safe return path', () => {
    const request = mockRequest({
      path: '/producer/org/compliance/certificate',
      url: { search: '?year=2026' }
    })

    request.yar.set('navigationHistory', [
      '/evil://host',
      '/producer/org/compliance/certificate?year=2026'
    ])

    expect(resolveBackLinkHref(request)).toBe(
      'https://localhost:7084/report-data?lang=en'
    )
  })
})

describe('resolvePackagingEntryBackLink', () => {
  const homeUrl = config.get('eprPackaging.homeUrl')
  const { origin } = new URL(homeUrl)

  test.each([
    ['the Packaging origin', `${origin}/`],
    ['a Packaging page', `${origin}/report-data`]
  ])('is account home when the request came from %s', (_label, referer) => {
    const request = mockRequest({ headers: { referer } })

    expect(resolvePackagingEntryBackLink(request)).toBe(`${homeUrl}?lang=en`)
  })

  test('is null for this service pages under the forwarded prefix on the Packaging host', () => {
    const prefix = '/manage-recycling-obligations'
    const request = mockRequest({
      headers: {
        referer: `${origin}${prefix}/producer/org/obligations`,
        'x-forwarded-prefix': prefix
      }
    })

    expect(resolvePackagingEntryBackLink(request)).toBeNull()
  })

  test('is account home from a Packaging page when the service runs under a prefix', () => {
    const request = mockRequest({
      headers: {
        referer: `${origin}/`,
        'x-forwarded-prefix': '/manage-recycling-obligations'
      }
    })

    expect(resolvePackagingEntryBackLink(request)).toBe(`${homeUrl}?lang=en`)
  })

  test('asks for Welsh for a Welsh user', () => {
    const request = mockRequest({
      headers: { referer: `${origin}/` },
      query: { lang: 'cy' }
    })

    expect(resolvePackagingEntryBackLink(request)).toBe(`${homeUrl}?lang=cy`)
  })

  test.each([
    ['there is no referrer', {}],
    [
      'it came from another site',
      { referer: 'https://example.com/report-data' }
    ],
    ['the referrer is not a URL', { referer: 'not a url' }]
  ])('is null when %s', (_label, headers) => {
    expect(resolvePackagingEntryBackLink(mockRequest({ headers }))).toBeNull()
  })
})

describe('navigation history recording', () => {
  test('seeds external entry referer when recording the first page', () => {
    const entryReferer =
      'https://localhost:7084/report-data/manage-your-recycling-obligations'
    const request = mockRequest({
      path: '/producer/org/compliance/certificate',
      url: { search: '?year=2026' },
      headers: { referer: entryReferer }
    })

    recordNavigationHistory(request)

    expect(request.yar.get('navigationHistory')).toEqual([
      entryReferer,
      '/producer/org/compliance/certificate?year=2026'
    ])
  })

  test('does not record failed responses', () => {
    const request = mockRequest({
      response: { statusCode: 404 }
    })

    recordNavigationHistory(request)

    expect(request.yar.get('navigationHistory')).toBeUndefined()
  })

  test('does not record a file download, so Back stays on the page it was started from', () => {
    const request = mockRequest()
    const obligationsPath = '/producer/org/obligations?year=2026'

    setStoredNavigationPreviousUrl(request, obligationsPath)

    recordNavigationHistory(
      mockRequest({
        path: '/producer/org/obligations/prns.csv',
        url: { search: '?year=2026' },
        response: {
          statusCode: 200,
          headers: {
            'Content-Disposition': 'attachment; filename="PRNDetail_2026.csv"'
          }
        },
        yar: request.yar
      })
    )

    expect(request.yar.get('navigationHistory')).toEqual([obligationsPath])
    expect(
      resolveBackLinkHref(
        mockRequest({
          path: '/producer/org/prns',
          url: { search: '?year=2026' },
          yar: request.yar
        })
      )
    ).toBe(obligationsPath)
  })

  test('does not record a download whatever the case of its header name', () => {
    expect(
      shouldRecordNavigationHistory(mockRequest(), {
        statusCode: 200,
        headers: { 'content-disposition': 'ATTACHMENT; filename="a.csv"' }
      })
    ).toBe(false)
  })

  test('records a page shown inline', () => {
    expect(
      shouldRecordNavigationHistory(mockRequest(), {
        statusCode: 200,
        headers: { 'Content-Disposition': 'inline' }
      })
    ).toBe(true)
  })

  test('records a page with no headers set', () => {
    expect(
      shouldRecordNavigationHistory(mockRequest(), { statusCode: 200 })
    ).toBe(true)
  })

  test('does not record public auth routes', () => {
    const request = mockRequest({
      path: '/signed-out',
      url: { search: '' }
    })

    expect(shouldRecordNavigationHistory(request, { statusCode: 200 })).toBe(
      false
    )
  })

  test('removes submitted form path after a successful POST redirect', () => {
    const request = mockRequest()

    setStoredNavigationPreviousUrl(
      request,
      '/producer/org/compliance/certificate?year=2026'
    )
    setStoredNavigationPreviousUrl(
      request,
      '/producer/org/compliance/certificate/submit?year=2026'
    )

    recordNavigationHistory(
      mockRequest({
        method: 'post',
        path: '/producer/org/compliance/certificate/submit',
        url: { search: '?year=2026' },
        response: { statusCode: 302 },
        yar: request.yar
      })
    )

    expect(request.yar.get('navigationHistory')).toEqual([
      '/producer/org/compliance/certificate?year=2026'
    ])
    expect(
      resolveBackLinkHref(
        mockRequest({
          path: '/producer/org/compliance/certificate/abc/success',
          url: { search: '' },
          yar: request.yar
        })
      )
    ).toBe('/producer/org/compliance/certificate?year=2026')
  })

  test('keeps form path in history when POST re-renders with validation errors', () => {
    const request = mockRequest()

    setStoredNavigationPreviousUrl(
      request,
      '/producer/org/compliance/certificate?year=2026'
    )
    setStoredNavigationPreviousUrl(
      request,
      '/producer/org/compliance/certificate/submit?year=2026'
    )

    recordNavigationHistory(
      mockRequest({
        method: 'post',
        path: '/producer/org/compliance/certificate/submit',
        url: { search: '?year=2026' },
        response: { statusCode: 200 },
        yar: request.yar
      })
    )

    expect(request.yar.get('navigationHistory')).toEqual([
      '/producer/org/compliance/certificate?year=2026',
      '/producer/org/compliance/certificate/submit?year=2026'
    ])
  })

  test('swallows session errors while recording history', () => {
    const request = mockRequest()
    request.yar.set = () => {
      throw new Error('session unavailable')
    }

    expect(() => recordNavigationHistory(request)).not.toThrow()
  })

  test('does not record non-GET requests that are not successful redirects', () => {
    const request = mockRequest({
      method: 'post',
      response: { statusCode: 500 }
    })

    recordNavigationHistory(request)

    expect(request.yar.get('navigationHistory')).toBeUndefined()
  })

  test('getCurrentRequestPath includes query string', () => {
    expect(getCurrentRequestPath(mockRequest())).toBe(
      '/producer/org/compliance/certificate/submit?year=2026'
    )
  })
})
