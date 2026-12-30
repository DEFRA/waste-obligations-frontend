import Hapi from '@hapi/hapi'
import yar from '@hapi/yar'
import Joi from 'joi'
import { vi } from 'vitest'

import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'

vi.mock('#/server/common/helpers/clock.js', () => ({
  now: () => new Date('2026-06-15T12:00:00Z')
}))

const { sessionYearAndLanguage } =
  await import('./session-year-and-language.js')

const yearQuery = Joi.object({
  year: Joi.number().integer().min(1900).max(2100).required()
}).unknown(true)

async function createServer() {
  const server = Hapi.server()

  await server.register({
    plugin: yar,
    options: {
      cookieOptions: {
        password: 'a-test-only-password-that-is-long-enough-1234',
        isSecure: false
      }
    }
  })
  await server.register(sessionYearAndLanguage)

  const describeRequest = (request) => ({
    year: request.query.year ?? null,
    query: request.query,
    locale: getLocale(request)
  })

  server.route([
    {
      method: 'GET',
      path: '/with-year',
      options: { validate: { query: yearQuery } },
      handler: (request) => describeRequest(request)
    },
    {
      method: 'GET',
      path: '/without-year',
      handler: (request) => describeRequest(request)
    },
    {
      // Like the service's catch-all page, which anyone can reach.
      method: 'GET',
      path: '/{any*}',
      handler: (request) => describeRequest(request)
    },
    {
      method: 'POST',
      path: '/with-year',
      options: { validate: { query: yearQuery } },
      handler: (request) => ({
        ...describeRequest(request),
        payload: request.payload
      })
    }
  ])

  return server
}

function createBrowser(server) {
  let cookie = ''

  return {
    async request(method, url, payload, headers = {}) {
      const response = await server.inject({
        method,
        url,
        payload,
        headers: cookie ? { ...headers, cookie } : headers
      })
      const setCookie = response.headers['set-cookie']

      if (setCookie) {
        cookie = setCookie.map((value) => value.split(';')[0]).join('; ')
      }

      return response
    }
  }
}

async function browse() {
  const server = await createServer()
  const browser = createBrowser(server)

  return {
    get: (url) => browser.request('GET', url),
    post: (url, payload) => browser.request('POST', url, payload)
  }
}

