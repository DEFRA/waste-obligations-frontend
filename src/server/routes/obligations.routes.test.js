import { vi } from 'vitest'

import { config } from '#/config/config.js'
import { CONSENT_COOKIE_NAME } from '#/config/cookie-config.js'
import { EPR_PACKAGING_BASIC_USER_SERVICE_ROLE } from '#/server/auth/constants.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { ApiError } from '#/server/services/base/api-error.js'
import {
  injectAuthedPostForm,
  mergeCookieHeaders
} from '#/test-helpers/csrf-helper.js'
import {
  authenticate,
  injectAuthed,
  startAuthenticatedTestServer,
  stopTestServer
} from '#/test-helpers/auth-helper.js'
import { MOCK_AUTH_ORGANISATION_ID } from '#/test-helpers/auth-test-constants.js'
import {
  MOCK_COMPLIANCE_SCHEME_ID,
  createMockBackendAccountApiService
} from '#/test-helpers/mock-backend-account-api.js'
import { getComplianceYear } from '#/server/common/helpers/compliance-year.js'
import { getNonPrefixedServiceLinkHrefs } from '#/test-helpers/proxy-link-assertions.js'

const organisationId = MOCK_AUTH_ORGANISATION_ID
const schemeId = MOCK_COMPLIANCE_SCHEME_ID
const unauthorisedOrganisationId = '923fa611-571c-4948-ab7d-fbb75e75ed65'
const unauthorisedSchemeId = '923fa611-571c-4948-ab7d-fbb75e75ed66'
const FORWARDED_PREFIX = '/manage-recycling-obligations'
const currentYear = getComplianceYear()

function buildOrganisation(overrides = {}) {
  return {
    id: organisationId,
    name: 'Example Operator Ltd',
    tradingName: 'Example Trading Name',
    registrations: [currentYear, currentYear + 1].map((registrationYear) => ({
      type: 'COMPLIANCE_SCHEME',
      status: 'REGISTERED',
      registrationYear
    })),
    businessCountry: 'GB-ENG',
    ...overrides
  }
}

function buildObligationsResponse() {
  return {
    obligations: [
      {
        material: 'Plastic',
        recyclingTarget: 0.75,
        tonnages: {
          material: 100,
          awaitingAcceptance: 10,
          accepted: 50,
          outstanding: 25,
          obligated: 75
        },
        status: 'NotMet'
      }
    ]
  }
}

const NO_DATA_MATERIALS = [
  'Aluminium',
  'Glass',
  'GlassRemelt',
  'Paper',
  'Plastic',
  'Steel',
  'Wood'
]

function buildNoDataYetObligationsResponse() {
  return {
    obligations: NO_DATA_MATERIALS.map((material) => ({
      material,
      recyclingTarget: 0.5,
      tonnages: {
        material: 0,
        awaitingAcceptance: 0,
        accepted: 0,
        outstanding: null,
        obligated: null
      },
      status: 'NoDataYet'
    }))
  }
}

function buildPrnsResponse() {
  return {
    prns: [
      { id: 'prn-1', obligationYear: currentYear },
      { id: 'prn-2', obligationYear: currentYear },
      { id: 'prn-3', obligationYear: currentYear }
    ],
    total: 3,
    page: 1,
    pageSize: 100
  }
}

