import { vi } from 'vitest'
import { load } from 'cheerio'

import { config } from '#/config/config.js'
import { getComplianceYear } from '#/server/common/helpers/compliance-year.js'
import {
  extractCrumbFromHtml,
  mergeCookieHeaders
} from '#/test-helpers/csrf-helper.js'
import { MOCK_AUTH_ORGANISATION_ID } from '#/test-helpers/auth-test-constants.js'
import { MOCK_COMPLIANCE_SCHEME_ID } from '#/test-helpers/mock-backend-account-api.js'
import {
  cookieHeadersFromResponse,
  injectAuthed,
  startAuthenticatedTestServer,
  stopTestServer
} from '#/test-helpers/auth-helper.js'

const FORWARDED_PREFIX = '/manage-recycling-obligations'
const csrfCookieName = config.get('csrf.cookie.name')
const currentYear = getComplianceYear()

const userTypes = [
  {
    label: 'a direct producer',
    aboutPath: `/producer/${MOCK_AUTH_ORGANISATION_ID}/compliance/certificate`,
    heading: `About your ${currentYear} certificate of compliance`
  },
  {
    label: 'a compliance scheme',
    aboutPath: `/cso/${MOCK_COMPLIANCE_SCHEME_ID}/compliance/statement`,
    heading: `About your ${currentYear} statement of compliance`
  }
]

const prefixes = [
  { label: 'directly', prefix: '' },
  { label: 'behind the reverse proxy', prefix: FORWARDED_PREFIX }
]

// The cookie settings form is shown only when analytics is set up.
async function withAnalytics(run) {
  const previousKey = config.get('googleAnalytics.googleTagManagerKey')
  const previousId = config.get('googleAnalytics.measurementId')
  config.set('googleAnalytics.googleTagManagerKey', 'GTM-TEST')
  config.set('googleAnalytics.measurementId', 'G-TEST')

  try {
    return await run()
  } finally {
    config.set('googleAnalytics.googleTagManagerKey', previousKey)
    config.set('googleAnalytics.measurementId', previousId)
  }
}

describe('back link on the cookies page', () => {
  let server
  let authHeaders

  beforeAll(async () => {
    ;({ server, authHeaders } = await startAuthenticatedTestServer())
    server.app.wasteOrganisationsApi = {
      getOrganisation: vi.fn().mockResolvedValue({
        id: MOCK_AUTH_ORGANISATION_ID,
        name: 'Example Operator Ltd',
        businessCountry: 'GB-ENG',
        registrations: [
          {
            type: 'LARGE_PRODUCER',
            status: 'REGISTERED',
            registrationYear: currentYear
          }
        ]
      })
    }
    server.app.wasteObligationsApi = {
      getOrganisationObligations: vi
        .fn()
        .mockResolvedValue({ obligations: [] }),
      getComplianceDeclarations: vi
        .fn()
        .mockResolvedValue({ complianceDeclarations: [] })
    }
  })

  afterAll(async () => {
    await stopTestServer(server)
  })

  // Like a browser: keeps the cookies each response sets, follows a redirect
  // within this service and sends the forwarded prefix the proxy adds.
  function browser(prefix) {
    let headers = authHeaders
    const proxyHeaders = prefix ? { 'x-forwarded-prefix': prefix } : {}

    async function send(options) {
      const response = await injectAuthed(
        server,
        { ...options, headers: { ...proxyHeaders, ...options.headers } },
        headers
      )
      // The newest cookies come first: the merge keeps the first of each name.
      headers = mergeCookieHeaders(cookieHeadersFromResponse(response), headers)

      return response
    }

    async function follow(response) {
      if (response.statusCode !== 302) {
        return response
      }

      const location = response.headers.location
      expect(location.startsWith(`${prefix}/`)).toBe(true)

      return follow(
        await send({ method: 'GET', url: location.slice(prefix.length) })
      )
    }

    async function visit(url) {
      const response = await follow(await send({ method: 'GET', url }))

      expect(response.statusCode).toBe(200)

      return load(response.result)
    }

    async function saveCookieSettings(cookiesPage) {
      const response = await follow(
        await send({
          method: 'POST',
          url: '/cookies',
          payload: {
            analytics: 'false',
            [csrfCookieName]: extractCrumbFromHtml(cookiesPage.html())
          }
        })
      )

      expect(response.statusCode).toBe(200)

      return load(response.result)
    }

    return { visit, saveCookieSettings }
  }

  function backLinkHref($) {
    return $('a.govuk-back-link').attr('href')
  }

  describe.each(userTypes)('for $label', ({ aboutPath, heading }) => {
    test.each(prefixes)(
      'goes back to the page the cookies page was opened from, $label',
      async ({ prefix }) => {
        const { visit } = browser(prefix)

        const aboutPage = await visit(`${aboutPath}?year=${currentYear}`)
        expect(aboutPage('h1').text()).toContain(heading)

        const cookiesPage = await visit('/cookies')
        const backHref = backLinkHref(cookiesPage)
        expect(backHref).toBe(`${prefix}${aboutPath}?year=${currentYear}`)

        const pageBack = await visit(backHref.slice(prefix.length))
        expect(pageBack('h1').text()).toContain(heading)
      }
    )

    test('still goes back to the earlier page after the cookie settings are saved', async () => {
      await withAnalytics(async () => {
        const { visit, saveCookieSettings } = browser('')

        await visit(`${aboutPath}?year=${currentYear}`)
        const savedPage = await saveCookieSettings(await visit('/cookies'))

        expect(savedPage('h1').text()).toContain('Cookies')
        expect(backLinkHref(savedPage)).toBe(`${aboutPath}?year=${currentYear}`)
      })
    })
  })

  test('goes to account home when no earlier page of this service was opened', async () => {
    const { visit } = browser('')

    expect(backLinkHref(await visit('/cookies'))).toBe(
      `${config.get('eprPackaging.homeUrl')}?lang=en`
    )
  })
})