describe('sessionYearAndLanguage plugin', () => {
  describe('arriving with a year and a language', () => {
    test('saves both and redirects to the address without them', async () => {
      const { get } = await browse()

      const arrival = await get('/with-year?year=2026&lang=cy')

      expect(arrival.statusCode).toBe(302)
      expect(arrival.headers.location).toBe('/with-year')
    })

    test('the next page shows the saved year and Welsh', async () => {
      const { get } = await browse()

      await get('/with-year?year=2026&lang=cy')
      const next = await get('/with-year')

      expect(next.statusCode).toBe(200)
      expect(next.result).toMatchObject({ year: 2026, locale: 'cy' })
    })

    test('keeps every other query value in the address', async () => {
      const { get } = await browse()

      const arrival = await get(
        '/with-year?from=search&year=2026&lang=cy&page=2'
      )

      expect(arrival.statusCode).toBe(302)
      expect(arrival.headers.location).toBe('/with-year?from=search&page=2')
    })

    test('a page opened with only a language saves it and drops it', async () => {
      const { get } = await browse()

      const arrival = await get('/without-year?lang=cy')
      const next = await get('/without-year')

      expect(arrival.headers.location).toBe('/without-year')
      expect(next.result.locale).toBe('cy')
    })
  })

  describe('an address that could be read as another website', () => {
    test.each([
      ['two slashes', '//example.org?lang=cy'],
      ['a slash and a backslash', '/\\example.org?lang=cy'],
      ['two backslashes after the slash', '/\\\\example.org?year=2026']
    ])(
      'is not redirected, so it cannot send the user elsewhere (%s)',
      async (_, url) => {
        const { get } = await browse()

        const response = await get(url)

        expect(response.statusCode).not.toBe(302)
        expect(response.headers.location).toBeUndefined()
      }
    )

    test('a year in it is not saved', async () => {
      const { get } = await browse()

      await get('//example.org?year=2026')
      const next = await get('/with-year')

      expect(next.statusCode).toBe(400)
    })
  })

  describe('a value that is not valid', () => {
    test('an unknown language is ignored and removed, and the language in use stays', async () => {
      const { get } = await browse()

      await get('/without-year?lang=cy')
      const unknown = await get('/without-year?lang=fr')
      const next = await get('/without-year')

      expect(unknown.statusCode).toBe(302)
      expect(unknown.headers.location).toBe('/without-year')
      expect(next.result.locale).toBe('cy')
    })

    test('an unknown language with no language in use leaves the default', async () => {
      const { get } = await browse()

      const unknown = await get('/without-year?lang=fr')
      const next = await get('/without-year')

      expect(unknown.headers.location).toBe('/without-year')
      expect(next.result.locale).toBe('en')
    })

    test.each([
      ['a year too far away', '2030'],
      ['a year long past', '1999'],
      ['a value that is not a year', 'abc'],
      ['a year that is not four digits', '202'],
      ['an empty year', '']
    ])(
      '%s is ignored and removed, and the saved year stays',
      async (_, value) => {
        const { get } = await browse()

        await get('/with-year?year=2025')
        const invalid = await get(`/with-year?year=${value}&from=search`)
        const next = await get('/with-year')

        expect(invalid.statusCode).toBe(302)
        expect(invalid.headers.location).toBe('/with-year?from=search')
        expect(next.result.year).toBe(2025)
      }
    )

    test('a year that cannot be chosen is left for the route when none is saved', async () => {
      const { get } = await browse()

      const unchoosable = await get('/with-year?year=1999')
      const notAYear = await get('/with-year?year=abc')

      expect(unchoosable.statusCode).toBe(200)
      expect(unchoosable.result.year).toBe(1999)
      expect(notAYear.statusCode).toBe(400)
    })

    test('a year repeated in the address is ignored and removed', async () => {
      const { get } = await browse()

      await get('/with-year?year=2025')
      const repeated = await get('/with-year?year=2026&year=2025')
      const next = await get('/with-year')

      expect(repeated.headers.location).toBe('/with-year')
      expect(next.result.year).toBe(2025)
    })
  })

  describe('changing the year', () => {
    test('a chosen year replaces the saved one for the next pages', async () => {
      const { get } = await browse()

      await get('/with-year?year=2026')
      await get('/with-year?year=2025')
      const next = await get('/with-year')

      expect(next.result.year).toBe(2025)
    })
  })

  describe('opened without a saved year or language', () => {
    test('a page that needs a year behaves as it does today', async () => {
      const { get } = await browse()

      const response = await get('/with-year')

      expect(response.statusCode).toBe(400)
    })

    test('a page opened with no query is untouched and in English', async () => {
      const { get } = await browse()

      const response = await get('/without-year')

      expect(response.statusCode).toBe(200)
      expect(response.result).toMatchObject({ year: null, locale: 'en' })
    })

    test('a page that takes no year is not given one', async () => {
      const { get } = await browse()

      await get('/with-year?year=2026')
      const response = await get('/without-year')

      expect(response.result.year).toBeNull()
      expect(response.result.query).toEqual({})
    })
  })

  describe('submitting from a page', () => {
    test('the year the page showed wins over the year saved from another tab', async () => {
      const { get, post } = await browse()

      await get('/with-year?year=2026')
      await get('/with-year?year=2025')
      const response = await post('/with-year', { year: '2026', note: 'x' })

      expect(response.statusCode).toBe(200)
      expect(response.result.year).toBe(2026)
      expect(response.result.payload).toEqual({ note: 'x' })
    })

    test('with no year in the form the saved year is used', async () => {
      const { get, post } = await browse()

      await get('/with-year?year=2026')
      const response = await post('/with-year', { note: 'x' })

      expect(response.result.year).toBe(2026)
    })

    test('a year in the form that cannot be chosen is ignored', async () => {
      const { get, post } = await browse()

      await get('/with-year?year=2026')
      const response = await post('/with-year', { year: '1999' })

      expect(response.result.year).toBe(2026)
    })

    test('a post whose body is plain text uses the saved year', async () => {
      const server = await createServer()
      const browser = createBrowser(server)

      await browser.request('GET', '/with-year?year=2026')
      const response = await browser.request(
        'POST',
        '/with-year',
        'year=2025',
        {
          'content-type': 'text/plain'
        }
      )

      expect(response.statusCode).toBe(200)
      expect(response.result.year).toBe(2026)
      expect(response.result.payload).toBe('year=2025')
    })

    test('a post with a year in its own address keeps using it', async () => {
      const { get, post } = await browse()

      await get('/with-year?year=2026')
      const response = await post('/with-year?year=2025', {})

      expect(response.statusCode).toBe(200)
      expect(response.result.year).toBe(2025)
    })
  })
})
