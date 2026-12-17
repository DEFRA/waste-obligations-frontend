import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { buildPreviousYearRoute } from './previous-year-routes.js'
import { producerObligationsParamsSchema } from './schema.js'

const id = 'b6f76437-65b6-4ed2-a7d5-c50e9af76201'
const submitted = { id: 'decl-1', obligationYear: 2026, status: 'Submitted' }

describe('buildPreviousYearRoute', () => {
  const pre = [vi.fn()]

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function build(isProducer = true) {
    return buildPreviousYearRoute({
      path: '/producer/{organisationId}/obligations/previous-year',
      paramKey: 'organisationId',
      paramsSchema: producerObligationsParamsSchema,
      pre,
      isProducer,
      declarationViewUrl: (orgId, locale, declarationId) =>
        `/view/${orgId}/${locale}/${declarationId}`
    })
  }

  function run(
    controller,
    {
      year = 2026,
      declarations = [submitted],
      headers = {},
      yar = { get: () => null, set: () => {} },
      organisation = { businessCountry: 'GB-ENG' },
      currentComplianceScheme
    } = {}
  ) {
    const h = { view: vi.fn(), redirect: vi.fn((to) => ({ to })) }
    const result = controller.handler(
      {
        params: { organisationId: id },
        query: { year },
        headers,
        yar,
        pre: { declarations, organisation, currentComplianceScheme }
      },
      h
    )
    return { h, result }
  }

  test('is a GET with the given pre handlers and validated params', () => {
    const controller = build()

    expect(controller.method).toBe('GET')
    expect(controller.options.pre).toBe(pre)
    expect(controller.options.validate.params).toBe(
      producerObligationsParamsSchema
    )
  })

  test('renders the page with the three links for a submitted declaration', () => {
    const { h } = run(build(true))
    const [view, model] = h.view.mock.calls[0]

    expect(view).toBe('_shared/obligations/views/previous-year')
    expect(model).toMatchObject({
      year: 2026,
      isProducer: true,
      backLink: `/producer/${id}/obligations/choose-year`,
      declarationHref: `/view/${id}/en/decl-1`,
      downloadPrnsHref: `/producer/${id}/obligations/prns.csv?year=2026`
    })
    expect(model.prnSearchHref).not.toContain('year')
  })

  test('flags the CSoC as submitted when the current year is after the year and it has one', () => {
    const { h } = run(build())

    expect(h.view.mock.calls[0][1].prevYearCsocSubmitted).toBe(true)
  })

  test('treats an accepted declaration as submitted', () => {
    const { h } = run(build(), {
      declarations: [{ ...submitted, status: 'Accepted' }]
    })

    expect(h.view.mock.calls[0][1].prevYearCsocSubmitted).toBe(true)
  })

  test('clears a year chosen earlier, however the page was reached', () => {
    const yar = { get: vi.fn(), set: vi.fn() }

    run(build(true), { yar })

    expect(yar.set).toHaveBeenCalledWith(
      'obligationsChosenYear:organisationId:' + id,
      null
    )
  })

  test('goes back to the scheme Choose a year page for a scheme', () => {
    const { h } = run(build(false))

    expect(h.view.mock.calls[0][1].backLink).toBe(
      `/cso/${id}/obligations/choose-year`
    )
  })

  test.each([
    ['none', []],
    ['cancelled', [{ ...submitted, status: 'Cancelled' }]],
    ['for another year', [{ ...submitted, obligationYear: 2027 }]]
  ])(
    'renders the page without the declaration link when the declaration is %s',
    (_, declarations) => {
      const { h } = run(build(), { declarations })
      const [view, model] = h.view.mock.calls[0]

      expect(h.redirect).not.toHaveBeenCalled()
      expect(view).toBe('_shared/obligations/views/previous-year')
      expect(model.prevYearCsocSubmitted).toBe(false)
      expect(model.declarationHref).toBeUndefined()
      expect(model.downloadPrnsHref).toBe(
        `/producer/${id}/obligations/prns.csv?year=2026`
      )
    }
  )

  test.each([
    ['GB-ENG', 'packagingproducers@environment-agency.gov.uk'],
    ['GB-SCT', 'producer.responsibility@sepa.org.uk'],
    ['GB-WLS', 'packaging@naturalresourceswales.gov.uk'],
    ['GB-NIR', 'packaging@daera-ni.gov.uk']
  ])(
    'gives the email of the regulator for an organisation in %s',
    (businessCountry, email) => {
      const { h } = run(build(), {
        declarations: [],
        organisation: { businessCountry }
      })

      expect(h.view.mock.calls[0][1].regulatorEmail).toBe(email)
    }
  )

  test.each([
    [
      'its nation over the organisation country',
      3,
      'GB-ENG',
      'producer.responsibility@sepa.org.uk'
    ],
    [
      'the organisation country when it has no nation',
      null,
      'GB-WLS',
      'packaging@naturalresourceswales.gov.uk'
    ]
  ])(
    'gives a scheme the regulator of %s',
    (_label, nationId, businessCountry, email) => {
      const { h } = run(build(false), {
        declarations: [],
        organisation: { businessCountry },
        currentComplianceScheme: { scheme: { nationId } }
      })

      expect(h.view.mock.calls[0][1].regulatorEmail).toBe(email)
    }
  )

  test('shows the CSoC as submitted when a cancelled one was resubmitted', () => {
    const { h } = run(build(), {
      declarations: [
        { ...submitted, id: 'old', status: 'Cancelled' },
        submitted
      ]
    })

    expect(h.view.mock.calls[0][1].prevYearCsocSubmitted).toBe(true)
  })
})
