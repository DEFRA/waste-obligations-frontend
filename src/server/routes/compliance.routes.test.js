import { serverErrorCases } from '#/test-helpers/server-error-cases.js'
import { vi } from 'vitest'

const getOrganisationMock = vi.fn()

const wasteObligationsApiMock = vi.hoisted(() => ({
  getOrganisationObligations: vi.fn(),
  getComplianceDeclarations: vi.fn(),
  getComplianceDeclaration: vi.fn(),
  createComplianceDeclaration: vi.fn()
}))

import { config } from '#/config/config.js'
import { COMPLIANCE_SCHEME_PUBLIC_REGISTER_URL } from '#/config/constants.js'
import { EPR_PACKAGING_BASIC_USER_SERVICE_ROLE } from '#/server/auth/constants.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { getComplianceYear } from '#/server/common/helpers/compliance-year.js'
import { CSRF_COOKIE_NAME } from '#/server/plugins/crumb.js'
import { buildCertificateSubmitCacheKey } from '#/server/routes/producer/compliance/certificate-submit/utils.js'
import { ApiError } from '#/server/services/base/api-error.js'
import {
  cookieHeadersFromResponse,
  authenticate,
  injectAuthed,
  startAuthenticatedTestServer,
  stopTestServer
} from '#/test-helpers/auth-helper.js'
import {
  extractCrumbFromHtml,
  injectAuthedPostForm,
  mergeCookieHeaders
} from '#/test-helpers/csrf-helper.js'
import {
  MOCK_AUTH_USER_ID,
  MOCK_AUTH_USER_EMAIL
} from '#/test-helpers/auth-test-constants.js'
import {
  MOCK_COMPLIANCE_SCHEME_ID,
  createMockBackendAccountApiService
} from '#/test-helpers/mock-backend-account-api.js'
import { getNonPrefixedServiceLinkHrefs } from '#/test-helpers/proxy-link-assertions.js'

const currentYear = getComplianceYear()
const unauthorisedOrganisationId = '923fa611-571c-4948-ab7d-fbb75e75ed65'
const schemeId = MOCK_COMPLIANCE_SCHEME_ID
const unauthorisedSchemeId = '923fa611-571c-4948-ab7d-fbb75e75ed66'

function certificateSubmitCacheKey(organisationId, year) {
  return buildCertificateSubmitCacheKey(MOCK_AUTH_USER_ID, organisationId, year)
}

function buildComplianceSchemeOrganisation(schemeId, year, overrides = {}) {
  return {
    id: schemeId,
    name: 'Scheme Operator Ltd',
    tradingName: 'Example Compliance Scheme',
    businessCountry: 'GB-ENG',
    address: {
      addressLine1: '1 High Street',
      town: 'Bristol',
      postcode: 'BS1 1AA'
    },
    registrations: [
      {
        type: 'COMPLIANCE_SCHEME',
        status: 'REGISTERED',
        registrationYear: Number(year),
        updated: '2026-05-18T11:20:00Z'
      }
    ],
    ...overrides
  }
}

const defaultObligationsPayload = {
  obligations: [
    {
      material: 'Plastic',
      recyclingTarget: 0.75,
      tonnages: {
        material: 100,
        awaitingAcceptance: 0,
        accepted: 100,
        outstanding: 0,
        obligated: 75
      },
      status: 'Met'
    }
  ]
}

function buildComplianceDeclaration(organisationId, year, options = {}) {
  const organisation =
    options.organisation ??
    buildCertificateSubmitRedisPayload(organisationId, year).organisation

  return {
    id: options.id ?? '6830b9d4c7e21f5a8d3e64b2',
    created: options.created ?? '2026-04-27T14:00:00+00:00',
    obligationYear: Number(year),
    obligationStatus: options.obligationStatus ?? 'Met',
    status: options.status,
    obligations: options.obligations ?? defaultObligationsPayload.obligations,
    submitterName: options.submitterName ?? 'Jane Doe',
    isRegulation43Compliant: options.isRegulation43Compliant ?? true,
    organisation: {
      id: organisationId,
      registrationType: 'DirectProducer',
      name: organisation.name,
      referenceNumber: options.referenceNumber ?? '154977',
      address: organisation.address,
      complianceSchemeName:
        options.complianceSchemeName ??
        organisation.complianceSchemeName ??
        null,
      schemeOperatorName:
        options.schemeOperatorName ?? organisation.schemeOperatorName ?? null,
      regulator: options.regulatorName ?? 'Environment Agency',
      regulatorEmail:
        options.regulatorEmail ?? 'packagingproducers@environment-agency.gov.uk'
    },
    audit: options.audit ?? [
      {
        action: 'Submitted',
        user: {
          id: 'e72be574-8b5b-4836-af47-dd7e0c0d1d87',
          email: options.userEmail ?? 'submitter@example.com',
          name: 'Test User'
        },
        timestamp: options.created ?? '2026-04-27T14:00:00+00:00'
      }
    ]
  }
}

/** Shape written by GET certificate/submit (Redis) and required by POST handler. */
function buildCertificateSubmitRedisPayload(
  organisationId,
  year,
  options = {}
) {
  const organisation = options.organisation ?? {
    id: organisationId,
    name: 'Cached Organisation',
    companiesHouseNumber: '12345678',
    address: {
      addressLine1: '1 High Street',
      town: 'Bristol',
      postcode: 'BS1 1AA'
    },
    registrations: [
      {
        type: 'LARGE_PRODUCER',
        status: 'REGISTERED',
        registrationYear: year,
        updated: '2026-05-18T11:20:00Z'
      }
    ]
  }

  return {
    organisation,
    organisationId,
    obligationYear: Number(year),
    obligations: options.obligations ?? defaultObligationsPayload.obligations,
    obligationStatus: options.obligationStatus ?? 'Met',
    regulatorName: options.regulatorName ?? 'Environment Agency',
    regulatorEmail:
      options.regulatorEmail ?? 'packagingproducers@environment-agency.gov.uk'
  }
}

async function expectOrganisationDetailsHeading(
  html,
  name = 'Organisation details'
) {
  const { load } = await import('cheerio')
  const $ = load(html)
  const section = $('section:has(.govuk-summary-list)')
  const heading = section.find('h2')

  expect(heading).toHaveLength(1)
  expect(heading.text().trim()).toBe(name)
  expect(section.attr('aria-labelledby')).toBe(heading.attr('id'))
  expect(heading.hasClass('app-visually-hidden')).toBe(true)
  expect(heading.hasClass('govuk-visually-hidden')).toBe(false)
}

async function expectNumbersSpokenCharacterByCharacter(html) {
  const { load } = await import('cheerio')
  const $ = load(html)
  const spoken = $('.govuk-summary-list__value .app-spoken-digits')

  expect(spoken.length).toBeGreaterThan(0)
  spoken.each((_, element) => {
    const visible = $(element).prev('[aria-hidden="true"]').text()

    expect($(element).parent().hasClass('app-spoken-number')).toBe(true)
    expect($(element).closest('.govuk-visually-hidden')).toHaveLength(0)
    expect($(element).hasClass('govuk-visually-hidden')).toBe(false)

    expect($(element).text()).toContain(' ')
    expect($(element).text().replaceAll(' ', '')).toBe(
      visible.replaceAll(' ', '')
    )
  })
}

