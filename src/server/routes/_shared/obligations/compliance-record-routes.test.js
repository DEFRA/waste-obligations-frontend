import { describe, expect, test, vi } from 'vitest'

import { buildComplianceRecordRoute } from './compliance-record-routes.js'
import { producerObligationsParamsSchema } from './schema.js'

const id = 'b6f76437-65b6-4ed2-a7d5-c50e9af76201'

describe('buildComplianceRecordRoute', () => {
  const pre = [vi.fn()]

  function build(isProducer = true) {
    return buildComplianceRecordRoute({
      path: '/producer/{organisationId}/obligations/compliance-record',
      paramsSchema: producerObligationsParamsSchema,
      pre,
      isProducer,
      paramKey: 'organisationId',
      downloadPrnsPath: (orgId) => `/producer/${orgId}/csv`
    })
  }

  function render(
    controller,
    { businessCountry, lang, nationId, declarations } = {}
  ) {
    const h = { view: vi.fn() }

    controller.handler(
      {
        params: { organisationId: id },
        query: lang ? { lang } : {},
        headers: {},
        yar: { get: () => null, set: () => {} },
        pre: {
          declarations,
          organisation: { id, name: 'Example Ltd', businessCountry },
          currentComplianceScheme: { scheme: { nationId } }
        }
      },
      h
    )

    return h.view.mock.calls[0]
  }

  test('is a GET on the path with the given pre handlers and validated params', () => {
    const controller = build()

    expect(controller.method).toBe('GET')
    expect(controller.path).toBe(
      '/producer/{organisationId}/obligations/compliance-record'
    )
    expect(controller.options.pre).toBe(pre)
    expect(controller.options.validate.params).toBe(
      producerObligationsParamsSchema
    )
  })

  test('renders the previous year page for 2025 for a producer', () => {
    const [view, model] = render(build(true))

    expect(view).toBe('_shared/obligations/views/previous-year')
    expect(model.year).toBe(2025)
    expect(model.isProducer).toBe(true)
  })

  test('links the Download link to the CSV download for the id', () => {
    const [, model] = render(build(true))

    expect(model.downloadPrnsHref).toBe(`/producer/${id}/csv`)
  })

  test("goes back to the producer's 'Choose a year' page", () => {
    const [, model] = render(build(true))

    expect(model.backLink).toBe(`/producer/${id}/obligations/choose-year`)
  })

  test("goes back to the scheme's 'Choose a year' page", () => {
    const [, model] = render(build(false))

    expect(model.backLink).toBe(`/cso/${id}/obligations/choose-year`)
  })

  test('marks the page as the scheme version for a compliance scheme', () => {
    const [, model] = render(build(false))

    expect(model.isProducer).toBe(false)
  })

  test('has no certificate or statement of compliance to link to, as none was submitted in this service', () => {
    const [, model] = render(build(), {
      declarations: [
        { id: 'decl-1', obligationYear: 2025, status: 'Submitted' }
      ]
    })

    expect(model.declarationHref).toBeUndefined()
    expect(model.prevYearCsocSubmitted).toBe(false)
    expect(model.notSubmittedInService).toBe(true)
  })

  test('links to the PRN and PERN search with no year', () => {
    const [, model] = render(build())

    expect(new URL(model.prnSearchHref).searchParams.has('year')).toBe(false)
  })

  test.each([
    ['GB-ENG', 'packagingproducers@environment-agency.gov.uk'],
    ['GB-SCT', 'producer.responsibility@sepa.org.uk'],
    ['GB-WLS', 'packaging@naturalresourceswales.gov.uk'],
    ['GB-NIR', 'packaging@daera-ni.gov.uk'],
    [undefined, 'packagingproducers@environment-agency.gov.uk']
  ])('gives the email of the regulator for %s', (businessCountry, email) => {
    const [, model] = render(build(), { businessCountry })

    expect(model.regulatorEmail).toBe(email)
  })

  test('gives a scheme the regulator of its nation over the organisation country', () => {
    const [, model] = render(build(false), {
      businessCountry: 'GB-ENG',
      nationId: 3
    })

    expect(model.regulatorEmail).toBe('producer.responsibility@sepa.org.uk')
  })
})
