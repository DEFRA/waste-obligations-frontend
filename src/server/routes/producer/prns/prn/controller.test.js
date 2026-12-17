import { afterEach, describe, expect, test, vi } from 'vitest'

import { config } from '#/config/config.js'
import { REGULATION_43_URL } from '#/config/constants.js'
import { setStoredNavigationPreviousUrl } from '#/server/common/helpers/navigation/navigation-history-store.js'
import { getRegulatorDetails } from '#/server/routes/_shared/compliance/regulator.js'
import { currentOrganisation } from '#/server/common/routes/middleware/current-organisation.js'
import { noteUser } from '#/server/common/routes/middleware/approved-user.js'
import * as complianceMiddlewares from '#/server/routes/_shared/compliance/_middlewares/index.js'
import * as producerPrnMiddlewares from '#/server/routes/producer/_middlewares/index.js'
import { prnRouteOptions } from '#/server/routes/_shared/prns/prns-route-options.js'
import { prnRoutes, prnSingleController } from './controller.js'

const organisationId = 'b6f76437-65b6-4ed2-a7d5-c50e9af76201'

describe('prnSingleController', () => {
  test('renders the PRN view with the organisation, PRN and regulator details', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const prn = { id: 'prn-1', number: 'PRN123', status: 'Accepted' }
    const request = {
      params: { organisationId },
      query: { year: 2026 },
      pre: {
        organisation: {
          name: 'Example Operator Ltd',
          businessCountry: 'GB-SCT'
        },
        prn
      }
    }

    const { model } = await prnSingleController.handler(request, h)

    const expectedRegulator = getRegulatorDetails('GB-SCT', 'en')

    expect(h.view).toHaveBeenCalledWith(
      '_shared/prns/views/prn',
      expect.objectContaining({
        organisationId,
        organisationName: 'Example Operator Ltd',
        year: 2026,
        prn,
        backLink: `/producer/${organisationId}/prns?year=2026`,
        regulatorName: expectedRegulator.nameWithArticle,
        regulatorEmail: expectedRegulator.email,
        regulation43Url: REGULATION_43_URL
      })
    )
    expect(model.organisationId).toBe(organisationId)
  })

  test('passes isStatusEditable from the shared PRN status rule', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }

    const awaiting = await prnSingleController.handler(
      {
        params: { organisationId },
        query: { year: 2026 },
        pre: {
          organisation: { name: 'Example Operator Ltd' },
          prn: { id: 'p', status: 'AwaitingAcceptance' }
        }
      },
      h
    )
    expect(awaiting.model.isStatusEditable).toBe(true)

    const accepted = await prnSingleController.handler(
      {
        params: { organisationId },
        query: { year: 2026 },
        pre: {
          organisation: { name: 'Example Operator Ltd' },
          prn: { id: 'p', status: 'Accepted' }
        }
      },
      h
    )
    expect(accepted.model.isStatusEditable).toBe(false)
  })

  test('marks the page as the acceptance confirmation only after a successful accept', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const confirmed = await prnSingleController.handler(
      {
        params: { organisationId },
        query: { year: 2026, confirmed: '1' },
        pre: {
          organisation: { name: 'Example Operator Ltd' },
          prn: { id: 'p', status: 'Accepted', tonnage: 75 }
        }
      },
      h
    )
    expect(confirmed.model.isAcceptanceConfirmation).toBe(true)
    expect(confirmed.model.tonnageInWords).toBe('Seven Five')

    const acceptedView = await prnSingleController.handler(
      {
        params: { organisationId },
        query: { year: 2026 },
        pre: {
          organisation: { name: 'Example Operator Ltd' },
          prn: { id: 'p', status: 'Accepted', tonnage: 75 }
        }
      },
      h
    )
    expect(acceptedView.model.isAcceptanceConfirmation).toBe(false)
    expect(acceptedView.model.isRejectionConfirmation).toBe(false)
  })

  test('marks the page as the rejection confirmation only after a successful reject', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const confirmed = await prnSingleController.handler(
      {
        params: { organisationId },
        query: { year: 2026, confirmed: '1' },
        pre: {
          organisation: { name: 'Example Operator Ltd' },
          prn: { id: 'p', status: 'Rejected' }
        }
      },
      h
    )
    expect(confirmed.model.isRejectionConfirmation).toBe(true)
    expect(confirmed.model.isAcceptanceConfirmation).toBe(false)

    const rejectedView = await prnSingleController.handler(
      {
        params: { organisationId },
        query: { year: 2026 },
        pre: {
          organisation: { name: 'Example Operator Ltd' },
          prn: { id: 'p', status: 'Rejected' }
        }
      },
      h
    )
    expect(rejectedView.model.isRejectionConfirmation).toBe(false)
  })

  test('links the accept button to the choose-year page for a December waste PRN with a year choice', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))

    try {
      const h = { view: vi.fn((_viewName, model) => ({ model })) }
      const request = {
        params: { organisationId, prnId: 'prn-1' },
        query: { year: 2026 },
        headers: {},
        pre: {
          organisation: { name: 'Example Operator Ltd' },
          prn: {
            id: 'prn-1',
            status: 'AwaitingAcceptance',
            obligationYear: 2026,
            decemberWaste: true
          }
        }
      }

      const { model } = await prnSingleController.handler(request, h)

      expect(model.gotoPrnConfirmAccept).toBe(
        `/producer/${organisationId}/prns/prn-1/choose-year?year=2026`
      )
    } finally {
      vi.useRealTimers()
    }
  })

  test('links the accept button to the confirm-accept page, prefixed for a reverse proxy', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const request = {
      params: { organisationId, prnId: 'prn-1' },
      query: { year: 2026 },
      headers: { 'x-forwarded-prefix': '/manage-recycling-obligations' },
      pre: {
        organisation: { name: 'Example Operator Ltd' },
        prn: { id: 'prn-1', status: 'AwaitingAcceptance' }
      }
    }

    const { model } = await prnSingleController.handler(request, h)

    expect(model.gotoPrnConfirmAccept).toBe(
      `/manage-recycling-obligations/producer/${organisationId}/prns/prn-1/confirm-accept?year=2026`
    )
  })

  test('links the reject button to the confirm-reject page, prefixed for a reverse proxy', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const request = {
      params: { organisationId, prnId: 'prn-1' },
      query: { year: 2026 },
      headers: { 'x-forwarded-prefix': '/manage-recycling-obligations' },
      pre: {
        organisation: { name: 'Example Operator Ltd' },
        prn: { id: 'prn-1', status: 'AwaitingAcceptance' }
      }
    }

    const { model } = await prnSingleController.handler(request, h)

    expect(model.gotoPrnConfirmReject).toBe(
      `/manage-recycling-obligations/producer/${organisationId}/prns/prn-1/confirm-reject?year=2026`
    )
  })

  test('links the obligations button to the producer obligations home page, prefixed for a reverse proxy', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const request = {
      params: { organisationId, prnId: 'prn-1' },
      query: { year: 2026 },
      headers: { 'x-forwarded-prefix': '/manage-recycling-obligations' },
      pre: {
        organisation: { name: 'Example Operator Ltd' },
        prn: { id: 'prn-1', status: 'Accepted' }
      }
    }

    const { model } = await prnSingleController.handler(request, h)

    expect(model.obligationsLink).toBe(
      `/manage-recycling-obligations/producer/${organisationId}/obligations?year=2026`
    )
  })

  test('shows the obligations link when the manageObligations feature flag is enabled', async () => {
    const previous = config.get('features.manageObligations')
    config.set('features.manageObligations', true)

    try {
      const h = { view: vi.fn((_viewName, model) => ({ model })) }
      const request = {
        params: { organisationId, prnId: 'prn-1' },
        query: { year: 2026 },
        pre: {
          organisation: { name: 'Example Operator Ltd' },
          prn: { id: 'prn-1', status: 'Accepted' }
        }
      }

      const { model } = await prnSingleController.handler(request, h)

      expect(model.showObligationsLink).toBe(true)
    } finally {
      config.set('features.manageObligations', previous)
    }
  })

  test('hides the obligations link when the manageObligations feature flag is disabled', async () => {
    const previous = config.get('features.manageObligations')
    config.set('features.manageObligations', false)

    try {
      const h = { view: vi.fn((_viewName, model) => ({ model })) }
      const request = {
        params: { organisationId, prnId: 'prn-1' },
        query: { year: 2026 },
        pre: {
          organisation: { name: 'Example Operator Ltd' },
          prn: { id: 'prn-1', status: 'Accepted' }
        }
      }

      const { model } = await prnSingleController.handler(request, h)

      expect(model.showObligationsLink).toBe(false)
    } finally {
      config.set('features.manageObligations', previous)
    }
  })

  test('hides the obligations link when no year is resolved, even if the manageObligations feature flag is enabled', async () => {
    const previous = config.get('features.manageObligations')
    config.set('features.manageObligations', true)

    try {
      const h = { view: vi.fn((_viewName, model) => ({ model })) }
      const request = {
        params: { organisationId, prnId: 'prn-1' },
        query: {},
        pre: {
          organisation: { name: 'Example Operator Ltd' },
          prn: { id: 'prn-1', status: 'Accepted' }
        }
      }

      const { model } = await prnSingleController.handler(request, h)

      expect(model.year).toBeUndefined()
      expect(model.showObligationsLink).toBe(false)
    } finally {
      config.set('features.manageObligations', previous)
    }
  })

  test('uses the PRN obligation year for display, but keeps the browsed query year for the back link', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const prn = { id: 'prn-1', number: 'PRN123', obligationYear: 2024 }
    const request = {
      params: { organisationId },
      query: { year: 2026 },
      pre: { organisation: { name: 'Example Operator Ltd' }, prn }
    }

    const { model } = await prnSingleController.handler(request, h)

    expect(model.year).toBe(2024)
    expect(model.backLink).toBe(`/producer/${organisationId}/prns?year=2026`)
  })

  test.each([
    { query: { year: 2027, confirmed: '1' }, expected: 2027 },
    { query: { year: 2027 }, expected: 2027 },
    { query: {}, expected: 2026 }
  ])(
    'links the obligations button for a rejected note of 2026 opened with $query to $expected',
    async ({ query, expected }) => {
      const h = { view: vi.fn((_viewName, model) => ({ model })) }
      const request = {
        params: { organisationId, prnId: 'prn-1' },
        query,
        pre: {
          organisation: { name: 'Example Operator Ltd' },
          prn: { id: 'prn-1', status: 'Rejected', obligationYear: 2026 }
        }
      }

      const { model } = await prnSingleController.handler(request, h)

      expect(model.year).toBe(2026)
      expect(model.obligationsYear).toBe(expected)
      expect(model.obligationsLink).toBe(
        `/producer/${organisationId}/obligations?year=${expected}`
      )
    }
  )

  test('links the obligations button to the Choose a year page when no year is resolved', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const request = {
      params: { organisationId, prnId: 'prn-1' },
      query: {},
      pre: {
        organisation: { name: 'Example Operator Ltd' },
        prn: { id: 'prn-1', status: 'Rejected' }
      }
    }

    const { model } = await prnSingleController.handler(request, h)

    expect(model.obligationsLink).toBe(
      `/producer/${organisationId}/obligations/choose-year`
    )
  })

  test.each([true, false])(
    'uses the CDP obligations link only when the manageObligations feature flag is %s',
    async (enabled) => {
      const previous = config.get('features.manageObligations')
      config.set('features.manageObligations', enabled)

      try {
        const h = { view: vi.fn((_viewName, model) => ({ model })) }
        const request = {
          params: { organisationId, prnId: 'prn-1' },
          query: {},
          pre: {
            organisation: { name: 'Example Operator Ltd' },
            prn: { id: 'prn-1', status: 'Rejected' }
          }
        }

        const { model } = await prnSingleController.handler(request, h)

        expect(model.obligationsLinkOnCdp).toBe(enabled)
      } finally {
        config.set('features.manageObligations', previous)
      }
    }
  )

  test("links the obligations button to the chosen year, not the note's year", async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const prn = {
      id: 'prn-1',
      number: 'PRN123',
      status: 'Accepted',
      obligationYear: 2024
    }
    const request = {
      params: { organisationId },
      query: { year: 2026 },
      pre: { organisation: { name: 'Example Operator Ltd' }, prn }
    }

    const { model } = await prnSingleController.handler(request, h)

    expect(model.obligationsLink).toBe(
      `/producer/${organisationId}/obligations?year=2026`
    )
  })

  test("keeps the accept-or-reject-more link on the chosen year, not the note's year", async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const prn = {
      id: 'prn-1',
      number: 'PRN123',
      status: 'Accepted',
      obligationYear: 2024
    }
    const request = {
      params: { organisationId },
      query: { year: 2026 },
      pre: { organisation: { name: 'Example Operator Ltd' }, prn }
    }

    const { model } = await prnSingleController.handler(request, h)

    expect(model.acceptOrRejectMoreLink).toBe(
      `/producer/${organisationId}/prns?year=2026`
    )
    expect(model.backLink).toBe(`/producer/${organisationId}/prns?year=2026`)
  })

  test('links the accepted confirmation to the year the note was accepted into, and accept-or-reject-more to the chosen year', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const request = {
      params: { organisationId, prnId: 'prn-1' },
      query: { year: 2026, confirmed: '1' },
      pre: {
        organisation: { name: 'Example Operator Ltd' },
        prn: { id: 'prn-1', status: 'Accepted', obligationYear: 2027 }
      }
    }

    const { model } = await prnSingleController.handler(request, h)

    expect(model.obligationsYear).toBe(2027)
    expect(model.obligationsLink).toBe(
      `/producer/${organisationId}/obligations?year=2027`
    )
    expect(model.acceptOrRejectMoreYear).toBe(2026)
    expect(model.acceptOrRejectMoreLink).toBe(
      `/producer/${organisationId}/prns?year=2026`
    )
  })

  test('sets the back link to the PRNs list page', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const request = {
      params: { organisationId },
      query: { year: 2026 },
      pre: { organisation: { name: 'Example Operator Ltd' }, prn: { id: 'p' } }
    }

    const { model } = await prnSingleController.handler(request, h)

    expect(model.backLink).toBe(`/producer/${organisationId}/prns?year=2026`)
  })

  test('sends the back link to the check-selection page when that is where the user came from', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const yarStore = new Map()
    const request = {
      params: { organisationId, prnId: 'prn-1' },
      path: `/producer/${organisationId}/prns/prn-1`,
      url: { search: '?year=2026' },
      query: { year: 2026 },
      headers: {},
      yar: {
        get: (key) => yarStore.get(key),
        set: (key, value) => yarStore.set(key, value),
        clear: (key) => yarStore.delete(key)
      },
      pre: { organisation: { name: 'Example Operator Ltd' }, prn: { id: 'p' } }
    }

    setStoredNavigationPreviousUrl(
      request,
      `/producer/${organisationId}/prns/check-selection?year=2026`
    )

    const { model } = await prnSingleController.handler(request, h)

    expect(model.backLink).toBe(
      `/producer/${organisationId}/prns/check-selection?year=2026`
    )
  })

  test('prefixes the back link with the X-Forwarded-Prefix from a reverse proxy', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const request = {
      params: { organisationId },
      query: { year: 2026 },
      headers: { 'x-forwarded-prefix': '/manage-recycling-obligations' },
      pre: { organisation: { name: 'Example Operator Ltd' }, prn: { id: 'p' } }
    }

    const { model } = await prnSingleController.handler(request, h)

    expect(model.backLink).toBe(
      `/manage-recycling-obligations/producer/${organisationId}/prns?year=2026`
    )
  })

  test('ignores an invalid X-Forwarded-Prefix header', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const request = {
      params: { organisationId },
      query: { year: 2026 },
      headers: { 'x-forwarded-prefix': '//evil.example/path' },
      pre: { organisation: { name: 'Example Operator Ltd' }, prn: { id: 'p' } }
    }

    const { model } = await prnSingleController.handler(request, h)

    expect(model.backLink).toBe(`/producer/${organisationId}/prns?year=2026`)
  })

  test('falls back to the default regulator when the organisation is missing', async () => {
    const h = { view: vi.fn((_viewName, model) => ({ model })) }
    const prn = { id: 'prn-2', number: 'PRN456', status: 'Rejected' }
    const request = {
      params: { organisationId },
      query: { year: 2025 },
      pre: { prn }
    }

    const { model } = await prnSingleController.handler(request, h)

    const expectedRegulator = getRegulatorDetails(undefined, 'en')

    expect(model.organisationName).toBeUndefined()
    expect(model.regulatorName).toBe(expectedRegulator.nameWithArticle)
    expect(model.regulatorEmail).toBe(expectedRegulator.email)
  })

  test('is configured as a GET route under /producer/{organisationId}/prns/{prnId}', () => {
    expect(prnSingleController.method).toBe('GET')
    expect(prnSingleController.path).toBe(
      '/producer/{organisationId}/prns/{prnId}'
    )
  })

  test('reuses the shared PRN route options', () => {
    expect(prnSingleController.options.validate).toBe(prnRouteOptions.validate)
  })

  test('lets every user who can act on notes view the PRN: currentOrganisation and noteUser before loading the organisation and PRN', () => {
    expect(prnSingleController.options.pre).toEqual([
      currentOrganisation,
      noteUser,
      [
        { ...complianceMiddlewares.organisation, method: expect.any(Function) },
        {
          ...producerPrnMiddlewares.prn,
          method: expect.any(Function),
          failAction: 'ignore'
        }
      ],
      expect.any(Function)
    ])
  })

  test('exports the controller as the only route', () => {
    expect(prnRoutes).toEqual([prnSingleController])
  })
})

describe('obligations link for a year past its deadline', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('goes to the previous year page', async () => {
    const previous = config.get('features.manageObligations')
    config.set('features.manageObligations', true)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))
    const h = { view: vi.fn((_viewName, model) => ({ model })) }

    try {
      const { model } = await prnSingleController.handler(
        {
          params: { organisationId, prnId: 'prn-1' },
          query: { year: 2026 },
          headers: {},
          pre: {
            organisation: { name: 'Example Operator Ltd' },
            prn: { id: 'prn-1', status: 'Accepted', obligationYear: 2026 }
          }
        },
        h
      )

      expect(model.obligationsLink).toBe(
        `/producer/${organisationId}/obligations/previous-year?year=2026`
      )
    } finally {
      config.set('features.manageObligations', previous)
    }
  })
})
