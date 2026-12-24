import { serverErrorCases } from '#/test-helpers/server-error-cases.js'
import { vi } from 'vitest'

import { config } from '#/config/config.js'
import { EPR_PACKAGING_BASIC_USER_SERVICE_ROLE } from '#/server/auth/constants.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { now } from '#/server/common/helpers/clock.js'
import { getComplianceYear } from '#/server/common/helpers/compliance-year.js'
import { translate } from '#/server/common/helpers/i18n/translate.js'
import {
  authenticate,
  cookieHeadersFromResponse,
  injectAuthed,
  startAuthenticatedTestServer,
  stopTestServer
} from '#/test-helpers/auth-helper.js'
import { CSRF_COOKIE_NAME } from '#/server/plugins/crumb.js'
import { ApiError } from '#/server/services/base/api-error.js'
import { MOCK_AUTH_ORGANISATION_ID } from '#/test-helpers/auth-test-constants.js'
import {
  MOCK_COMPLIANCE_SCHEME_ID,
  createMockBackendAccountApiService
} from '#/test-helpers/mock-backend-account-api.js'
import { getNonPrefixedServiceLinkHrefs } from '#/test-helpers/proxy-link-assertions.js'
import {
  extractCrumbFromHtml,
  injectAuthedPostForm,
  mergeCookieHeaders
} from '#/test-helpers/csrf-helper.js'

// Forces resolveSelectionAcceptanceYear to find no single year. Real selections
// cannot reach that case (the selectable filter removes it), so the full-route
// refusal test uses this to reach it.
const { noSingleAcceptanceYear } = vi.hoisted(() => ({
  noSingleAcceptanceYear: { value: false }
}))
vi.mock(
  '#/server/routes/_shared/prns/available-acceptance-years.js',
  async (importOriginal) => {
    const actual = await importOriginal()

    return {
      ...actual,
      resolveSelectionAcceptanceYear: (prns, options) =>
        noSingleAcceptanceYear.value
          ? undefined
          : actual.resolveSelectionAcceptanceYear(prns, options)
    }
  }
)

const organisationId = MOCK_AUTH_ORGANISATION_ID
const schemeId = MOCK_COMPLIANCE_SCHEME_ID
const unauthorisedOrganisationId = '923fa611-571c-4948-ab7d-fbb75e75ed65'
const unauthorisedSchemeId = '923fa611-571c-4948-ab7d-fbb75e75ed66'
const prnId = 'd93376e3-0681-46be-aeb4-7450a2e784d8'
const FORWARDED_PREFIX = '/manage-recycling-obligations'

function buildPrn(overrides = {}) {
  return {
    id: prnId,
    number: 'PRN123',
    type: 'PRN',
    status: 'AwaitingAcceptance',
    material: 'Plastic',
    tonnage: 75,
    obligationYear: 2026,
    decemberWaste: false,
    issuedAt: '2026-04-02',
    issuer: { organisationName: 'Reprocessor Ltd' },
    authorisedBy: { name: 'Jane Doe', position: 'Director' },
    accreditationNumber: 'AN-123',
    reprocessingSite: 'Reprocessing Site A',
    additionalNotes: 'Ref 345678F',
    ...overrides
  }
}

function buildPrnList(count) {
  return Array.from({ length: count }, (_, index) =>
    buildPrn({
      id: `d93376e3-0681-46be-aeb4-${String(index).padStart(12, '0')}`
    })
  )
}

function buildPrnsResponse(prns = [buildPrn()]) {
  return { prns, total: prns.length, page: 1, pageSize: 20 }
}

function buildOrganisation(overrides = {}) {
  return {
    id: organisationId,
    name: 'Example Operator Ltd',
    tradingName: 'Example Trading Name',
    registrations: [2026].map((registrationYear) => ({
      type: 'COMPLIANCE_SCHEME',
      status: 'REGISTERED',
      registrationYear
    })),
    businessCountry: 'GB-ENG',
    ...overrides
  }
}

