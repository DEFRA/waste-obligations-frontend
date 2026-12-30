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
    base: `/producer/${MOCK_AUTH_ORGANISATION_ID}`
  },
  { label: 'a compliance scheme', base: `/cso/${MOCK_COMPLIANCE_SCHEME_ID}` }
]

const prefixes = [
  { label: 'directly', prefix: '' },
  { label: 'behind the reverse proxy', prefix: FORWARDED_PREFIX }
]

describe('back link on the year pages', () => {
  let server
  let authHeaders

  beforeAll(async () => {
    ;({ server, authHeaders } = await startAuthenticatedTestServer())
    server.app.wasteOrganisationsApi = {
      getOrganisation: vi.fn().mockResolvedValue({
        id: MOCK_AUTH_ORGANISATION_ID,
        name: 'Example Operator Ltd',
        businessCountry: 'GB-ENG'
      })
    }
    server.app.wasteObligationsApi = {
      getOrganisationObligations: vi
        .fn()
        .mockResolvedValue({ obligations: [] }),
      getOrganisationPrns: vi
        .fn()
        .mockResolvedValue({ prns: [], total: 0, page: 1, pageSize: 100 }),
      getComplianceDeclarations: vi
        .fn()
        .mockResolvedValue({ complianceDeclarations: [] })
    }
  })

  afterAll(async () => {
    await stopTestServer(server)
  })

  // Like a browser: keeps the cookies each response sets, follows redirects
  // and sends the forwarded prefix the proxy adds.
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

    async function visit(url) {
      const response = await send({ method: 'GET', url })

      expect(response.statusCode).toBe(200)

      return load(response.result)
    }

    // Continue on 'Choose a year', then open the page it redirects to.
    async function chooseYear(url, year, page) {
      const crumb = extractCrumbFromHtml(page.html())
      const response = await send({
        method: 'POST',
        url,
        payload: { obligationYear: String(year), [csrfCookieName]: crumb }
      })

      expect(response.statusCode).toBe(302)

      return visit(response.headers.location.slice(prefix.length))
    }

    return { send, visit, chooseYear }
  }

  function backLinkHref($) {
    return $('a.govuk-back-link').attr('href')
  }

  describe.each(userTypes)('for $label', ({ base }) => {
    const chooseYearUrl = `${base}/obligations/choose-year`

    describe.each(prefixes)('$label', ({ prefix }) => {
      test('goes from each year page to the page the year rules give, whatever page came before', async () => {
        const { visit, chooseYear } = browser(prefix)

        const chooseYearPage = await visit(chooseYearUrl)
        expect(backLinkHref(chooseYearPage)).toBe(
          `${config.get('eprPackaging.homeUrl')}?lang=en`
        )

        const recordPage = await chooseYear(chooseYearUrl, 2025, chooseYearPage)
        expect(recordPage('h1').text()).toContain('2025')
        expect(backLinkHref(recordPage)).toBe(`${prefix}${chooseYearUrl}`)

        const chooseYearAgain = await visit(chooseYearUrl)
        expect(backLinkHref(chooseYearAgain)).toBe(
          `${config.get('eprPackaging.homeUrl')}?lang=en`
        )

        const obligationsPage = await chooseYear(
          chooseYearUrl,
          currentYear,
          chooseYearAgain
        )
        expect(obligationsPage('h1').text()).toContain(String(currentYear))
        expect(backLinkHref(obligationsPage)).toBe(`${prefix}${chooseYearUrl}`)

        // Coming back to 'Choose a year' from the obligations page.
        expect(backLinkHref(await visit(chooseYearUrl))).toBe(
          `${config.get('eprPackaging.homeUrl')}?lang=en`
        )
      })
    })

    test.each(prefixes)(
      'goes back to account home from the obligations page when the user came from Packaging, $label',
      async ({ prefix }) => {
        const { send } = browser(prefix)
        const homeUrl = config.get('eprPackaging.homeUrl')
        const url = `${base}/obligations?year=${currentYear}`

        const fromPackaging = await send({
          method: 'GET',
          url,
          headers: { referer: `${new URL(homeUrl).origin}/` }
        })
        const fromHere = await send({ method: 'GET', url })

        expect(fromPackaging.statusCode).toBe(200)
        expect(backLinkHref(load(fromPackaging.result))).toBe(
          `${homeUrl}?lang=en`
        )
        expect(backLinkHref(load(fromHere.result))).toBe(
          `${prefix}${chooseYearUrl}`
        )
      }
    )

    test.each(prefixes)(
      'selects no year when opened again from account home, $label',
      async ({ prefix }) => {
        const { visit, chooseYear, send } = browser(prefix)
        // Browsers send only the origin of another site as the referrer.
        const referer = `${new URL(config.get('eprPackaging.homeUrl')).origin}/`
        await chooseYear(chooseYearUrl, currentYear, await visit(chooseYearUrl))

        const fromBackLink = await visit(chooseYearUrl)
        expect(fromBackLink('input[checked]').val()).toBe(String(currentYear))

        const fromHome = await send({
          method: 'GET',
          url: chooseYearUrl,
          headers: { referer }
        })
        expect(fromHome.statusCode).toBe(302)
        expect(fromHome.headers.location).toBe(`${prefix}${chooseYearUrl}`)
        expect(fromHome.headers['referrer-policy']).toBe('no-referrer')

        const page = await visit(chooseYearUrl)
        expect(page('input[checked]')).toHaveLength(0)
      }
    )

    test('keeps Welsh on the account home back link, on the page and on its error', async () => {
      const { visit, send } = browser('')
      const welshHome = `${config.get('eprPackaging.homeUrl')}?lang=cy`

      const page = await visit(`${chooseYearUrl}?lang=cy`)
      expect(backLinkHref(page)).toBe(welshHome)

      const response = await send({
        method: 'POST',
        url: `${chooseYearUrl}?lang=cy`,
        payload: { [csrfCookieName]: extractCrumbFromHtml(page.html()) }
      })

      expect(response.statusCode).toBe(200)
      expect(backLinkHref(load(response.result))).toBe(welshHome)
    })

    test("keeps account home as the back link on the 'Select a year' error", async () => {
      const { visit, send } = browser('')
      const page = await visit(chooseYearUrl)
      await visit(`${base}/obligations?year=${currentYear}`)

      const response = await send({
        method: 'POST',
        url: chooseYearUrl,
        payload: { [csrfCookieName]: extractCrumbFromHtml(page.html()) }
      })

      expect(response.statusCode).toBe(200)
      expect(backLinkHref(load(response.result))).toBe(
        `${config.get('eprPackaging.homeUrl')}?lang=en`
      )
    })
  })
})