describe('compliance routes', () => {
  let server
  let redisStore
  let authHeaders
  const organisationId = 'b6f76437-65b6-4ed2-a7d5-c50e9af76201'

  beforeAll(async () => {
    getOrganisationMock.mockResolvedValue(
      buildCertificateSubmitRedisPayload(organisationId, currentYear)
        .organisation
    )
    ;({ server, authHeaders } = await startAuthenticatedTestServer())
  })

  beforeEach(() => {
    getOrganisationMock.mockResolvedValue(
      buildCertificateSubmitRedisPayload(organisationId, currentYear)
        .organisation
    )
    getOrganisationMock.mockClear()
    wasteObligationsApiMock.getOrganisationObligations.mockReset()
    wasteObligationsApiMock.getComplianceDeclarations.mockReset()
    wasteObligationsApiMock.getComplianceDeclaration.mockReset()
    wasteObligationsApiMock.createComplianceDeclaration.mockReset()
    wasteObligationsApiMock.getOrganisationObligations.mockResolvedValue(
      defaultObligationsPayload
    )
    wasteObligationsApiMock.createComplianceDeclaration.mockResolvedValue({
      id: '6830b9d4c7e21f5a8d3e64b2'
    })
    wasteObligationsApiMock.getComplianceDeclarations.mockResolvedValue({
      complianceDeclarations: [
        buildComplianceDeclaration(organisationId, currentYear)
      ]
    })
    wasteObligationsApiMock.getComplianceDeclaration.mockImplementation(
      async (_organisationId, complianceDeclarationId) => {
        const yearMatch = complianceDeclarationId.match(/year-(\d{4})/)
        const year = yearMatch ? Number(yearMatch[1]) : currentYear

        return buildComplianceDeclaration(organisationId, year, {
          id: complianceDeclarationId
        })
      }
    )
    server.app.wasteOrganisationsApi = {
      getOrganisation: getOrganisationMock
    }
    server.app.wasteObligationsApi = wasteObligationsApiMock

    redisStore = new Map()
    for (const y of ['2024', '2025', '2026']) {
      redisStore.set(
        certificateSubmitCacheKey(organisationId, y),
        JSON.stringify(
          buildCertificateSubmitRedisPayload(organisationId, Number(y))
        )
      )
    }
    server.app.redisClient = {
      set: vi.fn((key, value) => {
        redisStore.set(key, value)
        return Promise.resolve('OK')
      }),
      get: vi.fn((key) => Promise.resolve(redisStore.get(key) ?? null)),
      del: vi.fn((key) => {
        redisStore.delete(key)
        return Promise.resolve(1)
      })
    }
  })

  afterAll(async () => {
    await stopTestServer(server)
  })

  test.each([
    [`/producer/${organisationId}/compliance/certificate`, 0],
    [`/producer/${organisationId}/compliance/certificate/submit`, 1],
    [`/cso/${schemeId}/compliance/statement`, 0],
    [`/cso/${schemeId}/compliance/statement/submit`, 1]
  ])('starts %s reads together', async (path, obligationCalls) => {
    const { promise, resolve } = Promise.withResolvers()
    getOrganisationMock.mockReturnValueOnce(promise)
    wasteObligationsApiMock.getComplianceDeclarations.mockResolvedValue({
      complianceDeclarations: []
    })
    const response = injectAuthed(
      server,
      {
        method: 'GET',
        url: `${path}?year=${currentYear}`
      },
      authHeaders
    )
    try {
      await vi.waitFor(() => {
        expect(getOrganisationMock).toHaveBeenCalledOnce()
        expect(
          wasteObligationsApiMock.getComplianceDeclarations
        ).toHaveBeenCalledOnce()
        expect(
          wasteObligationsApiMock.getOrganisationObligations
        ).toHaveBeenCalledTimes(obligationCalls)
      })
    } finally {
      resolve(
        path.startsWith('/cso/')
          ? buildComplianceSchemeOrganisation(schemeId, currentYear)
          : buildCertificateSubmitRedisPayload(organisationId, currentYear)
              .organisation
      )
    }
    expect((await response).statusCode).toBe(statusCodes.ok)
  })

  const submissionRoutes = [
    [
      `/producer/${organisationId}/compliance/certificate/submit`,
      { fullName: 'Jane Doe' }
    ],
    [
      `/cso/${schemeId}/compliance/statement/submit`,
      { fullName: 'Jane Doe', regulation43Compliant: 'yes' }
    ]
  ]

  test.each(submissionRoutes)(
    'reads the cache alongside declarations before writing on POST %s',
    async (path, payload) => {
      if (path.startsWith('/cso/')) {
        getOrganisationMock.mockResolvedValueOnce(
          buildComplianceSchemeOrganisation(schemeId, currentYear)
        )
      }
      const { promise, resolve } = Promise.withResolvers()
      const empty = { complianceDeclarations: [] }
      wasteObligationsApiMock.getComplianceDeclarations
        .mockResolvedValueOnce(empty)
        .mockReturnValueOnce(promise)
      const response = injectAuthedPostForm(
        server,
        { url: `${path}?year=${currentYear}`, payload },
        authHeaders
      )
      try {
        await vi.waitFor(() => {
          expect(
            wasteObligationsApiMock.getComplianceDeclarations
          ).toHaveBeenCalledTimes(2)
          expect(server.app.redisClient.get).toHaveBeenCalledOnce()
        })
        expect(
          wasteObligationsApiMock.createComplianceDeclaration
        ).not.toHaveBeenCalled()
      } finally {
        resolve(empty)
      }
      expect((await response).statusCode).toBe(statusCodes.redirect)
      expect(
        wasteObligationsApiMock.createComplianceDeclaration
      ).toHaveBeenCalledOnce()
    }
  )

  test.each(submissionRoutes)(
    'a cache failure does not hide a later declaration failure on POST %s',
    async (path, payload) => {
      if (path.startsWith('/cso/')) {
        getOrganisationMock.mockResolvedValueOnce(
          buildComplianceSchemeOrganisation(schemeId, currentYear)
        )
      }
      const declarations = Promise.withResolvers()
      wasteObligationsApiMock.getComplianceDeclarations
        .mockResolvedValueOnce({ complianceDeclarations: [] })
        .mockReturnValueOnce(declarations.promise)
      server.app.redisClient.get.mockRejectedValueOnce(
        new Error('Redis unavailable')
      )

      const response = injectAuthedPostForm(
        server,
        { url: `${path}?year=${currentYear}`, payload },
        authHeaders
      )
      try {
        await vi.waitFor(() =>
          expect(server.app.redisClient.get).toHaveBeenCalledOnce()
        )
      } finally {
        declarations.reject(new Error('Declarations unavailable'))
      }

      expect((await response).statusCode).toBe(statusCodes.internalServerError)
      expect(
        wasteObligationsApiMock.createComplianceDeclaration
      ).not.toHaveBeenCalled()
    }
  )

  async function expectForbiddenForUnenrolledAccess(
    requestOptions,
    { expectedStatusCode = statusCodes.forbidden } = {}
  ) {
    const { result, statusCode } = await injectAuthed(
      server,
      requestOptions,
      authHeaders
    )

    expect(statusCode).toBe(expectedStatusCode)
    expect(result).toEqual(
      expect.stringContaining(
        'You do not have permission to access this page | Report packaging data'
      )
    )
    expect(getOrganisationMock).not.toHaveBeenCalled()
    expect(
      wasteObligationsApiMock.createComplianceDeclaration
    ).not.toHaveBeenCalled()
  }

  test('GET /producer/{organisationId}/compliance/certificate renders page with year', async () => {
    const { load } = await import('cheerio')
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    const $ = load(result)
    const heading = $('[data-testid="app-heading-title"]').text().trim()
    expect($('title').text()).toContain(`${heading} |`)
    expect(result).toEqual(
      expect.stringContaining(
        `About your ${currentYear} certificate of compliance |`
      )
    )
    expect(result).toEqual(expect.stringContaining(String(currentYear)))
    expect(result).toEqual(expect.stringContaining('You must:'))
    expect(result).toEqual(
      expect.stringContaining('check your organisation details')
    )
    expect(result).toEqual(
      expect.stringContaining('How to submit your certificate')
    )

    const mainOpenIndex = result.indexOf('id="main-content"')
    const phaseBannerIndex = result.indexOf('govuk-phase-banner')
    expect(mainOpenIndex).toBeGreaterThan(-1)
    expect(phaseBannerIndex).toBeGreaterThan(-1)
    expect(phaseBannerIndex).toBeLessThan(mainOpenIndex)
    expect(result).toEqual(expect.stringContaining('role="region"'))
    expect(result).toEqual(expect.stringContaining('aria-label="Beta banner"'))
    expect(result).toEqual(expect.stringContaining('aria-label="Back"'))
    expect(result).toEqual(expect.stringContaining('class="govuk-back-link"'))
  })

  test('prefixes producer certificate continue link for a reverse proxy', async () => {
    const forwardedPrefix = '/manage-recycling-obligations'
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`,
        headers: {
          'x-forwarded-prefix': forwardedPrefix
        }
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toEqual(
      expect.stringContaining(
        `href="/manage-recycling-obligations/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}"`
      )
    )
    expect(getNonPrefixedServiceLinkHrefs(result, forwardedPrefix)).toEqual([])
  })

  test('prefixes the producer certificate view-submission link for a reverse proxy', async () => {
    const complianceDeclarationId = '6830b9d4c7e21f5a8d3e64b2'
    const forwardedPrefix = '/manage-recycling-obligations'
    wasteObligationsApiMock.getComplianceDeclarations.mockResolvedValueOnce({
      complianceDeclarations: [
        buildComplianceDeclaration(organisationId, currentYear, {
          id: complianceDeclarationId,
          status: 'Submitted'
        })
      ]
    })

    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`,
        headers: {
          'x-forwarded-prefix': forwardedPrefix
        }
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toEqual(
      expect.stringContaining(
        `href="/manage-recycling-obligations/producer/${organisationId}/compliance/certificate/${complianceDeclarationId}/success"`
      )
    )
    expect(getNonPrefixedServiceLinkHrefs(result, forwardedPrefix)).toEqual([])
  })

  test('GET /producer/{organisationId}/compliance/certificate renders default regulator email', async () => {
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toEqual(
      expect.stringContaining('packagingproducers@environment-agency.gov.uk')
    )
    expect(result).toEqual(
      expect.stringContaining(
        'mailto:packagingproducers@environment-agency.gov.uk'
      )
    )
  })

  test('GET /cso/{schemeId}/compliance/statement renders page with year', async () => {
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/cso/${schemeId}/compliance/statement?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toEqual(
      expect.stringContaining(
        `About your ${currentYear} statement of compliance |`
      )
    )
    expect(result).toEqual(expect.stringContaining(String(currentYear)))
    expect(result).toEqual(
      expect.stringContaining('Compliance schemes must comply with')
    )
    expect(result).toEqual(
      expect.stringContaining(
        'complied with all other regulation 43 requirements'
      )
    )
    expect(result).toEqual(
      expect.stringContaining('How to submit your statement')
    )
  })

  test('GET /cso/{schemeId}/compliance/statement defaults regulator email to England', async () => {
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/cso/${schemeId}/compliance/statement?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toEqual(
      expect.stringContaining('packagingproducers@environment-agency.gov.uk')
    )
  })

  test('GET /producer/{organisationId}/compliance/certificate uses businessCountry from organisation API', async () => {
    getOrganisationMock.mockResolvedValue({ businessCountry: 'GB-SCT' })

    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toEqual(
      expect.stringContaining('producer.responsibility@sepa.org.uk')
    )
  })

  test('GET /producer/{organisationId}/compliance/certificate loads organisation details', async () => {
    const { statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`,
        headers: {
          'x-cdp-request-id': 'trace-abc-123'
        }
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(getOrganisationMock).toHaveBeenCalledWith(organisationId)
  })

  test('GET /producer/{organisationId}/compliance/certificate returns 500 when organisation lookup fails', async () => {
    getOrganisationMock.mockRejectedValueOnce(new Error('service unavailable'))

    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.internalServerError)
    expect(getOrganisationMock).toHaveBeenCalledWith(organisationId)
    expect(result).toEqual(
      expect.stringContaining(
        'Sorry, there is a problem with the service | Report packaging data'
      )
    )
  })

  const declarationId = '6830b9d4c7e21f5a8d3e64b2'
  const csocReadPages = [
    [
      'About your certificate',
      `/producer/${organisationId}/compliance/certificate`,
      ['organisation', 'declarations']
    ],
    [
      'Check and submit your certificate',
      `/producer/${organisationId}/compliance/certificate/submit`,
      ['organisation', 'declarations', 'obligations']
    ],
    [
      'You have submitted (certificate)',
      `/producer/${organisationId}/compliance/certificate/${declarationId}/success`,
      ['declaration']
    ],
    [
      'View a submitted certificate',
      `/producer/${organisationId}/compliance/certificate/${declarationId}`,
      ['declaration']
    ],
    [
      'About your statement',
      `/cso/${schemeId}/compliance/statement`,
      ['organisation', 'declarations']
    ],
    [
      'Check and submit your statement',
      `/cso/${schemeId}/compliance/statement/submit`,
      ['organisation', 'declarations', 'obligations']
    ],
    [
      'You have submitted (statement)',
      `/cso/${schemeId}/compliance/statement/${declarationId}/success`,
      ['declaration']
    ],
    [
      'View a submitted statement',
      `/cso/${schemeId}/compliance/statement/${declarationId}`,
      ['declaration']
    ]
  ]
  const csocReadMocks = () => ({
    organisation: getOrganisationMock,
    declarations: wasteObligationsApiMock.getComplianceDeclarations,
    obligations: wasteObligationsApiMock.getOrganisationObligations,
    declaration: wasteObligationsApiMock.getComplianceDeclaration
  })

  describe.each(csocReadPages)(
    '%s when an API read fails',
    (_name, url, apis) => {
      test.each(
        apis.flatMap((api) =>
          serverErrorCases.map(([kind, error]) => [api, kind, error])
        )
      )(
        'shows the service error page when the %s read fails with %s',
        async (api, _kind, error) => {
          csocReadMocks()[api].mockRejectedValue(error())

          const { load } = await import('cheerio')
          const { result, statusCode } = await injectAuthed(
            server,
            { method: 'GET', url: `${url}?year=${currentYear}` },
            authHeaders
          )

          expect(statusCode).toBe(statusCodes.internalServerError)
          const $ = load(result)
          expect($('[data-testid="app-heading-title"]').text().trim()).toBe(
            'Sorry, there is a problem with the service'
          )
          expect(
            $('#main-content .govuk-grid-column-two-thirds a').attr('href')
          ).toBe(`${config.get('eprPackaging.homeUrl')}?lang=en`)
        }
      )
    }
  )

  test('GET /producer/{organisationId}/compliance/certificate returns 404 when organisation is not found', async () => {
    getOrganisationMock.mockRejectedValueOnce(
      ApiError.from({
        message: 'not found',
        status: statusCodes.notFound,
        body: { title: 'Not Found', detail: 'missing' }
      })
    )

    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.notFound)
    expect(result).toEqual(
      expect.stringContaining('Page not found | Report packaging data')
    )
  })

  test('GET /producer/{organisationId}/compliance/certificate returns 404 when user lacks organisation access', async () => {
    await expectForbiddenForUnenrolledAccess({
      method: 'GET',
      url: `/producer/${unauthorisedOrganisationId}/compliance/certificate?year=${currentYear}`
    })
  })

  test('GET /cso/{schemeId}/compliance/statement returns 404 when user lacks scheme access', async () => {
    await expectForbiddenForUnenrolledAccess({
      method: 'GET',
      url: `/cso/${unauthorisedSchemeId}/compliance/statement?year=${currentYear}`
    })
  })

  test('GET /producer/{organisationId}/compliance/certificate/submit returns 404 when user lacks organisation access', async () => {
    await expectForbiddenForUnenrolledAccess({
      method: 'GET',
      url: `/producer/${unauthorisedOrganisationId}/compliance/certificate/submit?year=${currentYear}`
    })
  })

  test('GET /producer/{organisationId}/compliance/certificate/{complianceDeclarationId}/success returns 404 when user lacks organisation access', async () => {
    await expectForbiddenForUnenrolledAccess({
      method: 'GET',
      url: `/producer/${unauthorisedOrganisationId}/compliance/certificate/6830b9d4c7e21f5a8d3e64b2/success`
    })
  })

  test('POST /producer/{organisationId}/compliance/certificate/submit returns 403 without CSRF token when user lacks organisation access', async () => {
    await expectForbiddenForUnenrolledAccess(
      {
        method: 'POST',
        url: `/producer/${unauthorisedOrganisationId}/compliance/certificate/submit?year=${currentYear}`,
        payload: { fullName: 'Jane Doe' }
      },
      { expectedStatusCode: statusCodes.forbidden }
    )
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

    test('GET /producer/{organisationId}/compliance/certificate returns 403 for basic users', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`
        },
        basicUserAuthHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(result).toEqual(
        expect.stringContaining(
          'You do not have permission to access this page | Report packaging data'
        )
      )
    })

    test('GET /producer/{organisationId}/compliance/certificate/submit returns 403 for basic users', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`
        },
        basicUserAuthHeaders
      )

      expect(statusCode).toBe(statusCodes.forbidden)
      expect(result).toEqual(
        expect.stringContaining(
          'You do not have permission to access this page | Report packaging data'
        )
      )
    })

    test('GET /producer/{organisationId}/compliance/certificate/{complianceDeclarationId} allows basic users to view submitted CSoC', async () => {
      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/compliance/certificate/6830b9d4c7e21f5a8d3e64b2`
        },
        basicUserAuthHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
    })
  })

  test('GET /producer/{organisationId}/compliance/certificate returns 400 when organisationId is invalid', async () => {
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/%20/compliance/certificate?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.badRequest)
    expect(result).toEqual(expect.stringContaining('Page not found'))
    expect(getOrganisationMock).not.toHaveBeenCalled()
  })

  test('GET /producer/{organisationId}/compliance/certificate returns 400 when year is missing', async () => {
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.badRequest)
    expect(result).toEqual(expect.stringContaining('Page not found'))
    expect(getOrganisationMock).not.toHaveBeenCalled()
  })

  test('GET /cso/{schemeId}/compliance/statement returns 400 when year is out of range', async () => {
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/cso/${schemeId}/compliance/statement?year=1900`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.badRequest)
    expect(result).toEqual(expect.stringContaining('Page not found'))
    expect(getOrganisationMock).not.toHaveBeenCalled()
  })

  test('GET /producer/{organisationId}/compliance/certificate returns the page not found page in Welsh when lang=cy', async () => {
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?lang=cy`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.badRequest)
    expect(result).toEqual(
      expect.stringContaining('Heb ddod o hyd i’r dudalen')
    )
    expect(result).toEqual(
      expect.stringContaining(
        'Os oeddech chi wedi teipio’r cyfeiriad gwe, gwnewch yn siŵr ei fod yn gywir.'
      )
    )
    expect(getOrganisationMock).not.toHaveBeenCalled()
  })

  test('GET /producer/{organisationId}/compliance/certificate/submit back link returns to previous page', async () => {
    const certificatePage = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`
      },
      authHeaders
    )

    expect(certificatePage.statusCode).toBe(statusCodes.ok)

    const submitPage = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`,
        headers: {
          ...mergeCookieHeaders(
            cookieHeadersFromResponse(certificatePage),
            authHeaders
          )
        }
      },
      {}
    )

    expect(submitPage.statusCode).toBe(statusCodes.ok)
    expect(submitPage.result).toEqual(
      expect.stringContaining(
        `href="/producer/${organisationId}/compliance/certificate?year=${currentYear}"`
      )
    )
  })

  test('back link does not loop after returning from certificate submit to certificate', async () => {
    const entryReferer =
      'https://localhost:7084/report-data/manage-your-recycling-obligations'

    const certificatePage = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`,
        headers: {
          referer: entryReferer
        }
      },
      authHeaders
    )

    expect(certificatePage.statusCode).toBe(statusCodes.ok)

    const sessionHeaders = mergeCookieHeaders(
      cookieHeadersFromResponse(certificatePage),
      authHeaders
    )

    const submitPage = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`,
        headers: sessionHeaders
      },
      {}
    )

    expect(submitPage.statusCode).toBe(statusCodes.ok)
    expect(submitPage.result).toEqual(
      expect.stringContaining(
        `href="/producer/${organisationId}/compliance/certificate?year=${currentYear}"`
      )
    )

    const returnedCertificatePage = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate?year=${currentYear}`,
        headers: {
          ...mergeCookieHeaders(
            cookieHeadersFromResponse(submitPage),
            sessionHeaders
          ),
          referer: `http://localhost:8010/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`
        }
      },
      {}
    )

    expect(returnedCertificatePage.statusCode).toBe(statusCodes.ok)
    // The Continue button legitimately links to the submit page, so only the
    // back link is checked for a loop.
    const backLink = /<a\b[^>]*govuk-back-link[^>]*>/.exec(
      returnedCertificatePage.result
    )?.[0]

    expect(backLink).toContain(`href="${entryReferer}?lang=en"`)
    expect(backLink).not.toContain('/certificate/submit')
  })

  test('GET /producer/{organisationId}/compliance/certificate/submit renders submit page with year', async () => {
    getOrganisationMock.mockResolvedValue({
      ...buildCertificateSubmitRedisPayload(organisationId, currentYear)
        .organisation,
      businessCountry: 'GB-ENG',
      name: 'Petrie and Tew Limited',
      address: {
        addressLine1: 'Pikash Lane',
        town: 'Keynsham',
        postcode: 'BS31 1TP'
      }
    })

    const { load } = await import('cheerio')
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    const $ = load(result)
    expect($('title').text()).toContain(
      'Check and submit your certificate of compliance |'
    )
    expect($('title').text()).not.toContain(String(currentYear))
    expect($('[data-testid="app-heading-title"]').text().trim()).toBe(
      `Check and submit your ${currentYear} certificate of compliance`
    )
    expect(result).toEqual(expect.stringContaining('id="csrf-crumb"'))
    expect(result).toEqual(
      expect.stringContaining(`name="${CSRF_COOKIE_NAME}"`)
    )
    await expectOrganisationDetailsHeading(result)
    expect(result).toEqual(
      expect.stringContaining(
        `Check and submit your ${currentYear} certificate of compliance`
      )
    )
    expect(result).toEqual(expect.stringContaining('Petrie and Tew Limited'))
    await expectNumbersSpokenCharacterByCharacter(result)
    expect(result).not.toEqual(
      expect.stringContaining('Recycling obligations have been met')
    )
  })

  test('GET /producer/{organisationId}/compliance/certificate/submit shows not met when obligations API returns NotMet', async () => {
    getOrganisationMock.mockResolvedValue({
      ...buildCertificateSubmitRedisPayload(organisationId, currentYear)
        .organisation,
      businessCountry: 'GB-ENG',
      name: 'Petrie and Tew Limited',
      address: {
        addressLine1: 'Pikash Lane',
        town: 'Keynsham',
        postcode: 'BS31 1TP'
      }
    })

    wasteObligationsApiMock.getOrganisationObligations.mockResolvedValueOnce({
      obligations: [
        {
          material: 'Wood',
          recyclingTarget: 0.5,
          tonnages: {
            material: 100,
            awaitingAcceptance: 0,
            accepted: 0,
            outstanding: 100,
            obligated: 80
          },
          status: 'NotMet'
        }
      ]
    })

    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toEqual(expect.stringContaining('Not met'))
    expect(result).not.toEqual(
      expect.stringContaining('Recycling obligations have not been met')
    )
  })

  test('POST /producer/{organisationId}/compliance/certificate/submit returns 403 without CSRF token', async () => {
    const { statusCode } = await injectAuthed(
      server,
      {
        method: 'POST',
        url: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`,
        payload: { fullName: 'Jane Doe' }
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.forbidden)
  })

  describe('the year kept in the session', () => {
    const submitPath = `/producer/${organisationId}/compliance/certificate/submit`
    const otherYear = currentYear - 1

    test('the submit page carries its year in the form', async () => {
      const { result } = await injectAuthed(
        server,
        { method: 'GET', url: `${submitPath}?year=${currentYear}` },
        authHeaders
      )

      expect(result).toContain(
        `<input type="hidden" name="year" value="${currentYear}">`
      )
    })

    test('a page opened without a year in the address shows the year kept from the last page', async () => {
      const arrived = await injectAuthed(
        server,
        { method: 'GET', url: `${submitPath}?year=${currentYear}` },
        authHeaders
      )
      const sessionHeaders = mergeCookieHeaders(
        cookieHeadersFromResponse(arrived),
        authHeaders
      )

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: submitPath },
        sessionHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain(
        `<input type="hidden" name="year" value="${currentYear}">`
      )
    })

    test('an unknown language is ignored, so the language in use stays and the links back to Packaging ask for it', async () => {
      const inWelsh = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `${submitPath}?year=${currentYear}&lang=cy`
        },
        authHeaders
      )
      expect(inWelsh.result).toContain('/report-data?lang=cy')

      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${submitPath}?lang=fr` },
        mergeCookieHeaders(cookieHeadersFromResponse(inWelsh), authHeaders)
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('<html lang="cy"')
      expect(result).toContain('/report-data?lang=cy')
      expect(result).not.toContain('/report-data?lang=en')
    })

    test('submitting acts on the year the page showed when another tab has since chosen a different year', async () => {
      const shown = await injectAuthed(
        server,
        { method: 'GET', url: `${submitPath}?year=${currentYear}` },
        authHeaders
      )
      const otherTab = await injectAuthed(
        server,
        { method: 'GET', url: `${submitPath}?year=${otherYear}` },
        mergeCookieHeaders(cookieHeadersFromResponse(shown), authHeaders)
      )
      const sessionHeaders = mergeCookieHeaders(
        cookieHeadersFromResponse(otherTab),
        cookieHeadersFromResponse(shown),
        authHeaders
      )

      const { statusCode } = await injectAuthed(
        server,
        {
          method: 'POST',
          url: submitPath,
          payload: {
            fullName: 'Jane Doe',
            year: String(currentYear),
            [CSRF_COOKIE_NAME]: extractCrumbFromHtml(shown.result)
          }
        },
        sessionHeaders
      )

      expect(statusCode).toBe(302)
      expect(
        wasteObligationsApiMock.createComplianceDeclaration
      ).toHaveBeenCalledWith(
        organisationId,
        expect.objectContaining({ obligationYear: currentYear })
      )
    })
  })

  test('POST /producer/{organisationId}/compliance/certificate/submit redirects to certificate success', async () => {
    const { headers, statusCode } = await injectAuthedPostForm(
      server,
      {
        url: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`,
        getUrl: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`,
        payload: { fullName: 'Jane Doe' }
      },
      authHeaders
    )

    expect(statusCode).toBe(302)
    expect(headers.location).toBe(
      `/producer/${organisationId}/compliance/certificate/6830b9d4c7e21f5a8d3e64b2/success`
    )
    expect(
      wasteObligationsApiMock.createComplianceDeclaration
    ).toHaveBeenCalled()
  })

  test('GET /producer/{organisationId}/compliance/certificate/{complianceDeclarationId} renders submitted certificate', async () => {
    const complianceDeclarationId = '6830b9d4c7e21f5a8d3e64b2'
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate/${complianceDeclarationId}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(
      wasteObligationsApiMock.getComplianceDeclaration
    ).toHaveBeenCalledWith(organisationId, complianceDeclarationId)
    expect(result).toEqual(
      expect.stringContaining(`${currentYear} certificate of compliance`)
    )
    expect(result).toEqual(
      expect.stringContaining(
        'Producer Responsibility Obligations (Packaging and Packaging Waste) Regulations 2024'
      )
    )
    expect(result).toEqual(expect.stringContaining('Recycling obligations met'))
    expect(result).toEqual(expect.stringContaining('Certificate verified by:'))
    expect(result).toEqual(expect.stringContaining('Jane Doe'))
    expect(result).toEqual(
      expect.stringContaining('Return to your recycling obligations')
    )
    expect(result).toEqual(expect.stringContaining('Download as PDF'))
    expect(result).not.toEqual(expect.stringContaining('Print'))
    expect(result).toEqual(expect.stringContaining('data-compliance-print'))
    expect(result).toEqual(
      expect.stringContaining('data-document-type="Certificate"')
    )
    expect(result).toEqual(expect.stringContaining('Test User'))
    await expectNumbersSpokenCharacterByCharacter(result)
    await expectOrganisationDetailsHeading(result)
  })

  test('GET /producer/{organisationId}/compliance/certificate/{complianceDeclarationId} names the organisation details in Welsh', async () => {
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate/6830b9d4c7e21f5a8d3e64b2?lang=cy`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    await expectNumbersSpokenCharacterByCharacter(result)
    await expectOrganisationDetailsHeading(result, 'Manylion y sefydliad')
  })

  test.each([
    [
      'certificate',
      `/producer/${organisationId}/compliance/certificate`,
      'Tystysgrif cydymffurfio'
    ],
    [
      'statement',
      `/cso/${schemeId}/compliance/statement`,
      'Datganiad cydymffurfio'
    ]
  ])(
    'starts the Welsh %s view heading and tab title with a capital letter',
    async (_document, path, name) => {
      const { load } = await import('cheerio')
      const { result, statusCode } = await injectAuthed(
        server,
        { method: 'GET', url: `${path}/6830b9d4c7e21f5a8d3e64b2?lang=cy` },
        authHeaders
      )
      const $ = load(result)

      expect(statusCode).toBe(statusCodes.ok)
      expect($('h1').text().trim()).toContain(`${name} ar gyfer ${currentYear}`)
      expect($('title').text().trim()).toMatch(
        new RegExp(`^${name} ar gyfer ${currentYear} `)
      )
    }
  )

  test('GET /producer/{organisationId}/compliance/certificate/{complianceDeclarationId} returns 404 when declaration is Cancelled', async () => {
    const complianceDeclarationId = '6830b9d4c7e21f5a8d3e64b2'
    wasteObligationsApiMock.getComplianceDeclaration.mockResolvedValue(
      buildComplianceDeclaration(organisationId, 2026, {
        id: complianceDeclarationId,
        status: 'Cancelled'
      })
    )

    const { statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate/${complianceDeclarationId}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.notFound)
    expect(
      wasteObligationsApiMock.getComplianceDeclaration
    ).toHaveBeenCalledWith(organisationId, complianceDeclarationId)
  })

  test('GET /producer/{organisationId}/compliance/certificate/{complianceDeclarationId}/success shows confirmation from compliance declaration API', async () => {
    const complianceDeclarationId = '6830b9d4c7e21f5a8d3e64b2'
    const { load } = await import('cheerio')
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate/${complianceDeclarationId}/success`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    const $ = load(result)
    expect($('title').text()).toContain('Certificate of compliance submitted |')
    expect(
      wasteObligationsApiMock.getComplianceDeclaration
    ).toHaveBeenCalledWith(organisationId, complianceDeclarationId)
    expect(result).toEqual(
      expect.stringContaining(
        `We have sent a confirmation email to: ${MOCK_AUTH_USER_EMAIL}.`
      )
    )
    expect(result).toEqual(
      expect.stringContaining('Manage your recycling obligations')
    )
    expect(result).toEqual(expect.stringContaining('They will also update'))
    expect(result).toEqual(expect.stringContaining('the public register'))
    expect(result).not.toEqual(
      expect.stringContaining('to show that you have:')
    )
    expect(result).not.toEqual(
      expect.stringContaining('met your recycling obligations')
    )
    expect(result).not.toEqual(
      expect.stringContaining('not met your recycling obligations')
    )
    expect(result).not.toEqual(
      expect.stringContaining('submitted your certificate of compliance')
    )
    expect(result).not.toEqual(expect.stringContaining('submitter@example.com'))
    expect(result).toEqual(expect.stringContaining('View your certificate'))
    expect(result).toEqual(
      expect.stringContaining('aria-label="Return to recycling obligations"')
    )
    expect(result).not.toEqual(
      expect.stringContaining('compliance.certificateSuccess.returnLink')
    )
    expect(result).toEqual(
      expect.stringContaining(
        `/producer/${organisationId}/compliance/certificate/${complianceDeclarationId}`
      )
    )
    expect(result).toEqual(
      expect.stringContaining('aria-labelledby="public-register-lead"')
    )
    expect(result).toEqual(
      expect.stringContaining('govuk-link--opens-in-new-window')
    )
  })

  test('GET /producer/{organisationId}/compliance/certificate/{complianceDeclarationId}/success shows not met obligations text when declaration is NotMet', async () => {
    const complianceDeclarationId = '6830b9d4c7e21f5a8d3e64b2'
    const { load } = await import('cheerio')

    wasteObligationsApiMock.getComplianceDeclaration.mockResolvedValue(
      buildComplianceDeclaration(organisationId, 2026, {
        id: complianceDeclarationId,
        obligationStatus: 'NotMet'
      })
    )

    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate/${complianceDeclarationId}/success`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    const $ = load(result)
    expect($('[aria-labelledby="public-register-lead"] li')).toHaveLength(0)
    expect(result).toEqual(expect.stringContaining('They will also update'))
    expect(result).toEqual(expect.stringContaining('the public register'))
    expect(result).not.toEqual(
      expect.stringContaining('not met your recycling obligations')
    )
    expect(result).not.toEqual(
      expect.stringContaining('submitted your certificate of compliance')
    )
  })

  test('POST /producer/{organisationId}/compliance/certificate/submit uses not_met when obligations API returns NotMet', async () => {
    redisStore.set(
      certificateSubmitCacheKey(organisationId, '2025'),
      JSON.stringify(
        buildCertificateSubmitRedisPayload(organisationId, 2025, {
          obligations: [
            {
              material: 'Wood',
              recyclingTarget: 0.5,
              tonnages: {
                material: 100,
                awaitingAcceptance: 0,
                accepted: 0,
                outstanding: 100,
                obligated: 80
              },
              status: 'NotMet'
            }
          ],
          obligationStatus: 'NotMet'
        })
      )
    )

    const { headers, statusCode } = await injectAuthedPostForm(
      server,
      {
        url: `/producer/${organisationId}/compliance/certificate/submit?year=2025`,
        getUrl: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`,
        payload: { fullName: 'Jane Doe' }
      },
      authHeaders
    )

    expect(statusCode).toBe(302)
    expect(headers.location).toBe(
      `/producer/${organisationId}/compliance/certificate/6830b9d4c7e21f5a8d3e64b2/success`
    )
  })

  test('GET /producer/{organisationId}/compliance/certificate/submit redirects when declaration already submitted', async () => {
    const complianceDeclarationId = '6830b9d4c7e21f5a8d3e64b2'
    wasteObligationsApiMock.getComplianceDeclarations.mockResolvedValue({
      complianceDeclarations: [
        buildComplianceDeclaration(organisationId, currentYear, {
          id: complianceDeclarationId,
          status: 'Submitted'
        })
      ]
    })

    const { headers, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(302)
    expect(headers.location).toBe(
      `/producer/${organisationId}/compliance/certificate/${complianceDeclarationId}`
    )
  })

  test('POST /producer/{organisationId}/compliance/certificate/submit returns 400 when cache payload missing', async () => {
    const submitUrl = `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`
    const formPage = await injectAuthed(
      server,
      { method: 'GET', url: submitUrl },
      authHeaders
    )
    const csrfToken = extractCrumbFromHtml(formPage.result)
    const postHeaders = mergeCookieHeaders(
      authHeaders,
      cookieHeadersFromResponse(formPage)
    )

    redisStore.delete(
      certificateSubmitCacheKey(organisationId, String(currentYear))
    )

    const { result, statusCode } = await server.inject({
      method: 'POST',
      url: submitUrl,
      payload: { fullName: 'Jane Doe', [CSRF_COOKIE_NAME]: csrfToken },
      headers: postHeaders
    })

    expect(statusCode).toBe(statusCodes.badRequest)
    expect(result).toEqual(expect.stringContaining('Page not found'))
  })

  test.each([
    {
      name: 'missing',
      payload: { fullName: '' },
      message: 'You must enter your full name',
      expectErrorTitle: true,
      expectInputValue: undefined
    },
    {
      name: 'too short',
      payload: { fullName: 'A' },
      message: 'Your name must be more than one character',
      expectErrorTitle: false,
      expectInputValue: undefined
    },
    {
      name: 'too long',
      payload: { fullName: 'x'.repeat(256) },
      message: 'Your name must be fewer than 255 characters',
      expectErrorTitle: false,
      expectInputValue: undefined
    },
    {
      name: 'invalid characters',
      payload: { fullName: 'Jane@Doe' },
      message: 'Your name cannot contain these characters: @, #, $, %, &, <, >',
      expectErrorTitle: false,
      expectInputValue: 'Jane@Doe'
    }
  ])(
    'POST /producer/{organisationId}/compliance/certificate/submit re-renders page when fullName is $name',
    async ({ payload, message, expectErrorTitle, expectInputValue }) => {
      const { load } = await import('cheerio')

      const { result, statusCode } = await injectAuthedPostForm(
        server,
        {
          url: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`,
          getUrl: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`,
          payload
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      const $ = load(result)

      if (expectErrorTitle) {
        expect($('title').text()).toContain(
          'Error: Check and submit your certificate of compliance'
        )
      }

      expect($('.govuk-error-summary__list a').text().trim()).toBe(message)
      expect($('#fullName-error').text().trim()).toBe(`Error: ${message}`)

      if (expectInputValue !== undefined) {
        expect($('#fullName').val()).toBe(expectInputValue)
      }
    }
  )

  test('POST /producer/{organisationId}/compliance/certificate/submit renders service error when obligations API is unavailable', async () => {
    const { load } = await import('cheerio')
    wasteObligationsApiMock.createComplianceDeclaration.mockRejectedValueOnce(
      new ApiError({ status: 503 })
    )

    const { result, statusCode } = await injectAuthedPostForm(
      server,
      {
        url: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`,
        getUrl: `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`,
        payload: { fullName: 'Jane Doe' }
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.internalServerError)
    const $ = load(result)
    expect($('[data-testid="app-heading-title"]').text().trim()).toBe(
      'Sorry, there is a problem with the service'
    )
    expect(
      $('#main-content .govuk-grid-column-two-thirds p').eq(0).text().trim()
    ).toBe('Try again later.')
    expect(
      $('#main-content .govuk-grid-column-two-thirds p')
        .eq(1)
        .text()
        .replace(/\s+/g, ' ')
        .trim()
    ).toBe('Return to the homepage.')
    expect(
      $('#main-content .govuk-grid-column-two-thirds p').eq(1).find('a').text()
    ).toBe('homepage')
    expect(
      $('#main-content .govuk-grid-column-two-thirds p')
        .eq(1)
        .find('a')
        .attr('href')
    ).toBe(`${config.get('eprPackaging.homeUrl')}?lang=en`)
  })

  test('GET /cso/{schemeId}/compliance/statement shows continue when no submission exists', async () => {
    wasteObligationsApiMock.getComplianceDeclarations.mockResolvedValueOnce({
      complianceDeclarations: []
    })

    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/cso/${schemeId}/compliance/statement?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toEqual(
      expect.stringContaining(
        `/cso/${schemeId}/compliance/statement/submit?year=${currentYear}`
      )
    )
  })

  test('prefixes scheme statement continue link for a reverse proxy', async () => {
    const forwardedPrefix = '/manage-recycling-obligations'
    wasteObligationsApiMock.getComplianceDeclarations.mockResolvedValueOnce({
      complianceDeclarations: []
    })

    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/cso/${schemeId}/compliance/statement?year=${currentYear}`,
        headers: {
          'x-forwarded-prefix': forwardedPrefix
        }
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toEqual(
      expect.stringContaining(
        `href="/manage-recycling-obligations/cso/${schemeId}/compliance/statement/submit?year=${currentYear}"`
      )
    )
    expect(getNonPrefixedServiceLinkHrefs(result, forwardedPrefix)).toEqual([])
  })

  test('GET /cso/{schemeId}/compliance/statement/submit renders submit page with year', async () => {
    wasteObligationsApiMock.getComplianceDeclarations.mockResolvedValueOnce({
      complianceDeclarations: []
    })
    getOrganisationMock.mockResolvedValueOnce(
      buildComplianceSchemeOrganisation(schemeId, currentYear)
    )

    const { load } = await import('cheerio')
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/cso/${schemeId}/compliance/statement/submit?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    const $ = load(result)
    expect($('title').text()).toContain(
      'Check and submit your statement of compliance |'
    )
    expect($('title').text()).not.toContain(String(currentYear))
    expect($('[data-testid="app-heading-title"]').text().trim()).toBe(
      `Check and submit your ${currentYear} statement of compliance`
    )
    expect(result).toEqual(expect.stringContaining('id="csrf-crumb"'))
    expect(result).toEqual(
      expect.stringContaining(`name="${CSRF_COOKIE_NAME}"`)
    )
    expect(result).toEqual(
      expect.stringContaining(
        `Check and submit your ${currentYear} statement of compliance`
      )
    )
    expect(result).toEqual(expect.stringContaining('Example Compliance Scheme'))
    expect(result).toEqual(expect.stringContaining('Scheme Operator Ltd'))
    expect(
      $('.govuk-summary-list__value .app-spoken-digits').text().trim()
    ).toBe('1 5 4 9 7 7')
    expect($('.govuk-summary-list__value [aria-hidden="true"]').text()).toBe(
      '154977'
    )
    await expectNumbersSpokenCharacterByCharacter(result)
    await expectOrganisationDetailsHeading(result)
    expect(result).toEqual(expect.stringContaining('1 High Street'))
    expect(result).toEqual(expect.stringContaining('BS1 1AA'))
    expect(result).toEqual(expect.stringContaining('Test User'))
    expect(result).toEqual(expect.stringContaining('Environment Agency'))
    expect(result).toEqual(
      expect.stringContaining('packagingproducers@environment-agency.gov.uk')
    )
    expect(result).toEqual(
      expect.stringContaining(
        'mailto:packagingproducers@environment-agency.gov.uk'
      )
    )
    expect(result).toEqual(
      expect.stringContaining(
        `href="/cso/${schemeId}/obligations?year=${currentYear}"`
      )
    )
    expect(result).toEqual(expect.stringContaining('>Cancel</a>'))
    expect(result).not.toEqual(
      expect.stringContaining('Recycling obligations have been met')
    )
    expect(result).toEqual(expect.stringContaining('target="_blank"'))
    expect(result).toEqual(
      expect.stringContaining(
        'https://www.legislation.gov.uk/ukdsi/2024/9780348264654'
      )
    )
  })

  test('GET /cso/{schemeId}/compliance/statement/submit redirects when declaration already submitted', async () => {
    const complianceDeclarationId = '6830b9d4c7e21f5a8d3e64b2'
    wasteObligationsApiMock.getComplianceDeclarations.mockResolvedValue({
      complianceDeclarations: [
        buildComplianceDeclaration(schemeId, currentYear, {
          id: complianceDeclarationId,
          status: 'Submitted'
        })
      ]
    })

    const { headers, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/cso/${schemeId}/compliance/statement/submit?year=${currentYear}`
      },
      authHeaders
    )

    expect(statusCode).toBe(302)
    expect(headers.location).toBe(
      `/cso/${schemeId}/compliance/statement/${complianceDeclarationId}`
    )
  })

  test.each([
    {
      businessCountry: 'GB-ENG',
      regulatorName: 'Environment Agency',
      regulatorEmail: 'packagingproducers@environment-agency.gov.uk'
    },
    {
      businessCountry: 'GB-SCT',
      regulatorName: 'Scottish Environment Protection Agency',
      regulatorEmail: 'producer.responsibility@sepa.org.uk'
    },
    {
      businessCountry: 'GB-WLS',
      regulatorName: 'Natural Resources Wales',
      regulatorEmail: 'packaging@naturalresourceswales.gov.uk'
    },
    {
      businessCountry: 'GB-NIR',
      regulatorName: 'Northern Ireland Environment Agency',
      regulatorEmail: 'packaging@daera-ni.gov.uk'
    }
  ])(
    'GET /cso/{schemeId}/compliance/statement/submit maps regulator details for $businessCountry',
    async ({ businessCountry, regulatorName, regulatorEmail }) => {
      wasteObligationsApiMock.getComplianceDeclarations.mockResolvedValueOnce({
        complianceDeclarations: []
      })
      getOrganisationMock.mockResolvedValueOnce(
        buildComplianceSchemeOrganisation(schemeId, currentYear, {
          businessCountry
        })
      )

      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/cso/${schemeId}/compliance/statement/submit?year=${currentYear}`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(expect.stringContaining(regulatorName))
      expect(result).toEqual(expect.stringContaining(regulatorEmail))
      expect(result).toEqual(
        expect.stringContaining(`mailto:${regulatorEmail}`)
      )
    }
  )

  test('GET /cso/{schemeId}/compliance/statement/submit returns 404 when user lacks scheme access', async () => {
    await expectForbiddenForUnenrolledAccess({
      method: 'GET',
      url: `/cso/${unauthorisedSchemeId}/compliance/statement/submit?year=${currentYear}`
    })
  })

  test('POST /cso/{schemeId}/compliance/statement/submit returns 403 without CSRF token when user lacks scheme access', async () => {
    await expectForbiddenForUnenrolledAccess(
      {
        method: 'POST',
        url: `/cso/${unauthorisedSchemeId}/compliance/statement/submit?year=${currentYear}`,
        payload: {
          fullName: 'Jane Doe',
          regulation43Compliant: 'yes'
        }
      },
      { expectedStatusCode: statusCodes.forbidden }
    )
  })

  test('POST /cso/{schemeId}/compliance/statement/submit validates regulation 43 selection', async () => {
    getOrganisationMock.mockResolvedValue(
      buildComplianceSchemeOrganisation(schemeId, currentYear)
    )

    const { result, statusCode } = await injectAuthedPostForm(
      server,
      {
        url: `/cso/${schemeId}/compliance/statement/submit?year=${currentYear}`,
        getUrl: `/cso/${schemeId}/compliance/statement/submit?year=${currentYear}`,
        payload: {
          fullName: 'Jane Doe',
          regulation43Compliant: ''
        }
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toContain('You must select')
    expect(result).toContain('yes')
    expect(result).toContain('no')
    expect(result).toContain('to continue')
    expect(
      wasteObligationsApiMock.createComplianceDeclaration
    ).not.toHaveBeenCalled()
  })

  test('POST /cso/{schemeId}/compliance/statement/submit redirects to success page', async () => {
    getOrganisationMock.mockResolvedValue(
      buildComplianceSchemeOrganisation(schemeId, currentYear)
    )

    const { headers, statusCode } = await injectAuthedPostForm(
      server,
      {
        url: `/cso/${schemeId}/compliance/statement/submit?year=${currentYear}`,
        getUrl: `/cso/${schemeId}/compliance/statement/submit?year=${currentYear}`,
        payload: {
          fullName: 'Jane Doe',
          regulation43Compliant: 'yes'
        }
      },
      authHeaders
    )

    expect(statusCode).toBe(302)
    expect(headers.location).toBe(
      `/cso/${schemeId}/compliance/statement/6830b9d4c7e21f5a8d3e64b2/success`
    )
    expect(
      wasteObligationsApiMock.createComplianceDeclaration
    ).toHaveBeenCalledWith(
      schemeId,
      expect.objectContaining({
        isRegulation43Compliant: true,
        submitterName: 'Jane Doe',
        user: expect.objectContaining({ locale: 'en' }),
        organisation: expect.objectContaining({
          complianceSchemeName: 'Example Compliance Scheme',
          registrationType: 'ComplianceScheme',
          schemeOperatorName: 'Scheme Operator Ltd'
        })
      })
    )
  })

  test('POST /cso/{schemeId}/compliance/statement/submit renders service error when obligations API is unavailable', async () => {
    const { load } = await import('cheerio')
    getOrganisationMock.mockResolvedValue(
      buildComplianceSchemeOrganisation(schemeId, currentYear)
    )
    wasteObligationsApiMock.createComplianceDeclaration.mockRejectedValueOnce(
      new ApiError({ status: 503 })
    )

    const { result, statusCode } = await injectAuthedPostForm(
      server,
      {
        url: `/cso/${schemeId}/compliance/statement/submit?year=${currentYear}`,
        getUrl: `/cso/${schemeId}/compliance/statement/submit?year=${currentYear}`,
        payload: {
          fullName: 'Jane Doe',
          regulation43Compliant: 'yes'
        }
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.internalServerError)
    const $ = load(result)
    expect($('[data-testid="app-heading-title"]').text().trim()).toBe(
      'Sorry, there is a problem with the service'
    )
    expect(
      $('#main-content .govuk-grid-column-two-thirds p').eq(0).text().trim()
    ).toBe('Try again later.')
    expect(
      $('#main-content .govuk-grid-column-two-thirds p')
        .eq(1)
        .text()
        .replace(/\s+/g, ' ')
        .trim()
    ).toBe('Return to the homepage.')
    expect(
      $('#main-content .govuk-grid-column-two-thirds p').eq(1).find('a').text()
    ).toBe('homepage')
    expect(
      $('#main-content .govuk-grid-column-two-thirds p')
        .eq(1)
        .find('a')
        .attr('href')
    ).toBe(`${config.get('eprPackaging.homeUrl')}?lang=en`)
  })

  test('GET /cso/{schemeId}/compliance/statement/{complianceDeclarationId}/success renders success page', async () => {
    const complianceDeclarationId = '6830b9d4c7e21f5a8d3e64b2'

    wasteObligationsApiMock.getComplianceDeclaration.mockResolvedValue(
      buildComplianceDeclaration(schemeId, 2026, {
        id: complianceDeclarationId,
        obligationStatus: 'Met',
        isRegulation43Compliant: true
      })
    )

    const { load } = await import('cheerio')
    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/cso/${schemeId}/compliance/statement/${complianceDeclarationId}/success`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    const $ = load(result)
    expect($('title').text()).toContain('Statement of compliance submitted |')
    expect(
      wasteObligationsApiMock.getComplianceDeclaration
    ).toHaveBeenCalledWith(schemeId, complianceDeclarationId)
    expect(result).toEqual(
      expect.stringContaining(
        'You have submitted your 2026 statement of compliance'
      )
    )
    expect(result).toEqual(
      expect.stringContaining(
        `We have sent a confirmation email to: ${MOCK_AUTH_USER_EMAIL}.`
      )
    )
    expect(result).toEqual(expect.stringContaining('They will also update'))
    expect(result).toEqual(expect.stringContaining('the public register'))
    expect(result).not.toEqual(
      expect.stringContaining('complied with regulation 43 requirements')
    )
    expect(result).not.toEqual(
      expect.stringContaining('submitted your statement of compliance')
    )
    expect(result).toEqual(
      expect.stringContaining(COMPLIANCE_SCHEME_PUBLIC_REGISTER_URL)
    )
    expect(result).toEqual(
      expect.stringContaining('Return to recycling obligations')
    )
    expect(result).toEqual(
      expect.stringContaining('aria-label="Return to recycling obligations"')
    )
    expect(result).not.toEqual(
      expect.stringContaining('compliance.statementSuccess.returnLink')
    )
    expect(result).toEqual(expect.stringContaining('View your statement'))
    expect(result).toEqual(
      expect.stringContaining(
        `/cso/${schemeId}/compliance/statement/${complianceDeclarationId}`
      )
    )
    expect(result).toEqual(
      expect.stringContaining('id="what-happens-next-heading"')
    )
    expect(result).toEqual(
      expect.stringContaining('aria-labelledby="regulator-may-ask"')
    )
    expect(result).toEqual(
      expect.stringContaining('govuk-link--opens-in-new-window')
    )
  })

  test('GET /cso/{schemeId}/compliance/statement/{complianceDeclarationId} renders submitted statement', async () => {
    const complianceDeclarationId = '6830b9d4c7e21f5a8d3e64b2'

    wasteObligationsApiMock.getComplianceDeclaration.mockResolvedValue(
      buildComplianceDeclaration(schemeId, 2026, {
        id: complianceDeclarationId,
        complianceSchemeName: 'Example Compliance Scheme',
        schemeOperatorName: 'Scheme Operator Ltd',
        isRegulation43Compliant: true
      })
    )

    const { result, statusCode } = await injectAuthed(
      server,
      {
        method: 'GET',
        url: `/cso/${schemeId}/compliance/statement/${complianceDeclarationId}`
      },
      authHeaders
    )

    expect(statusCode).toBe(statusCodes.ok)
    expect(
      wasteObligationsApiMock.getComplianceDeclaration
    ).toHaveBeenCalledWith(schemeId, complianceDeclarationId)
    expect(result).toEqual(
      expect.stringContaining('2026 statement of compliance')
    )
    expect(result).toEqual(
      expect.stringContaining(
        'Producer Responsibility Obligations (Packaging and Packaging Waste) Regulations 2024'
      )
    )
    expect(result).toEqual(expect.stringContaining('Example Compliance Scheme'))
    expect(result).toEqual(expect.stringContaining('Scheme Operator Ltd'))
    expect(result).toEqual(expect.stringContaining('Compliance status'))
    expect(result).toEqual(
      expect.stringContaining('Compliant with regulation 43 requirements')
    )
    expect(result).toEqual(
      expect.stringContaining(
        'complied with all other regulation 43 requirements'
      )
    )
    expect(result).toEqual(expect.stringContaining('Statement verified by:'))
    expect(result).toEqual(expect.stringContaining('Jane Doe'))
    await expectNumbersSpokenCharacterByCharacter(result)
    await expectOrganisationDetailsHeading(result)
    expect(result).toEqual(
      expect.stringContaining('Return to your recycling obligations')
    )
    expect(result).toEqual(expect.stringContaining('Download as PDF'))
    expect(result).not.toEqual(expect.stringContaining('Print'))
    expect(result).toEqual(expect.stringContaining('data-compliance-print'))
    expect(result).toEqual(
      expect.stringContaining('data-document-type="Statement"')
    )
    expect(result).toEqual(expect.stringContaining('Test User'))
  })

  describe('links back to the recycling obligations', () => {
    const azureManageObligationsUrl = config.get(
      'eprPackaging.manageYourRecyclingObligationsUrl'
    )
    const complianceDeclarationId = '6830b9d4c7e21f5a8d3e64b2'

    function useSchemeDeclaration() {
      wasteObligationsApiMock.getComplianceDeclaration.mockResolvedValue(
        buildComplianceDeclaration(schemeId, currentYear, {
          id: complianceDeclarationId,
          complianceSchemeName: 'Example Compliance Scheme',
          schemeOperatorName: 'Scheme Operator Ltd'
        })
      )
    }

    function useSchemeSubmit() {
      wasteObligationsApiMock.getComplianceDeclarations.mockResolvedValue({
        complianceDeclarations: []
      })
      getOrganisationMock.mockResolvedValue(
        buildComplianceSchemeOrganisation(schemeId, currentYear)
      )
    }

    const pages = [
      {
        page: 'certificate',
        url: () =>
          `/producer/${organisationId}/compliance/certificate/${complianceDeclarationId}`,
        obligationsPath: () =>
          `/producer/${organisationId}/obligations?year=${currentYear}`
      },
      {
        page: 'certificate submitted',
        url: () =>
          `/producer/${organisationId}/compliance/certificate/${complianceDeclarationId}/success`,
        obligationsPath: () =>
          `/producer/${organisationId}/obligations?year=${currentYear}`
      },
      {
        page: 'certificate check and submit',
        url: () =>
          `/producer/${organisationId}/compliance/certificate/submit?year=${currentYear}`,
        obligationsPath: () =>
          `/producer/${organisationId}/obligations?year=${currentYear}`
      },
      {
        page: 'statement',
        setUp: useSchemeDeclaration,
        url: () =>
          `/cso/${schemeId}/compliance/statement/${complianceDeclarationId}`,
        obligationsPath: () =>
          `/cso/${schemeId}/obligations?year=${currentYear}`
      },
      {
        page: 'statement submitted',
        setUp: useSchemeDeclaration,
        url: () =>
          `/cso/${schemeId}/compliance/statement/${complianceDeclarationId}/success`,
        obligationsPath: () =>
          `/cso/${schemeId}/obligations?year=${currentYear}`
      },
      {
        page: 'statement check and submit',
        setUp: useSchemeSubmit,
        url: () =>
          `/cso/${schemeId}/compliance/statement/submit?year=${currentYear}`,
        obligationsPath: () =>
          `/cso/${schemeId}/obligations?year=${currentYear}`
      }
    ]

    test.each(pages)(
      'the $page page links to the Manage Obligations page for its year when it is on',
      async ({ setUp, url, obligationsPath }) => {
        setUp?.()

        const { result, statusCode } = await injectAuthed(
          server,
          { method: 'GET', url: url() },
          authHeaders
        )

        expect(statusCode).toBe(statusCodes.ok)
        expect(result).toEqual(
          expect.stringContaining(`href="${obligationsPath()}"`)
        )
        expect(result).not.toEqual(
          expect.stringContaining(azureManageObligationsUrl)
        )
      }
    )

    test('keeps the Welsh language on the link', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/compliance/certificate/${complianceDeclarationId}?lang=cy`
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toMatch(
        new RegExp(
          `href="/producer/${organisationId}/obligations\\?year=${currentYear}&(amp;)?lang=cy"`
        )
      )
    })

    test('keeps the forwarded prefix on the link', async () => {
      const { result, statusCode } = await injectAuthed(
        server,
        {
          method: 'GET',
          url: `/producer/${organisationId}/compliance/certificate/${complianceDeclarationId}`,
          headers: { 'x-forwarded-prefix': '/manage-recycling-obligations' }
        },
        authHeaders
      )

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toEqual(
        expect.stringContaining(
          `href="/manage-recycling-obligations/producer/${organisationId}/obligations?year=${currentYear}"`
        )
      )
    })
  })
})
