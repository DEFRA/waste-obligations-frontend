import { describe, expect, test } from 'vitest'

import { PRODUCER_RESPONSIBILITY_REGULATIONS_URL } from '#/config/constants.js'
import { buildMaterialCalculationViewModel } from './material-calculation-view-model.js'

function tonnages(material, obligated, extra = {}) {
  return {
    material,
    awaitingAcceptance: 5,
    accepted: 20,
    outstanding: Math.max(obligated - 20, 0),
    obligated,
    ...extra
  }
}

const aluminium = {
  material: 'Aluminium',
  recyclingTarget: 0.62,
  tonnages: tonnages(100, 62),
  status: 'NotMet'
}
const glassRemelt = {
  material: 'GlassRemelt',
  recyclingTarget: 0.76,
  tonnages: tonnages(100, 61),
  status: 'NotMet'
}
const glassRemaining = {
  material: 'Glass',
  recyclingTarget: 0.8,
  tonnages: tonnages(1000, 19),
  status: 'NotMet'
}

function buildRequest({
  userType = 'producer',
  obligations = [aluminium],
  locale,
  businessCountry = 'GB-ENG',
  nationId,
  headers = {}
} = {}) {
  const isProducer = userType === 'producer'

  return {
    params: isProducer
      ? { organisationId: 'org-uuid-1' }
      : { schemeId: 'scheme-uuid-1' },
    query: {},
    headers,
    yar: { get: (key) => (key === 'locale' ? locale : null), set: () => {} },
    pre: {
      organisation: {
        name: isProducer ? 'Best Foods Ltd' : 'Green Operator Ltd',
        businessCountry,
        ...(!isProducer && {
          tradingName: 'Green Trading Name',
          registrations: [
            {
              type: 'COMPLIANCE_SCHEME',
              status: 'REGISTERED',
              registrationYear: 2026
            }
          ]
        })
      },
      currentComplianceScheme: isProducer
        ? undefined
        : { scheme: { name: 'Green Compliance Scheme', nationId } },
      obligations
    }
  }
}

function build(overrides = {}, material = 'aluminium') {
  const request = buildRequest(overrides)

  return buildMaterialCalculationViewModel({
    request,
    userType: overrides.userType ?? 'producer',
    obligationYear: 2026,
    material
  })
}