describe('obligations routes', () => {
  let server
  let authHeaders
  let previousManageObligationsFlag
  let previousShowPrnsFlag

  const getOrganisationMock = vi.fn()
  const getOrganisationObligationsMock = vi.fn()
  const getOrganisationPrnsMock = vi.fn()
  const getComplianceDeclarationsMock = vi.fn()

  beforeAll(async () => {
    previousManageObligationsFlag = config.get('features.manageObligations')
    previousShowPrnsFlag = config.get('features.showPrns')
    config.set('features.manageObligations', true)
    config.set('features.showPrns', true)
    ;({ server, authHeaders } = await startAuthenticatedTestServer())
  })

  beforeEach(() => {
    getOrganisationMock.mockReset().mockResolvedValue(buildOrganisation())
    getOrganisationObligationsMock
      .mockReset()
      .mockResolvedValue(buildObligationsResponse())
    getOrganisationPrnsMock.mockReset().mockResolvedValue(buildPrnsResponse())
    getComplianceDeclarationsMock
      .mockReset()
      .mockResolvedValue({ complianceDeclarations: [] })

    server.app.wasteOrganisationsApi = {
      getOrganisation: getOrganisationMock
    }
    server.app.wasteObligationsApi = {
      getOrganisationObligations: getOrganisationObligationsMock,
      getOrganisationPrns: getOrganisationPrnsMock,
      exportOrganisationPrns: async function* (id, year) {
        const { prns } = await getOrganisationPrnsMock(id, {
          obligationYear: year
        })
        yield* prns.filter((note) => note.obligationYear === year)
      },
      getComplianceDeclarations: getComplianceDeclarationsMock
    }
  })

  afterAll(async () => {
    await stopTestServer(server)
    config.set('features.manageObligations', previousManageObligationsFlag)
    config.set('features.showPrns', previousShowPrnsFlag)
  })

  test.each([
    ['producer home', `/producer/${organisationId}/obligations`, 1],
    ['CSO home', `/cso/${schemeId}/obligations`, 1],
    [
      'producer material',
      `/producer/${organisationId}/obligations/aluminium`,
      0
    ],
    ['CSO material', `/cso/${schemeId}/obligations/aluminium`, 0]
  ])('%s starts all page reads in parallel', async (_, path, homeCalls) => {
    const { promise: gate, resolve: release } = Promise.withResolvers()
    getOrganisationMock.mockImplementation(async () => {
      await gate
      return buildOrganisation()
    })

    const response = injectAuthed(
      server,
      { method: 'GET', url: `${path}?year=${currentYear}` },
      authHeaders
    )

    try {
      await vi.waitFor(() => {
        expect(getOrganisationMock).toHaveBeenCalledOnce()
        expect(getOrganisationObligationsMock).toHaveBeenCalledOnce()
        expect(getComplianceDeclarationsMock).toHaveBeenCalledTimes(homeCalls)
        expect(getOrganisationPrnsMock).toHaveBeenCalledTimes(homeCalls)
      })
    } finally {
      release()
    }

    expect((await response).statusCode).toBe(statusCodes.ok)
  })

  test.each([
    ['producer', `/producer/${unauthorisedOrganisationId}/obligations`],
    ['CSO', `/cso/${unauthorisedSchemeId}/obligations`]
  ])(
    '%s obligations does not load page data without access',
    async (_, path) => {
      const response = await injectAuthed(
        server,
        { method: 'GET', url: `${path}?year=${currentYear}` },
        authHeaders
      )

      expect(response.statusCode).toBe(statusCodes.forbidden)
      expect(getOrganisationMock).not.toHaveBeenCalled()
      expect(getOrganisationObligationsMock).not.toHaveBeenCalled()
      expect(getComplianceDeclarationsMock).not.toHaveBeenCalled()
      expect(getOrganisationPrnsMock).not.toHaveBeenCalled()
    }
  )

  test.each([
    `/producer/${organisationId}/obligations`,
    `/cso/${schemeId}/obligations`
  ])(
    'keeps the organisation 404 when another read fails first on %s',
    async (path) => {
      const { promise, reject } = Promise.withResolvers()
      getOrganisationMock.mockReturnValueOnce(promise)
      getOrganisationObligationsMock.mockRejectedValueOnce(
        new Error('Obligations unavailable')
      )
      const response = injectAuthed(
        server,
        { method: 'GET', url: `${path}?year=${currentYear}` },
        authHeaders
      )
      try {
        await vi.waitFor(() =>
          expect(getOrganisationObligationsMock).toHaveBeenCalledOnce()
        )
      } finally {
        reject(new ApiError({ status: statusCodes.notFound }))
      }
      expect((await response).statusCode).toBe(statusCodes.notFound)
    }
  )

  describe('producer obligations home', () => {
    const url = `/producer/${organisationId}/obligations?year=${currentYear}`

    test('renders the manage obligations page', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('Manage your'))
      expect(result).toEqual(expect.stringContaining('recycling obligations'))
      expect(result).toEqual(expect.stringContaining('Example Operator Ltd'))
      expect(result).toEqual(expect.stringContaining('Environment Agency'))
      expect(result).toEqual(expect.stringContaining('Plastic'))
      expect(result).toEqual(
        expect.stringContaining('aria-labelledby="how-to-meet-heading"')
      )
      expect(result).toEqual(
        expect.stringContaining('aria-labelledby="glass-heading"')
      )
      expect(result).toEqual(expect.stringContaining('scope="row"'))
      expect(result).toContain('>Glass re-melt</a>')
      expect(result).not.toContain('Glass remelt')
      expect(result).toEqual(
        expect.stringContaining('Submit your certificate of compliance')
      )
      expect(result).toEqual(expect.stringContaining('Submit your certificate'))
    })

    test('shows a view link instead of the submit link once the year is submitted', async () => {
      getComplianceDeclarationsMock.mockResolvedValueOnce({
        complianceDeclarations: [
          {
            id: '6512a0f0c0ffee0000000001',
            obligationYear: currentYear,
            status: 'Submitted'
          }
        ]
      })

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('View your certificate'))
      expect(result).toEqual(
        expect.stringContaining(
          `/compliance/certificate/6512a0f0c0ffee0000000001`
        )
      )
      expect(result).not.toEqual(
        expect.stringContaining('Submit your certificate')
      )
    })

    describe('csoc tile states', () => {
      const deadlinePassedDate = '2027-02-01T12:00:00Z'
      const cancelled = [
        { id: 'cancelled-1', obligationYear: currentYear, status: 'Cancelled' }
      ]

      async function getPage({ declarations = [], date } = {}) {
        getComplianceDeclarationsMock.mockResolvedValueOnce({
          complianceDeclarations: declarations
        })

        if (date) {
          vi.useFakeTimers({ toFake: ['Date'] })
          vi.setSystemTime(new Date(date))
        }

        try {
          return await injectAuthed(server, { method: 'GET', url }, authHeaders)
        } finally {
          vi.useRealTimers()
        }
      }

      afterEach(() => {
        vi.useRealTimers()
      })

      test('submit: offers the submit button before the deadline', async () => {
        const { result, statusCode } = await getPage()

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(
          expect.stringContaining('Submit your certificate of compliance')
        )
        expect(result).toEqual(
          expect.stringContaining('Submit your certificate')
        )
      })

      test('submitted: links to the submitted certificate and hides the submit button', async () => {
        const { result, statusCode } = await getPage({
          declarations: [
            {
              id: '6512a0f0c0ffee0000000001',
              obligationYear: currentYear,
              status: 'Submitted'
            }
          ]
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(expect.stringContaining('View your certificate'))
        expect(result).toEqual(
          expect.stringContaining(
            '/compliance/certificate/6512a0f0c0ffee0000000001'
          )
        )
        expect(result).not.toEqual(
          expect.stringContaining('Submit your certificate')
        )
      })

      test('cancelled: offers resubmission before the deadline', async () => {
        const { result, statusCode } = await getPage({
          declarations: cancelled
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(
          expect.stringContaining('Resubmit your certificate of compliance')
        )
        expect(result).toEqual(
          expect.stringContaining('Resubmit your certificate')
        )
        expect(result).not.toEqual(expect.stringContaining('You missed'))
      })

      test('missed: shows the missed deadline copy with no submit button after the deadline', async () => {
        const { result, statusCode } = await getPage({
          date: deadlinePassedDate
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(
          expect.stringContaining(
            'You missed the certificate of compliance deadline'
          )
        )
        expect(result).toEqual(
          expect.stringContaining('The Environment Agency will contact you')
        )
        expect(result).not.toEqual(
          expect.stringContaining('Submit your certificate')
        )
        expect(result).not.toEqual(
          expect.stringContaining('Resubmit your certificate')
        )
      })

      test('missed-cancelled: explains that a cancelled year can no longer be resubmitted after the deadline', async () => {
        const { result, statusCode } = await getPage({
          declarations: cancelled,
          date: deadlinePassedDate
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(
          expect.stringContaining(
            'You missed the certificate of compliance deadline'
          )
        )
        expect(result).toEqual(
          expect.stringContaining('you can no longer resubmit your certificate')
        )
        expect(result).not.toEqual(
          expect.stringContaining('Resubmit your certificate')
        )
      })
    })

    test('lists the links under review in the same words as the design', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(result).toContain('>View all PRNs and PERNs</a>')
      expect(result).not.toContain('Search PRNs and PERNs')
    })

    test('shows the headings, warning and deadline in Welsh', async () => {
      const { result: html } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&lang=cy` },
        authHeaders
      )
      const result = html.replaceAll('&#39;', "'")

      expect(result).toMatch(
        />Sut i gyflawni'ch rhwymedigaethau ailgylchu<\/h2>/
      )
      expect(result).toContain("Sut i gyflawni'r rhwymedigaeth ailgylchu gwydr")
      expect(result).toContain(
        "Rhaid i 76% o leiaf o'ch rhwymedigaeth ailgylchu gwydr fod yn PRNs neu PERNs gwydr aildoddi."
      )
      expect(result).toContain(
        "Os collwch chi'r dyddiad cau yma, fe allech chi wynebu camau gorfodi."
      )
      expect(result).toMatch(
        /Mae gennych chi tan\s*<strong>31 Ionawr \d{4}<\/strong> i gyflawni'ch rhwymedigaethau ailgylchu ar gyfer \d{4}\./
      )
      expect(result).not.toContain('You may face enforcement action')
      expect(result).not.toContain('How to meet your recycling obligations')
    })

    test('shows the submit button and page title in Welsh', async () => {
      const { result: html } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&lang=cy` },
        authHeaders
      )
      const result = html.replaceAll('&#39;', "'")

      expect(result).toContain('Cyflwyno eich tystysgrif')
      expect(result).toMatch(/<title>[^<]*Rheoli'ch rhwymedigaethau ailgylchu/)
    })

    test('lists the same link in Welsh', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&lang=cy` },
        authHeaders
      )

      expect(result).toContain('>Gweld yr holl PERNs a PRNs</a>')
    })

    test('renders the deadline and submit sentences with the date in bold', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(result).toMatch(
        /You have until\s*<strong>31 January \d{4}<\/strong> to meet your recycling obligations for \d{4}\./
      )
      expect(result).toMatch(/Submit your certificate of compliance/)
      expect(result).toMatch(
        /An approved or delegated person must submit your \d{4} certificate of compliance on or before/
      )
      expect(result).toMatch(/31 January \d{4}/)
    })

    test('renders the submit sentence in Welsh with the date in bold', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&lang=cy` },
        authHeaders
      )

      expect(result).toMatch(/Cyflwyno eich tystysgrif cydymffurfio/)
      expect(result).toMatch(
        /Rhaid i berson wedi’i gymeradwyo neu wedi’i ddirprwyo gyflwyno’ch tystysgrif cydymffurfio \d{4} ar neu cyn 31 Ionawr \d{4}./
      )
    })

    test('shows the awaiting acceptance count', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(result).toEqual(expect.stringContaining('3'))
      expect(result).toEqual(
        expect.stringContaining('Accept or reject PRNs and PERNs')
      )
    })

    test('hides accept/reject links when the feature flag is off', async () => {
      config.set('features.showPrns', false)

      try {
        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).not.toEqual(
          expect.stringContaining('Accept or reject PRNs and PERNs')
        )
      } finally {
        config.set('features.showPrns', true)
      }
    })

    test('prefixes links for a reverse proxy', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url,
          headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining(
          `href="${FORWARDED_PREFIX}/producer/${organisationId}/prns?year=${currentYear}"`
        )
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('returns 403 when the user is not enrolled in the organisation', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${unauthorisedOrganisationId}/obligations?year=${currentYear}`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
    })

    test('keeps Google Analytics on a 403 page when analytics consent is accepted', async () => {
      const previousKey = config.get('googleAnalytics.googleTagManagerKey')
      config.set('googleAnalytics.googleTagManagerKey', 'GTM-ABC123')
      const consent = Buffer.from(
        JSON.stringify({
          confirmed: true,
          essential: true,
          analytics: true
        })
      ).toString('base64')

      try {
        const { result, statusCode, headers } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `/producer/${unauthorisedOrganisationId}/obligations?year=${currentYear}`,
            headers: mergeCookieHeaders(authHeaders, {
              cookie: `${CONSENT_COOKIE_NAME}=${consent}; _ga=GA1.1.1`
            })
          },
          authHeaders
        )

        const setCookieHeaders = [headers['set-cookie']].flat().filter(Boolean)

        expect(statusCode).toBe(statusCodes.forbidden)
        expect(result).toEqual(
          expect.stringContaining('googletagmanager.com/gtm.js')
        )
        expect(
          setCookieHeaders.some(
            (header) =>
              header.startsWith('_ga=') && header.includes('01 Jan 1970')
          )
        ).toBe(false)
        expect(result).toEqual(
          expect.stringContaining(
            "gtag('consent','update',{analytics_storage:'granted'})"
          )
        )
        expect(result.split("'gtm.start'")).toHaveLength(2)
        const defaultAt = result.indexOf("gtag('consent','default'")
        const updateAt = result.indexOf("gtag('consent','update'")
        const cookiePathAt = result.indexOf("gtag('set',{'cookie_path'")
        const startAt = result.indexOf("'gtm.start'")

        // the grant must be queued before GTM's start event
        expect(defaultAt).toBeLessThan(updateAt)
        expect(updateAt).toBeLessThan(cookiePathAt)
        expect(cookiePathAt).toBeLessThan(startAt)
        expect(result.indexOf("gtag('consent','default'")).toBeLessThan(
          result.indexOf('googletagmanager.com/gtm.js')
        )
      } finally {
        config.set('googleAnalytics.googleTagManagerKey', previousKey)
      }
    })

    test('grants consent before the direct GA4 tag when only a measurement ID is set', async () => {
      const previousKey = config.get('googleAnalytics.googleTagManagerKey')
      const previousId = config.get('googleAnalytics.measurementId')
      config.set('googleAnalytics.googleTagManagerKey', '')
      config.set('googleAnalytics.measurementId', 'G-ABC123')
      const consent = Buffer.from(
        JSON.stringify({ confirmed: true, essential: true, analytics: true })
      ).toString('base64')

      try {
        const { result, statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `/producer/${unauthorisedOrganisationId}/obligations?year=${currentYear}`,
            headers: mergeCookieHeaders(authHeaders, {
              cookie: `${CONSENT_COOKIE_NAME}=${consent}`
            })
          },
          authHeaders
        )
        const defaultAt = result.indexOf("gtag('consent','default'")
        const updateAt = result.indexOf("gtag('consent','update'")

        expect(statusCode).toBe(statusCodes.forbidden)
        expect(result.split("gtag('consent','update'")).toHaveLength(2)
        expect(defaultAt).toBeLessThan(updateAt)
        expect(updateAt).toBeLessThan(result.indexOf("gtag('js'"))
        expect(updateAt).toBeLessThan(result.indexOf("gtag('config'"))
        expect(result).not.toEqual(
          expect.stringContaining('googletagmanager.com/gtm.js')
        )
      } finally {
        config.set('googleAnalytics.googleTagManagerKey', previousKey)
        config.set('googleAnalytics.measurementId', previousId)
      }
    })

    test('sends a denied consent default and no tags before the user chooses', async () => {
      const previousKey = config.get('googleAnalytics.googleTagManagerKey')
      config.set('googleAnalytics.googleTagManagerKey', 'GTM-ABC123')

      try {
        const { result, statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `/producer/${unauthorisedOrganisationId}/obligations?year=${currentYear}`
          },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.forbidden)
        expect(result).toEqual(
          expect.stringContaining(
            "gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',wait_for_update:500})"
          )
        )
        expect(result).not.toEqual(
          expect.stringContaining("'consent','update'")
        )
        expect(result).not.toEqual(
          expect.stringContaining('googletagmanager.com/gtm.js')
        )
      } finally {
        config.set('googleAnalytics.googleTagManagerKey', previousKey)
      }
    })

    test('returns 400 when the organisation id is not a GUID', async () => {
      const { statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: '/producer/not-a-guid/obligations?year=2026' },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.badRequest)
    })
  })

  describe('future year', () => {
    const futureYear = 2027
    const producerUrl = `/producer/${organisationId}/obligations?year=${futureYear}`
    const csoUrl = `/cso/${schemeId}/obligations?year=${futureYear}`

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getOrganisationObligationsMock.mockResolvedValue(
        buildNoDataYetObligationsResponse()
      )
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    test('asks the API for the future year', async () => {
      await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )

      expect(getOrganisationObligationsMock).toHaveBeenCalledWith(
        organisationId,
        futureYear
      )
    })

    test('shows the future year in the heading, deadline, tile heading and accept/reject link', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        `Manage your ${futureYear} recycling obligations`
      )
      expect(result).toMatch(
        new RegExp(
          `You have until\\s*<strong>31 January ${futureYear + 1}</strong> to meet your recycling obligations for ${futureYear}\\.`
        )
      )
      expect(result).toContain(`Review your PRNs and PERNs for ${futureYear}`)
      expect(result).toContain(
        `Accept or reject PRNs and PERNs for ${futureYear}`
      )
      expect(result).toContain(
        `/producer/${organisationId}/prns?year=${futureYear}`
      )
    })

    test('tags every material and the totals as No data yet with dashes for the obligation', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )

      // six material rows (glass is aggregated) and totals, plus the two
      // glass breakdown rows and their totals
      expect(result.match(/No data yet/g)).toHaveLength(10)
      expect(result).not.toContain('govuk-tag--red')
      expect(result).not.toContain('govuk-tag--green')
      expect(result).toContain('aria-hidden="true">-</span>')
    })

    test('tags every material as No data yet when the API returns no obligations for the year', async () => {
      getOrganisationObligationsMock.mockResolvedValue({ obligations: [] })

      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )

      expect(result.match(/No data yet/g)).toHaveLength(10)
      expect(result).not.toContain('govuk-tag--green')
      expect(result).not.toContain('govuk-tag--red')
    })

    test('shows the future year for a compliance scheme', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: csoUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        `Manage your ${futureYear} recycling obligations`
      )
      expect(result).toContain(`/cso/${schemeId}/prns?year=${futureYear}`)
      expect(result.match(/No data yet/g)).toHaveLength(10)
    })

    test('shows the future year and the No data yet tags in Welsh', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: `${producerUrl}&lang=cy` },
        authHeaders
      )

      expect(result).toContain(String(futureYear))
      expect(result).toMatch(
        new RegExp(`<strong>31 Ionawr ${futureYear + 1}</strong>`)
      )
      expect(result).not.toContain('No data yet')
    })

    describe('content for a year with no obligations calculated', () => {
      const decemberWastePrns = {
        prns: [
          {
            id: 'prn-1',
            status: 'AwaitingAcceptance',
            obligationYear: 2026,
            decemberWaste: true
          }
        ],
        total: 1,
        page: 1,
        pageSize: 100
      }

      test('explains the obligations are not calculated yet, with the years', async () => {
        const { result } = await injectAuthed(
          server,
          { method: 'GET', url: producerUrl },
          authHeaders
        )

        expect(result).toContain(
          'Your 2027 recycling obligations have not been calculated yet. They will be calculated after:'
        )
        expect(result).toContain('you submit your packaging data for 2026')
        expect(result).toContain(
          'your environmental regulator accepts your H1 and H2 packaging data submissions'
        )
        expect(result).toContain('Until then, you can:')
        expect(result).toContain(
          'You will see data for PRNs and PERNs you have acquired in the table below.'
        )
        expect(result).not.toContain('Acquire and accept packaging waste')
      })

      test('explains December waste with both years when an awaiting note can go to either', async () => {
        getOrganisationPrnsMock.mockResolvedValue(decemberWastePrns)

        const { result } = await injectAuthed(
          server,
          { method: 'GET', url: producerUrl },
          authHeaders
        )

        expect(result).toContain(
          'Why does the recycling obligations table already have tonnage awaiting acceptance?'
        )
        expect(result).toContain(
          'can be accepted towards either your 2026 or 2027 recycling obligations'
        )
        expect(result).toContain(
          'will appear under ‘Tonnage awaiting acceptance’ for both 2026 and 2027'
        )
      })

      test('leaves out the December waste explanation when no note needs it', async () => {
        const { result } = await injectAuthed(
          server,
          { method: 'GET', url: producerUrl },
          authHeaders
        )

        expect(result).not.toContain(
          'Why does the recycling obligations table already have tonnage awaiting acceptance?'
        )
      })

      test('shows the same content in Welsh', async () => {
        getOrganisationPrnsMock.mockResolvedValue(decemberWastePrns)

        const { result } = await injectAuthed(
          server,
          { method: 'GET', url: `${producerUrl}&lang=cy` },
          authHeaders
        )

        expect(result).toContain(
          'Mae eich rhwymedigaethau ailgylchu 2027 heb gael eu cyfrifo eto.'
        )
        expect(result).toContain('Tan hynny, rydych chi’n gallu:')
        expect(result).toContain(
          'Pam mae gan y tabl rhwymedigaethau ailgylchu dunelledd yn aros i gael ei dderbyn yn barod?'
        )
        expect(result).toContain('rhwymedigaethau ailgylchu 2026 neu 2027')
        expect(result).toContain(
          'ar gyfer 2026 a 2027 nes ichi ei dderbyn at rwymedigaethau ailgylchu blwyddyn benodol.'
        )
        expect(result).not.toContain('have not been calculated yet')
        expect(result).not.toContain('December waste PRN or PERN')
      })

      test('does not offer to submit the certificate while nothing is calculated', async () => {
        const { result } = await injectAuthed(
          server,
          { method: 'GET', url: producerUrl },
          authHeaders
        )

        expect(result).toContain('Review your PRNs and PERNs for 2027')
        expect(result).not.toContain('Submit your certificate of compliance')
        expect(result).not.toContain('Submit certificate')
      })

      test('does not offer to submit the statement while nothing is calculated', async () => {
        const { result } = await injectAuthed(
          server,
          { method: 'GET', url: csoUrl },
          authHeaders
        )

        expect(result).not.toContain('Submit your statement of compliance')
        expect(result).not.toContain('Submit statement')
      })

      test('shows the usual advice when a material has data', async () => {
        getOrganisationObligationsMock.mockResolvedValue(
          buildObligationsResponse()
        )

        const { result } = await injectAuthed(
          server,
          { method: 'GET', url: producerUrl },
          authHeaders
        )

        expect(result).toContain('Acquire and accept packaging waste')
        expect(result).not.toContain('have not been calculated yet')
        expect(result).toContain('Submit your certificate of compliance')
      })

      test('shows the same content for a compliance scheme', async () => {
        const { result } = await injectAuthed(
          server,
          { method: 'GET', url: csoUrl },
          authHeaders
        )

        expect(result).toContain(
          'Your 2027 recycling obligations have not been calculated yet.'
        )
      })
    })

    test('shows the current year instead of a year beyond the next one', async () => {
      const { headers, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/obligations?year=2028`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/obligations?year=2026`
      )
    })

    test('shows the current year instead of next year outside December and January', async () => {
      vi.setSystemTime(new Date('2026-11-15T12:00:00Z'))

      const { headers, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/obligations?year=2026`
      )
    })

    test.each([
      [
        'producer',
        `/producer/${organisationId}/obligations?year=2025`,
        `/producer/${organisationId}/obligations/compliance-record`
      ],
      [
        'CSO',
        `/cso/${schemeId}/obligations?year=2024`,
        `/cso/${schemeId}/obligations/compliance-record`
      ]
    ])(
      'sends the %s to the compliance record page for a year with no obligations',
      async (_label, url, expected) => {
        const { headers, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.redirect)
        expect(headers.location).toBe(expected)
        expect(getOrganisationObligationsMock).not.toHaveBeenCalled()
      }
    )

    test('does not redirect a user who is not enrolled in the organisation past the 403', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${unauthorisedOrganisationId}/obligations?year=2025`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
    })
  })

  describe('choose a year', () => {
    const producerUrl = `/producer/${organisationId}/obligations/choose-year`
    const csoUrl = `/cso/${schemeId}/obligations/choose-year`

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    test('lists the next year, the current year and 2025, none selected', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('Choose a year')
      expect(result).toMatch(
        /value="2027"[\s\S]*value="2026"[\s\S]*value="2025"/
      )
      expect(result).not.toContain('checked')
      expect(result).toContain('id="csrf-crumb"')
    })

    test('does not offer the next year before December', async () => {
      vi.setSystemTime(new Date('2026-11-15T12:00:00Z'))

      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )

      expect(result).not.toContain('value="2027"')
      expect(result).toContain('value="2026"')
    })

    test('shows the page in Welsh', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: `${producerUrl}?lang=cy` },
        authHeaders
      )

      expect(result).toContain('Dewiswch flwyddyn')
      expect(result).toContain('Bwrw ymlaen')
    })

    test('shows the page for a compliance scheme', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: csoUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('value="2027"')
    })

    test('POST without a year shows the error summary and field error', async () => {
      const { result, statusCode } = await injectAuthedPostForm(
        server,
        { url: producerUrl, payload: {} },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('There is a problem')
      expect(result).toContain('href="#obligationYear"')
      expect(result).toContain('Error: Choose a year')
      expect(result).toMatch(/govuk-error-message[\s\S]*Select a year/)
    })

    test('POST without a year shows the error in Welsh', async () => {
      const { result } = await injectAuthedPostForm(
        server,
        { url: `${producerUrl}?lang=cy`, payload: {} },
        authHeaders
      )

      expect(result).toMatch(/govuk-error-message[\s\S]*Dewiswch flwyddyn/)
    })

    test.each([
      [
        'producer',
        producerUrl,
        2027,
        `/producer/${organisationId}/obligations?year=2027`
      ],
      [
        'producer',
        producerUrl,
        2026,
        `/producer/${organisationId}/obligations?year=2026`
      ],
      ['CSO', csoUrl, 2027, `/cso/${schemeId}/obligations?year=2027`],
      [
        'producer',
        producerUrl,
        2025,
        `/producer/${organisationId}/obligations/compliance-record`
      ],
      ['CSO', csoUrl, 2025, `/cso/${schemeId}/obligations/compliance-record`]
    ])(
      'POST for the %s with %i redirects to the matching page',
      async (_label, url, year, expected) => {
        const { headers, statusCode } = await injectAuthedPostForm(
          server,
          { url, payload: { obligationYear: String(year) } },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.redirect)
        expect(headers.location).toBe(expected)
      }
    )

    test('POST prefixes the redirect for a reverse proxy', async () => {
      const { headers } = await injectAuthedPostForm(
        server,
        {
          url: producerUrl,
          payload: { obligationYear: '2026' },
          headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
        },
        authHeaders
      )

      expect(headers.location).toBe(
        `${FORWARDED_PREFIX}/producer/${organisationId}/obligations?year=2026`
      )
    })

    test('has no service link missing the reverse proxy prefix', async () => {
      const { result } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: producerUrl,
          headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
        },
        authHeaders
      )

      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('POST without a valid CSRF crumb is rejected', async () => {
      const { statusCode } = await injectAuthed(
        server,
        { method: 'POST', url: producerUrl, payload: {} },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
    })

    test('returns 403 when the user is not enrolled in the organisation', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${unauthorisedOrganisationId}/obligations/choose-year`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
    })

    test('returns 400 when the organisation id is not a GUID', async () => {
      const { statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: '/producer/not-a-guid/obligations/choose-year' },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.badRequest)
    })
  })

  describe('compliance record page', () => {
    const producerUrl = `/producer/${organisationId}/obligations/compliance-record`
    const csoUrl = `/cso/${schemeId}/obligations/compliance-record`

    test('shows a producer the 2025 page', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('<h1 class="govuk-heading-xl">')
      expect(result).toContain('Your 2025 recycling obligations')
      expect(result).toContain(
        'You cannot manage your 2025 recycling obligations because the deadline has passed. You can:'
      )
      expect(result).toContain('view your PRNs and PERNs')
      expect(result).toContain(
        'download a list of your 2025 PRNs and PERNs (CSV)'
      )
      expect(result).toContain(
        'You cannot view your 2025 certificate of compliance because it was not submitted in the Report packaging data service.'
      )
      expect(result).toContain(
        'href="mailto:packagingproducers@environment-agency.gov.uk"'
      )
      expect(result).toContain('if you need help.')
      const linkTexts = [...result.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map(
        ([, text]) => text.trim()
      )
      expect(linkTexts).toContain('view your PRNs and PERNs')
      expect(linkTexts.filter((text) => /of compliance/i.test(text))).toEqual(
        []
      )
      expect(result).not.toContain('<table')
    })

    test('links Download to the CSV for 2025', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )
      expect(result).toContain(`href="${producerUrl}/prns.csv"`)
    })

    test('links a scheme Download link to its own CSV', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: csoUrl },
        authHeaders
      )
      expect(result).toContain(`href="${csoUrl}/prns.csv"`)
    })

    test('tells a compliance scheme the same about its statement', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: csoUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('Your 2025 recycling obligations')
      expect(result).toContain(
        'You cannot view your 2025 statement of compliance because it was not submitted in the Report packaging data service.'
      )
    })

    test('shows the page in Welsh', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: `${producerUrl}?lang=cy` },
        authHeaders
      )

      expect(result).toContain('Eich rhwymedigaethau ailgylchu ar gyfer 2025')
      expect(result).toContain(
        'Allwch chi ddim gweld eich tystysgrif cydymffurfio ar gyfer 2025 am na chafodd ei chyflwyno yn y gwasanaeth Rhoi gwybod am ddata pecynwaith.'
      )
      expect(result).toContain('os oes arnoch chi angen help.')
      expect(result).not.toContain('You cannot view')
    })

    test('tells a compliance scheme about its statement in Welsh', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${csoUrl}?lang=cy` },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('Eich rhwymedigaethau ailgylchu ar gyfer 2025')
      expect(result).toContain(
        'Allwch chi ddim gweld eich datganiad cydymffurfio ar gyfer 2025 am na chafodd ei chyflwyno yn y gwasanaeth Rhoi gwybod am ddata pecynwaith.'
      )
      expect(result).not.toContain('tystysgrif cydymffurfio')
      expect(result).not.toContain('You cannot view')
    })

    test.each([
      ['GB-SCT', 'producer.responsibility@sepa.org.uk'],
      ['GB-WLS', 'packaging@naturalresourceswales.gov.uk'],
      ['GB-NIR', 'packaging@daera-ni.gov.uk']
    ])('gives the regulator email for %s', async (businessCountry, email) => {
      getOrganisationMock.mockResolvedValue(
        buildOrganisation({ businessCountry })
      )

      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )

      expect(result).toContain(`href="mailto:${email}"`)
    })

    test('has no service link missing the reverse proxy prefix', async () => {
      const { result } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: producerUrl,
          headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
        },
        authHeaders
      )

      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('returns 403 when the user is not enrolled in the organisation', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${unauthorisedOrganisationId}/obligations/compliance-record`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
    })

    test('returns 403 when the user does not operate the scheme', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/cso/${unauthorisedSchemeId}/obligations/compliance-record`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
    })
  })

  describe('links to the Packaging PRN and PERN search', () => {
    let previousAllowedHosts

    beforeAll(() => {
      previousAllowedHosts = config.get('auth.azureAdB2c.allowedHosts')
      config.set('auth.azureAdB2c.allowedHosts', ['localhost'])
    })

    afterAll(() => {
      config.set('auth.azureAdB2c.allowedHosts', previousAllowedHosts)
    })

    function linkHref(html, text) {
      const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const match = html.match(
        new RegExp(`<a [^>]*href="([^"]*)"[^>]*>\\s*${escaped}\\s*</a>`)
      )
      return match?.[1]?.replaceAll('&amp;', '&')
    }

    test.each([
      [
        'producer Manage Obligations page',
        `/producer/${organisationId}/obligations?year=${currentYear}`,
        'View all PRNs and PERNs',
        { year: `${currentYear}`, lang: 'en' }
      ],
      [
        'scheme Manage Obligations page',
        `/cso/${schemeId}/obligations?year=${currentYear}`,
        'View all PRNs and PERNs',
        { year: `${currentYear}`, lang: 'en' }
      ],
      [
        'producer 2025 certificate record',
        `/producer/${organisationId}/obligations/compliance-record`,
        'view your PRNs and PERNs',
        { lang: 'en' }
      ],
      [
        'scheme 2025 statement record',
        `/cso/${schemeId}/obligations/compliance-record`,
        'view your PRNs and PERNs',
        { lang: 'en' }
      ],
      [
        'producer Manage Obligations page in Welsh',
        `/producer/${organisationId}/obligations?year=${currentYear}&lang=cy`,
        'Gweld yr holl PERNs a PRNs',
        { year: `${currentYear}`, lang: 'cy' }
      ],
      [
        'producer 2025 certificate record in Welsh',
        `/producer/${organisationId}/obligations/compliance-record?lang=cy`,
        'weld eich PRNs a’ch PERNs',
        { lang: 'cy' }
      ],
      [
        'scheme Manage Obligations page in Welsh',
        `/cso/${schemeId}/obligations?year=${currentYear}&lang=cy`,
        'Gweld yr holl PERNs a PRNs',
        { year: `${currentYear}`, lang: 'cy' }
      ],
      [
        'scheme 2025 statement record in Welsh',
        `/cso/${schemeId}/obligations/compliance-record?lang=cy`,
        'weld eich PRNs a’ch PERNs',
        { lang: 'cy' }
      ]
    ])(
      'the %s links to the search for its year and language, with no way back',
      async (_label, url, text, expectedParams) => {
        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url, headers: { host: 'localhost:3000' } },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        const href = new URL(linkHref(result, text))

        expect(`${href.origin}${href.pathname}`).toBe(
          'https://localhost:7084/report-data/view-awaiting-acceptance'
        )
        expect(Object.fromEntries(href.searchParams)).toEqual(expectedParams)
      }
    )
  })

  describe('producer obligations home alternative content', () => {
    const url = `/producer/${organisationId}/obligations?year=${currentYear}`
    const regularCopy = 'view your progress towards meeting your'
    const alternativeCopy = `Your ${currentYear} recycling obligations have not been calculated yet.`
    const alternativeCopyCy = `Mae eich rhwymedigaethau ailgylchu ${currentYear} heb gael eu cyfrifo eto.`

    const notCalculatedResponse = {
      obligations: [
        {
          material: 'Plastic',
          recyclingTarget: null,
          tonnages: {
            material: 0,
            awaitingAcceptance: 0,
            accepted: 0,
            outstanding: 0,
            obligated: 0
          },
          status: 'NoDataYet'
        }
      ]
    }

    test('shows alternative content when no obligations have been calculated', async () => {
      getOrganisationObligationsMock.mockResolvedValue(notCalculatedResponse)

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining(alternativeCopy))
      expect(result).toEqual(
        expect.stringContaining(
          `you submit your packaging data for ${currentYear - 1}`
        )
      )
      expect(result).not.toEqual(expect.stringContaining(regularCopy))
    })

    test('shows alternative content in Welsh when no obligations have been calculated', async () => {
      getOrganisationObligationsMock.mockResolvedValue(notCalculatedResponse)

      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&lang=cy` },
        authHeaders
      )

      expect(result).toEqual(expect.stringContaining(alternativeCopyCy))
      expect(result).toEqual(
        expect.stringContaining(`data pecynwaith ar gyfer ${currentYear - 1}`)
      )
    })

    test('shows regular content when obligations have been calculated', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(result).toEqual(expect.stringContaining(regularCopy))
      expect(result).not.toEqual(expect.stringContaining(alternativeCopy))
    })

    test('does not show alternative content when obligations fail to load', async () => {
      getOrganisationObligationsMock.mockRejectedValueOnce(
        new Error('upstream unavailable')
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.internalServerError)
      expect(result).not.toEqual(expect.stringContaining(alternativeCopy))
      expect(result).not.toEqual(expect.stringContaining(regularCopy))
    })
  })

  describe('CSO obligations home', () => {
    const url = `/cso/${schemeId}/obligations?year=${currentYear}`

    test('renders the manage obligations page for a scheme', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('Manage your'))
      expect(result).toEqual(expect.stringContaining('recycling obligations'))
      expect(result).toEqual(
        expect.stringContaining('Submit your statement of compliance')
      )
      expect(result).toEqual(expect.stringContaining('Submit your statement'))
    })

    test('prefixes links for a reverse proxy', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url,
          headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining(
          `href="${FORWARDED_PREFIX}/cso/${schemeId}/prns?year=${currentYear}"`
        )
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('shows the how-to-meet heading in Welsh without a trailing preposition', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&lang=cy` },
        authHeaders
      )

      expect(result.replaceAll('&#39;', "'")).toMatch(
        />Sut i gyflawni'ch rhwymedigaethau ailgylchu<\/h2>/
      )
    })

    test('names the scheme by its trading name for the year', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(result).toContain('Compliance scheme: Example Trading Name')
      expect(result).not.toContain('Example Operator Ltd')
    })

    test('names the scheme by its compliance scheme record name when it has no registration for the year', async () => {
      getOrganisationMock.mockResolvedValue(
        buildOrganisation({ registrations: [] })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('Compliance scheme: Test Compliance Scheme')
      expect(result).not.toContain('Example Operator Ltd')
    })

    test('returns 403 when the user does not operate the scheme', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/cso/${unauthorisedSchemeId}/obligations?year=${currentYear}`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
    })
  })

  describe('CSoC tile in Welsh', () => {
    const welshPage = (path) => `${path}&lang=cy`
    const producerUrl = `/producer/${organisationId}/obligations?year=${currentYear}`
    const csoUrl = `/cso/${schemeId}/obligations?year=${currentYear}`

    test('renders the statement submit tile in Welsh for a compliance scheme', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: welshPage(csoUrl) },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toMatch(/Cyflwyno eich datganiad cydymffurfio/)
      expect(result).toMatch(
        /Rhaid i berson cymeradwy neu ddirprwyedig gyflwyno eich \d{4} datganiad cydymffurfio ar neu cyn 31 Ionawr \d{4}\./
      )
      expect(result).toMatch(/Cyflwyno eich datganiad/)
      expect(result).not.toMatch(/Submit your statement of compliance/)
    })

    test('renders the submitted statement link in Welsh for a compliance scheme', async () => {
      getComplianceDeclarationsMock.mockResolvedValueOnce({
        complianceDeclarations: [
          {
            id: '6512a0f0c0ffee0000000002',
            obligationYear: currentYear,
            status: 'Submitted'
          }
        ]
      })

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: welshPage(csoUrl) },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toMatch(/Gweld eich datganiad cydymffurfio/)
      expect(result).toMatch(
        new RegExp(
          `Mae eich ${currentYear} datganiad cydymffurfio wedi’i gyflwyno\\.`
        )
      )
      expect(result).not.toMatch(/View your statement of compliance/)
    })

    test('renders the submitted certificate link in Welsh for a direct producer', async () => {
      getComplianceDeclarationsMock.mockResolvedValueOnce({
        complianceDeclarations: [
          {
            id: '6512a0f0c0ffee0000000001',
            obligationYear: currentYear,
            status: 'Submitted'
          }
        ]
      })

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: welshPage(producerUrl) },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toMatch(/Gweld eich tystysgrif cydymffurfio/)
      expect(result).toMatch(
        new RegExp(
          `Mae eich ${currentYear} tystysgrif cydymffurfio wedi’i chyflwyno\\.`
        )
      )
      expect(result).not.toMatch(/View your certificate of compliance/)
    })
  })

  describe('previous year page', () => {
    const previousYear = 2026
    const afterDeadline = '2027-02-01T12:00:00Z'
    const beforeDeadline = '2027-01-31T12:00:00Z'
    const declarationId = '6512a0f0c0ffee0000000009'
    const submitted = [
      { id: declarationId, obligationYear: previousYear, status: 'Submitted' }
    ]
    const producerUrl = `/producer/${organisationId}/obligations/previous-year?year=${previousYear}`
    const csoUrl = `/cso/${schemeId}/obligations/previous-year?year=${previousYear}`

    afterEach(() => {
      vi.useRealTimers()
    })

    async function get(url, { declarations = submitted, headers, auth } = {}) {
      getComplianceDeclarationsMock.mockResolvedValue({
        complianceDeclarations: declarations
      })
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(afterDeadline))

      try {
        return await injectAuthed(
          server,
          { method: 'GET', url, headers },
          auth ?? authHeaders
        )
      } finally {
        vi.useRealTimers()
      }
    }

    test.each([
      [
        'an organisation',
        `/producer/${unauthorisedOrganisationId}/obligations/previous-year?year=${previousYear}`
      ],
      [
        'a compliance scheme',
        `/cso/${unauthorisedOrganisationId}/obligations/previous-year?year=${previousYear}`
      ]
    ])(
      'returns 403 for %s the user is not enrolled in, without loading its declarations',
      async (_label, url) => {
        getComplianceDeclarationsMock.mockClear()

        const { statusCode } = await get(url)

        expect(statusCode).toBe(statusCodes.forbidden)
        expect(getComplianceDeclarationsMock).not.toHaveBeenCalled()
      }
    )

    test('a producer sees the heading, intro and three links, with no obligations table', async () => {
      const { result, statusCode } = await get(producerUrl)

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toMatch(/<h1[^>]*>\s*Your 2026 recycling obligations/)
      expect(result).toContain(
        'You cannot manage your 2026 recycling obligations because the deadline has passed.'
      )
      expect(result).toContain('You can:')
      expect(result).toContain('view your 2026 certificate of compliance')
      expect(result).toContain(`/compliance/certificate/${declarationId}`)
      expect(result).toContain('view your PRNs and PERNs')
      expect(result).toContain(
        'download a list of your 2026 PRNs and PERNs (CSV)'
      )
      expect(result).toContain(
        `/producer/${organisationId}/obligations/prns.csv?year=2026`
      )
      expect(result).not.toContain('govuk-table')
      expect(result).toContain(
        `href="/producer/${organisationId}/obligations/choose-year"`
      )
    })

    test('a compliance scheme sees the statement wording and link', async () => {
      const { result, statusCode } = await get(csoUrl)

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('view your 2026 statement of compliance')
      expect(result).not.toContain('certificate of compliance')
      expect(result).toContain(`/compliance/statement/${declarationId}`)
      expect(result).toContain(
        `/cso/${schemeId}/obligations/prns.csv?year=2026`
      )
    })

    test.each([
      ['a producer', () => producerUrl, 'view your PRNs and PERNs', 'en'],
      ['a compliance scheme', () => csoUrl, 'view your PRNs and PERNs', 'en'],
      [
        'a producer in Welsh',
        () => `${producerUrl}&lang=cy`,
        'weld eich PRNs a’ch PERNs',
        'cy'
      ]
    ])(
      '%s gets a PRN and PERN search link to the Packaging search with the language and no year',
      async (_label, getUrl, linkText, lang) => {
        const { result } = await get(getUrl())

        const homeUrl = config.get('eprPackaging.homeUrl').replace(/\/+$/, '')
        const [, href] = result.match(
          new RegExp(`<a [^>]*href="([^"]*)"[^>]*>\\s*${linkText}\\s*</a>`)
        )

        expect(href).toBe(`${homeUrl}/view-awaiting-acceptance?lang=${lang}`)
      }
    )

    test('treats an accepted CSoC as submitted', async () => {
      const { statusCode, result } = await get(producerUrl, {
        declarations: [{ ...submitted[0], status: 'Accepted' }]
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('view your 2026 certificate of compliance')
    })

    test('shows the same content in Welsh', async () => {
      const { result, statusCode } = await get(`${producerUrl}&lang=cy`)

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('Eich rhwymedigaethau ailgylchu ar gyfer 2026')
      expect(result).toContain('Gallwch chi:')
      expect(result).toContain('gweld eich tystysgrif cydymffurfio 2026')
      expect(result).toContain('weld eich PRNs a’ch PERNs')
      expect(result).toContain(
        'lawrlwytho rhestr o’ch PRNs a’ch PERNs ar gyfer 2026 (CSV)'
      )
    })

    test('shows the scheme page in Welsh with the statement wording', async () => {
      const { result } = await get(`${csoUrl}&lang=cy`)

      expect(result).toContain('gweld eich datganiad cydymffurfio 2026')
    })

    test('prefixes every in-service link for a reverse proxy', async () => {
      const { result, statusCode } = await get(producerUrl, {
        headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        `href="${FORWARDED_PREFIX}/producer/${organisationId}/obligations/choose-year"`
      )
      expect(result).toContain(
        `${FORWARDED_PREFIX}/producer/${organisationId}/compliance/certificate/${declarationId}`
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test.each([
      ['none', []],
      [
        'cancelled',
        [{ id: 'c-1', obligationYear: previousYear, status: 'Cancelled' }]
      ]
    ])(
      'shows the page without the certificate link when the CSoC is %s',
      async (_label, declarations) => {
        const { statusCode, result } = await get(producerUrl, { declarations })

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain('You cannot manage your 2026 recycling')
        expect(result).not.toContain('view your 2026 certificate of compliance')
        expect(result).not.toContain('/compliance/certificate')
        expect(result).toContain(
          'We cannot show your 2026 certificate of compliance because you did not submit it by the 31 January 2027 deadline.'
        )
        expect(result).toMatch(
          /Contact\s+<a class="govuk-link" href="mailto:packagingproducers@environment-agency\.gov\.uk">packagingproducers@environment-agency\.gov\.uk<\/a>\s+if you need help\./
        )
        expect(result).toContain('view your PRNs and PERNs')
        expect(result).toContain(
          'download a list of your 2026 PRNs and PERNs (CSV)'
        )
      }
    )

    test('tells a scheme why there is no statement, with its own regulator', async () => {
      getOrganisationMock.mockResolvedValue(
        buildOrganisation({ businessCountry: 'GB-SCT' })
      )

      const { result } = await get(csoUrl, { declarations: [] })

      expect(result).toContain(
        'We cannot show your 2026 statement of compliance because you did not submit it by the 31 January 2027 deadline.'
      )
      expect(result).toContain(
        'href="mailto:producer.responsibility@sepa.org.uk"'
      )
      expect(result).not.toContain('certificate of compliance')
    })

    test("gives a producer their own regulator's email", async () => {
      getOrganisationMock.mockResolvedValue(
        buildOrganisation({ businessCountry: 'GB-WLS' })
      )

      const { result } = await get(producerUrl, { declarations: [] })

      expect(result).toContain(
        'href="mailto:packaging@naturalresourceswales.gov.uk"'
      )
    })

    test.each([
      [
        'is not found',
        new ApiError({ status: statusCodes.notFound }),
        statusCodes.notFound
      ],
      ['fails to load', new Error('boom'), statusCodes.internalServerError]
    ])(
      'shows an error page when the organisation %s',
      async (_label, error, expected) => {
        getOrganisationMock.mockRejectedValue(error)

        for (const url of [producerUrl, csoUrl]) {
          const { statusCode, result } = await get(url, { declarations: [] })

          expect(statusCode).toBe(expected)
          expect(result).not.toContain('recycling obligations because')
        }
      }
    )

    test.each([producerUrl, csoUrl])(
      'waits for declarations before looking up the regulator on %s',
      async (url) => {
        const pending = Promise.withResolvers()
        getComplianceDeclarationsMock.mockImplementationOnce(
          () => pending.promise
        )
        const response = get(url)
        try {
          await vi.waitFor(() =>
            expect(getComplianceDeclarationsMock).toHaveBeenCalledOnce()
          )
          expect(getOrganisationMock).not.toHaveBeenCalled()
        } finally {
          pending.resolve({ complianceDeclarations: [] })
        }
        expect((await response).statusCode).toBe(statusCodes.ok)
        expect(getOrganisationMock).toHaveBeenCalledOnce()
      }
    )

    test('still links to what was submitted when the organisation cannot be loaded', async () => {
      getOrganisationMock.mockRejectedValue(new Error('boom'))

      for (const url of [producerUrl, csoUrl]) {
        const { statusCode, result } = await get(url)

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain('/compliance/')
        expect(result).not.toContain('We cannot show your')
      }
    })

    test("gives a scheme its nation's regulator, whatever the organisation's country", async () => {
      const { backendAccountApi } = server.app
      server.app.backendAccountApi = {
        ...backendAccountApi,
        getComplianceSchemesForOperator: async () => [
          { id: schemeId, name: 'Test Compliance Scheme', nationId: 3 }
        ]
      }

      try {
        const { result } = await get(csoUrl, { declarations: [] })

        expect(result).toContain(
          'href="mailto:producer.responsibility@sepa.org.uk"'
        )
      } finally {
        server.app.backendAccountApi = backendAccountApi
      }
    })

    test('shows a scheme with a known nation its page when the organisation cannot be loaded', async () => {
      getOrganisationMock.mockRejectedValue(new Error('boom'))
      const { backendAccountApi } = server.app
      server.app.backendAccountApi = {
        ...backendAccountApi,
        getComplianceSchemesForOperator: async () => [
          { id: schemeId, name: 'Test Compliance Scheme', nationId: 3 }
        ]
      }

      try {
        const { statusCode, result } = await get(csoUrl, { declarations: [] })

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain(
          'href="mailto:producer.responsibility@sepa.org.uk"'
        )
        expect(result).toContain('view your PRNs and PERNs')
      } finally {
        server.app.backendAccountApi = backendAccountApi
      }
    })

    test('shows no message when the certificate was submitted', async () => {
      const { result } = await get(producerUrl)

      expect(result).not.toContain('We cannot show your')
      expect(result).not.toContain('if you need help')
    })

    test.each([
      [
        'a producer',
        () => producerUrl,
        'Allwn ni ddim dangos eich tystysgrif cydymffurfio ar gyfer 2026 am eich bod chi heb ei chyflwyno erbyn y dyddiad cau, sef 31 Ionawr 2027.'
      ],
      [
        'a scheme',
        () => csoUrl,
        'Allwn ni ddim dangos eich datganiad cydymffurfio ar gyfer 2026 am eich bod chi heb ei chyflwyno erbyn y dyddiad cau, sef 31 Ionawr 2027.'
      ]
    ])(
      'tells %s why there is no document in Welsh',
      async (_label, getUrl, message) => {
        const { result } = await get(`${getUrl()}&lang=cy`, {
          declarations: []
        })

        expect(result).toContain(message)
        expect(result).toMatch(
          /Anfonwch neges ebost at\s+<a [^>]*>[^<]+<\/a>\s+os oes arnoch chi angen help\./
        )
      }
    )

    test('redirects to the obligations page before the deadline has passed', async () => {
      getComplianceDeclarationsMock.mockResolvedValue({
        complianceDeclarations: submitted
      })
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(beforeDeadline))

      const { statusCode, headers } = await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/obligations?year=${previousYear}`
      )
    })

    test.each([
      ['producer', 'producer', () => organisationId, 1900],
      ['producer', 'producer', () => organisationId, 2020],
      ['producer', 'producer', () => organisationId, 2025],
      ['compliance scheme', 'cso', () => schemeId, 2020]
    ])(
      'a %s typing the year %i goes to the compliance record page without loading declarations',
      async (_label, kind, getId, year) => {
        getComplianceDeclarationsMock.mockClear()

        const { statusCode, headers } = await get(
          `/${kind}/${getId()}/obligations/previous-year?year=${year}`
        )

        expect(statusCode).toBe(statusCodes.redirect)
        expect(headers.location).toBe(
          `/${kind}/${getId()}/obligations/compliance-record`
        )
        expect(getComplianceDeclarationsMock).not.toHaveBeenCalled()
      }
    )

    test.each([
      ['producer', 'producer', () => organisationId, 2028],
      ['compliance scheme', 'cso', () => schemeId, 2100]
    ])(
      'a %s typing the year %i, beyond those Choose a year offers, gets a not found page without loading declarations',
      async (_label, kind, getId, year) => {
        getComplianceDeclarationsMock.mockClear()

        const { statusCode } = await get(
          `/${kind}/${getId()}/obligations/previous-year?year=${year}`
        )

        expect(statusCode).toBe(statusCodes.notFound)
        expect(getComplianceDeclarationsMock).not.toHaveBeenCalled()
      }
    )

    test.each([
      ['producer', 'producer', () => organisationId],
      ['compliance scheme', 'cso', () => schemeId]
    ])(
      'a %s material page for a year whose deadline has passed shows the previous year page',
      async (_label, kind, getId) => {
        getComplianceDeclarationsMock.mockClear()

        const { statusCode, headers } = await get(
          `/${kind}/${getId()}/obligations/aluminium?year=${previousYear}`
        )

        expect(statusCode).toBe(statusCodes.redirect)
        expect(headers.location).toBe(
          `/${kind}/${getId()}/obligations/previous-year?year=${previousYear}`
        )
        expect(getComplianceDeclarationsMock).not.toHaveBeenCalled()
      }
    )

    test('choosing the year after the deadline goes to the previous year page', async () => {
      getComplianceDeclarationsMock.mockResolvedValue({
        complianceDeclarations: submitted
      })
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(afterDeadline))

      try {
        const { statusCode, headers } = await injectAuthedPostForm(
          server,
          {
            url: `/producer/${organisationId}/obligations/choose-year`,
            payload: { obligationYear: String(previousYear) }
          },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.redirect)
        expect(headers.location).toContain(
          `/producer/${organisationId}/obligations/previous-year?year=${previousYear}`
        )
      } finally {
        vi.useRealTimers()
      }
    })

    describe('the Manage Obligations page for a year past its deadline', () => {
      const producerHome = `/producer/${organisationId}/obligations?year=${previousYear}`
      const csoHome = `/cso/${schemeId}/obligations?year=${previousYear}`

      test.each([
        [
          'producer',
          producerHome,
          `/producer/${organisationId}/compliance/certificate/${declarationId}`
        ],
        [
          'compliance scheme',
          csoHome,
          `/cso/${schemeId}/compliance/statement/${declarationId}`
        ]
      ])(
        'sends a %s to the submitted certificate or statement',
        async (_kind, url, expected) => {
          const { statusCode, headers } = await get(url)

          expect(statusCode).toBe(statusCodes.redirect)
          expect(headers.location).toContain(expected)
          expect(getOrganisationObligationsMock).not.toHaveBeenCalled()
        }
      )

      test('keeps the user on the page when no CSoC was submitted for the year', async () => {
        const { statusCode, result } = await get(producerHome, {
          declarations: []
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain(
          `Manage your ${previousYear} recycling obligations`
        )
      })

      test('keeps the organisation 404 before a locked year redirect', async () => {
        getOrganisationMock.mockRejectedValueOnce(
          new ApiError({ status: statusCodes.notFound })
        )
        const response = await get(producerHome)
        expect(response.statusCode).toBe(statusCodes.notFound)
        expect(getComplianceDeclarationsMock).not.toHaveBeenCalled()
        expect(getOrganisationObligationsMock).not.toHaveBeenCalled()
        expect(getOrganisationPrnsMock).not.toHaveBeenCalled()
      })

      test('keeps the user on the page before the deadline has passed', async () => {
        getComplianceDeclarationsMock.mockResolvedValue({
          complianceDeclarations: submitted
        })
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date(beforeDeadline))

        const { statusCode, result } = await injectAuthed(
          server,
          { method: 'GET', url: producerHome },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain(
          `Manage your ${previousYear} recycling obligations`
        )
      })
    })

    test('keeps the language when a material page for a locked year is opened in Welsh', async () => {
      const { headers } = await get(
        `/producer/${organisationId}/obligations/glass?year=${previousYear}&lang=cy`
      )

      expect(headers.location).toBe(
        `/producer/${organisationId}/obligations/previous-year?year=${previousYear}&lang=cy`
      )
    })

    test('redirects a year still open without loading anything for it', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(beforeDeadline))
      getComplianceDeclarationsMock.mockClear()

      const { statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: producerUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(getComplianceDeclarationsMock).not.toHaveBeenCalled()
    })

    test.each([
      [
        'a producer',
        () => producerUrl,
        `/producer/${organisationId}`,
        'certificate'
      ],
      ['a compliance scheme', () => csoUrl, `/cso/${schemeId}`, 'statement']
    ])(
      'still gives %s the chosen year several years later',
      async (_label, getUrl, base, document) => {
        getComplianceDeclarationsMock.mockReset().mockResolvedValue({
          complianceDeclarations: submitted
        })
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date('2030-02-01T12:00:00Z'))

        const { statusCode, result } = await injectAuthed(
          server,
          { method: 'GET', url: getUrl() },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toMatch(/<h1[^>]*>\s*Your 2026 recycling obligations/)
        expect(result).toContain(`view your 2026 ${document} of compliance`)
        expect(result).toContain(
          `${base}/compliance/${document}/${declarationId}`
        )
        expect(result).toContain(`${base}/obligations/prns.csv?year=2026`)
        expect(getComplianceDeclarationsMock).toHaveBeenCalledWith(
          expect.any(String),
          previousYear
        )
      }
    )

    test('a basic user sees the same page', async () => {
      const basicHeaders = await authenticate(server, {
        serviceRole: EPR_PACKAGING_BASIC_USER_SERVICE_ROLE
      })

      const { statusCode, result } = await get(producerUrl, {
        auth: basicHeaders
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('view your 2026 certificate of compliance')
    })
  })

  describe('basic user permissions', () => {
    let basicUserAuthHeaders

    beforeAll(async () => {
      basicUserAuthHeaders = await authenticate(server, {
        serviceRole: EPR_PACKAGING_BASIC_USER_SERVICE_ROLE
      })
    })

    afterAll(() => {
      server.app.backendAccountApi = createMockBackendAccountApiService()
    })

    test.each([
      [
        'producer obligations',
        `/producer/${organisationId}/obligations?year=${currentYear}`
      ],
      ['CSO obligations', `/cso/${schemeId}/obligations?year=${currentYear}`],
      [
        'producer choose a year',
        `/producer/${organisationId}/obligations/choose-year`
      ],
      ['CSO choose a year', `/cso/${schemeId}/obligations/choose-year`],
      [
        'producer compliance record',
        `/producer/${organisationId}/obligations/compliance-record`
      ],
      [
        'CSO compliance record',
        `/cso/${schemeId}/obligations/compliance-record`
      ]
    ])('returns 200 for basic users on the %s page', async (_label, url) => {
      const { statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        basicUserAuthHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
    })
  })

  test('returns 400 for a year that is not a whole number', async () => {
    const { statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/obligations?year=abc`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.badRequest)
  })

  test('returns 400 when year is missing', async () => {
    const { statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/obligations`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.badRequest)
  })

  describe('PRNs and PERNs CSV download', () => {
    const producerCsvUrl = `/producer/${organisationId}/obligations/compliance-record/prns.csv`
    const csoCsvUrl = `/cso/${schemeId}/obligations/compliance-record/prns.csv`
    const prnFor = (id, obligationYear) => ({
      id,
      number: `PRN-${id}`,
      type: 'PRN',
      status: 'Accepted',
      issuedAt: '2025-03-04T10:00:00.000Z',
      obligationYear,
      material: 'Plastic',
      tonnage: 5,
      issuer: { organisationName: 'Reprocessor Ltd' },
      recipient: { displayName: 'Producer Ltd' },
      audit: { acceptedAt: '2025-04-05T09:00:00.000Z' }
    })

    test.each([
      ['producer', producerCsvUrl],
      ['compliance scheme', csoCsvUrl]
    ])('downloads the 2025 PRNs of a %s as a CSV', async (_, url) => {
      getOrganisationPrnsMock.mockResolvedValue({
        prns: [prnFor('1', 2025), prnFor('2', 2026)],
        total: 2,
        page: 1,
        pageSize: 100
      })

      const response = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(response.headers['content-type']).toContain('text/csv')
      expect(response.headers['content-disposition']).toBe(
        'attachment; filename="PRNDetail_2025.csv"'
      )
      expect(response.result).toContain('PRN or PERN number,')
      expect(response.result).toContain('PRN-1,')
      expect(response.result).not.toContain('PRN-2,')
    })

    test('says there is nothing to download when no PRN is for 2025', async () => {
      getOrganisationPrnsMock.mockResolvedValue({
        prns: [prnFor('2', 2026)],
        total: 1,
        page: 1,
        pageSize: 100
      })

      const { result, statusCode, headers } = await injectAuthed(
        server,
        { method: 'GET', url: producerCsvUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(headers['content-type']).toContain('text/html')
      expect(result).toContain(
        'You have no PRNs or PERNs issued to your 2025 recycling obligations.'
      )
    })

    describe('from the Manage Obligations page', () => {
      const producerYearCsvUrl = `/producer/${organisationId}/obligations/prns.csv?year=${currentYear}`
      const csoYearCsvUrl = `/cso/${schemeId}/obligations/prns.csv?year=${currentYear}`

      test.each([
        ['producer', producerYearCsvUrl],
        ['compliance scheme', csoYearCsvUrl]
      ])(
        'downloads the PRNs of a %s for the year being viewed as PRNDetail with the year',
        async (_, url) => {
          getOrganisationPrnsMock.mockResolvedValue({
            prns: [prnFor('1', currentYear), prnFor('2', currentYear - 1)],
            total: 2,
            page: 1,
            pageSize: 100
          })

          const response = await injectAuthed(
            server,
            { method: 'GET', url },
            authHeaders
          )

          expect(response.statusCode).toBe(statusCodes.ok)
          expect(response.headers['content-type']).toContain('text/csv')
          expect(response.headers['content-disposition']).toBe(
            `attachment; filename="PRNDetail_${currentYear}.csv"`
          )
          expect(response.result.split('\r\n')[0]).toBe(
            'PRN or PERN number,PRN or PERN,Status,Issued by,Issued to,Accreditation number,December waste,Material,Recycling process,Tonnes,Date accepted,Date cancelled,Issuer note'
          )
          expect(response.result).toContain('PRN-1,')
          expect(response.result).not.toContain('PRN-2,')
        }
      )

      test.each([
        ['producer', `/producer/${organisationId}/obligations/prns.csv`],
        ['compliance scheme', `/cso/${schemeId}/obligations/prns.csv`]
      ])(
        'goes back to the previous year page from the empty page of a %s once the year has passed its deadline',
        async (kind, path) => {
          getOrganisationPrnsMock.mockResolvedValue({
            prns: [],
            total: 0,
            page: 1,
            pageSize: 100
          })
          vi.useFakeTimers({ toFake: ['Date'] })
          vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))

          try {
            const { result, statusCode } = await injectAuthed(
              server,
              { method: 'GET', url: `${path}?year=2026` },
              authHeaders
            )

            expect(statusCode).toBe(statusCodes.ok)
            expect(result).toContain(
              `${kind === 'producer' ? `/producer/${organisationId}` : `/cso/${schemeId}`}/obligations/previous-year?year=2026`
            )
          } finally {
            vi.useRealTimers()
          }
        }
      )

      test.each([
        ['producer', `/producer/${organisationId}/obligations/prns.csv`],
        ['compliance scheme', `/cso/${schemeId}/obligations/prns.csv`]
      ])(
        'downloads the notes of a %s by obligation year, not issue year, once the deadline has passed',
        async (_, path) => {
          const note = (id, obligationYear, issuedAt, decemberWaste) => ({
            ...prnFor(id, obligationYear),
            issuedAt,
            decemberWaste
          })
          getOrganisationPrnsMock.mockResolvedValue({
            prns: [
              note('mid-year', 2026, '2026-06-01T10:00:00.000Z', false),
              note('december-kept', 2026, '2026-12-10T10:00:00.000Z', true),
              note('december-moved', 2027, '2026-12-12T10:00:00.000Z', true),
              note('january', 2026, '2027-01-15T10:00:00.000Z', false),
              note('earlier-december', 2025, '2025-12-10T10:00:00.000Z', true),
              note('earlier-moved', 2026, '2025-12-11T10:00:00.000Z', true)
            ],
            total: 6,
            page: 1,
            pageSize: 100
          })
          vi.useFakeTimers({ toFake: ['Date'] })
          vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))

          try {
            const response = await injectAuthed(
              server,
              { method: 'GET', url: `${path}?year=2026` },
              authHeaders
            )

            expect(response.statusCode).toBe(statusCodes.ok)
            expect(response.headers['content-disposition']).toBe(
              'attachment; filename="PRNDetail_2026.csv"'
            )
            const numbers = response.result
              .split('\r\n')
              .slice(1)
              .filter(Boolean)
              .map((row) => row.split(',')[0])
            expect(numbers.sort()).toEqual([
              'PRN-december-kept',
              'PRN-earlier-moved',
              'PRN-january',
              'PRN-mid-year'
            ])
          } finally {
            vi.useRealTimers()
          }
        }
      )

      test('says there is nothing to download when no PRN is for the year', async () => {
        getOrganisationPrnsMock.mockResolvedValue({
          prns: [prnFor('2', currentYear - 1)],
          total: 1,
          page: 1,
          pageSize: 100
        })

        const { result, statusCode, headers } = await injectAuthed(
          server,
          { method: 'GET', url: producerYearCsvUrl },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(headers['content-type']).toContain('text/html')
        expect(result).toContain(
          `You have no PRNs or PERNs issued to your ${currentYear} recycling obligations.`
        )
        expect(result).toContain(
          `href="/producer/${organisationId}/obligations?year=${currentYear}"`
        )
      })

      test.each([
        ['producer', `/producer/${organisationId}`],
        ['CSO', `/cso/${schemeId}`]
      ])(
        'redirects a %s year the user cannot choose to the current year download',
        async (_name, base) => {
          const { statusCode, headers } = await injectAuthed(
            server,
            {
              method: 'GET',
              url: `${base}/obligations/prns.csv?year=${currentYear + 5}`
            },
            authHeaders
          )

          expect(statusCode).toBe(statusCodes.redirect)
          expect(headers.location).toBe(
            `${base}/obligations/prns.csv?year=${currentYear}`
          )
        }
      )

      test.each([
        ['producer', `/producer/${organisationId}`],
        ['CSO', `/cso/${schemeId}`]
      ])(
        'redirects a %s 2025 download to the compliance record download',
        async (_name, base) => {
          const { statusCode, headers } = await injectAuthed(
            server,
            {
              method: 'GET',
              url: `${base}/obligations/prns.csv?year=2025`
            },
            authHeaders
          )

          expect(statusCode).toBe(statusCodes.redirect)
          expect(headers.location).toBe(
            `${base}/obligations/compliance-record/prns.csv`
          )
        }
      )

      test('rejects a request without a year', async () => {
        const { statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `/producer/${organisationId}/obligations/prns.csv`
          },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.badRequest)
      })

      test('returns 403 when the user is not enrolled in the organisation', async () => {
        const { statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `/producer/${unauthorisedOrganisationId}/obligations/prns.csv?year=${currentYear}`
          },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.forbidden)
      })

      test.each([
        ['producer', producerYearCsvUrl],
        ['compliance scheme', csoYearCsvUrl]
      ])(
        'downloads the %s CSV with Welsh column headings when the language is Welsh',
        async (_, url) => {
          getOrganisationPrnsMock.mockResolvedValue({
            prns: [prnFor('1', currentYear)],
            total: 1,
            page: 1,
            pageSize: 100
          })

          const response = await injectAuthed(
            server,
            { method: 'GET', url: `${url}&lang=cy` },
            authHeaders
          )

          expect(response.statusCode).toBe(statusCodes.ok)
          expect(response.headers['content-disposition']).toBe(
            `attachment; filename="PRNDetail_${currentYear}.csv"`
          )
          expect(
            response.result.startsWith('Rhif PRN neu PERN,PRN neu PERN,Statws,')
          ).toBe(true)
        }
      )

      test('returns 403 when a user is not enrolled in the compliance scheme', async () => {
        const { statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `/cso/${unauthorisedSchemeId}/obligations/prns.csv?year=${currentYear}`
          },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.forbidden)
      })

      test.each([
        ['producer', producerYearCsvUrl],
        ['compliance scheme', csoYearCsvUrl]
      ])(
        'fails with a server error when the PRNs of a %s cannot be loaded',
        async (_, url) => {
          getOrganisationPrnsMock.mockRejectedValue(new Error('boom'))

          const { statusCode } = await injectAuthed(
            server,
            { method: 'GET', url },
            authHeaders
          )

          expect(statusCode).toBe(statusCodes.internalServerError)
        }
      )

      test('links the page download to the CSV and keeps the forwarded prefix', async () => {
        const { result } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `/producer/${organisationId}/obligations?year=${currentYear}`,
            headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
          },
          authHeaders
        )

        expect(result).toContain(
          `href="${FORWARDED_PREFIX}/producer/${organisationId}/obligations/prns.csv?year=${currentYear}"`
        )
      })
    })

    test('fails with a server error when the PRNs cannot be loaded', async () => {
      getOrganisationPrnsMock.mockRejectedValue(new Error('boom'))

      const { statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: producerCsvUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.internalServerError)
    })

    test('returns 403 when the user is not enrolled in the organisation', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${unauthorisedOrganisationId}/obligations/compliance-record/prns.csv`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
    })
  })
})

describe('obligations routes when manageObligations is disabled', () => {
  let server
  let authHeaders
  let previousManageObligationsFlag

  beforeAll(async () => {
    previousManageObligationsFlag = config.get('features.manageObligations')
    config.set('features.manageObligations', false)
    ;({ server, authHeaders } = await startAuthenticatedTestServer())
  })

  afterAll(async () => {
    await stopTestServer(server)
    config.set('features.manageObligations', previousManageObligationsFlag)
  })

  test.each([
    ['producer', `/producer/${organisationId}/obligations`],
    ['CSO', `/cso/${schemeId}/obligations`],
    ['producer', `/producer/${organisationId}/obligations/choose-year`],
    ['CSO', `/cso/${schemeId}/obligations/choose-year`],
    ['producer', `/producer/${organisationId}/obligations/compliance-record`],
    ['CSO', `/cso/${schemeId}/obligations/compliance-record`],
    ['producer', `/producer/${organisationId}/obligations/prns.csv?year=2026`],
    ['CSO', `/cso/${schemeId}/obligations/prns.csv?year=2026`],
    [
      'producer',
      `/producer/${organisationId}/obligations/previous-year?year=2026`
    ],
    ['CSO', `/cso/${schemeId}/obligations/previous-year?year=2026`]
  ])('does not register the %s route %s', async (label, url) => {
    const { statusCode } = await injectAuthed(
      server,
      { method: 'GET', url },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.notFound)
  })

  test.each([
    ['producer', `/producer/${organisationId}/obligations?year=2026`],
    ['CSO', `/cso/${schemeId}/obligations?year=2026`]
  ])(
    'shows the not found page for %s when the flag is off',
    async (_label, url) => {
      const { statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.notFound)
    }
  )
})

describe('obligations routes when manageObligations is enabled', () => {
  let server
  let authHeaders
  let previousManageObligationsFlag

  beforeAll(async () => {
    previousManageObligationsFlag = config.get('features.manageObligations')
    config.set('features.manageObligations', true)
    ;({ server, authHeaders } = await startAuthenticatedTestServer())
  })

  beforeEach(() => {
    server.app.wasteOrganisationsApi = {
      getOrganisation: vi.fn().mockResolvedValue(buildOrganisation())
    }
    server.app.wasteObligationsApi = {
      getOrganisationObligations: vi
        .fn()
        .mockResolvedValue(buildObligationsResponse()),
      getOrganisationPrns: vi.fn().mockResolvedValue(buildPrnsResponse()),
      getComplianceDeclarations: vi
        .fn()
        .mockResolvedValue({ complianceDeclarations: [] })
    }
  })

  afterAll(async () => {
    await stopTestServer(server)
    config.set('features.manageObligations', previousManageObligationsFlag)
  })

  test.each([
    ['producer', `/producer/${organisationId}/obligations?year=2026`],
    ['CSO', `/cso/${schemeId}/obligations?year=2026`]
  ])(
    'displays the manage obligations home page with its title for %s',
    async (_label, url) => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toMatch(/<title>[^<]*Manage your[^<]*<\/title>/)
      expect(result).toMatch(/<h1[^>]*>\s*Manage your/)
    }
  )
})