describe('prn routes', () => {
  let server
  let authHeaders
  let previousShowPrnsFlag

  const getOrganisationMock = vi.fn()
  const getOrganisationPrnsMock = vi.fn()
  const getPrnMock = vi.fn()
  const updatePrnStatusMock = vi.fn()
  const updatePrnStatusesMock = vi.fn()

  beforeAll(async () => {
    previousShowPrnsFlag = config.get('features.showPrns')
    config.set('features.showPrns', true)
    ;({ server, authHeaders } = await startAuthenticatedTestServer())
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  beforeEach(() => {
    getOrganisationMock.mockReset().mockResolvedValue(buildOrganisation())
    getOrganisationPrnsMock.mockReset().mockResolvedValue(buildPrnsResponse())
    getPrnMock.mockReset().mockResolvedValue(buildPrn())
    updatePrnStatusMock.mockReset().mockResolvedValue(null)
    updatePrnStatusesMock.mockReset().mockResolvedValue(null)

    server.app.wasteOrganisationsApi = { getOrganisation: getOrganisationMock }
    server.app.wasteObligationsApi = {
      getOrganisationPrns: getOrganisationPrnsMock,
      getPrn: getPrnMock,
      updatePrnStatus: updatePrnStatusMock,
      updatePrnStatuses: updatePrnStatusesMock
    }
  })

  afterAll(async () => {
    await stopTestServer(server)
    config.set('features.showPrns', previousShowPrnsFlag)
  })

  test.each([
    [`/producer/${organisationId}/prns`, getOrganisationPrnsMock],
    [`/cso/${schemeId}/prns`, getOrganisationPrnsMock],
    [`/producer/${organisationId}/prns/${prnId}`, getPrnMock],
    [`/cso/${schemeId}/prns/${prnId}`, getPrnMock]
  ])(
    'starts the PRN read alongside organisation details on %s',
    async (path, read) => {
      const { promise, resolve } = Promise.withResolvers()
      getOrganisationMock.mockReturnValueOnce(promise)
      const response = injectAuthed(
        server,
        { method: 'GET', url: `${path}?year=2026` },
        authHeaders
      )
      try {
        await vi.waitFor(() => {
          expect(getOrganisationMock).toHaveBeenCalledOnce()
          expect(read).toHaveBeenCalledOnce()
        })
      } finally {
        resolve(buildOrganisation())
      }
      expect((await response).statusCode).toBe(statusCodes.ok)
    }
  )

  describe('producer PRNs list', () => {
    const url = `/producer/${organisationId}/prns?year=2026`

    test('puts the table in a labelled region that scrolls on its own, so a wide table does not widen the page', async () => {
      const { load } = await import('cheerio')
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )
      const region = load(result)('.app-table-scroll')

      expect(region).toHaveLength(1)
      expect(region.attr('role')).toBe('region')
      expect(region.attr('tabindex')).toBe('0')
      expect(region.attr('aria-label')).toBe(
        'A list of PRNs and PERNs to select from.'
      )
      expect(region.find('table')).toHaveLength(1)
    })

    test('renders the awaiting-acceptance table for the organisation', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(getOrganisationPrnsMock).toHaveBeenCalledWith(organisationId, {
        search: undefined,
        status: 'AwaitingAcceptance',
        material: undefined,
        sort: undefined,
        acceptableIntoYear: 2026,
        page: 1,
        pageSize: 20
      })
      expect(result).toEqual(
        expect.stringContaining('Accept or reject PRNs and PERNs for 2026')
      )
      expect(result).toEqual(expect.stringContaining('PRN123'))
      expect(result).toEqual(expect.stringContaining('type="checkbox"'))
      expect(result).toEqual(
        expect.stringContaining('Accept selected PRNs and PERNs')
      )
      expect(result).toEqual(
        expect.stringContaining(
          `href="/producer/${organisationId}/prns/${prnId}?year=2026"`
        )
      )

      vi.useRealTimers()
    })

    test('shows the results range for a later page', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))
      getOrganisationPrnsMock.mockResolvedValue({
        prns: buildPrnList(1),
        total: 21,
        page: 2,
        pageSize: 20
      })

      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/prns?year=2026&page=2&pageSize=20`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('Showing 21 to 21 of 21'))
      expect(result).not.toEqual(
        expect.stringContaining('Showing 1 to 1 of 21')
      )

      vi.useRealTimers()
    })

    test('shows Not provided for an empty issuer note', async () => {
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse([buildPrn({ additionalNotes: '' })])
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('Not provided'))
    })

    test('shows the empty state when the organisation has no PRNs', async () => {
      getOrganisationPrnsMock.mockResolvedValue(buildPrnsResponse([]))

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining(
          'You have no PRNs or PERNs awaiting acceptance.'
        )
      )
      expect(result).not.toEqual(
        expect.stringContaining('Accept selected PRNs and PERNs')
      )
    })

    test('hides checkboxes and the bulk-accept button when only multi-year December waste is listed', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse([
          buildPrn({
            decemberWaste: true,
            issuedAt: '2026-12-20'
          })
        ])
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('PRN123'))
      expect(result).not.toEqual(expect.stringContaining('type="checkbox"'))
      expect(result).not.toEqual(
        expect.stringContaining('Accept selected PRNs and PERNs')
      )

      vi.useRealTimers()
    })

    test('shows the December waste flash for an awaiting-acceptance PRN in the immediate flash window', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse([
          buildPrn({
            decemberWaste: true,
            issuedAt: '2026-12-05',
            accreditationYear: 2026,
            obligationYear: 2026
          })
        ])
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('flash-container--blue'))
      expect(result).toEqual(
        expect.stringContaining('december-waste-flash-row')
      )
      expect(result).toEqual(
        expect.stringContaining('Can be accepted towards 2026 or 2027')
      )

      vi.useRealTimers()
    })

    test('hides the December waste flash for a standard awaiting-acceptance PRN', async () => {
      vi.useFakeTimers()
      // Inside the window with an in-window issue date, so only the PRN not
      // being December waste can hide the flash.
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse([
          buildPrn({
            decemberWaste: false,
            issuedAt: '2026-12-05',
            accreditationYear: 2026,
            obligationYear: 2026
          })
        ])
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(
        expect.stringContaining('flash-container--blue')
      )
      expect(result).not.toEqual(
        expect.stringContaining('december-waste-flash-row')
      )

      vi.useRealTimers()
    })

    test('asks the API for the notes acceptable into each requested year', async () => {
      const listUrl = (year) => `/producer/${organisationId}/prns?year=${year}`

      await injectAuthed(
        server,
        { method: 'GET', url: listUrl(2026) },
        authHeaders
      )
      await injectAuthed(
        server,
        { method: 'GET', url: listUrl(2027) },
        authHeaders
      )

      expect(
        getOrganisationPrnsMock.mock.calls.map(
          ([, options]) => options.acceptableIntoYear
        )
      ).toEqual([2026, 2027])
    })

    test('hides the December waste flash outside the December/January window', async () => {
      vi.useFakeTimers()
      // In June the PRN still offers a choice of 2027 or 2028, so only the
      // December/January rule can hide the flash.
      vi.setSystemTime(new Date('2027-06-15T12:00:00Z'))
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse([
          buildPrn({
            decemberWaste: true,
            issuedAt: '2026-12-05',
            accreditationYear: 2026,
            obligationYear: 2027
          })
        ])
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(
        expect.stringContaining('flash-container--blue')
      )
      expect(result).not.toEqual(
        expect.stringContaining('december-waste-flash-row')
      )
      expect(result).not.toEqual(
        expect.stringContaining('Can be accepted towards')
      )

      vi.useRealTimers()
    })

    test('does not show the selection error on first load', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('id="selected-prns"'))
      expect(result).toEqual(expect.stringContaining('id="csrf-crumb"'))
      expect(result).not.toEqual(expect.stringContaining('There is a problem'))
      expect(result).not.toEqual(
        expect.stringContaining(
          'To accept multiple PRNs or PERNs select one or more using the check boxes'
        )
      )

      vi.useRealTimers()
    })

    test('POST without a selected PRN re-renders with the error summary', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))

      const { result, statusCode } = await injectAuthedPostForm(
        server,
        { url, payload: {} },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('There is a problem'))
      expect(result).toEqual(
        expect.stringContaining(
          'To accept multiple PRNs or PERNs select one or more using the check boxes'
        )
      )
      expect(result).toEqual(expect.stringContaining('href="#selected-prns"'))
      expect(result).toEqual(
        expect.stringContaining('Error: Accept or reject PRNs and PERNs')
      )
    })

    test('POST after the year has locked shows the general error page and accepts nothing', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2027-01-31T23:59:00Z'))
      // The list is loaded before the deadline and sent after it.
      const listed = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )
      vi.setSystemTime(new Date('2027-02-01T00:00:00Z'))
      getOrganisationPrnsMock.mockResolvedValue(buildPrnsResponse([]))

      const { statusCode, result } = await server.inject({
        method: 'POST',
        url,
        payload: {
          selectedPrnIds: prnId,
          [config.get('csrf.cookie.name')]: extractCrumbFromHtml(listed.result)
        },
        headers: mergeCookieHeaders(
          authHeaders,
          cookieHeadersFromResponse(listed)
        )
      })

      expect(statusCode).toBe(statusCodes.internalServerError)
      expect(result).toEqual(
        expect.stringContaining('Sorry, there is a problem with the service')
      )
      expect(updatePrnStatusMock).not.toHaveBeenCalled()
      expect(updatePrnStatusesMock).not.toHaveBeenCalled()
    })

    test('a list opened without a year submits to the year it shows', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2027-01-31T23:00:00Z'))
      const { load } = await import('cheerio')

      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: `/producer/${organisationId}/prns` },
        authHeaders
      )

      expect(load(result)('form#selected-prns').attr('action')).toBe(
        `/producer/${organisationId}/prns?year=2026`
      )
    })

    test('POST with a selected PRN redirects to the check-selection page', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))

      const { headers, statusCode } = await injectAuthedPostForm(
        server,
        { url, payload: { selectedPrnIds: prnId } },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/prns/check-selection?year=2026`
      )
    })

    test('POST without a valid CSRF crumb is rejected', async () => {
      const { statusCode } = await injectAuthed(
        server,
        { method: 'POST', url, payload: {} },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
    })

    test('prefixes the row view links for a reverse proxy', async () => {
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
          `href="${FORWARDED_PREFIX}/producer/${organisationId}/prns/${prnId}?year=2026"`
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
          url: `/producer/${unauthorisedOrganisationId}/prns?year=2026`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(getOrganisationPrnsMock).not.toHaveBeenCalled()
    })

    test('refuses to save ticks for an organisation the user is not enrolled in', async () => {
      const { statusCode } = await injectAuthedPostForm(
        server,
        {
          getUrl: `/producer/${organisationId}/prns?year=2026`,
          url: `/producer/${unauthorisedOrganisationId}/prns/selection?year=2026`,
          payload: { selectedPrnIds: [prnId] }
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(
        getOrganisationPrnsMock.mock.calls.map(([id]) => id)
      ).not.toContain(unauthorisedOrganisationId)
    })

    test('returns 400 when the organisation id is not a GUID', async () => {
      const { statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: '/producer/not-a-guid/prns?year=2026' },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(getOrganisationPrnsMock).not.toHaveBeenCalled()
    })

    test('defaults to the current compliance year without a year query', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/prns`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(getOrganisationPrnsMock).toHaveBeenCalled()
      expect(result).toEqual(
        expect.stringContaining('Accept or reject PRNs and PERNs')
      )
      expect(result).toEqual(
        expect.stringContaining(
          `Accept or reject PRNs and PERNs for ${getComplianceYear(now())}`
        )
      )
    })
  })

  describe('producer PRN detail', () => {
    const url = `/producer/${organisationId}/prns/${prnId}?year=2026`

    test('renders the PRN with a back link to the list', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(getPrnMock).toHaveBeenCalledWith(expect.any(String), prnId)
      expect(result).toEqual(expect.stringContaining('PRN123'))
      expect(result).toEqual(
        expect.stringContaining(
          `href="/producer/${organisationId}/prns?year=2026"`
        )
      )
    })

    test('loads without a year query, using the PRN obligation year for display', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ obligationYear: 2024 }))

      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/prns/${prnId}`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(getPrnMock).toHaveBeenCalledWith(expect.any(String), prnId)
      expect(result).toEqual(expect.stringContaining('2024'))
      expect(result).toEqual(
        expect.stringContaining(
          `href="/producer/${organisationId}/prns?year=2024"`
        )
      )
    })

    test('prefixes the back link for a reverse proxy', async () => {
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
          `href="${FORWARDED_PREFIX}/producer/${organisationId}/prns?year=2026"`
        )
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('shows the accept button linking to confirm-accept for an awaiting-acceptance PRN, prefixed for a reverse proxy', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'AwaitingAcceptance' }))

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
          `href="${FORWARDED_PREFIX}/producer/${organisationId}/prns/${prnId}/confirm-accept?year=2026"`
        )
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('shows a red reject button linking to confirm-reject for an awaiting-acceptance PRN, prefixed for a reverse proxy', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'AwaitingAcceptance' }))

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
      const { load } = await import('cheerio')
      const $ = load(result)
      const reject = $('a.govuk-button').filter(
        (_, element) => $(element).text().trim() === 'Reject this PRN'
      )
      expect(reject.hasClass('govuk-button--warning')).toBe(true)
      expect(reject.attr('href')).toBe(
        `${FORWARDED_PREFIX}/producer/${organisationId}/prns/${prnId}/confirm-reject?year=2026`
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('hides the accept button for a resolved PRN', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'Accepted' }))

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(expect.stringContaining('/confirm-accept'))
      expect(result).not.toEqual(expect.stringContaining('/confirm-reject'))
    })

    test('shows the December waste flash for an awaiting-acceptance PRN in the immediate flash window', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'AwaitingAcceptance',
          decemberWaste: true,
          issuedAt: '2026-12-05',
          accreditationYear: 2026,
          obligationYear: 2026
        })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('flash-container--blue'))
      expect(result).toEqual(
        expect.stringContaining('Can be accepted towards 2026 or 2027')
      )

      vi.useRealTimers()
    })

    test('hides the December waste flash once the PRN has been accepted', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'Accepted',
          decemberWaste: true,
          issuedAt: '2026-12-05',
          accreditationYear: 2026,
          obligationYear: 2026
        })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(
        expect.stringContaining('flash-container--blue')
      )

      vi.useRealTimers()
    })

    test('hides the December waste flash outside the December/January window', async () => {
      vi.useFakeTimers()
      // In June the PRN still offers a choice of 2027 or 2028, so only the
      // December/January rule can hide the flash.
      vi.setSystemTime(new Date('2027-06-15T12:00:00Z'))
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'AwaitingAcceptance',
          decemberWaste: true,
          issuedAt: '2026-12-05',
          accreditationYear: 2026,
          obligationYear: 2027
        })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(
        expect.stringContaining('flash-container--blue')
      )
      expect(result).not.toEqual(
        expect.stringContaining('Can be accepted towards')
      )

      vi.useRealTimers()
    })

    test('shows the success banner straight after accepting a PRN', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&confirmed=1` },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('govuk-notification-banner--success')
      )
      expect(result).toEqual(
        expect.stringContaining(
          'You accepted this PRN towards your 2026 recycling obligations'
        )
      )
      expect(result).toEqual(
        expect.stringContaining(
          'You have accepted 75 tonnes towards your 2026 recycling obligation for plastic.'
        )
      )
    })

    test('keeps a later visit to an accepted PRN free of the success banner', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(
        expect.stringContaining('govuk-notification-banner--success')
      )
      expect(result).not.toEqual(
        expect.stringContaining('You accepted this PRN towards')
      )
    })

    test('shows the accepted-towards-year text for an accepted PRN', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('Accepted towards 2026 recycling obligations')
      )
    })

    test('omits the accepted-towards-year text for an awaiting-acceptance PRN', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'AwaitingAcceptance' }))

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(expect.stringContaining('Accepted towards'))
    })

    test('shows the accept-more button for a resolved PRN, prefixed for a reverse proxy', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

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
        expect.stringContaining('Accept or reject more PRNs and PERNs for 2026')
      )
    })

    test("keeps the accept-more link on the chosen year, not the note's year, when they differ", async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2024 })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('Accept or reject more PRNs and PERNs for 2026')
      )
      expect(result).not.toEqual(
        expect.stringContaining('Accept or reject more PRNs and PERNs for 2024')
      )
      expect(result).not.toEqual(
        expect.stringContaining(
          `href="/producer/${organisationId}/prns?year=2024"`
        )
      )
      expect(result).toEqual(
        expect.stringContaining(
          `href="/producer/${organisationId}/prns?year=2026"`
        )
      )
    })

    test('shows the obligations button for a resolved PRN when manageObligations is enabled, prefixed for a reverse proxy', async () => {
      const previousManageObligationsFlag = config.get(
        'features.manageObligations'
      )
      config.set('features.manageObligations', true)
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

      try {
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
            'View your 2026 recycling obligations progress'
          )
        )
        expect(result).toEqual(
          expect.stringContaining(
            `href="${FORWARDED_PREFIX}/producer/${organisationId}/obligations?year=2026"`
          )
        )
      } finally {
        config.set('features.manageObligations', previousManageObligationsFlag)
      }
    })

    test('hides the obligations button for a resolved PRN when manageObligations is disabled', async () => {
      const previousManageObligationsFlag = config.get(
        'features.manageObligations'
      )
      config.set('features.manageObligations', false)
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

      try {
        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).not.toEqual(
          expect.stringContaining(
            'View your 2026 recycling obligations progress'
          )
        )
      } finally {
        config.set('features.manageObligations', previousManageObligationsFlag)
      }
    })

    test('hides the obligations button when no year is resolved, even if manageObligations is enabled', async () => {
      const previousManageObligationsFlag = config.get(
        'features.manageObligations'
      )
      config.set('features.manageObligations', true)
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: undefined })
      )

      try {
        const { result, statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `/producer/${organisationId}/prns/${prnId}`
          },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).not.toEqual(
          expect.stringContaining('recycling obligations progress')
        )
      } finally {
        config.set('features.manageObligations', previousManageObligationsFlag)
      }
    })

    test('returns 403 when the user is not enrolled in the organisation', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${unauthorisedOrganisationId}/prns/${prnId}?year=2026`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(getPrnMock).not.toHaveBeenCalled()
    })

    test('returns 400 when the PRN id is not a GUID', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/prns/not-a-guid?year=2026`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(getPrnMock).not.toHaveBeenCalled()
    })
  })

  // The Packaging PRN and PERN search links a note's page here with
  // from=search, and the page's Back link returns to that search.
  describe('a PRN opened from the Packaging search', () => {
    const PACKAGING_SEARCH =
      'https://localhost:7084/report-data/view-awaiting-acceptance'

    async function backLinkHref(url, headers = {}) {
      const { load } = await import('cheerio')
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url, headers: { host: 'localhost:3000', ...headers } },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      return load(result)('.govuk-back-link').attr('href')
    }

    describe.each([
      ['producer', `/producer/${organisationId}/prns/${prnId}`],
      ['scheme', `/cso/${schemeId}/prns/${prnId}`]
    ])('the %s PRN page', (_label, path) => {
      test('goes Back to the search for the year', async () => {
        expect(await backLinkHref(`${path}?year=2026&from=search`)).toBe(
          `${PACKAGING_SEARCH}?year=2026&lang=en`
        )
      })

      test('goes Back to the search in Welsh for a Welsh user', async () => {
        expect(
          await backLinkHref(`${path}?year=2027&from=search&lang=cy`)
        ).toBe(`${PACKAGING_SEARCH}?year=2027&lang=cy`)
      })

      // Packaging keeps the last language it was sent, so English is sent too.
      test('goes Back to the search in English after the user switches from Welsh', async () => {
        const { load } = await import('cheerio')
        const welsh = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `${path}?year=2027&from=search&lang=cy`,
            headers: { host: 'localhost:3000' }
          },
          authHeaders
        )
        expect(load(welsh.result)('.govuk-back-link').attr('href')).toBe(
          `${PACKAGING_SEARCH}?year=2027&lang=cy`
        )

        const english = await server.inject({
          method: 'GET',
          url: `${path}?year=2027&from=search&lang=en`,
          headers: {
            ...mergeCookieHeaders(
              authHeaders,
              cookieHeadersFromResponse(welsh)
            ),
            host: 'localhost:3000'
          }
        })

        expect(english.statusCode).toBe(statusCodes.ok)
        expect(load(english.result)('html').attr('lang')).toBe('en')
        expect(load(english.result)('.govuk-back-link').attr('href')).toBe(
          `${PACKAGING_SEARCH}?year=2027&lang=en`
        )
      })

      test('goes Back to the search, not the referring page', async () => {
        expect(
          await backLinkHref(`${path}?year=2026&from=search`, {
            host: 'localhost:3000',
            referer: `http://localhost:3000${path.replace(`/${prnId}`, '')}?year=2026`
          })
        ).toBe(`${PACKAGING_SEARCH}?year=2026&lang=en`)
      })

      test("goes Back to the search for the note's year when the link has no year", async () => {
        getPrnMock.mockResolvedValue(buildPrn({ obligationYear: 2025 }))

        expect(await backLinkHref(`${path}?from=search`)).toBe(
          `${PACKAGING_SEARCH}?year=2025&lang=en`
        )
      })

      test('keeps Back to the list when it was not opened from the search', async () => {
        const listPath = path.replace(`/${prnId}`, '')

        expect(await backLinkHref(`${path}?year=2026&from=elsewhere`)).toBe(
          `${listPath}?year=2026`
        )
      })
    })
  })

  // A PERN is issued by an exporter, so its page and PDF use the export wording.
  describe('a note that has expired', () => {
    // 2025 locked at the end of 31 January 2026, so from then on a standard
    // 2025 note awaiting acceptance can go into no year.
    const AFTER_2025_DEADLINE = new Date('2026-06-01T12:00:00Z')
    const expired = (overrides = {}) =>
      buildPrn({ obligationYear: 2025, ...overrides })

    const notePath = (account) =>
      account === 'cso'
        ? `/cso/${schemeId}/prns/${prnId}`
        : `/producer/${organisationId}/prns/${prnId}`

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(AFTER_2025_DEADLINE)
    })

    async function openNote(account, prn) {
      getPrnMock.mockResolvedValue(prn)
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${notePath(account)}?year=2026` },
        authHeaders
      )
      expect(statusCode).toBe(statusCodes.ok)
      const { load } = await import('cheerio')
      return { $: load(result), result }
    }

    const downloadLinks = ($) =>
      $('[data-prn-print]')
        .toArray()
        .map((link) => $(link).text().trim())

    describe.each(['producer', 'cso'])('%s', (account) => {
      test.each([
        ['PRN', 'Download this PRN as a PDF'],
        ['PERN', 'Download this PERN as a PDF']
      ])(
        'an expired %s has its download and no message, accept or reject',
        async (type, download) => {
          const { $, result } = await openNote(account, expired({ type }))

          expect($('.govuk-inset-text:not(.app-inset-text)')).toHaveLength(0)
          expect(result).not.toContain('has expired')
          expect(result).not.toContain(`Accept this ${type}`)
          expect(result).not.toContain(`Reject this ${type}`)
          expect(result).not.toContain('/confirm-accept')
          expect(result).not.toContain('/confirm-reject')
          expect(result).not.toContain('/choose-year')
          expect(downloadLinks($)).toEqual([download])
          expect(
            $('.recycling-note-row .govuk-tag').first().text().trim()
          ).toBe('Awaiting acceptance')
        }
      )

      test('a note of the current year can be accepted or rejected, and its download says it is awaiting', async () => {
        const { $, result } = await openNote(
          account,
          buildPrn({ obligationYear: 2026 })
        )

        expect(result).toContain('Accept this PRN')
        expect(result).toContain('Reject this PRN')
        expect(downloadLinks($)).toEqual([
          'Download this awaiting acceptance PRN as a PDF'
        ])
      })

      test('December waste of the locked year can still go into the next', async () => {
        vi.setSystemTime(new Date('2027-02-15T12:00:00Z'))

        const { $, result } = await openNote(
          account,
          buildPrn({ obligationYear: 2026, decemberWaste: true })
        )

        expect(result).toContain('Accept this PRN')
        expect(result).toContain('Reject this PRN')
        expect(downloadLinks($)).toEqual([
          'Download this awaiting acceptance PRN as a PDF'
        ])
      })

      test.each([
        ['GET', 'confirm-accept'],
        ['POST', 'confirm-accept'],
        ['GET', 'confirm-reject'],
        ['POST', 'confirm-reject'],
        ['GET', 'choose-year'],
        ['POST', 'choose-year']
      ])(
        '%s %s for an expired note goes back to the note',
        async (method, step) => {
          const url = `${notePath(account)}/${step}?year=2026`
          if (method === 'POST') {
            // The form's CSRF token comes from a page that still opens: the
            // reject question for a note of the current year.
            getPrnMock.mockResolvedValueOnce(buildPrn())
          }
          getPrnMock.mockResolvedValue(expired())
          const { headers, statusCode } =
            method === 'GET'
              ? await injectAuthed(server, { method, url }, authHeaders)
              : await injectAuthedPostForm(
                  server,
                  {
                    url,
                    getUrl: `${notePath(account)}/confirm-reject?year=2026`,
                    payload: { acceptYear: '2025', confirmReject: 'yes' }
                  },
                  authHeaders
                )

          expect(statusCode).toBe(statusCodes.redirect)
          expect(headers.location).toBe(`${notePath(account)}?year=2026`)
          expect(updatePrnStatusMock).not.toHaveBeenCalled()
        }
      )
    })

    test('the Welsh page of an expired note has the Welsh download', async () => {
      getPrnMock.mockResolvedValue(expired())
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: `${notePath('producer')}?year=2026&lang=cy` },
        authHeaders
      )
      const { load } = await import('cheerio')

      expect(downloadLinks(load(result))).toEqual([
        "Lawrlwytho'r PRN yma fel PDF"
      ])
    })
  })

  describe('PRN and PERN wording', () => {
    async function openNote(account, overrides, query = '') {
      getPrnMock.mockResolvedValue(buildPrn(overrides))
      const base =
        account === 'cso'
          ? `/cso/${schemeId}/prns/${prnId}`
          : `/producer/${organisationId}/prns/${prnId}`
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${base}?year=2026${query}` },
        authHeaders
      )
      expect(statusCode).toBe(statusCodes.ok)
      const { load } = await import('cheerio')
      return load(result)
    }

    const rowText = ($, label) =>
      $('.recycling-note-row')
        .filter((_, row) => $(row).find('label').text().trim() === label)
        .find('.govuk-grid-column-three-quarters')
        .text()
        .replace(/\s+/g, ' ')
        .trim()

    test.each([
      ['producer', 'Example Operator Ltd'],
      ['cso', 'Example Trading Name']
    ])('names the %s that holds the note', async (account, name) => {
      const $ = await openNote(account)

      expect(rowText($, 'Packaging producer or compliance scheme')).toBe(name)
    })

    test("names a compliance scheme by its trading name, not the note's recipient", async () => {
      const $ = await openNote('cso', {
        recipient: { displayName: 'Recipient On Note' }
      })

      expect(rowText($, 'Packaging producer or compliance scheme')).toBe(
        'Example Trading Name'
      )
    })

    test("uses the accreditation year's trading name when the note has no obligation year", async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'Rejected',
          obligationYear: undefined,
          accreditationYear: 2026
        })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `/cso/${schemeId}/prns/${prnId}` },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      const { load } = await import('cheerio')
      expect(
        rowText(load(result), 'Packaging producer or compliance scheme')
      ).toBe('Example Trading Name')
    })

    test("names the compliance scheme record when the scheme has no registration for the note's year", async () => {
      const $ = await openNote('cso', { obligationYear: 2025 })

      expect(rowText($, 'Packaging producer or compliance scheme')).toBe(
        'Test Compliance Scheme'
      )
    })

    describe.each(['producer', 'cso'])('%s', (account) => {
      test.each(
        [
          ['PRN', '', 'Packaging waste recycling note'],
          ['PERN', '', 'Packaging waste export recycling note'],
          ['PRN', '&lang=cy', 'Ailgylchu gwastraff pecynwaith'],
          ['PERN', '&lang=cy', 'Ailgylchu allforio gwastraff pecynwaith']
        ].flatMap(([type, query, name]) =>
          ['AwaitingAcceptance', 'Accepted', 'Rejected', 'Cancelled'].map(
            (status) => [status, type, query || '&lang=en', name]
          )
        )
      )(
        'a %s %s opened with %s is headed and titled "%s"',
        async (status, type, query, name) => {
          const $ = await openNote(account, { type, status }, query)

          expect($('h1').text().trim()).toBe(name)
          expect($('title').text().trim().split(' | ')[0]).toBe(name)
        }
      )

      // One row outside the page-only and PDF-only blocks serves both.
      test.each(
        [
          [
            'en',
            'Status meaning',
            {
              AwaitingAcceptance: (type) =>
                `The producer or compliance scheme has not yet accepted the ${type}.`,
              Accepted: (type) =>
                `The producer or compliance scheme accepted the ${type}.`,
              Rejected: (type) =>
                `The producer or compliance scheme rejected the ${type}.`,
              Cancelled: (type) =>
                `The reprocessor, exporter or regulator cancelled the ${type}.`
            }
          ],
          [
            'cy',
            'Ystyr y statws',
            {
              AwaitingAcceptance: (type) =>
                `Mae'r cynhyrchydd neu'r cynllun cydymffurfio heb dderbyn y ${type} eto.`,
              Accepted: (type) =>
                `Cafodd y ${type} ei dderbyn gan y cynhyrchydd neu'r cynllun cydymffurfio.`,
              Rejected: (type) =>
                `Gwrthododd y cynhyrchydd neu'r cynllun cydymffurfio y ${type}.`,
              // No Welsh translation has been supplied for this one yet.
              Cancelled: (type) =>
                `The reprocessor, exporter or regulator cancelled the ${type}.`
            }
          ]
        ].flatMap(([lang, label, meanings]) =>
          Object.entries(meanings).flatMap(([status, meaning]) =>
            ['PRN', 'PERN'].map((type) => ({
              lang,
              label,
              status,
              type,
              meaning: meaning(type)
            }))
          )
        )
      )(
        'a $status $type explains its status on the page and in the PDF ($lang)',
        async ({ lang, label, status, type, meaning }) => {
          const $ = await openNote(account, { type, status }, `&lang=${lang}`)

          const rows = $('.recycling-note-row').filter(
            (_, row) => $(row).find('label').text().trim() === label
          )

          expect(rows).toHaveLength(1)
          expect(rows.closest('.prn-hide-in-pdf, .prn-pdf-only')).toHaveLength(
            0
          )
          expect(rowText($, label)).toBe(meaning)
        }
      )

      test('a PERN has no reprocessing site', async () => {
        const $ = await openNote(account, { type: 'PERN' })

        expect(rowText($, 'Issued by')).toBe('Reprocessor Ltd')
        expect(
          $('.recycling-note-row label').filter(
            (_, label) => $(label).text().trim() === 'Reprocessing site'
          )
        ).toHaveLength(0)
        expect($.html()).not.toContain('Reprocessing Site A')
      })

      test('a PRN keeps its reprocessing site', async () => {
        const $ = await openNote(account, { type: 'PRN' })

        expect(rowText($, 'Reprocessing site')).toBe('Reprocessing Site A')
      })
    })

    test('a PERN in Welsh has no reprocessing site', async () => {
      const $ = await openNote('producer', { type: 'PERN' }, '&lang=cy')

      expect($('.recycling-note-row label').text()).not.toContain(
        'Safle ailbrosesu'
      )
    })
  })

  // A cancelled note can be downloaded as a PDF, like the other views.
  describe('a cancelled note', () => {
    const textOf = (element) => element.text().replace(/\s+/g, ' ').trim()

    async function openCancelledNote(account, type, query = '') {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Cancelled', type, number: 'EX2617420' })
      )
      const base =
        account === 'cso'
          ? `/cso/${schemeId}/prns/${prnId}`
          : `/producer/${organisationId}/prns/${prnId}`
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${base}?year=2026${query}` },
        authHeaders
      )
      expect(statusCode).toBe(statusCodes.ok)
      const { load } = await import('cheerio')
      return load(result)
    }

    describe.each(['producer', 'cso'])('%s', (account) => {
      test.each([
        ['PRN', 'Download this PRN as a PDF'],
        ['PERN', 'Download this PERN as a PDF']
      ])(
        'a cancelled %s has the PDF download at the base of the page, named after its number',
        async (type, linkText) => {
          const $ = await openCancelledNote(account, type)
          const download = $('[data-prn-print]')

          expect(download).toHaveLength(1)
          expect(textOf(download)).toBe(linkText)
          expect(download.attr('data-prn-number')).toBe('EX2617420')
          expect(download.attr('type')).toBe('button')
          expect($('.notification-banner')).toHaveLength(0)
          // At the base: after the note's details, not in a banner above them.
          const everything = $('*')
          expect(everything.index(download)).toBeGreaterThan(
            everything.index(
              $('.prn-view fieldset, .pern-view fieldset').last()
            )
          )
        }
      )

      test('a cancelled note offers no accept or reject', async () => {
        const $ = await openCancelledNote(account, 'PRN')

        expect($('.govuk-button').text()).not.toMatch(/Accept|Reject/)
      })
    })

    test('the download is in Welsh on the Welsh page', async () => {
      const $ = await openCancelledNote('producer', 'PRN', '&lang=cy')

      expect(textOf($('[data-prn-print]'))).toBe("Lawrlwytho'r PRN yma fel PDF")
    })

    describe('with the PRN pages switched off', () => {
      let flagOffServer
      let flagOffAuthHeaders

      beforeAll(async () => {
        config.set('features.showPrns', false)
        ;({ server: flagOffServer, authHeaders: flagOffAuthHeaders } =
          await startAuthenticatedTestServer())
      })

      afterAll(async () => {
        await stopTestServer(flagOffServer)
        config.set('features.showPrns', true)
      })

      test.each(['producer', 'cso'])(
        "the %s's cancelled note page is not there",
        async (account) => {
          const base =
            account === 'cso'
              ? `/cso/${schemeId}/prns/${prnId}`
              : `/producer/${organisationId}/prns/${prnId}`
          const { statusCode } = await injectAuthed(
            flagOffServer,
            { method: 'GET', url: `${base}?year=2026` },
            flagOffAuthHeaders
          )

          expect(statusCode).toBe(statusCodes.notFound)
          expect(getPrnMock).not.toHaveBeenCalled()
        }
      )
    })
  })

  describe('PRN detail December waste answer', () => {
    test.each([
      [true, 'Yes'],
      [false, 'No']
    ])('answers %s in sentence case', async (decemberWaste, answer) => {
      getPrnMock.mockResolvedValue(buildPrn({ decemberWaste }))

      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/prns/${prnId}?year=2026`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toMatch(
        new RegExp(`December Waste\\?(?:\\s|<[^>]*>)*${answer}\\s*<`)
      )
    })
  })

  describe('PRN detail year of issue', () => {
    test('shows the year the PRN was issued for, separate from the year it was accepted into', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'Accepted',
          decemberWaste: true,
          accreditationYear: 2026,
          obligationYear: 2027
        })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/prns/${prnId}?year=2027`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('Year of issue: <strong>2026</strong>')
      )
      expect(result).toEqual(
        expect.stringContaining('Accepted towards 2027 recycling obligations')
      )
    })

    test.each([
      ['PRN', 'PRN123'],
      ['PERN', 'PERN456']
    ])(
      'shows the accreditation year of a %s issued in January under the previous year, not the year of the date issued',
      async (type, number) => {
        getPrnMock.mockResolvedValue(
          buildPrn({
            type,
            number,
            issuedAt: '2026-01-15',
            accreditationYear: 2025,
            obligationYear: 2026
          })
        )

        const { result, statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `/producer/${organisationId}/prns/${prnId}?year=2026`
          },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(
          expect.stringContaining('Year of issue: <strong>2025</strong>')
        )
        expect(result).toEqual(expect.stringContaining('15 Jan 2026'))
      }
    )

    test('falls back to the obligation year when the PRN has no accreditation year', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ issuedAt: '2025-12-31', obligationYear: 2026 })
      )

      const { result } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/prns/${prnId}?year=2026`
        },
        authHeaders
      )

      expect(result).toEqual(
        expect.stringContaining('Year of issue: <strong>2026</strong>')
      )
    })
  })

  describe('decorative dividers', () => {
    const pages = [
      ['producer PRN list', `/producer/${organisationId}/prns?year=2026`, {}],
      ['CSO PRN list', `/cso/${schemeId}/prns?year=2026`, {}],
      ...['AwaitingAcceptance', 'Accepted', 'Rejected'].flatMap((status) => [
        [
          `producer PRN, ${status}`,
          `/producer/${organisationId}/prns/${prnId}?year=2026`,
          { status }
        ],
        [
          `CSO PRN, ${status}`,
          `/cso/${schemeId}/prns/${prnId}?year=2026`,
          { status }
        ]
      ])
    ]

    test.each(
      pages.flatMap(([name, url, prn]) =>
        ['en', 'cy'].map((lang) => [name, lang, url, prn])
      )
    )(
      'hides every divider from screen readers and keeps its section-break class: %s (%s)',
      async (_name, lang, url, prn) => {
        const { load } = await import('cheerio')
        getPrnMock.mockResolvedValue(buildPrn(prn))

        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url: `${url}&lang=${lang}` },
          authHeaders
        )
        const dividers = load(result)('main hr')

        expect(statusCode).toBe(statusCodes.ok)
        expect(dividers.length).toBeGreaterThan(0)
        dividers.each((_index, divider) => {
          expect(divider.attribs['aria-hidden']).toBe('true')
          expect(divider.attribs.class).toContain('govuk-section-break')
        })
      }
    )
  })

  describe('producer PRN confirm-accept', () => {
    const url = `/producer/${organisationId}/prns/${prnId}/confirm-accept?year=2026`

    beforeEach(() => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'AwaitingAcceptance' }))
    })

    test('renders the confirmation page with GDS layout, copy, Back link and Yes/No actions', async () => {
      const prnHref = `/producer/${organisationId}/prns/${prnId}?year=2026`
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('Accept this PRN |'))
      expect(result).toEqual(
        expect.stringContaining('govuk-heading-l govuk-!-margin-bottom-7')
      )
      expect(result).toEqual(
        expect.stringContaining(
          'Are you sure you want to accept this PRN towards your 2026 recycling obligations?'
        )
      )
      expect(result).not.toEqual(expect.stringContaining('app-heading'))
      expect(result).toEqual(
        expect.stringContaining('govuk-body govuk-!-margin-bottom-7')
      )
      expect(result).toEqual(
        expect.stringContaining(
          'You will accept 75 tonnes towards your 2026 recycling obligation for plastic.'
        )
      )
      expect(result).toEqual(expect.stringContaining('govuk-button-group'))
      expect(result).toEqual(expect.stringContaining('Yes, accept'))
      expect(result).toEqual(expect.stringContaining('govuk-button--secondary'))
      expect(result).toEqual(expect.stringContaining(`href="${prnHref}"`))
      expect(result).toEqual(expect.stringContaining('No, go back'))
      expect(result).toEqual(expect.stringContaining('govuk-back-link'))
    })

    test('uses the singular "1 tonne" wording when the PRN is one tonne', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'AwaitingAcceptance', tonnage: 1 })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('You will accept 1 tonne ')
      )
      expect(result).not.toEqual(expect.stringContaining('1 tonnes'))
    })

    test('states the obligation year when the PRN carries one', async () => {
      // While 2025 is still open, so the note can be accepted.
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2025-06-01T12:00:00Z'))
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'AwaitingAcceptance', obligationYear: 2025 })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/prns/${prnId}/confirm-accept?year=2026`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('towards your 2025 recycling obligations')
      )
    })

    test('omits the year (never guesses one) when the PRN has no obligation year', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'AwaitingAcceptance', obligationYear: undefined })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('Are you sure you want to accept this PRN?')
      )
      expect(result).toEqual(
        expect.stringContaining('towards your recycling obligation for plastic')
      )
      // no fabricated year and no "towards your 2026 recycling obligations"
      expect(result).not.toEqual(
        expect.stringContaining('recycling obligations?')
      )
      expect(result).not.toEqual(expect.stringContaining('undefined'))
    })

    test('prefixes the "No, go back" link for a reverse proxy', async () => {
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
          `href="${FORWARDED_PREFIX}/producer/${organisationId}/prns/${prnId}?year=2026"`
        )
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('omits the detail sentence (no broken/undefined text) when the PRN has no tonnage or material', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'AwaitingAcceptance',
          tonnage: undefined,
          material: undefined
        })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(expect.stringContaining('You will accept'))
      expect(result).not.toEqual(expect.stringContaining('undefined'))
      expect(result).toEqual(
        expect.stringContaining('Are you sure you want to accept')
      )
    })

    test('omits the detail sentence when tonnage is zero (treated as absent)', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'AwaitingAcceptance',
          tonnage: 0,
          material: 'Plastic'
        })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(expect.stringContaining('You will accept'))
      expect(result).toEqual(
        expect.stringContaining(
          'Are you sure you want to accept this PRN towards your 2026 recycling obligations?'
        )
      )
    })

    test('uses PERN wording when the note type is PERN', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'AwaitingAcceptance', type: 'PERN' })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('Accept this PERN |'))
      expect(result).toEqual(
        expect.stringContaining(
          'Are you sure you want to accept this PERN towards your 2026 recycling obligations?'
        )
      )
    })

    test('redirects to the PRN detail page when the PRN is no longer editable', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'Accepted' }))

      const { statusCode, headers } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/prns/${prnId}?year=2026`
      )
    })

    test.each(serverErrorCases)(
      'POST shows the service error page when the accept fails with %s',
      async (_kind, error) => {
        updatePrnStatusMock.mockRejectedValue(error())

        const { result, statusCode } = await injectAuthedPostForm(
          server,
          { url },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.internalServerError)
        expect(result).toEqual(
          expect.stringContaining('Sorry, there is a problem with the service')
        )
        expect(result).toEqual(
          expect.stringContaining(
            `href="${config.get('eprPackaging.homeUrl')}"`
          )
        )
      }
    )

    test('POST accepts the PRN with the signed-in user and redirects to the PRN detail page', async () => {
      const { statusCode, headers } = await injectAuthedPostForm(
        server,
        { url },
        authHeaders
      )

      expect(updatePrnStatusMock).toHaveBeenCalledWith(organisationId, prnId, {
        status: 'ACCEPTED',
        user: expect.objectContaining({
          id: expect.any(String),
          email: expect.any(String),
          name: expect.any(String),
          locale: 'en'
        })
      })
      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/prns/${prnId}?year=2026&confirmed=1`
      )
    })

    test('POST sends the chosen obligation year when accepting a December waste PRN', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getPrnMock.mockResolvedValue(
        buildPrn({ decemberWaste: true, issuedAt: '2026-12-10' })
      )

      try {
        const { statusCode } = await injectAuthedPostForm(
          server,
          {
            url: `/producer/${organisationId}/prns/${prnId}/confirm-accept?year=2026&acceptYear=2027`
          },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.redirect)
        expect(updatePrnStatusMock).toHaveBeenCalledWith(
          organisationId,
          prnId,
          expect.objectContaining({ status: 'ACCEPTED', obligationYear: 2027 })
        )
      } finally {
        vi.useRealTimers()
      }
    })

    test('POST prefixes the post-accept redirect for a reverse proxy', async () => {
      const { statusCode, headers } = await injectAuthedPostForm(
        server,
        { url, headers: { 'x-forwarded-prefix': FORWARDED_PREFIX } },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `${FORWARDED_PREFIX}/producer/${organisationId}/prns/${prnId}?year=2026&confirmed=1`
      )
    })

    test('POST without a valid CSRF crumb is rejected and does not touch the API', async () => {
      const { statusCode } = await injectAuthed(
        server,
        { method: 'POST', url, payload: {} },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(updatePrnStatusMock).not.toHaveBeenCalled()
    })

    test('POST redirects without calling the API when the PRN became non-editable after the page loaded', async () => {
      const formPage = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )
      const crumb = extractCrumbFromHtml(formPage.result)
      const postHeaders = mergeCookieHeaders(
        authHeaders,
        cookieHeadersFromResponse(formPage)
      )

      getPrnMock.mockResolvedValue(buildPrn({ status: 'Accepted' }))

      const { statusCode, headers } = await server.inject({
        method: 'POST',
        url,
        payload: { [CSRF_COOKIE_NAME]: crumb },
        headers: postHeaders
      })

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/prns/${prnId}?year=2026`
      )
      expect(updatePrnStatusMock).not.toHaveBeenCalled()
    })
  })

  describe('CSO PRNs list', () => {
    const url = `/cso/${schemeId}/prns?year=2026`

    test('renders the awaiting-acceptance table for the scheme', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(getOrganisationPrnsMock).toHaveBeenCalledWith(schemeId, {
        search: undefined,
        status: 'AwaitingAcceptance',
        material: undefined,
        sort: undefined,
        acceptableIntoYear: 2026,
        page: 1,
        pageSize: 20
      })
      expect(result).toEqual(
        expect.stringContaining('Accept or reject PRNs and PERNs for 2026')
      )
      expect(result).toEqual(
        expect.stringContaining(
          `href="/cso/${schemeId}/prns/${prnId}?year=2026"`
        )
      )

      vi.useRealTimers()
    })

    test('hides the accept-selected button when only multi-year December waste PRNs are listed', async () => {
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse([
          buildPrn({
            decemberWaste: true,
            obligationYear: 2026,
            issuedAt: '2026-12-20'
          })
        ])
      )

      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(expect.stringContaining('type="checkbox"'))
      expect(result).not.toEqual(
        expect.stringContaining('Accept selected PRNs and PERNs')
      )

      vi.useRealTimers()
    })

    test('shows the December waste flash for an awaiting-acceptance PRN in the immediate flash window', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse([
          buildPrn({
            decemberWaste: true,
            issuedAt: '2026-12-05',
            accreditationYear: 2026,
            obligationYear: 2026
          })
        ])
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('flash-container--blue'))
      expect(result).toEqual(
        expect.stringContaining('december-waste-flash-row')
      )
      expect(result).toEqual(
        expect.stringContaining('Can be accepted towards 2026 or 2027')
      )

      vi.useRealTimers()
    })

    test('hides the December waste flash for a standard awaiting-acceptance PRN', async () => {
      vi.useFakeTimers()
      // Inside the window with an in-window issue date, so only the PRN not
      // being December waste can hide the flash.
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse([
          buildPrn({
            decemberWaste: false,
            issuedAt: '2026-12-05',
            accreditationYear: 2026,
            obligationYear: 2026
          })
        ])
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(
        expect.stringContaining('flash-container--blue')
      )
      expect(result).not.toEqual(
        expect.stringContaining('december-waste-flash-row')
      )

      vi.useRealTimers()
    })

    test('hides the December waste flash outside the December/January window', async () => {
      vi.useFakeTimers()
      // In June the PRN still offers a choice of 2027 or 2028, so only the
      // December/January rule can hide the flash.
      vi.setSystemTime(new Date('2027-06-15T12:00:00Z'))
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse([
          buildPrn({
            decemberWaste: true,
            issuedAt: '2026-12-05',
            accreditationYear: 2026,
            obligationYear: 2027
          })
        ])
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(
        expect.stringContaining('flash-container--blue')
      )
      expect(result).not.toEqual(
        expect.stringContaining('december-waste-flash-row')
      )
      expect(result).not.toEqual(
        expect.stringContaining('Can be accepted towards')
      )

      vi.useRealTimers()
    })

    test('POST without a selected PRN re-renders with the error summary', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))

      const { result, statusCode } = await injectAuthedPostForm(
        server,
        { url, payload: {} },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('There is a problem'))
      expect(result).toEqual(
        expect.stringContaining(
          'To accept multiple PRNs or PERNs select one or more using the check boxes'
        )
      )
      expect(result).toEqual(expect.stringContaining('href="#selected-prns"'))
    })

    test('POST with a selected PRN redirects to the check-selection page', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))

      const { headers, statusCode } = await injectAuthedPostForm(
        server,
        { url, payload: { selectedPrnIds: prnId } },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/cso/${schemeId}/prns/check-selection?year=2026`
      )
    })

    test('prefixes the row view links for a reverse proxy', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))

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
          `href="${FORWARDED_PREFIX}/cso/${schemeId}/prns/${prnId}?year=2026"`
        )
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )

      vi.useRealTimers()
    })

    test('returns 403 when the user does not operate the scheme', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/cso/${unauthorisedSchemeId}/prns?year=2026`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(getOrganisationPrnsMock).not.toHaveBeenCalled()
    })

    test('refuses to save ticks for a scheme the user does not operate', async () => {
      const { statusCode } = await injectAuthedPostForm(
        server,
        {
          getUrl: `/cso/${schemeId}/prns?year=2026`,
          url: `/cso/${unauthorisedSchemeId}/prns/selection?year=2026`,
          payload: { selectedPrnIds: [prnId] }
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(
        getOrganisationPrnsMock.mock.calls.map(([id]) => id)
      ).not.toContain(unauthorisedSchemeId)
    })
  })

  describe('CSO PRN detail', () => {
    const url = `/cso/${schemeId}/prns/${prnId}?year=2026`

    test('renders the PRN with a back link to the list', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(getPrnMock).toHaveBeenCalledWith(schemeId, prnId)
      expect(result).toEqual(
        expect.stringContaining(`href="/cso/${schemeId}/prns?year=2026"`)
      )
    })

    test('prefixes the back link for a reverse proxy', async () => {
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
          `href="${FORWARDED_PREFIX}/cso/${schemeId}/prns?year=2026"`
        )
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('shows the accept button linking to confirm-accept for an awaiting-acceptance PRN, prefixed for a reverse proxy', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'AwaitingAcceptance' }))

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
          `href="${FORWARDED_PREFIX}/cso/${schemeId}/prns/${prnId}/confirm-accept?year=2026"`
        )
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('shows a red reject button linking to confirm-reject for an awaiting-acceptance PRN, prefixed for a reverse proxy', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'AwaitingAcceptance' }))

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
      const { load } = await import('cheerio')
      const $ = load(result)
      const reject = $('a.govuk-button').filter(
        (_, element) => $(element).text().trim() === 'Reject this PRN'
      )
      expect(reject.hasClass('govuk-button--warning')).toBe(true)
      expect(reject.attr('href')).toBe(
        `${FORWARDED_PREFIX}/cso/${schemeId}/prns/${prnId}/confirm-reject?year=2026`
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('hides the accept button for a resolved PRN', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'Accepted' }))

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(expect.stringContaining('/confirm-accept'))
      expect(result).not.toEqual(expect.stringContaining('/confirm-reject'))
    })

    test('shows the December waste flash for an awaiting-acceptance PRN in the immediate flash window', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'AwaitingAcceptance',
          decemberWaste: true,
          issuedAt: '2026-12-05',
          accreditationYear: 2026,
          obligationYear: 2026
        })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('flash-container--blue'))
      expect(result).toEqual(
        expect.stringContaining('Can be accepted towards 2026 or 2027')
      )

      vi.useRealTimers()
    })

    test('hides the December waste flash once the PRN has been accepted', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'Accepted',
          decemberWaste: true,
          issuedAt: '2026-12-05',
          accreditationYear: 2026,
          obligationYear: 2026
        })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(
        expect.stringContaining('flash-container--blue')
      )

      vi.useRealTimers()
    })

    test('hides the December waste flash outside the December/January window', async () => {
      vi.useFakeTimers()
      // In June the PRN still offers a choice of 2027 or 2028, so only the
      // December/January rule can hide the flash.
      vi.setSystemTime(new Date('2027-06-15T12:00:00Z'))
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'AwaitingAcceptance',
          decemberWaste: true,
          issuedAt: '2026-12-05',
          accreditationYear: 2026,
          obligationYear: 2027
        })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(
        expect.stringContaining('flash-container--blue')
      )
      expect(result).not.toEqual(
        expect.stringContaining('Can be accepted towards')
      )

      vi.useRealTimers()
    })

    test('shows the success banner straight after accepting a PRN', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&confirmed=1` },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('govuk-notification-banner--success')
      )
      expect(result).toEqual(
        expect.stringContaining(
          'You accepted this PRN towards your 2026 recycling obligations'
        )
      )
      expect(result).toEqual(
        expect.stringContaining(
          'You have accepted 75 tonnes towards your 2026 recycling obligation for plastic.'
        )
      )
    })

    test('keeps a later visit to an accepted PRN free of the success banner', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(
        expect.stringContaining('govuk-notification-banner--success')
      )
      expect(result).not.toEqual(
        expect.stringContaining('You accepted this PRN towards')
      )
    })

    test('shows the accepted-towards-year text for an accepted PRN', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('Accepted towards 2026 recycling obligations')
      )
    })

    test('omits the accepted-towards-year text for an awaiting-acceptance PRN', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'AwaitingAcceptance' }))

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).not.toEqual(expect.stringContaining('Accepted towards'))
    })

    test('shows the accept-more button for a resolved PRN, prefixed for a reverse proxy', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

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
        expect.stringContaining('Accept or reject more PRNs and PERNs for 2026')
      )
    })

    test("keeps the accept-more link on the chosen year, not the note's year, when they differ", async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2024 })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('Accept or reject more PRNs and PERNs for 2026')
      )
      expect(result).not.toEqual(
        expect.stringContaining('Accept or reject more PRNs and PERNs for 2024')
      )
      expect(result).not.toEqual(
        expect.stringContaining(`href="/cso/${schemeId}/prns?year=2024"`)
      )
      expect(result).toEqual(
        expect.stringContaining(`href="/cso/${schemeId}/prns?year=2026"`)
      )
    })

    test('shows the obligations button for a resolved PRN when manageObligations is enabled, prefixed for a reverse proxy', async () => {
      const previousManageObligationsFlag = config.get(
        'features.manageObligations'
      )
      config.set('features.manageObligations', true)
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

      try {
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
            'View your 2026 recycling obligations progress'
          )
        )
        expect(result).toEqual(
          expect.stringContaining(
            `href="${FORWARDED_PREFIX}/cso/${schemeId}/obligations?year=2026"`
          )
        )
      } finally {
        config.set('features.manageObligations', previousManageObligationsFlag)
      }
    })

    test('hides the obligations button for a resolved PRN when manageObligations is disabled', async () => {
      const previousManageObligationsFlag = config.get(
        'features.manageObligations'
      )
      config.set('features.manageObligations', false)
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026 })
      )

      try {
        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).not.toEqual(
          expect.stringContaining(
            'View your 2026 recycling obligations progress'
          )
        )
      } finally {
        config.set('features.manageObligations', previousManageObligationsFlag)
      }
    })

    test('hides the obligations button when no year is resolved, even if manageObligations is enabled', async () => {
      const previousManageObligationsFlag = config.get(
        'features.manageObligations'
      )
      config.set('features.manageObligations', true)
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: undefined })
      )

      try {
        const { result, statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `/cso/${schemeId}/prns/${prnId}`
          },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).not.toEqual(
          expect.stringContaining('recycling obligations progress')
        )
      } finally {
        config.set('features.manageObligations', previousManageObligationsFlag)
      }
    })

    test('returns 403 when the user does not operate the scheme', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/cso/${unauthorisedSchemeId}/prns/${prnId}?year=2026`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(getPrnMock).not.toHaveBeenCalled()
    })
  })

  describe('CSO PRN confirm-accept', () => {
    const url = `/cso/${schemeId}/prns/${prnId}/confirm-accept?year=2026`

    beforeEach(() => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'AwaitingAcceptance' }))
    })

    test('renders the confirmation page with GDS layout and scheme-scoped go-back link', async () => {
      const prnHref = `/cso/${schemeId}/prns/${prnId}?year=2026`
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('govuk-heading-l govuk-!-margin-bottom-7')
      )
      expect(result).toEqual(
        expect.stringContaining(
          'Are you sure you want to accept this PRN towards your 2026 recycling obligations?'
        )
      )
      expect(result).toEqual(expect.stringContaining('govuk-button-group'))
      expect(result).toEqual(expect.stringContaining('Yes, accept'))
      expect(result).toEqual(expect.stringContaining('No, go back'))
      expect(result).toEqual(expect.stringContaining(`href="${prnHref}"`))
      expect(result).not.toEqual(expect.stringContaining('app-heading'))
    })

    test('prefixes the "No, go back" link for a reverse proxy', async () => {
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
          `href="${FORWARDED_PREFIX}/cso/${schemeId}/prns/${prnId}?year=2026"`
        )
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('redirects to the PRN detail page when the PRN is no longer editable', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'Cancelled' }))

      const { statusCode, headers } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(`/cso/${schemeId}/prns/${prnId}?year=2026`)
    })

    test('POST accepts the PRN against the scheme id and redirects to the PRN detail page', async () => {
      const { statusCode, headers } = await injectAuthedPostForm(
        server,
        { url },
        authHeaders
      )

      expect(updatePrnStatusMock).toHaveBeenCalledWith(
        schemeId,
        prnId,
        expect.objectContaining({ status: 'ACCEPTED' })
      )
      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/cso/${schemeId}/prns/${prnId}?year=2026&confirmed=1`
      )
    })

    test('POST without a valid CSRF crumb is rejected and does not touch the API', async () => {
      const { statusCode } = await injectAuthed(
        server,
        { method: 'POST', url, payload: {} },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(updatePrnStatusMock).not.toHaveBeenCalled()
    })
  })

  describe('producer PRN confirm-reject', () => {
    const url = `/producer/${organisationId}/prns/${prnId}/confirm-reject?year=2026`

    beforeEach(() => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'AwaitingAcceptance' }))
    })

    test('renders the question with the warning, two unselected radios and a green Continue button', async () => {
      const prnHref = `/producer/${organisationId}/prns/${prnId}?year=2026`
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(updatePrnStatusMock).not.toHaveBeenCalled()
      expect(result).toEqual(
        expect.stringContaining('Are you sure you want to reject this PRN? |')
      )
      expect(result).toEqual(
        expect.stringContaining('govuk-heading-l govuk-!-margin-bottom-7')
      )
      expect(result).toEqual(
        expect.stringContaining('Are you sure you want to reject this PRN?')
      )
      expect(result).toEqual(expect.stringContaining('govuk-warning-text'))
      expect(result).toEqual(
        expect.stringContaining('You will not be able to accept it later')
      )
      const { load } = await import('cheerio')
      const $ = load(result)
      const radios = $('input[type="radio"][name="confirmReject"]')
      expect(radios.map((_, radio) => $(radio).attr('value')).get()).toEqual([
        'yes',
        'no'
      ])
      expect(radios.filter('[checked]')).toHaveLength(0)
      expect(
        radios
          .map((_, radio) =>
            $(`label[for="${$(radio).attr('id')}"]`)
              .text()
              .trim()
          )
          .get()
      ).toEqual(['Yes, reject this PRN', 'No, go back'])
      expect(radios.first().closest('form').attr('method')).toBe('post')
      expect($('.govuk-fieldset__legend').text().trim()).toBe(
        'Are you sure you want to reject this PRN?'
      )
      const buttons = $('.govuk-button')
      expect(buttons).toHaveLength(1)
      expect(buttons.text().trim()).toBe('Continue')
      expect(buttons.attr('type')).toBe('submit')
      expect(buttons.hasClass('govuk-button--warning')).toBe(false)
      expect(buttons.hasClass('govuk-button--secondary')).toBe(false)
      expect($('.govuk-error-summary')).toHaveLength(0)
      expect($('.govuk-back-link').attr('href')).toBe(prnHref)
    })

    test('uses PERN wording when the note type is PERN', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'AwaitingAcceptance', type: 'PERN' })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('Are you sure you want to reject this PERN?')
      )
      expect(result).toEqual(expect.stringContaining('Yes, reject this PERN'))
      expect(result).not.toEqual(expect.stringContaining('this PRN'))
    })

    test('shows the title, heading, warning, radios and Continue in Welsh when Welsh is chosen', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&lang=cy` },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      const { load } = await import('cheerio')
      const $ = load(result)
      expect($('title').text().trim()).toMatch(
        /^Ydych chi'n siŵr yr hoffech chi wrthod y PRN yma\? \|/
      )
      expect($('.govuk-fieldset__legend').text().trim()).toBe(
        "Ydych chi'n siŵr yr hoffech chi wrthod y PRN yma?"
      )
      expect($('.govuk-warning-text__text').text()).toContain(
        'Fyddwch chi ddim yn gallu ei derbyn yn nes ymlaen'
      )
      expect(
        $('input[name="confirmReject"]')
          .map((_, radio) =>
            $(`label[for="${$(radio).attr('id')}"]`)
              .text()
              .trim()
          )
          .get()
      ).toEqual(['Ydw, gwrthodwch y PRN yma', 'Nage, mynd yn ôl'])
      expect($('.govuk-button').text().trim()).toBe('Parhau')
      expect(result).not.toEqual(expect.stringContaining('reject this PRN'))
      expect(result).not.toEqual(
        expect.stringContaining('You will not be able to accept it later')
      )
      expect(result).not.toEqual(expect.stringContaining('Are you sure'))
      expect(result).not.toEqual(expect.stringContaining('No, go back'))
      expect($('main').text()).not.toContain('Continue')
    })

    test('uses PERN in the Welsh wording when the note type is PERN', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'AwaitingAcceptance', type: 'PERN' })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&lang=cy` },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      const { load } = await import('cheerio')
      const $ = load(result)
      expect($('title').text().trim()).toMatch(
        /^Ydych chi'n siŵr yr hoffech chi wrthod y PERN yma\? \|/
      )
      expect($('.govuk-fieldset__legend').text().trim()).toBe(
        "Ydych chi'n siŵr yr hoffech chi wrthod y PERN yma?"
      )
      expect(result).toEqual(
        expect.stringContaining('Ydw, gwrthodwch y PERN yma')
      )
      expect(result).not.toEqual(expect.stringContaining('y PRN yma'))
    })

    test('POST with nothing chosen shows the error in Welsh when Welsh is chosen', async () => {
      const { result, statusCode } = await injectAuthedPostForm(
        server,
        { url: `${url}&lang=cy` },
        authHeaders
      )

      expect(updatePrnStatusMock).not.toHaveBeenCalled()
      expect(statusCode).toBe(statusCodes.ok)
      const { load } = await import('cheerio')
      const $ = load(result)
      expect($('.govuk-error-summary__title').text().trim()).toBe(
        translate('cy', 'common.errorSummary.title')
      )
      expect(result).not.toEqual(expect.stringContaining('There is a problem'))
      expect($('.govuk-error-summary__list a').text().trim()).toBe(
        'Dewiswch ie neu na'
      )
      expect($('.govuk-error-message').text().replace(/\s+/g, ' ').trim()).toBe(
        'Gwall: Dewiswch ie neu na'
      )
      expect($('title').text().trim()).toMatch(
        /^Gwall: Ydych chi'n siŵr yr hoffech chi wrthod y PRN yma\? \|/
      )
      expect(result).not.toEqual(expect.stringContaining('Error:'))
      expect(result).not.toEqual(expect.stringContaining('Select yes or no'))
    })

    test('prefixes the Back link for a reverse proxy', async () => {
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
          `href="${FORWARDED_PREFIX}/producer/${organisationId}/prns/${prnId}?year=2026"`
        )
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('redirects to the PRN detail page when the PRN is no longer editable', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'Accepted' }))

      const { statusCode, headers } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/prns/${prnId}?year=2026`
      )
      expect(updatePrnStatusMock).not.toHaveBeenCalled()
    })

    test.each(serverErrorCases)(
      'POST shows the service error page when the reject fails with %s',
      async (_kind, error) => {
        updatePrnStatusMock.mockRejectedValue(error())

        const { result, statusCode } = await injectAuthedPostForm(
          server,
          { url, payload: { confirmReject: 'yes' } },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.internalServerError)
        expect(result).toEqual(
          expect.stringContaining('Sorry, there is a problem with the service')
        )
        expect(result).toEqual(
          expect.stringContaining(
            `href="${config.get('eprPackaging.homeUrl')}"`
          )
        )
      }
    )

    test('POST with "Yes, reject this PRN" rejects the PRN with the signed-in user and redirects to the PRN detail page', async () => {
      const { statusCode, headers } = await injectAuthedPostForm(
        server,
        { url, payload: { confirmReject: 'yes' } },
        authHeaders
      )

      expect(updatePrnStatusMock).toHaveBeenCalledWith(organisationId, prnId, {
        status: 'REJECTED',
        user: expect.objectContaining({
          id: expect.any(String),
          email: expect.any(String),
          name: expect.any(String),
          locale: 'en'
        })
      })
      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/prns/${prnId}?year=2026&confirmed=1`
      )
    })

    test('POST prefixes the post-reject redirect for a reverse proxy', async () => {
      const { statusCode, headers } = await injectAuthedPostForm(
        server,
        {
          url,
          payload: { confirmReject: 'yes' },
          headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `${FORWARDED_PREFIX}/producer/${organisationId}/prns/${prnId}?year=2026&confirmed=1`
      )
    })

    test('POST with "No, go back" returns to the PRN detail page for the same year without changing its status', async () => {
      const { statusCode, headers } = await injectAuthedPostForm(
        server,
        { url, payload: { confirmReject: 'no' } },
        authHeaders
      )

      expect(updatePrnStatusMock).not.toHaveBeenCalled()
      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/prns/${prnId}?year=2026`
      )
    })

    test('POST with "No, go back" returns to the prefixed PRN detail page for a reverse proxy', async () => {
      const { statusCode, headers } = await injectAuthedPostForm(
        server,
        {
          url,
          payload: { confirmReject: 'no' },
          headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `${FORWARDED_PREFIX}/producer/${organisationId}/prns/${prnId}?year=2026`
      )
    })

    test('POST with nothing chosen shows the page again with the error summary and inline error, and does not change the status', async () => {
      const { result, statusCode } = await injectAuthedPostForm(
        server,
        { url },
        authHeaders
      )

      expect(updatePrnStatusMock).not.toHaveBeenCalled()
      expect(statusCode).toBe(statusCodes.ok)
      const { load } = await import('cheerio')
      const $ = load(result)
      expect($('title').text().trim()).toMatch(
        /^Error: Are you sure you want to reject this PRN\? \|/
      )
      expect($('.govuk-error-summary__title').text().trim()).toBe(
        'There is a problem'
      )
      const summaryLink = $('.govuk-error-summary__list a')
      expect(summaryLink.text().trim()).toBe('Select yes or no')
      expect(summaryLink.attr('href')).toBe('#confirmReject')
      expect($('#confirmReject').attr('name')).toBe('confirmReject')
      expect($('.govuk-error-message').text().replace(/\s+/g, ' ').trim()).toBe(
        'Error: Select yes or no'
      )
      expect($('.govuk-form-group--error')).toHaveLength(1)
      expect($('input[name="confirmReject"][checked]')).toHaveLength(0)
      expect($('.govuk-back-link').attr('href')).toBe(
        `/producer/${organisationId}/prns/${prnId}?year=2026`
      )
    })

    test('POST without a valid CSRF crumb is rejected and does not touch the API', async () => {
      const { statusCode } = await injectAuthed(
        server,
        { method: 'POST', url, payload: {} },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(updatePrnStatusMock).not.toHaveBeenCalled()
    })

    test('POST redirects without calling the API when the PRN became non-editable after the page loaded', async () => {
      const formPage = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )
      const crumb = extractCrumbFromHtml(formPage.result)
      const postHeaders = mergeCookieHeaders(
        authHeaders,
        cookieHeadersFromResponse(formPage)
      )

      getPrnMock.mockResolvedValue(buildPrn({ status: 'Accepted' }))

      const { statusCode, headers } = await server.inject({
        method: 'POST',
        url,
        payload: { [CSRF_COOKIE_NAME]: crumb },
        headers: postHeaders
      })

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/prns/${prnId}?year=2026`
      )
      expect(updatePrnStatusMock).not.toHaveBeenCalled()
    })

    test('returns 403 when the user is not enrolled in the organisation', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${unauthorisedOrganisationId}/prns/${prnId}/confirm-reject?year=2026`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(getPrnMock).not.toHaveBeenCalled()
    })
  })

  describe('CSO PRN confirm-reject', () => {
    const url = `/cso/${schemeId}/prns/${prnId}/confirm-reject?year=2026`

    beforeEach(() => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'AwaitingAcceptance' }))
    })

    test('renders the radios and Continue with a scheme-scoped Back link', async () => {
      const prnHref = `/cso/${schemeId}/prns/${prnId}?year=2026`
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining('Are you sure you want to reject this PRN?')
      )
      expect(result).toEqual(
        expect.stringContaining('You will not be able to accept it later')
      )
      const { load } = await import('cheerio')
      const $ = load(result)
      expect(
        $('input[name="confirmReject"]')
          .map((_, radio) => $(radio).attr('value'))
          .get()
      ).toEqual(['yes', 'no'])
      expect(result).toEqual(expect.stringContaining('Yes, reject this PRN'))
      expect(result).toEqual(expect.stringContaining('No, go back'))
      expect($('.govuk-button').text().trim()).toBe('Continue')
      expect($('.govuk-back-link').attr('href')).toBe(prnHref)
    })

    test('shows the title, heading, warning, radios and Continue in Welsh when Welsh is chosen', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&lang=cy` },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      const { load } = await import('cheerio')
      const $ = load(result)
      expect($('title').text().trim()).toMatch(
        /^Ydych chi'n siŵr yr hoffech chi wrthod y PRN yma\? \|/
      )
      expect($('.govuk-fieldset__legend').text().trim()).toBe(
        "Ydych chi'n siŵr yr hoffech chi wrthod y PRN yma?"
      )
      expect($('.govuk-warning-text__text').text()).toContain(
        'Fyddwch chi ddim yn gallu ei derbyn yn nes ymlaen'
      )
      expect(
        $('input[name="confirmReject"]')
          .map((_, radio) =>
            $(`label[for="${$(radio).attr('id')}"]`)
              .text()
              .trim()
          )
          .get()
      ).toEqual(['Ydw, gwrthodwch y PRN yma', 'Nage, mynd yn ôl'])
      expect($('.govuk-button').text().trim()).toBe('Parhau')
      expect(result).not.toEqual(expect.stringContaining('reject this PRN'))
      expect(result).not.toEqual(
        expect.stringContaining('You will not be able to accept it later')
      )
      expect(result).not.toEqual(expect.stringContaining('Are you sure'))
      expect(result).not.toEqual(expect.stringContaining('No, go back'))
      expect($('main').text()).not.toContain('Continue')
    })

    test('uses PERN in the Welsh title and heading when the note type is PERN', async () => {
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'AwaitingAcceptance', type: 'PERN' })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${url}&lang=cy` },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      const { load } = await import('cheerio')
      const $ = load(result)
      expect($('title').text().trim()).toMatch(
        /^Ydych chi'n siŵr yr hoffech chi wrthod y PERN yma\? \|/
      )
      expect($('.govuk-fieldset__legend').text().trim()).toBe(
        "Ydych chi'n siŵr yr hoffech chi wrthod y PERN yma?"
      )
      expect(result).toEqual(
        expect.stringContaining('Ydw, gwrthodwch y PERN yma')
      )
      expect(result).not.toEqual(expect.stringContaining('y PRN yma'))
    })

    test('prefixes the Back link for a reverse proxy', async () => {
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
          `href="${FORWARDED_PREFIX}/cso/${schemeId}/prns/${prnId}?year=2026"`
        )
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    test('redirects to the PRN detail page when the PRN is no longer editable', async () => {
      getPrnMock.mockResolvedValue(buildPrn({ status: 'Cancelled' }))

      const { statusCode, headers } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(`/cso/${schemeId}/prns/${prnId}?year=2026`)
    })

    test('POST with "Yes, reject this PRN" rejects the PRN against the scheme id and redirects to the PRN detail page', async () => {
      const { statusCode, headers } = await injectAuthedPostForm(
        server,
        { url, payload: { confirmReject: 'yes' } },
        authHeaders
      )

      expect(updatePrnStatusMock).toHaveBeenCalledWith(
        schemeId,
        prnId,
        expect.objectContaining({ status: 'REJECTED' })
      )
      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/cso/${schemeId}/prns/${prnId}?year=2026&confirmed=1`
      )
    })

    test('POST with "No, go back" returns to the scheme PRN detail page without changing its status', async () => {
      const { statusCode, headers } = await injectAuthedPostForm(
        server,
        { url, payload: { confirmReject: 'no' } },
        authHeaders
      )

      expect(updatePrnStatusMock).not.toHaveBeenCalled()
      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(`/cso/${schemeId}/prns/${prnId}?year=2026`)
    })

    test('POST with nothing chosen shows the error and does not change the status', async () => {
      const { result, statusCode } = await injectAuthedPostForm(
        server,
        { url },
        authHeaders
      )

      expect(updatePrnStatusMock).not.toHaveBeenCalled()
      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('govuk-error-summary'))
      expect(result).toEqual(expect.stringContaining('Select yes or no'))
    })

    test('POST with nothing chosen shows the error in Welsh when Welsh is chosen', async () => {
      const { result, statusCode } = await injectAuthedPostForm(
        server,
        { url: `${url}&lang=cy` },
        authHeaders
      )

      expect(updatePrnStatusMock).not.toHaveBeenCalled()
      expect(statusCode).toBe(statusCodes.ok)
      const { load } = await import('cheerio')
      const $ = load(result)
      expect($('.govuk-error-summary__title').text().trim()).toBe(
        translate('cy', 'common.errorSummary.title')
      )
      expect(result).not.toEqual(expect.stringContaining('There is a problem'))
      expect($('.govuk-error-summary__list a').text().trim()).toBe(
        'Dewiswch ie neu na'
      )
      expect($('.govuk-error-message').text().replace(/\s+/g, ' ').trim()).toBe(
        'Gwall: Dewiswch ie neu na'
      )
      expect($('title').text().trim()).toMatch(
        /^Gwall: Ydych chi'n siŵr yr hoffech chi wrthod y PRN yma\? \|/
      )
      expect(result).not.toEqual(expect.stringContaining('Error:'))
      expect(result).not.toEqual(expect.stringContaining('Select yes or no'))
    })

    test('POST without a valid CSRF crumb is rejected and does not touch the API', async () => {
      const { statusCode } = await injectAuthed(
        server,
        { method: 'POST', url, payload: {} },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(updatePrnStatusMock).not.toHaveBeenCalled()
    })

    test('returns 403 when the user does not operate the scheme', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/cso/${unauthorisedSchemeId}/prns/${prnId}/confirm-reject?year=2026`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(getPrnMock).not.toHaveBeenCalled()
    })
  })

  describe.each([
    { label: 'producer', prnPath: `/producer/${organisationId}/prns/${prnId}` },
    { label: 'CSO', prnPath: `/cso/${schemeId}/prns/${prnId}` }
  ])('$label accepted PRN detail', ({ prnPath }) => {
    async function getAcceptedPrn(prnOverrides = {}, query = '?year=2026') {
      const { load } = await import('cheerio')
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Accepted', obligationYear: 2026, ...prnOverrides })
      )
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${prnPath}${query}` },
        authHeaders
      )

      return { $: load(result), statusCode }
    }

    const textOf = (element) => element.text().replace(/\s+/g, ' ').trim()

    const bannerHeading = ($) =>
      textOf(
        $(
          '.govuk-notification-banner--success .govuk-notification-banner__heading'
        )
      )

    const bannerDescription = ($) =>
      textOf(
        $(
          '.govuk-notification-banner--success .govuk-notification-banner__heading + p'
        )
      )

    const insetLines = ($) =>
      $('.app-inset-text > .govuk-heading-m')
        .map((_, line) => {
          const visible = $(line).clone()
          visible.find('.app-spoken-digits').remove()
          return textOf(visible)
        })
        .get()

    const buttonTexts = ($) =>
      $('.govuk-button')
        .map((_, button) => textOf($(button)))
        .get()

    test('uses PRN wording in the banner and inset for a PRN', async () => {
      const { $, statusCode } = await getAcceptedPrn(
        {},
        '?year=2026&confirmed=1'
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(bannerHeading($)).toBe(
        'You accepted this PRN towards your 2026 recycling obligations'
      )
      expect(insetLines($)).toEqual([
        'PRN number: PRN123',
        'Year of issue: 2026',
        'Accepted towards 2026 recycling obligations'
      ])
    })

    test('announces the PRN and accreditation numbers digit by digit', async () => {
      const { $, statusCode } = await getAcceptedPrn(
        { number: 'PRN123', accreditationNumber: 'ACC-4567' },
        '?year=2026'
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(
        $('.app-inset-text strong .app-spoken-digits').first().text().trim()
      ).toBe('P R N 1 2 3')
      expect($('.app-inset-text strong [aria-hidden="true"]').text()).toBe(
        'PRN123'
      )
      expect(
        $('#accreditation\\ number .app-spoken-digits').text().trim()
      ).toBe('A C C - 4 5 6 7')
      expect($('#accreditation\\ number [aria-hidden="true"]').text()).toBe(
        'ACC-4567'
      )
    })

    test('announces the numbers character by character on the Welsh page', async () => {
      const { $, statusCode } = await getAcceptedPrn(
        { number: 'PRN123', accreditationNumber: 'ACC-4567' },
        '?year=2026&lang=cy'
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(
        $('.app-spoken-digits')
          .map((_, element) => $(element).text().trim())
          .get()
      ).toEqual(['P R N 1 2 3', 'A C C - 4 5 6 7'])
    })

    test('announces the numbers character by character behind a reverse proxy prefix', async () => {
      const { load } = await import('cheerio')
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'Accepted',
          obligationYear: 2026,
          number: 'PRN123',
          accreditationNumber: 'ACC-4567'
        })
      )
      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `${prnPath}?year=2026`,
          headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
        },
        authHeaders
      )
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.ok)
      expect(
        $('.app-inset-text strong .app-spoken-digits').first().text().trim()
      ).toBe('P R N 1 2 3')
      expect(
        $('#accreditation\\ number .app-spoken-digits').text().trim()
      ).toBe('A C C - 4 5 6 7')
    })

    test('uses PERN wording in the banner and inset for a PERN', async () => {
      const { $, statusCode } = await getAcceptedPrn(
        { type: 'PERN', number: 'PERN456' },
        '?year=2026&confirmed=1'
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(bannerHeading($)).toBe(
        'You accepted this PERN towards your 2026 recycling obligations'
      )
      expect(insetLines($)).toEqual([
        'PERN number: PERN456',
        'Year of issue: 2026',
        'Accepted towards 2026 recycling obligations'
      ])
    })

    test('uses the singular "1 tonne" wording in the banner when the PRN is one tonne', async () => {
      const { $, statusCode } = await getAcceptedPrn(
        { tonnage: 1 },
        '?year=2026&confirmed=1'
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(bannerDescription($)).toBe(
        'You have accepted 1 tonne towards your 2026 recycling obligation for plastic.'
      )
    })

    test('shows a green Accepted tag in the status row', async () => {
      const { $, statusCode } = await getAcceptedPrn()

      expect(statusCode).toBe(statusCodes.ok)
      const tag = $('#status .govuk-tag')
      expect(textOf(tag)).toBe('Accepted')
      expect(tag.hasClass('govuk-tag--green')).toBe(true)
    })

    test.each(['PRN', 'PERN'])(
      'removes the awaiting-acceptance controls for an accepted %s',
      async (type) => {
        const { $, statusCode } = await getAcceptedPrn({ type })

        expect(statusCode).toBe(statusCodes.ok)
        const buttons = buttonTexts($)
        expect(buttons).not.toContain(`Accept this ${type}`)
        expect(buttons).not.toContain(`Reject this ${type}`)
        expect(buttons).not.toContain(
          `Download this awaiting acceptance ${type} as a PDF`
        )
        expect(buttons).toContain(
          'Accept or reject more PRNs and PERNs for 2026'
        )
      }
    )

    test.each([
      { label: 'no year query', query: '?confirmed=1', followOnYear: 2026 },
      {
        label: 'a different year query',
        query: '?year=2025&confirmed=1',
        followOnYear: 2025
      }
    ])(
      "shows the PRN's own year in the banner and inset, and the chosen year on the follow-on button, with $label",
      async ({ query, followOnYear }) => {
        const { $, statusCode } = await getAcceptedPrn({}, query)

        expect(statusCode).toBe(statusCodes.ok)
        expect(bannerHeading($)).toBe(
          'You accepted this PRN towards your 2026 recycling obligations'
        )
        expect(bannerDescription($)).toBe(
          'You have accepted 75 tonnes towards your 2026 recycling obligation for plastic.'
        )
        expect(insetLines($)).toContain(
          'Accepted towards 2026 recycling obligations'
        )
        expect(buttonTexts($)).toContain(
          `Accept or reject more PRNs and PERNs for ${followOnYear}`
        )
      }
    )

    test('places the PDF download at the base of the accepted view and names the file after the PRN', async () => {
      const { $, statusCode } = await getAcceptedPrn()

      expect(statusCode).toBe(statusCodes.ok)
      expect($('.notification-banner [data-prn-print]')).toHaveLength(0)
      expect($('[data-prn-print]')).toHaveLength(1)
      expect($('[data-prn-print]').attr('data-prn-number')).toBe('PRN123')
      expect(textOf($('[data-prn-print]'))).toBe('Download this PRN as a PDF')
      expect($('.prn-pdf-only').text()).toContain('Tonnage in words')
      expect($('.prn-pdf-only').text()).toContain('Seven Five')
    })

    test('places the PDF download in the green confirmation banner immediately after accept', async () => {
      const { $, statusCode } = await getAcceptedPrn(
        {},
        '?year=2026&confirmed=1'
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect($('.notification-banner [data-prn-print]')).toHaveLength(1)
      expect($('[data-prn-print]')).toHaveLength(1)
      expect(textOf($('.notification-banner [data-prn-print]'))).toBe(
        'Download this PRN as a PDF'
      )
    })

    test('places the awaiting-acceptance PDF download at the base of the page', async () => {
      const { load } = await import('cheerio')
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'AwaitingAcceptance', number: 'EX2617420' })
      )
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${prnPath}?year=2026` },
        authHeaders
      )
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.ok)
      expect($('.notification-banner')).toHaveLength(0)
      expect($('[data-prn-print]')).toHaveLength(1)
      expect($('[data-prn-print]').attr('type')).toBe('button')
      expect($('[data-prn-print]').attr('data-prn-number')).toBe('EX2617420')
      expect(textOf($('[data-prn-print]'))).toBe(
        'Download this awaiting acceptance PRN as a PDF'
      )
    })

    test('keeps a later visit to a rejected PRN free of the confirmation banner', async () => {
      const { load } = await import('cheerio')
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Rejected', type: 'PRN', number: 'EX2617420' })
      )
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${prnPath}?year=2026` },
        authHeaders
      )
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.ok)
      expect($('.notification-banner')).toHaveLength(0)
      expect($('.prn-view').text()).toContain(
        'The producer or compliance scheme rejected the PRN.'
      )
      expect($('.notification-banner [data-prn-print]')).toHaveLength(0)
      expect($('[data-prn-print]')).toHaveLength(1)
      expect(textOf($('[data-prn-print]'))).toBe('Download this PRN as a PDF')
      expect($('[data-prn-print]').attr('data-prn-number')).toBe('EX2617420')
      expect($('.prn-pdf-only').text()).toContain('Awaiting cancellation')
      expect(textOf($('.prn-hide-in-pdf .govuk-tag'))).toBe('Rejected')
      expect($('.prn-hide-in-pdf .govuk-tag').hasClass('govuk-tag--red')).toBe(
        true
      )
      expect($('.prn-view').text()).toMatch(/December Waste\?\s*No/)
    })

    test('shows the rejection banner only immediately after rejecting', async () => {
      const { load } = await import('cheerio')
      getPrnMock.mockResolvedValue(
        buildPrn({ status: 'Rejected', type: 'PRN', number: 'EX2617420' })
      )
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${prnPath}?year=2026&confirmed=1` },
        authHeaders
      )
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.ok)
      expect(bannerHeading($)).toBe('You have rejected this PRN.')
      expect(textOf($('.notification-banner [data-prn-print]'))).toBe(
        'Download this PRN as a PDF'
      )
      expect($('.notification-banner [data-prn-print]')).toHaveLength(1)
      expect($('[data-prn-print]')).toHaveLength(1)
    })

    test('shows the PERN rejection confirmation with a Rejected tag', async () => {
      const { load } = await import('cheerio')
      getPrnMock.mockResolvedValue(
        buildPrn({
          status: 'Rejected',
          type: 'PERN',
          number: 'PERN001',
          decemberWaste: true
        })
      )
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${prnPath}?year=2026&confirmed=1` },
        authHeaders
      )
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.ok)
      expect(bannerHeading($)).toBe('You have rejected this PERN.')
      expect($('.pern-view').text()).toContain(
        'The producer or compliance scheme rejected the PERN.'
      )
      expect(textOf($('.notification-banner [data-prn-print]'))).toBe(
        'Download this PERN as a PDF'
      )
      expect($('[data-prn-print]')).toHaveLength(1)
      expect(textOf($('.prn-hide-in-pdf .govuk-tag'))).toBe('Rejected')
      expect($('.prn-hide-in-pdf .govuk-tag').hasClass('govuk-tag--red')).toBe(
        true
      )
      expect($('.prn-pdf-only').text()).toContain('Awaiting cancellation')
      expect($('.pern-view').text()).toMatch(/December Waste\?\s*Yes/)
    })

    test('shows the accepted-confirmation actions, using the CDP obligations page when it is enabled', async () => {
      const previousManageObligationsFlag = config.get(
        'features.manageObligations'
      )
      config.set('features.manageObligations', true)
      const obligationsPath = prnPath.replace(
        `/prns/${prnId}`,
        '/obligations?year=2026'
      )
      const acceptMorePath = prnPath.replace(
        `/prns/${prnId}`,
        '/prns?year=2026'
      )

      try {
        const { load } = await import('cheerio')
        getPrnMock.mockResolvedValue(
          buildPrn({ status: 'Rejected', obligationYear: 2026 })
        )
        const { result, statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `${prnPath}?year=2026`,
            headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
          },
          authHeaders
        )
        const $ = load(result)
        const button = (label) =>
          $('.govuk-button').filter(
            (_, element) => textOf($(element)) === label
          )

        expect(statusCode).toBe(statusCodes.ok)
        expect($('.notification-banner')).toHaveLength(0)
        expect(
          button('Accept or reject more PRNs and PERNs for 2026').attr('href')
        ).toBe(`${FORWARDED_PREFIX}${acceptMorePath}`)
        expect(
          button('View your 2026 recycling obligations progress').attr('class')
        ).toContain('govuk-button--secondary')
        expect(
          button('View your 2026 recycling obligations progress').attr('href')
        ).toBe(`${FORWARDED_PREFIX}${obligationsPath}`)
      } finally {
        config.set('features.manageObligations', previousManageObligationsFlag)
      }
    })

    test('links View recycling obligations to Azure in Welsh, for the year, when the CDP obligations page is disabled', async () => {
      const previousManageObligationsFlag = config.get(
        'features.manageObligations'
      )
      config.set('features.manageObligations', false)

      try {
        const { load } = await import('cheerio')
        getPrnMock.mockResolvedValue(
          buildPrn({ status: 'Rejected', obligationYear: 2026 })
        )
        const azureUrl = config.get(
          'eprPackaging.manageYourRecyclingObligationsUrl'
        )
        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url: `${prnPath}?year=2026&lang=cy` },
          authHeaders
        )
        const $ = load(result)

        expect(statusCode).toBe(statusCodes.ok)
        expect($(`a.govuk-button[href^="${azureUrl}"]`).attr('href')).toBe(
          `${azureUrl}?year=2026&lang=cy`
        )
      } finally {
        config.set('features.manageObligations', previousManageObligationsFlag)
      }
    })

    test('links View recycling obligations to Azure when the CDP obligations page is disabled', async () => {
      const previousManageObligationsFlag = config.get(
        'features.manageObligations'
      )
      config.set('features.manageObligations', false)

      try {
        const { load } = await import('cheerio')
        getPrnMock.mockResolvedValue(
          buildPrn({ status: 'Rejected', obligationYear: 2026 })
        )
        const { result, statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `${prnPath}?year=2026`,
            headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
          },
          authHeaders
        )
        const $ = load(result)
        const obligations = $('.govuk-button').filter(
          (_, element) =>
            textOf($(element)) ===
            'View your 2026 recycling obligations progress'
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(obligations.attr('href')).toBe(
          `${config.get('eprPackaging.manageYourRecyclingObligationsUrl')}?year=2026`
        )
        expect(
          getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)
        ).toEqual([])
      } finally {
        config.set('features.manageObligations', previousManageObligationsFlag)
      }
    })

    test('opens the year a December Waste note was accepted into from the accepted confirmation, and keeps accept-or-reject-more on the chosen year', async () => {
      const previousManageObligationsFlag = config.get(
        'features.manageObligations'
      )
      config.set('features.manageObligations', true)

      try {
        const { load } = await import('cheerio')
        getPrnMock.mockResolvedValue(
          buildPrn({
            status: 'Accepted',
            obligationYear: 2027,
            decemberWaste: true
          })
        )
        const { result, statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `${prnPath}?year=2026&confirmed=1`,
            headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
          },
          authHeaders
        )
        const $ = load(result)
        const hrefOf = (label) =>
          $('.govuk-button')
            .filter((_, element) => textOf($(element)) === label)
            .attr('href')

        expect(statusCode).toBe(statusCodes.ok)
        expect(hrefOf('View your 2027 recycling obligations progress')).toBe(
          `${FORWARDED_PREFIX}${prnPath.replace(`/prns/${prnId}`, '/obligations?year=2027')}`
        )
        expect(hrefOf('Accept or reject more PRNs and PERNs for 2026')).toBe(
          `${FORWARDED_PREFIX}${prnPath.replace(`/prns/${prnId}`, '/prns?year=2026')}`
        )
      } finally {
        config.set('features.manageObligations', previousManageObligationsFlag)
      }
    })

    describe('a December Waste note of one year rejected while managing the next', () => {
      async function obligationsButton(query) {
        const previousManageObligationsFlag = config.get(
          'features.manageObligations'
        )
        config.set('features.manageObligations', true)

        try {
          const { load } = await import('cheerio')
          getPrnMock.mockResolvedValue(
            buildPrn({
              status: 'Rejected',
              obligationYear: 2026,
              decemberWaste: true
            })
          )
          const { result, statusCode } = await injectAuthed(
            server,
            {
              method: 'GET',
              url: `${prnPath}${query}`,
              headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
            },
            authHeaders
          )
          const $ = load(result)

          expect(statusCode).toBe(statusCodes.ok)

          const button = $('.govuk-button').filter((_, element) =>
            /recycling obligations progress/.test(textOf($(element)))
          )

          return { label: textOf(button), href: button.attr('href') }
        } finally {
          config.set(
            'features.manageObligations',
            previousManageObligationsFlag
          )
        }
      }

      test('opens the year being managed from the rejection confirmation', async () => {
        expect(await obligationsButton('?year=2027&confirmed=1')).toEqual({
          label: 'View your 2027 recycling obligations progress',
          href: `${FORWARDED_PREFIX}${prnPath.replace(`/prns/${prnId}`, '/obligations?year=2027')}`
        })
      })

      test('keeps the year being managed on a later visit', async () => {
        expect(await obligationsButton('?year=2027')).toEqual({
          label: 'View your 2027 recycling obligations progress',
          href: `${FORWARDED_PREFIX}${prnPath.replace(`/prns/${prnId}`, '/obligations?year=2027')}`
        })
      })
    })

    describe('a rejected PRN with no obligation year, opened without a year', () => {
      async function obligationsButtonHref(manageObligations) {
        const previousManageObligationsFlag = config.get(
          'features.manageObligations'
        )
        config.set('features.manageObligations', manageObligations)

        try {
          const { load } = await import('cheerio')
          getPrnMock.mockResolvedValue(
            buildPrn({ status: 'Rejected', obligationYear: null })
          )
          const { result, statusCode } = await injectAuthed(
            server,
            {
              method: 'GET',
              url: prnPath,
              headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
            },
            authHeaders
          )
          const $ = load(result)

          expect(statusCode).toBe(statusCodes.ok)

          return $('.govuk-button')
            .filter(
              (_, element) =>
                textOf($(element)) ===
                'View your recycling obligations progress'
            )
            .attr('href')
        } finally {
          config.set(
            'features.manageObligations',
            previousManageObligationsFlag
          )
        }
      }

      test('links View recycling obligations to the CDP Choose a year page when the CDP obligations page is enabled', async () => {
        expect(await obligationsButtonHref(true)).toBe(
          `${FORWARDED_PREFIX}${prnPath.replace(`/prns/${prnId}`, '/obligations/choose-year')}`
        )
      })

      test('links View recycling obligations to Azure when the CDP obligations page is disabled', async () => {
        expect(await obligationsButtonHref(false)).toBe(
          config.get('eprPackaging.manageYourRecyclingObligationsUrl')
        )
      })
    })
  })

  describe.each([
    {
      label: 'producer',
      id: organisationId,
      listPath: `/producer/${organisationId}/prns`
    },
    { label: 'CSO', id: schemeId, listPath: `/cso/${schemeId}/prns` }
  ])('$label PRNs list sort, filter and pagination', ({ id, listPath }) => {
    // The year filter judges acceptance years against the clock
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    async function getList(query, headers = {}) {
      const { load } = await import('cheerio')
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${listPath}${query}`, headers },
        authHeaders
      )

      return { $: load(result), result, statusCode }
    }

    test('renders the sort control with newest first selected by default', async () => {
      const { $, statusCode } = await getList('?year=2026')

      expect(statusCode).toBe(statusCodes.ok)
      expect($('form[data-prns-sort-filter]').attr('action')).toBe(listPath)
      expect($('form[data-prns-sort-filter]').attr('method')).toBe('get')
      expect($('label[for="sort"]').text().trim()).toBe('Sort by')
      expect($('#sort option:selected').val()).toBe('IssuedAtDescending')
      expect($('#sort option').length).toBeGreaterThan(1)
      expect($('input[name="year"]').val()).toBe('2026')
    })

    test('renders the material filter with all materials selected by default', async () => {
      const { $ } = await getList('?year=2026')

      expect($('label[for="filter"]').text().trim()).toBe('Filter by')
      expect($('select[name="material"]').attr('id')).toBe('filter')
      expect($('#filter option:selected').val()).toBe('')
      expect($('#filter option:selected').text().trim()).toBe('All materials')
      expect($('#filter option').length).toBe(8)
    })

    test('offers material as a sort option', async () => {
      const { $ } = await getList('?year=2026')
      const sortValues = $('#sort option')
        .map((_i, el) => $(el).val())
        .get()

      expect(sortValues).toContain('MaterialAscending')
      expect(sortValues).toContain('MaterialDescending')
    })

    test('sorts by material when requested', async () => {
      const { $, statusCode } = await getList(
        '?year=2026&sort=MaterialAscending'
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(getOrganisationPrnsMock).toHaveBeenCalledWith(id, {
        search: undefined,
        status: 'AwaitingAcceptance',
        material: undefined,
        sort: 'MaterialAscending',
        acceptableIntoYear: 2026,
        page: 1,
        pageSize: 20
      })
      expect($('#sort option:selected').val()).toBe('MaterialAscending')
    })

    test('passes the material to the API and selects it', async () => {
      const { $, statusCode } = await getList('?year=2026&material=GlassRemelt')

      expect(statusCode).toBe(statusCodes.ok)
      expect(getOrganisationPrnsMock).toHaveBeenCalledWith(id, {
        search: undefined,
        status: 'AwaitingAcceptance',
        material: 'GlassRemelt',
        sort: undefined,
        acceptableIntoYear: 2026,
        page: 1,
        pageSize: 20
      })
      expect($('#filter option:selected').val()).toBe('GlassRemelt')
      expect($('#filter option:selected').text().trim()).toBe('Glass re-melt')
    })

    test('shows the empty table, not the no-PRNs message, when a material filter matches nothing', async () => {
      getOrganisationPrnsMock.mockResolvedValue(buildPrnsResponse([]))

      const { $, result, statusCode } = await getList(
        '?year=2026&material=GlassRemelt'
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect($('table').find('th').first().text().trim()).toBe(
        'PRN or PERN number'
      )
      expect($('table tbody tr')).toHaveLength(0)
      expect(result).not.toEqual(
        expect.stringContaining(
          'You have no PRNs or PERNs awaiting acceptance.'
        )
      )
    })

    test('treats an empty material as no filter', async () => {
      const { $, statusCode } = await getList('?year=2026&material=')

      expect(statusCode).toBe(statusCodes.ok)
      expect(getOrganisationPrnsMock.mock.calls[0][1].material).toBeUndefined()
      expect($('#filter option:selected').val()).toBe('')
    })

    test('rejects an unknown material value', async () => {
      const { statusCode } = await getList('?year=2026&material=Cheese')

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(getOrganisationPrnsMock).not.toHaveBeenCalled()
    })

    test('passes the sort and the requested page to the API and selects the sort', async () => {
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse(buildPrnList(25))
      )

      const { $, statusCode } = await getList(
        '?year=2026&sort=TonnageAscending&page=2&pageSize=10'
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(getOrganisationPrnsMock).toHaveBeenCalledWith(id, {
        search: undefined,
        status: 'AwaitingAcceptance',
        material: undefined,
        sort: 'TonnageAscending',
        acceptableIntoYear: 2026,
        page: 2,
        pageSize: 10
      })
      expect($('#sort option:selected').val()).toBe('TonnageAscending')
      expect(
        $('form[data-prns-sort-filter] input[name="pageSize"]').val()
      ).toBe('10')
    })

    test('the clear link resets to the list with only the year', async () => {
      const { $ } = await getList(
        '?year=2026&sort=TonnageAscending&pageSize=10'
      )

      expect($('#clearSortFilter').attr('href')).toBe(`${listPath}?year=2026`)
    })

    test('prefixes the form action and clear link for a reverse proxy', async () => {
      const { $ } = await getList('?year=2026', {
        'x-forwarded-prefix': FORWARDED_PREFIX
      })

      expect($('form[data-prns-sort-filter]').attr('action')).toBe(
        `${FORWARDED_PREFIX}${listPath}`
      )
      expect($('#clearSortFilter').attr('href')).toBe(
        `${FORWARDED_PREFIX}${listPath}?year=2026`
      )
    })

    test('rejects an unknown sort value', async () => {
      const { statusCode } = await getList('?year=2026&sort=NotASort')

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(getOrganisationPrnsMock).not.toHaveBeenCalled()
    })

    test('renders pagination that keeps the query when there is more than one page', async () => {
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse(buildPrnList(25))
      )

      const { $, statusCode } = await getList(
        '?year=2026&sort=TonnageAscending&material=Plastic&page=2&pageSize=10'
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect($('nav.govuk-pagination').length).toBe(1)
      expect($('.govuk-pagination__item').length).toBe(3)
      expect($('.govuk-pagination__item--current a').text().trim()).toBe('2')
      expect($('.govuk-pagination__item--current a').attr('aria-current')).toBe(
        'page'
      )
      expect($('.govuk-pagination__prev a').attr('href')).toBe(
        `${listPath}?year=2026&sort=TonnageAscending&material=Plastic&pageSize=10&page=1`
      )
      expect($('.govuk-pagination__next a').attr('href')).toBe(
        `${listPath}?year=2026&sort=TonnageAscending&material=Plastic&pageSize=10&page=3`
      )
      expect($('.govuk-pagination__prev').text()).toContain('Previous')
      expect($('.govuk-pagination__next').text()).toContain('Next')
    })

    test('omits previous on the first page and next on the last page', async () => {
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse(buildPrnList(25))
      )
      const first = await getList('?year=2026&pageSize=10')

      expect(first.$('.govuk-pagination__prev').length).toBe(0)
      expect(first.$('.govuk-pagination__next').length).toBe(1)

      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse(buildPrnList(25))
      )
      const last = await getList('?year=2026&page=3&pageSize=10')

      expect(last.$('.govuk-pagination__prev').length).toBe(1)
      expect(last.$('.govuk-pagination__next').length).toBe(0)
    })

    test('prefixes pagination links for a reverse proxy', async () => {
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse(buildPrnList(25))
      )

      const { $ } = await getList('?year=2026&pageSize=10', {
        'x-forwarded-prefix': FORWARDED_PREFIX
      })

      expect($('.govuk-pagination__next a').attr('href')).toBe(
        `${FORWARDED_PREFIX}${listPath}?year=2026&pageSize=10&page=2`
      )
    })

    test('omits pagination when everything fits on one page', async () => {
      getOrganisationPrnsMock.mockResolvedValue({
        prns: [buildPrn()],
        total: 1,
        page: 1,
        pageSize: 20
      })

      const { $ } = await getList('?year=2026')

      expect($('nav.govuk-pagination').length).toBe(0)
    })

    test('redirects to the last valid page when a bookmarked page is empty but PRNs still exist', async () => {
      getOrganisationPrnsMock.mockResolvedValue({
        prns: [],
        total: 20,
        page: 3,
        pageSize: 10
      })

      const { statusCode, headers } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `${listPath}?year=2026&page=3&pageSize=10`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(`${listPath}?year=2026&pageSize=10&page=2`)
    })

    test('prefixes the out-of-range page redirect for a reverse proxy', async () => {
      getOrganisationPrnsMock.mockResolvedValue({
        prns: [],
        total: 20,
        page: 3,
        pageSize: 10
      })

      const { statusCode, headers } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `${listPath}?year=2026&page=3&pageSize=10`,
          headers: { 'x-forwarded-prefix': FORWARDED_PREFIX }
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `${FORWARDED_PREFIX}${listPath}?year=2026&pageSize=10&page=2`
      )
    })

    test('shows the no-PRNs message, not a redirect, when the list is genuinely empty', async () => {
      getOrganisationPrnsMock.mockResolvedValue(buildPrnsResponse([]))

      const { result, statusCode } = await getList('?year=2026')

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining(
          'You have no PRNs or PERNs awaiting acceptance.'
        )
      )
    })
  })

  describe.each([
    {
      label: 'producer',
      basePath: `/producer/${organisationId}/prns`
    },
    { label: 'CSO', basePath: `/cso/${schemeId}/prns` }
  ])('$label PRNs check selection', ({ basePath }) => {
    const listUrl = `${basePath}?year=2026`
    const checkSelectionUrl = `${basePath}/check-selection?year=2026`
    const steelPrnId = 'a1b2c3d4-0681-46be-aeb4-7450a2e784d8'
    const secondPlasticPrnId = 'c1b2c3d4-0681-46be-aeb4-7450a2e784d8'
    const prnsById = {
      [prnId]: buildPrn(),
      [secondPlasticPrnId]: buildPrn({
        id: secondPlasticPrnId,
        number: 'PRN789',
        tonnage: 25,
        issuedAt: '2026-05-20',
        issuer: { organisationName: 'Other Reprocessor Ltd' }
      }),
      [steelPrnId]: buildPrn({
        id: steelPrnId,
        number: 'PERN456',
        type: 'PERN',
        material: 'Steel',
        tonnage: 40
      })
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse(Object.values(prnsById))
      )
      // Each selected PRN is read again from the backend, as it is now.
      getPrnMock.mockImplementation(async (_organisationId, id) => {
        if (!prnsById[id]) {
          throw ApiError.from({
            message: 'not found',
            status: statusCodes.notFound
          })
        }

        return prnsById[id]
      })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    async function selectPrns(selectedPrnIds, headers, url = listUrl) {
      const response = await injectAuthedPostForm(
        server,
        { url, payload: { selectedPrnIds }, headers },
        authHeaders
      )

      return {
        response,
        sessionHeaders: mergeCookieHeaders(
          cookieHeadersFromResponse(response),
          authHeaders
        )
      }
    }

    test.each(serverErrorCases)(
      'shows the service error page when a selected PRN cannot be re-read on confirmation (%s)',
      async (_kind, error) => {
        const { sessionHeaders } = await selectPrns([prnId, steelPrnId])
        getPrnMock.mockRejectedValue(error())

        const { response } = await postCheckSelection(sessionHeaders, {
          accept: 'true'
        })

        expect(response.statusCode).toBe(statusCodes.internalServerError)
        expect(response.result).toEqual(
          expect.stringContaining('Sorry, there is a problem with the service')
        )
        expect(response.result).toEqual(
          expect.stringContaining(
            `href="${config.get('eprPackaging.homeUrl')}"`
          )
        )
        expect(updatePrnStatusesMock).not.toHaveBeenCalled()
      }
    )

    test('announces the numbers character by character on the PRN list and the check selection page', async () => {
      const { load } = await import('cheerio')
      const { sessionHeaders } = await selectPrns([
        secondPlasticPrnId,
        steelPrnId
      ])
      const spokenNumbers = async (url) => {
        const { result, statusCode } = await server.inject({
          method: 'GET',
          url,
          headers: sessionHeaders
        })
        const $ = load(result)

        expect(statusCode).toBe(statusCodes.ok)
        return $('.app-spoken-digits')
          .map((_, element) => $(element).text().trim())
          .get()
      }

      expect(await spokenNumbers(listUrl)).toEqual(
        expect.arrayContaining(['P R N 7 8 9', 'P E R N 4 5 6'])
      )
      expect(await spokenNumbers(checkSelectionUrl)).toEqual(
        expect.arrayContaining(['P R N 7 8 9', 'P E R N 4 5 6'])
      )
    })

    test('lists the selected PRNs in one table per material with totals', async () => {
      const { sessionHeaders } = await selectPrns([
        steelPrnId,
        prnId,
        secondPlasticPrnId
      ])

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: checkSelectionUrl,
        headers: sessionHeaders
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('Check your selection before accepting')

      const tables = result
        .split('data-testid="check-selection-table"')
        .slice(1)
      expect(tables).toHaveLength(2)

      expect(tables[0]).toContain('Plastic')
      expect(tables[0]).toContain('PRN123')
      expect(tables[0]).toContain('02 Apr 2026')
      expect(tables[0]).toContain('Reprocessor Ltd')
      expect(tables[0]).toContain('PRN789')
      expect(tables[0]).toContain('20 May 2026')
      expect(tables[0]).toContain('Other Reprocessor Ltd')
      expect(tables[0]).toMatch(
        /data-testid="material-total-tonnage"[^>]*>\s*100\s*</
      )
      expect(tables[0]).not.toContain('PERN456')

      expect(tables[1]).toContain('Steel')
      expect(tables[1]).toContain('PERN456')
      expect(tables[1]).toMatch(
        /data-testid="material-total-tonnage"[^>]*>\s*40\s*</
      )

      expect(result).toContain(`href="${basePath}/${prnId}?year=2026"`)
      expect(result).toContain(`href="${basePath}/${steelPrnId}?year=2026"`)
      expect(result).toContain('Remove from selection')
      expect(result).toContain('id="csrf-crumb"')
      expect(result).toContain('Go back')
      expect(result).toContain(`href="${listUrl}"`)
      expect(result).toMatch(
        /<button value="true" type="submit" name="accept"[^>]*data-testid="accept-selected-prns"/
      )
      expect(result).not.toMatch(
        /<button[^>]*disabled[^>]*data-testid="accept-selected-prns"/
      )
      // The review page shows the selection as the list cached it, so it reads
      // nothing from the backend; accepting re-reads each PRN before sending.
      expect(getPrnMock).not.toHaveBeenCalled()
    })

    test('prefixes page links for a reverse proxy', async () => {
      const proxyHeaders = { 'x-forwarded-prefix': FORWARDED_PREFIX }
      const { response, sessionHeaders } = await selectPrns(
        [prnId],
        proxyHeaders
      )

      expect(response.headers.location).toBe(
        `${FORWARDED_PREFIX}${checkSelectionUrl}`
      )

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: checkSelectionUrl,
        headers: { ...sessionHeaders, ...proxyHeaders }
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        `href="${FORWARDED_PREFIX}${basePath}/${prnId}?year=2026"`
      )
      expect(getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)).toEqual(
        []
      )
    })

    // GETs the check-selection page for its crumb and cookies, then POSTs.
    async function postCheckSelection(
      sessionHeaders,
      payload,
      extraHeaders,
      url = checkSelectionUrl
    ) {
      const page = await server.inject({
        method: 'GET',
        url,
        headers: { ...sessionHeaders, ...extraHeaders }
      })
      const headers = mergeCookieHeaders(
        cookieHeadersFromResponse(page),
        sessionHeaders
      )
      const response = await server.inject({
        method: 'POST',
        url,
        payload: {
          ...payload,
          [config.get('csrf.cookie.name')]: extractCrumbFromHtml(page.result)
        },
        headers: { ...headers, ...extraHeaders }
      })

      return {
        response,
        headers: mergeCookieHeaders(
          cookieHeadersFromResponse(response),
          headers
        )
      }
    }

    test('accepts every selected PRN in one request and shows the confirmation', async () => {
      const { sessionHeaders } = await selectPrns([steelPrnId, prnId])

      const { response, headers } = await postCheckSelection(sessionHeaders, {
        accept: 'true'
      })

      expect(response.statusCode).toBe(statusCodes.redirect)
      expect(response.headers.location).toBe(
        `${basePath}/accepted-selection?year=2026`
      )
      expect(updatePrnStatusesMock).toHaveBeenCalledTimes(1)
      const [complianceOrganisationId, payload] =
        updatePrnStatusesMock.mock.calls[0]
      expect(basePath).toContain(complianceOrganisationId)
      expect(payload).toEqual({
        status: 'ACCEPTED',
        prnIds: [steelPrnId, prnId],
        obligationYear: 2026,
        user: expect.objectContaining({ locale: 'en' })
      })

      const confirmation = await server.inject({
        method: 'GET',
        url: `${basePath}/accepted-selection?year=2026`,
        headers
      })

      expect(confirmation.statusCode).toBe(statusCodes.ok)
      expect(confirmation.result).toContain(
        'You’ve accepted 2 PRNs and PERNs towards your 2026 recycling obligations'
      )
      const tiles = confirmation.result
        .split('data-testid="accepted-selection-tiles"')[1]
        .split('</ul>')[0]
      expect(tiles).toMatch(
        /75 tonnes<\/p>\s*<p[^>]*>accepted towards your recycling obligation for plastic</
      )
      expect(tiles).toMatch(
        /40 tonnes<\/p>\s*<p[^>]*>accepted towards your recycling obligation for steel</
      )
      // AC4: CDP has no search page yet, so this goes to the Azure one,
      // unfiltered, for the year, with the way back.
      const search = new URL(
        confirmation.result
          .match(
            /<a class="govuk-link" href="([^"]*)">\s*Search PRNs and PERNs\s*<\/a>/
          )[1]
          .replaceAll('&amp;', '&')
      )
      expect(`${search.origin}${search.pathname}`).toBe(
        `${config.get('eprPackaging.homeUrl')}/view-awaiting-acceptance`
      )
      expect(search.searchParams.get('year')).toBe('2026')
      expect(search.searchParams.get('lang')).toBe('en')
      expect(search.searchParams.has('filterBy')).toBe(false)

      // The language switcher reloads the same page with ?lang=cy, so the
      // confirmation must survive a second render.
      const confirmationHeaders = mergeCookieHeaders(
        cookieHeadersFromResponse(confirmation),
        headers
      )
      const inWelsh = await server.inject({
        method: 'GET',
        url: `${basePath}/accepted-selection?year=2026&lang=cy`,
        headers: confirmationHeaders
      })

      expect(inWelsh.statusCode).toBe(statusCodes.ok)
      expect(inWelsh.result).toContain('data-testid="accepted-selection-tiles"')
      expect(inWelsh.result).toContain('<html lang="cy"')

      // Opening the PRNs list starts afresh and clears the confirmation.
      const list = await server.inject({
        method: 'GET',
        url: listUrl,
        headers: mergeCookieHeaders(
          cookieHeadersFromResponse(inWelsh),
          confirmationHeaders
        )
      })
      const afterList = await server.inject({
        method: 'GET',
        url: `${basePath}/accepted-selection?year=2026`,
        headers: mergeCookieHeaders(
          cookieHeadersFromResponse(list),
          confirmationHeaders
        )
      })

      expect(afterList.statusCode).toBe(statusCodes.redirect)
      expect(afterList.headers.location).toBe(listUrl)

      const checkAgain = await server.inject({
        method: 'GET',
        url: checkSelectionUrl,
        headers
      })

      expect(checkAgain.statusCode).toBe(statusCodes.redirect)
    })

    test('a tile for a PRN with no recognised material leaves the material out', async () => {
      const unrecognised = buildPrn({ material: undefined, tonnage: 12 })
      getOrganisationPrnsMock.mockResolvedValue(
        buildPrnsResponse([unrecognised])
      )
      getPrnMock.mockResolvedValue(unrecognised)
      const { sessionHeaders } = await selectPrns([prnId])
      const { headers } = await postCheckSelection(sessionHeaders, {
        accept: 'true'
      })

      const { result } = await server.inject({
        method: 'GET',
        url: `${basePath}/accepted-selection?year=2026`,
        headers
      })

      const tiles = result
        .split('data-testid="accepted-selection-tiles"')[1]
        .split('</ul>')[0]
      expect(tiles).toMatch(
        /12 tonnes<\/p>\s*<p[^>]*>accepted towards your recycling obligation<\/p>/
      )
      expect(tiles).not.toContain('not provided')
    })

    test('confirms a single accepted PRN with singular wording', async () => {
      const { sessionHeaders } = await selectPrns([prnId])
      const { headers } = await postCheckSelection(sessionHeaders, {
        accept: 'true'
      })

      const { result } = await server.inject({
        method: 'GET',
        url: `${basePath}/accepted-selection?year=2026`,
        headers
      })

      expect(result).toContain(
        'You’ve accepted 1 PRN or PERN towards your 2026 recycling obligations'
      )
    })

    test('prefixes the accepted-selection links for a reverse proxy', async () => {
      const previousManageObligations = config.get('features.manageObligations')
      config.set('features.manageObligations', true)

      try {
        const proxyHeaders = { 'x-forwarded-prefix': FORWARDED_PREFIX }
        const { sessionHeaders } = await selectPrns([prnId], proxyHeaders)
        const { response, headers } = await postCheckSelection(
          sessionHeaders,
          { accept: 'true' },
          proxyHeaders
        )

        expect(response.headers.location).toBe(
          `${FORWARDED_PREFIX}${basePath}/accepted-selection?year=2026`
        )

        const { result } = await server.inject({
          method: 'GET',
          url: `${basePath}/accepted-selection?year=2026`,
          headers: { ...headers, ...proxyHeaders }
        })

        expect(result).toContain(
          `href="${FORWARDED_PREFIX}${basePath.replace(/\/prns$/, '/obligations')}?year=2026"`
        )
        expect(
          getNonPrefixedServiceLinkHrefs(result, FORWARDED_PREFIX)
        ).toEqual([])
      } finally {
        config.set('features.manageObligations', previousManageObligations)
      }
    })

    // The list and check-selection pages can be reached without ?year. The
    // confirmation must still show the year the PRNs were accepted into, which
    // it takes from the accepted PRNs rather than the query.
    test('shows the acceptance year when the list was opened without ?year', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-15T12:00:00Z'))
      const previousManageObligations = config.get('features.manageObligations')
      config.set('features.manageObligations', true)

      try {
        const { sessionHeaders } = await selectPrns([prnId], {}, basePath)
        const { response, headers } = await postCheckSelection(
          sessionHeaders,
          { accept: 'true' },
          {},
          `${basePath}/check-selection`
        )

        expect(response.statusCode).toBe(statusCodes.redirect)
        expect(response.headers.location).toBe(
          `${basePath}/accepted-selection?year=2026`
        )

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: `${basePath}/accepted-selection`,
          headers
        })

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toContain(
          'You’ve accepted 1 PRN or PERN towards your 2026 recycling obligations'
        )
        expect(result).toContain(
          'View your 2026 recycling obligations progress'
        )
        expect(result).toContain(
          `href="${basePath.replace(/\/prns$/, '/obligations')}?year=2026"`
        )
      } finally {
        config.set('features.manageObligations', previousManageObligations)
        vi.useRealTimers()
      }
    })

    test('carries the list sort and filter through accepting to the confirmation and back', async () => {
      const sortedListUrl = `${basePath}?year=2026&sort=TonnageDescending&material=Plastic`
      const response = await injectAuthedPostForm(
        server,
        { url: sortedListUrl, payload: { selectedPrnIds: [prnId] } },
        authHeaders
      )
      const sessionHeaders = mergeCookieHeaders(
        cookieHeadersFromResponse(response),
        authHeaders
      )

      const { response: accept, headers } = await postCheckSelection(
        sessionHeaders,
        { accept: 'true' }
      )
      const acceptedUrl = `${basePath}/accepted-selection?year=2026&sort=TonnageDescending&material=Plastic`

      expect(accept.headers.location).toBe(acceptedUrl)

      const confirmation = await server.inject({
        method: 'GET',
        url: acceptedUrl,
        headers
      })
      expect(confirmation.statusCode).toBe(statusCodes.ok)

      const confirmationHeaders = mergeCookieHeaders(
        cookieHeadersFromResponse(confirmation),
        headers
      )
      const list = await server.inject({
        method: 'GET',
        url: sortedListUrl,
        headers: confirmationHeaders
      })
      const afterList = await server.inject({
        method: 'GET',
        url: acceptedUrl,
        headers: mergeCookieHeaders(
          cookieHeadersFromResponse(list),
          confirmationHeaders
        )
      })

      expect(afterList.headers.location).toBe(sortedListUrl)
    })

    test('the confirmation redirects to the list when nothing was accepted', async () => {
      const { statusCode, headers } = await injectAuthed(
        server,
        { method: 'GET', url: `${basePath}/accepted-selection?year=2026` },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(listUrl)
    })

    test('shows the not found page when a selected PRN no longer exists', async () => {
      updatePrnStatusesMock.mockRejectedValue(
        ApiError.from({ message: 'not found', status: statusCodes.notFound })
      )
      const { sessionHeaders } = await selectPrns([steelPrnId, prnId])

      const { response, headers } = await postCheckSelection(sessionHeaders, {
        accept: 'true'
      })

      expect(response.statusCode).toBe(statusCodes.notFound)
      expect(response.result).not.toContain(
        'Check your selection before accepting'
      )

      const page = await server.inject({
        method: 'GET',
        url: checkSelectionUrl,
        headers
      })

      expect(page.statusCode).toBe(statusCodes.redirect)
      expect(page.headers.location).toBe(listUrl)
    })

    test.each([
      ['conflict', statusCodes.conflict],
      ['gone', statusCodes.gone],
      ['unprocessable', statusCodes.unprocessableEntity]
    ])(
      'shows the service error page and clears the selection when the bulk accept reports a %s',
      async (_name, status) => {
        updatePrnStatusesMock.mockRejectedValue(
          ApiError.from({ message: 'changed', status })
        )
        const { sessionHeaders } = await selectPrns([steelPrnId, prnId])

        const { response, headers } = await postCheckSelection(sessionHeaders, {
          accept: 'true'
        })

        expect(response.statusCode).toBe(statusCodes.internalServerError)
        expect(updatePrnStatusesMock).toHaveBeenCalledTimes(1)

        const page = await server.inject({
          method: 'GET',
          url: checkSelectionUrl,
          headers
        })

        expect(page.statusCode).toBe(statusCodes.redirect)
        expect(page.headers.location).toBe(listUrl)
      }
    )

    test('shows the service error page when the bulk accept fails', async () => {
      updatePrnStatusesMock.mockRejectedValue(
        ApiError.from({ message: 'boom', status: 500 })
      )
      const { sessionHeaders } = await selectPrns([prnId])

      const { response } = await postCheckSelection(sessionHeaders, {
        accept: 'true'
      })

      expect(response.statusCode).toBe(statusCodes.internalServerError)
      expect(response.result).toEqual(
        expect.stringContaining('Sorry, there is a problem with the service')
      )
      expect(updatePrnStatusesMock).toHaveBeenCalledTimes(1)
    })

    test('removes a PRN from the selection', async () => {
      const { sessionHeaders } = await selectPrns([prnId, steelPrnId])
      const page = await server.inject({
        method: 'GET',
        url: checkSelectionUrl,
        headers: sessionHeaders
      })
      const headers = mergeCookieHeaders(
        cookieHeadersFromResponse(page),
        sessionHeaders
      )

      const removeResponse = await server.inject({
        method: 'POST',
        url: checkSelectionUrl,
        payload: {
          removePrnId: steelPrnId,
          [config.get('csrf.cookie.name')]: extractCrumbFromHtml(page.result)
        },
        headers
      })

      expect(removeResponse.statusCode).toBe(statusCodes.redirect)
      expect(removeResponse.headers.location).toBe(checkSelectionUrl)

      const { result } = await server.inject({
        method: 'GET',
        url: checkSelectionUrl,
        headers: mergeCookieHeaders(
          cookieHeadersFromResponse(removeResponse),
          headers
        )
      })

      expect(result).toContain('PRN123')
      expect(result).not.toContain('PERN456')
    })

    test('saves the ticks made on the list, and shows them when the list is opened again', async () => {
      const response = await injectAuthedPostForm(
        server,
        {
          url: `${basePath}/selection?year=2026`,
          getUrl: listUrl,
          payload: { selectedPrnIds: [steelPrnId] }
        },
        authHeaders
      )

      expect(response.statusCode).toBe(statusCodes.noContent)

      const list = await server.inject({
        method: 'GET',
        url: listUrl,
        headers: mergeCookieHeaders(
          cookieHeadersFromResponse(response),
          authHeaders
        )
      })

      expect(list.result).toContain(`value="${steelPrnId}" checked>`)
      expect(list.result).not.toContain(`value="${prnId}" checked>`)
    })

    test('gives the list form the address that saves its ticks, behind a reverse proxy', async () => {
      const list = await server.inject({
        method: 'GET',
        url: `${listUrl}&sort=TonnageDescending`,
        headers: { ...authHeaders, 'x-forwarded-prefix': FORWARDED_PREFIX }
      })

      expect(list.result).toContain(
        `data-selection-url="${FORWARDED_PREFIX}${basePath}/selection?year=2026&amp;sort=TonnageDescending"`
      )
    })

    test('refuses ticks sent without the CSRF crumb', async () => {
      const { statusCode } = await server.inject({
        method: 'POST',
        url: `${basePath}/selection?year=2026`,
        payload: { selectedPrnIds: [prnId] },
        headers: authHeaders
      })

      expect(statusCode).toBe(statusCodes.forbidden)
    })

    test('the back link returns to the first list page with the same sort and filter, ticked', async () => {
      const sortedListUrl = `${listUrl}&sort=TonnageDescending&material=Plastic&page=1&pageSize=20`
      const { sessionHeaders } = await selectPrns(
        [prnId],
        undefined,
        sortedListUrl
      )
      const page = await server.inject({
        method: 'GET',
        url: checkSelectionUrl,
        headers: sessionHeaders
      })
      const backHref = `${basePath}?year=2026&sort=TonnageDescending&material=Plastic&pageSize=20`

      expect(page.result).toContain(
        `href="${backHref.replaceAll('&', '&amp;')}" class="govuk-back-link"`
      )

      const list = await server.inject({
        method: 'GET',
        url: backHref,
        headers: mergeCookieHeaders(
          cookieHeadersFromResponse(page),
          sessionHeaders
        )
      })

      expect(list.statusCode).toBe(statusCodes.ok)
      expect(list.result).toContain(`value="${prnId}" checked>`)
    })

    test('a material filter keeps only the selected notes it lists', async () => {
      const { sessionHeaders } = await selectPrns([prnId, steelPrnId])
      const filtered = await server.inject({
        method: 'GET',
        url: `${listUrl}&material=Plastic`,
        headers: sessionHeaders
      })
      const review = await server.inject({
        method: 'GET',
        url: checkSelectionUrl,
        headers: mergeCookieHeaders(
          cookieHeadersFromResponse(filtered),
          sessionHeaders
        )
      })

      expect(review.statusCode).toBe(statusCodes.ok)
      expect(review.result).toContain('PRN123')
      expect(review.result).not.toContain('PERN456')
    })

    test('rejecting a note on its own page empties the selection', async () => {
      const { sessionHeaders } = await selectPrns([prnId])
      const rejectUrl = `${basePath}/${steelPrnId}/confirm-reject?year=2026`
      const form = await server.inject({
        method: 'GET',
        url: rejectUrl,
        headers: sessionHeaders
      })
      const headers = mergeCookieHeaders(
        cookieHeadersFromResponse(form),
        sessionHeaders
      )
      const rejected = await server.inject({
        method: 'POST',
        url: rejectUrl,
        payload: {
          confirmReject: 'yes',
          [config.get('csrf.cookie.name')]: extractCrumbFromHtml(form.result)
        },
        headers
      })

      expect(rejected.statusCode).toBe(statusCodes.redirect)
      expect(updatePrnStatusMock).toHaveBeenCalledTimes(1)

      const review = await server.inject({
        method: 'GET',
        url: checkSelectionUrl,
        headers: mergeCookieHeaders(
          cookieHeadersFromResponse(rejected),
          headers
        )
      })

      expect(review.statusCode).toBe(statusCodes.redirect)
      expect(review.headers.location).toBe(listUrl)
    })

    test('going back keeps the selection, and the list shows it ticked', async () => {
      const { sessionHeaders } = await selectPrns([prnId, steelPrnId])
      const page = await server.inject({
        method: 'GET',
        url: checkSelectionUrl,
        headers: sessionHeaders
      })
      const headers = mergeCookieHeaders(
        cookieHeadersFromResponse(page),
        sessionHeaders
      )

      const goBackResponse = await server.inject({
        method: 'POST',
        url: checkSelectionUrl,
        payload: {
          goBack: 'true',
          [config.get('csrf.cookie.name')]: extractCrumbFromHtml(page.result)
        },
        headers
      })

      expect(goBackResponse.statusCode).toBe(statusCodes.redirect)
      expect(goBackResponse.headers.location).toBe(listUrl)

      const list = await server.inject({
        method: 'GET',
        url: listUrl,
        headers: mergeCookieHeaders(
          cookieHeadersFromResponse(goBackResponse),
          headers
        )
      })

      expect(list.statusCode).toBe(statusCodes.ok)
      expect(list.result).toContain(`value="${prnId}" checked>`)
      expect(list.result).toContain(`value="${steelPrnId}" checked>`)
    })

    test('POST accept without a valid CSRF crumb is rejected and sends nothing', async () => {
      const { sessionHeaders } = await selectPrns([prnId])

      const { statusCode } = await server.inject({
        method: 'POST',
        url: checkSelectionUrl,
        payload: { accept: 'true' },
        headers: sessionHeaders
      })

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(updatePrnStatusesMock).not.toHaveBeenCalled()
    })

    test('POST accept with a wrong CSRF crumb is rejected and sends nothing', async () => {
      const { sessionHeaders } = await selectPrns([prnId])

      const { statusCode } = await server.inject({
        method: 'POST',
        url: checkSelectionUrl,
        payload: { accept: 'true', [CSRF_COOKIE_NAME]: 'not-the-crumb' },
        headers: sessionHeaders
      })

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(updatePrnStatusesMock).not.toHaveBeenCalled()
    })

    test('refuses an accept with a bad request, sending nothing, when no single acceptance year applies', async () => {
      const { sessionHeaders } = await selectPrns([steelPrnId, prnId])
      noSingleAcceptanceYear.value = true

      try {
        const { response } = await postCheckSelection(sessionHeaders, {
          accept: 'true'
        })

        expect(response.statusCode).toBe(statusCodes.badRequest)
        expect(updatePrnStatusesMock).not.toHaveBeenCalled()
      } finally {
        noSingleAcceptanceYear.value = false
      }
    })

    test('the confirmation has one h1 and its tiles list has an accessible name', async () => {
      const { sessionHeaders } = await selectPrns([steelPrnId, prnId])
      const { headers } = await postCheckSelection(sessionHeaders, {
        accept: 'true'
      })

      const confirmation = await server.inject({
        method: 'GET',
        url: `${basePath}/accepted-selection?year=2026`,
        headers
      })

      expect(confirmation.result.match(/<h1[\s>]/g)).toHaveLength(1)
      expect(confirmation.result).toMatch(
        /<h1[^>]*>\s*You’ve accepted 2 PRNs and PERNs/
      )
      const tilesTag = confirmation.result.match(
        /<ul[^>]*data-testid="accepted-selection-tiles"[^>]*>/
      )[0]
      expect(tilesTag).toContain('aria-label="Accepted tonnage by material"')
    })

    test('POST to remove without a valid CSRF crumb is rejected', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'POST',
          url: checkSelectionUrl,
          payload: { removePrnId: prnId }
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
    })

    test('redirects to the list when nothing is selected', async () => {
      const { statusCode, headers } = await injectAuthed(
        server,
        { method: 'GET', url: checkSelectionUrl },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(listUrl)
      expect(getPrnMock).not.toHaveBeenCalled()
    })

    test('does not send an accept again when the backend shows the PRN accepted for the same year', async () => {
      const { sessionHeaders } = await selectPrns([prnId])
      getPrnMock.mockResolvedValue(buildPrn({ status: 'Accepted' }))

      const { response } = await postCheckSelection(sessionHeaders, {
        accept: 'true'
      })

      expect(updatePrnStatusesMock).not.toHaveBeenCalled()
      expect(response.statusCode).toBe(statusCodes.redirect)
    })
  })

  // Basic users can view, accept and reject notes, as approved users can.
  describe('basic user permissions', () => {
    let basicUserAuthHeaders

    const accounts = [
      { label: 'producer', base: `/producer/${organisationId}` },
      { label: 'CSO', base: `/cso/${schemeId}` }
    ]

    beforeAll(async () => {
      basicUserAuthHeaders = await authenticate(server, {
        serviceRole: EPR_PACKAGING_BASIC_USER_SERVICE_ROLE
      })
    })

    afterAll(() => {
      server.app.backendAccountApi = createMockBackendAccountApiService()
    })

    beforeEach(() => {
      // The account API answers every request with a basic user's role
      server.app.backendAccountApi = createMockBackendAccountApiService({
        serviceRole: EPR_PACKAGING_BASIC_USER_SERVICE_ROLE
      })
      // A date when the awaiting note can be ticked
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-06-15T12:00:00Z'))
    })

    // A POST with a valid CSRF token, as the browser would send it.
    async function postWithCrumb(url, payload, headers) {
      const page = await injectAuthed(
        server,
        { method: 'GET', url: `${url.split('/prns')[0]}/prns?year=2026` },
        headers
      )
      // The first cookie of a name wins, so the newest go first.
      const cookies = mergeCookieHeaders(
        cookieHeadersFromResponse(page),
        headers
      )
      const crumb = cookies.cookie
        .split('; ')
        .find((part) => part.startsWith(`${CSRF_COOKIE_NAME}=`))
        ?.split('=')[1]

      const response = await server.inject({
        method: 'POST',
        url,
        payload: { ...payload, [CSRF_COOKIE_NAME]: crumb },
        headers: cookies
      })

      return {
        response,
        headers: mergeCookieHeaders(
          cookieHeadersFromResponse(response),
          cookies
        )
      }
    }

    describe.each(accounts)('$label', ({ base }) => {
      test('opens the PRNs list with checkboxes and Accept selected', async () => {
        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url: `${base}/prns?year=2026` },
          basicUserAuthHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(expect.stringContaining('PRN123'))
        expect(result).toEqual(expect.stringContaining('name="selectedPrnIds"'))
        expect(result).toEqual(
          expect.stringContaining('Accept selected PRNs and PERNs')
        )
      })

      test('opens a PRN awaiting acceptance with accept, reject and its download', async () => {
        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url: `${base}/prns/${prnId}?year=2026` },
          basicUserAuthHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(expect.stringContaining('Accept this PRN'))
        expect(result).toEqual(expect.stringContaining('Reject this PRN'))
        expect(result).toEqual(expect.stringContaining('/confirm-accept'))
        expect(result).toEqual(expect.stringContaining('/confirm-reject'))
        expect(result).toEqual(
          expect.stringContaining('data-prn-number="PRN123"')
        )
      })

      test('opens a PERN awaiting acceptance with accept and reject', async () => {
        getPrnMock.mockResolvedValue(buildPrn({ type: 'PERN' }))

        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url: `${base}/prns/${prnId}?year=2026` },
          basicUserAuthHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(expect.stringContaining('Accept this PERN'))
        expect(result).toEqual(expect.stringContaining('Reject this PERN'))
      })

      test('an accepted PERN offers more to accept or reject, and its download', async () => {
        getPrnMock.mockResolvedValue(
          buildPrn({ type: 'PERN', status: 'Accepted' })
        )

        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url: `${base}/prns/${prnId}?year=2026` },
          basicUserAuthHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(
          expect.stringContaining('Download this PERN as a PDF')
        )
        expect(result).toEqual(
          expect.stringContaining('Accept or reject more PRNs and PERNs')
        )
      })

      test.each([
        ['confirm accept', `/prns/${prnId}/confirm-accept?year=2026`],
        ['confirm reject', `/prns/${prnId}/confirm-reject?year=2026`]
      ])('opens the %s page', async (_label, path) => {
        const { statusCode } = await injectAuthed(
          server,
          { method: 'GET', url: `${base}${path}` },
          basicUserAuthHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
      })

      test('opens the choose a year page for a December waste PRN', async () => {
        vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
        getPrnMock.mockResolvedValue(
          buildPrn({ decemberWaste: true, issuedAt: '2026-12-10' })
        )

        const { result, statusCode } = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `${base}/prns/${prnId}/choose-year?year=2026`
          },
          basicUserAuthHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(expect.stringContaining('value="2027"'))
      })

      test('chooses a year for a December waste PRN and goes on to confirm', async () => {
        vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
        getPrnMock.mockResolvedValue(
          buildPrn({ decemberWaste: true, issuedAt: '2026-12-10' })
        )
        const url = `${base}/prns/${prnId}/choose-year?year=2026`

        const { headers, statusCode } = await injectAuthedPostForm(
          server,
          { url, payload: { acceptYear: '2027' } },
          basicUserAuthHeaders
        )

        expect(statusCode).toBe(statusCodes.redirect)
        expect(headers.location).toBe(
          `${base}/prns/${prnId}/confirm-accept?year=2026&acceptYear=2027`
        )
      })

      test('accepts a PRN and returns to it', async () => {
        const { response } = await postWithCrumb(
          `${base}/prns/${prnId}/confirm-accept?year=2026`,
          {},
          basicUserAuthHeaders
        )

        expect(response.statusCode).toBe(statusCodes.redirect)
        expect(updatePrnStatusMock).toHaveBeenCalledWith(
          expect.any(String),
          prnId,
          expect.objectContaining({ status: 'ACCEPTED' })
        )
      })

      test('rejects a PRN and returns to it', async () => {
        const { response } = await postWithCrumb(
          `${base}/prns/${prnId}/confirm-reject?year=2026`,
          { confirmReject: 'yes' },
          basicUserAuthHeaders
        )

        expect(response.statusCode).toBe(statusCodes.redirect)
        expect(updatePrnStatusMock).toHaveBeenCalledWith(
          expect.any(String),
          prnId,
          expect.objectContaining({ status: 'REJECTED' })
        )
      })

      test('selects a PRN, accepts the selection and sees the confirmation', async () => {
        const selected = await postWithCrumb(
          `${base}/prns?year=2026`,
          { selectedPrnIds: [prnId] },
          basicUserAuthHeaders
        )
        expect(selected.response.statusCode).toBe(statusCodes.redirect)
        expect(selected.response.headers.location).toBe(
          `${base}/prns/check-selection?year=2026`
        )

        const checkPage = await injectAuthed(
          server,
          { method: 'GET', url: `${base}/prns/check-selection?year=2026` },
          selected.headers
        )
        expect(checkPage.statusCode).toBe(statusCodes.ok)

        const accepted = await postWithCrumb(
          `${base}/prns/check-selection?year=2026`,
          { accept: 'true' },
          selected.headers
        )
        expect(accepted.response.statusCode).toBe(statusCodes.redirect)
        expect(accepted.response.headers.location).toBe(
          `${base}/prns/accepted-selection?year=2026`
        )
        expect(updatePrnStatusesMock).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({ status: 'ACCEPTED' })
        )

        const confirmation = await injectAuthed(
          server,
          {
            method: 'GET',
            url: `${base}/prns/accepted-selection?year=2026`
          },
          accepted.headers
        )
        expect(confirmation.statusCode).toBe(statusCodes.ok)
      })

      test('saves the ticked notes as the list does when a box is ticked', async () => {
        const saved = await postWithCrumb(
          `${base}/prns/selection?year=2026`,
          { selectedPrnIds: [prnId] },
          basicUserAuthHeaders
        )
        expect(saved.response.statusCode).toBe(statusCodes.noContent)

        // With nothing saved, check-selection would send the user back to the list
        const checkPage = await injectAuthed(
          server,
          { method: 'GET', url: `${base}/prns/check-selection?year=2026` },
          saved.headers
        )
        expect(checkPage.statusCode).toBe(statusCodes.ok)
      })
    })

    describe('a user with no recognised service role', () => {
      let unknownRoleAuthHeaders

      beforeAll(async () => {
        unknownRoleAuthHeaders = await authenticate(server, {
          serviceRole: 'Unknown'
        })
      })

      beforeEach(() => {
        server.app.backendAccountApi = createMockBackendAccountApiService({
          serviceRole: 'Unknown'
        })
      })

      test.each(
        accounts.flatMap(({ label, base }) => [
          [label, 'the PRNs list', `${base}/prns?year=2026`],
          [label, 'a PRN', `${base}/prns/${prnId}?year=2026`],
          [
            label,
            'confirm accept',
            `${base}/prns/${prnId}/confirm-accept?year=2026`
          ]
        ])
      )('%s: is refused %s', async (_label, _page, url) => {
        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url },
          unknownRoleAuthHeaders
        )

        expect(statusCode).toBe(statusCodes.forbidden)
        expect(result).toEqual(
          expect.stringContaining(
            'You do not have permission to access this page'
          )
        )
      })

      test.each(accounts)(
        '$label: is refused an accept and the note is not updated',
        async ({ base }) => {
          const url = `${base}/prns/${prnId}/confirm-accept?year=2026`

          // The form, and its CSRF token, as a basic user would get them
          server.app.backendAccountApi = createMockBackendAccountApiService({
            serviceRole: EPR_PACKAGING_BASIC_USER_SERVICE_ROLE
          })
          const form = await injectAuthed(
            server,
            { method: 'GET', url },
            unknownRoleAuthHeaders
          )
          expect(form.statusCode).toBe(statusCodes.ok)

          // The role has gone by the time the accept is sent
          server.app.backendAccountApi = createMockBackendAccountApiService({
            serviceRole: 'Unknown'
          })
          const response = await server.inject({
            method: 'POST',
            url,
            payload: {
              [CSRF_COOKIE_NAME]: extractCrumbFromHtml(form.result)
            },
            headers: mergeCookieHeaders(
              cookieHeadersFromResponse(form),
              unknownRoleAuthHeaders
            )
          })

          expect(response.statusCode).toBe(statusCodes.forbidden)
          expect(response.result).toEqual(
            expect.stringContaining(
              'You do not have permission to access this page'
            )
          )
          expect(updatePrnStatusMock).not.toHaveBeenCalled()
        }
      )
    })
  })
  describe('producer PRN choose-year', () => {
    const url = `/producer/${organisationId}/prns/${prnId}/choose-year?year=2026`

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getPrnMock.mockResolvedValue(
        buildPrn({ decemberWaste: true, issuedAt: '2026-12-10' })
      )
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    test('renders the year radios for a December waste PRN', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining(
          'Which year’s recycling obligations do you want to accept this PRN towards?'
        )
      )
      expect(result).toEqual(
        expect.stringContaining('Choose which year to accept this PRN into |')
      )
      expect(result).toEqual(expect.stringContaining('value="2026"'))
      expect(result).toEqual(expect.stringContaining('value="2027"'))
      expect(result).toEqual(expect.stringContaining('Continue'))
    })

    test('POST without a selection re-renders with an error', async () => {
      const { result, statusCode } = await injectAuthedPostForm(
        server,
        { url, payload: {} },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('There is a problem'))
      expect(result).toEqual(
        expect.stringContaining(
          'Error: Choose which year to accept this PRN into'
        )
      )
      expect(result).toEqual(
        expect.stringContaining('Select the year to accept into')
      )
      expect(result).toEqual(expect.stringContaining('href="#acceptYear"'))
    })

    test('POST with a year redirects to the confirmation page with that year', async () => {
      const { headers, statusCode } = await injectAuthedPostForm(
        server,
        { url, payload: { acceptYear: '2027' } },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/producer/${organisationId}/prns/${prnId}/confirm-accept?year=2026&acceptYear=2027`
      )
    })
  })

  describe('CSO PRN choose-year', () => {
    const url = `/cso/${schemeId}/prns/${prnId}/choose-year?year=2026`

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
      getPrnMock.mockResolvedValue(
        buildPrn({ decemberWaste: true, issuedAt: '2026-12-10' })
      )
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    test('renders the year radios for a December waste PRN', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining(
          'Which year’s recycling obligations do you want to accept this PRN towards?'
        )
      )
      expect(result).toEqual(expect.stringContaining('value="2026"'))
      expect(result).toEqual(expect.stringContaining('value="2027"'))
      expect(result).toEqual(expect.stringContaining('Continue'))
    })

    test('POST without a selection re-renders with an error', async () => {
      const { result, statusCode } = await injectAuthedPostForm(
        server,
        { url, payload: {} },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining('There is a problem'))
      expect(result).toEqual(
        expect.stringContaining('Select the year to accept into')
      )
      expect(result).toEqual(expect.stringContaining('href="#acceptYear"'))
    })

    test('POST with a year redirects to the confirmation page with that year', async () => {
      const { headers, statusCode } = await injectAuthedPostForm(
        server,
        { url, payload: { acceptYear: '2027' } },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(
        `/cso/${schemeId}/prns/${prnId}/confirm-accept?year=2026&acceptYear=2027`
      )
    })
  })

  describe.each([
    ['producer', `/producer/${organisationId}/prns/${prnId}`],
    ['CSO', `/cso/${schemeId}/prns/${prnId}`]
  ])('%s material names', (_userType, prnPath) => {
    async function loadPage(prnOverrides, suffix = '?year=2026') {
      const { load } = await import('cheerio')
      getPrnMock.mockResolvedValue(buildPrn(prnOverrides))
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${prnPath}${suffix}` },
        authHeaders
      )
      expect(statusCode).toBe(statusCodes.ok)

      return load(result)
    }

    const textOf = (element) => element.text().replace(/\s+/g, ' ').trim()
    const bannerDescription = ($) =>
      textOf(
        $(
          '.govuk-notification-banner--success .govuk-notification-banner__heading + p'
        )
      )

    test.each([
      [
        'Paper',
        '2026-04-12T12:00:00Z',
        'Paper, board or fibre-based composite material'
      ],
      ['Paper', '2026-04-13T12:00:00Z', 'Paper or board'],
      ['Fibre', '2026-04-13T12:00:00Z', 'Fibre-based composite material'],
      ['GlassRemelt', '2026-04-13T12:00:00Z', 'Glass re-melt']
    ])(
      'shows a %s note issued at %s as "%s" in its details',
      async (material, issuedAt, name) => {
        const $ = await loadPage({ material, issuedAt })

        expect(textOf($('#material'))).toBe(name)
      }
    )

    test('shows the note material in Welsh in its details', async () => {
      const $ = await loadPage(
        { material: 'GlassRemelt' },
        '?year=2026&lang=cy'
      )

      expect(textOf($('#deunydd'))).toBe('Gwydr aildoddi')
    })

    test.each([
      ['Paper', 'paper, board or fibre-based composite material'],
      ['Fibre', 'paper, board or fibre-based composite material'],
      ['GlassRemelt', 'glass re-melt']
    ])(
      'names what a %s note counts towards in the accept question',
      async (material, name) => {
        const $ = await loadPage(
          { material, issuedAt: '2026-05-01' },
          '/confirm-accept?year=2026'
        )

        expect(textOf($('main'))).toContain(
          `You will accept 75 tonnes towards your 2026 recycling obligation for ${name}.`
        )
      }
    )

    test.each([
      ['Paper', 'paper, board or fibre-based composite material'],
      ['Fibre', 'paper, board or fibre-based composite material'],
      ['GlassRemelt', 'glass re-melt']
    ])(
      'names what a %s note counted towards once accepted',
      async (material, name) => {
        const $ = await loadPage(
          { material, issuedAt: '2026-05-01', status: 'Accepted' },
          '?year=2026&confirmed=1'
        )

        expect(bannerDescription($)).toBe(
          `You have accepted 75 tonnes towards your 2026 recycling obligation for ${name}.`
        )
      }
    )

    test('puts the Welsh material name in the accept question', async () => {
      const $ = await loadPage(
        { material: 'GlassRemelt' },
        '/confirm-accept?year=2026&lang=cy'
      )

      expect(textOf($('main'))).toContain('gwydr aildoddi.')
    })

    test('leaves the accepted sentence out for a note with no material', async () => {
      const $ = await loadPage(
        { material: undefined, status: 'Accepted' },
        '?year=2026&confirmed=1'
      )

      expect(textOf($('.govuk-notification-banner--success'))).not.toContain(
        'You have accepted'
      )
    })
  })
  describe.each([
    { label: 'producer', prnPath: `/producer/${organisationId}/prns/${prnId}` },
    { label: 'CSO', prnPath: `/cso/${schemeId}/prns/${prnId}` }
  ])('$label confirmation messages in Welsh', ({ prnPath }) => {
    const textOf = (element) => element.text().replace(/\s+/g, ' ').trim()

    async function loadWelshPage(prnOverrides, query) {
      const { load } = await import('cheerio')
      getPrnMock.mockResolvedValue(buildPrn(prnOverrides))
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${prnPath}${query}` },
        authHeaders
      )
      expect(statusCode).toBe(statusCodes.ok)

      return load(result)
    }

    const banner = '.govuk-notification-banner--success'
    const heading = ($) =>
      textOf($(`${banner} .govuk-notification-banner__heading`))
    const description = ($) =>
      textOf($(`${banner} .govuk-notification-banner__heading + p`))

    test.each([
      [
        75,
        'Rydych chi wedi derbyn 75 tunnell tuag at eich rhwymedigaeth ailgylchu ar gyfer 2026 ar gyfer deunydd plastig.'
      ],
      [
        1,
        'Rydych chi wedi derbyn 1 tunnell tuag at eich rhwymedigaeth ailgylchu ar gyfer 2026 ar gyfer deunydd plastig.'
      ]
    ])(
      'describes what was accepted for a tonnage of %s',
      async (tonnage, sentence) => {
        const $ = await loadWelshPage(
          { status: 'Accepted', tonnage },
          '?year=2026&confirmed=1&lang=cy'
        )

        expect(description($)).toBe(sentence)
      }
    )

    test.each(['PRN', 'PERN'])(
      'heads the acceptance of a %s when no year is known',
      async (type) => {
        const $ = await loadWelshPage(
          { status: 'Accepted', type, obligationYear: undefined },
          '?confirmed=1&lang=cy'
        )

        expect(heading($)).toBe(
          `Fe dderbynioch chi’r ${type} yma tuag at eich rhwymedigaethau ailgylchu.`
        )
      }
    )

    test.each(['PRN', 'PERN'])('confirms a %s was rejected', async (type) => {
      const $ = await loadWelshPage(
        { status: 'Rejected', type },
        '?year=2026&confirmed=1&lang=cy'
      )

      expect(heading($)).toBe(`Rydych chi wedi gwrthod y ${type} yma.`)
      expect(textOf($('main'))).toContain(
        `Gwrthododd y cynhyrchydd neu'r cynllun cydymffurfio y ${type}.`
      )
    })
  })
})