describe('buildMaterialCalculationViewModel', () => {
  test('names the page for the year and the material', () => {
    const result = build()

    expect(result.title).toBe('Your 2026 recycling obligation for aluminium')
    expect(result.obligationYear).toBe(2026)
    expect(result.materialName).toBe('aluminium')
    expect(result.isGlass).toBe(false)
  })

  test('shows the organisation name for a producer and the trading name for a compliance scheme', () => {
    const producer = build()
    const cso = build({ userType: 'cso' })

    expect(producer.organisationName).toBe('Best Foods Ltd')
    expect(producer.complianceSchemeName).toBeNull()
    expect(cso.organisationName).toBeNull()
    expect(cso.complianceSchemeName).toBe('Green Trading Name')
    expect(cso.complianceSchemeName).not.toBe('Green Operator Ltd')
  })

  test('falls back to the compliance scheme record name when the scheme has no trading name', () => {
    const request = buildRequest({ userType: 'cso' })
    request.pre.organisation.tradingName = null

    const result = buildMaterialCalculationViewModel({
      request,
      userType: 'cso',
      obligationYear: 2026,
      material: 'aluminium'
    })

    expect(result.complianceSchemeName).toBe('Green Compliance Scheme')
  })

  test('falls back to the organisation name when the scheme has no trading name or record name', () => {
    const request = buildRequest({ userType: 'cso' })
    request.pre.organisation.tradingName = null
    request.pre.currentComplianceScheme.scheme.name = ''

    const result = buildMaterialCalculationViewModel({
      request,
      userType: 'cso',
      obligationYear: 2026,
      material: 'aluminium'
    })

    expect(result.complianceSchemeName).toBe('Green Operator Ltd')
  })

  test.each([
    ['GB-ENG', 'Environment Agency'],
    ['GB-SCT', 'Scottish Environment Protection Agency'],
    ['GB-WLS', 'Natural Resources Wales'],
    ['GB-NIR', 'Northern Ireland Environment Agency']
  ])('names the regulator for %s without "The"', (businessCountry, name) => {
    expect(build({ businessCountry }).regulatorName).toBe(name)
  })

  test.each([
    [1, 'Environment Agency'],
    [2, 'Northern Ireland Environment Agency'],
    [3, 'Scottish Environment Protection Agency'],
    [4, 'Natural Resources Wales']
  ])(
    'names the regulator of a compliance scheme from the scheme nation %s, not the operator organisation',
    (nationId, name) => {
      const result = build({
        userType: 'cso',
        businessCountry: 'GB-ENG',
        nationId
      })

      expect(result.regulatorName).toBe(name)
    }
  )

  test('names the operator organisation regulator when the scheme has no nation', () => {
    const result = build({
      userType: 'cso',
      businessCountry: 'GB-WLS',
      nationId: null
    })

    expect(result.regulatorName).toBe('Natural Resources Wales')
  })

  test('names the producer regulator from the organisation country', () => {
    expect(build({ businessCountry: 'GB-SCT' }).regulatorName).toBe(
      'Scottish Environment Protection Agency'
    )
  })

  test('names paper as paper, board or fibre-based composite material', () => {
    const result = build(
      { obligations: [{ ...aluminium, material: 'Paper' }] },
      'paper'
    )

    expect(result.materialName).toBe(
      'paper, board or fibre-based composite material'
    )
  })

  test('shows only the viewed material in the table, with no link and no totals row', () => {
    const result = build({
      obligations: [aluminium, { ...aluminium, material: 'Steel' }]
    })

    expect(result.tableRows).toHaveLength(1)
    expect(result.tableRows[0][0].html).toBe('<strong>Aluminium</strong>')
    expect(result.tableRows[0].map((cell) => cell.text)).toEqual([
      undefined,
      '62',
      '5',
      '20',
      '42',
      undefined
    ])
    expect(result.tableRows[0][5].html).toContain('Not met')
  })

  test('works the written example out from the reported tonnage and the target', () => {
    const result = build({
      obligations: [
        {
          ...aluminium,
          recyclingTarget: 0.62,
          tonnages: tonnages(1234, 765)
        }
      ]
    })

    expect(result.calculation).toEqual({
      type: 'standard',
      regulationsYear: 2024,
      reportedTonnage: '1,234',
      targetPercent: 62,
      obligationTonnage: '765'
    })
  })

  test('has no written example when no tonnage was reported', () => {
    const result = build({
      obligations: [{ ...aluminium, tonnages: tonnages(0, 0) }]
    })

    expect(result.calculation).toBeNull()
  })

  test('links back to the obligations home for the same year, under the forwarded prefix', () => {
    const result = build({
      headers: { 'x-forwarded-prefix': '/manage-recycling-obligations' }
    })
    const cso = build({ userType: 'cso' })

    expect(result.backLink).toBe(
      '/manage-recycling-obligations/producer/org-uuid-1/obligations?year=2026'
    )
    expect(cso.backLink).toBe('/cso/scheme-uuid-1/obligations?year=2026')
  })

  test('uses the configured regulations link', () => {
    expect(build().regulationsUrl).toBe(PRODUCER_RESPONSIBILITY_REGULATIONS_URL)
  })

  test('words the table as the Azure page does, in Welsh', () => {
    const result = build({ locale: 'cy' })

    expect(result.tableRows[0][0].html).toBe('<strong>Alwminiwm</strong>')
    expect(result.tableRows[0][5].html).toContain('Heb ei gyflawni')
  })

  test('uses the Welsh names and title when the user chose Welsh', () => {
    const result = build({ locale: 'cy' })

    expect(result.materialName).toBe('alwminiwm')
    expect(result.title).toBe(
      'Eich rhwymedigaeth ailgylchu 2026 ar gyfer alwminiwm'
    )
  })

  test('shows an empty table and no example when the material has no obligation', () => {
    const result = build({ obligations: [] })

    expect(result.tableRows).toEqual([])
    expect(result.calculation).toBeNull()
  })

  test('copes with an obligations response that is missing', () => {
    const request = buildRequest()
    request.pre.obligations = undefined

    const result = buildMaterialCalculationViewModel({
      request,
      userType: 'producer',
      obligationYear: 2026,
      material: 'aluminium'
    })

    expect(result.tableRows).toEqual([])
    expect(result.calculation).toBeNull()
  })

  test('works out a material with no obligated tonnage as zero', () => {
    const result = build({
      obligations: [
        {
          material: 'Aluminium',
          recyclingTarget: 0.62,
          tonnages: { material: 5, awaitingAcceptance: 0, accepted: 0 },
          status: 'NotMet'
        }
      ]
    })

    expect(result.calculation).toEqual({
      type: 'standard',
      regulationsYear: 2024,
      reportedTonnage: '5',
      targetPercent: 62,
      obligationTonnage: '0'
    })
  })

  test.each([
    ['aluminium', 'Aluminium', 2026, 62],
    ['aluminium', 'Aluminium', 2027, 63],
    ['wood', 'Wood', 2026, 46],
    ['paper', 'Paper', 2028, 81],
    ['plastic', 'Plastic', 2027, 59],
    ['steel', 'Steel', 2030, 85]
  ])(
    'shows the %s target for %i as %i percent',
    (slug, material, year, expected) => {
      const request = buildRequest({
        obligations: [
          {
            material,
            tonnages: tonnages(1000, Math.round(10 * expected)),
            status: 'NotMet'
          }
        ]
      })

      const { calculation } = buildMaterialCalculationViewModel({
        request,
        userType: 'producer',
        obligationYear: year,
        material: slug
      })

      expect(calculation.targetPercent).toBe(expected)
    }
  )

  test('does not use the target the obligations API returns', () => {
    const request = buildRequest({
      obligations: [{ ...aluminium, recyclingTarget: 0.99 }]
    })

    const { calculation } = buildMaterialCalculationViewModel({
      request,
      userType: 'producer',
      obligationYear: 2026,
      material: 'aluminium'
    })

    expect(calculation.targetPercent).toBe(62)
  })

  test('is an error when the year has no target, rather than reusing another year', () => {
    const request = buildRequest({ obligations: [aluminium] })

    expect(() =>
      buildMaterialCalculationViewModel({
        request,
        userType: 'producer',
        obligationYear: 2031,
        material: 'aluminium'
      })
    ).toThrow('No recycling target for material AL in 2031')
  })

  test('shows no error for a year with no target when nothing was reported', () => {
    const request = buildRequest({
      obligations: [{ ...aluminium, tonnages: tonnages(0, 0) }]
    })

    const result = buildMaterialCalculationViewModel({
      request,
      userType: 'producer',
      obligationYear: 2031,
      material: 'aluminium'
    })

    expect(result.calculation).toBeNull()
  })

  describe('glass', () => {
    test('has no example when there is no glass obligation', () => {
      const result = build({ obligations: [aluminium] }, 'glass')

      expect(result.calculation).toBeNull()
      expect(result.tableRows).toHaveLength(3)
    })

    test('has no example when the re-melt obligation is missing', () => {
      const result = build({ obligations: [glassRemaining] }, 'glass')

      expect(result.calculation).toBeNull()
    })

    test('has no example when re-melt has no data yet', () => {
      const result = build(
        {
          obligations: [
            { ...glassRemelt, tonnages: tonnages(0, 0), status: 'NoDataYet' },
            glassRemaining
          ]
        },
        'glass'
      )

      expect(result.calculation).toBeNull()
    })

    test('has no example when remaining glass has no data yet', () => {
      const result = build(
        {
          obligations: [glassRemelt, { ...glassRemaining, status: 'NoDataYet' }]
        },
        'glass'
      )

      expect(result.calculation).toBeNull()
    })

    test('has no example when no glass has been reported', () => {
      const noGlass = [
        { ...glassRemelt, tonnages: tonnages(0, 0) },
        { ...glassRemaining, tonnages: tonnages(0, 0) }
      ]

      expect(build({ obligations: noGlass }, 'glass').calculation).toBeNull()
      expect(
        build({ obligations: [glassRemelt] }, 'glass').calculation
      ).toBeNull()
    })

    const glass = [glassRemelt, glassRemaining]

    test('shows re-melt, remaining glass and totals rows', () => {
      const result = build({ obligations: glass }, 'glass')

      expect(result.isGlass).toBe(true)
      expect(result.materialName).toBe('glass')
      expect(result.tableRows.map((row) => row[0].html)).toEqual([
        '<strong>Glass re-melt</strong>',
        '<strong>Remaining glass</strong>',
        '<strong>Totals</strong>'
      ])
      expect(result.tableRows[2].map((cell) => cell.text)[1]).toBe('80')
    })

    test('works the glass example out from the remaining glass tonnage and both targets', () => {
      const result = build({ obligations: glass }, 'glass')

      expect(result.calculation).toEqual({
        type: 'glass',
        regulationsYear: 2024,
        reportedYear: 2026,
        reportedTonnage: '1,000',
        totalTargetPercent: 76,
        remeltTargetPercent: 76,
        totalObligationTonnage: '80',
        remeltObligationTonnage: '61',
        remainingObligationTonnage: '19'
      })
    })

    test('shows the glass and re-melt targets for the obligation year', () => {
      const request = buildRequest({ obligations: glass })

      const { calculation } = buildMaterialCalculationViewModel({
        request,
        userType: 'producer',
        obligationYear: 2027,
        material: 'glass'
      })

      expect(calculation.totalTargetPercent).toBe(78)
      expect(calculation.remeltTargetPercent).toBe(77)
    })

    test('is an error when the year has no glass target', () => {
      const request = buildRequest({ obligations: glass })

      expect(() =>
        buildMaterialCalculationViewModel({
          request,
          userType: 'producer',
          obligationYear: 2031,
          material: 'glass'
        })
      ).toThrow('No recycling target for material GL in 2031')
    })

    test('shows the obligation year being managed as the year of the reported glass', () => {
      const result = buildMaterialCalculationViewModel({
        request: buildRequest({ obligations: glass }),
        userType: 'producer',
        obligationYear: 2027,
        material: 'glass'
      })

      expect(result.calculation.reportedYear).toBe(2027)
    })
  })
})