describe('prn routes when showPrns is disabled', () => {
  let server
  let authHeaders
  let previousShowPrnsFlag

  beforeAll(async () => {
    previousShowPrnsFlag = config.get('features.showPrns')
    config.set('features.showPrns', false)
    ;({ server, authHeaders } = await startAuthenticatedTestServer())
  })

  afterAll(async () => {
    await stopTestServer(server)
    config.set('features.showPrns', previousShowPrnsFlag)
  })

  test.each([
    ['producer PRNs list', `/producer/${organisationId}/prns?year=2026`],
    [
      'producer PRN detail',
      `/producer/${organisationId}/prns/${prnId}?year=2026`
    ],
    [
      'producer PRN confirm-accept',
      `/producer/${organisationId}/prns/${prnId}/confirm-accept?year=2026`
    ],
    [
      'producer PRN confirm-reject',
      `/producer/${organisationId}/prns/${prnId}/confirm-reject?year=2026`
    ],
    ['CSO PRNs list', `/cso/${schemeId}/prns?year=2026`],
    ['CSO PRN detail', `/cso/${schemeId}/prns/${prnId}?year=2026`],
    [
      'CSO PRN confirm-accept',
      `/cso/${schemeId}/prns/${prnId}/confirm-accept?year=2026`
    ],
    [
      'CSO PRN confirm-reject',
      `/cso/${schemeId}/prns/${prnId}/confirm-reject?year=2026`
    ]
  ])('does not register the %s route', async (_label, url) => {
    const { statusCode } = await injectAuthed(
      server,
      { method: 'GET', url },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.notFound)
  })

  test.each([
    ['producer PRNs list', `/producer/${organisationId}/prns?year=2026`],
    [
      'producer PRN confirm-reject',
      `/producer/${organisationId}/prns/${prnId}/confirm-reject?year=2026`
    ],
    ['CSO PRNs list', `/cso/${schemeId}/prns?year=2026`],
    [
      'CSO PRN confirm-reject',
      `/cso/${schemeId}/prns/${prnId}/confirm-reject?year=2026`
    ]
  ])('does not register the %s POST route', async (_label, url) => {
    const { statusCode } = await injectAuthed(
      server,
      { method: 'POST', url, payload: {} },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.notFound)
  })
})
