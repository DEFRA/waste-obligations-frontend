import { describe, test, expect } from 'vitest'

import {
  buildAcceptRejectPath,
  buildChooseYearHref,
  buildDownloadPrnsPath,
  buildMaterialHref,
  buildOrganisationFields,
  buildPageLinks,
  buildSubmitCertificatePath
} from './page-links.js'

const PREFIX = '/manage-recycling-obligations'
const plainRequest = { headers: {} }
const proxiedRequest = { headers: { 'x-forwarded-prefix': PREFIX } }
const producerContext = {
  isProducer: true,
  pathId: 'org-1',
  obligationYear: 2026
}
const csoContext = {
  isProducer: false,
  pathId: 'scheme-1',
  obligationYear: 2026
}

describe('manage-obligations page links', () => {
  describe('buildAcceptRejectPath', () => {
    test('links to the producer PRN list', () => {
      expect(buildAcceptRejectPath(plainRequest, producerContext)).toContain(
        '/producer/org-1/'
      )
    })

    test('links to the CSO PRN list', () => {
      expect(buildAcceptRejectPath(plainRequest, csoContext)).toContain(
        '/cso/scheme-1/'
      )
    })

    test('adds the forwarded prefix', () => {
      expect(buildAcceptRejectPath(proxiedRequest, producerContext)).toMatch(
        new RegExp(`^${PREFIX}/producer/org-1/`)
      )
    })
  })

  describe('buildSubmitCertificatePath', () => {
    test('links a producer to the certificate for the year', () => {
      expect(buildSubmitCertificatePath(plainRequest, producerContext)).toBe(
        '/producer/org-1/compliance/certificate?year=2026'
      )
    })

    test('links a CSO to the statement for the year', () => {
      expect(buildSubmitCertificatePath(plainRequest, csoContext)).toBe(
        '/cso/scheme-1/compliance/statement?year=2026'
      )
    })

    test('adds the forwarded prefix', () => {
      expect(buildSubmitCertificatePath(proxiedRequest, csoContext)).toBe(
        `${PREFIX}/cso/scheme-1/compliance/statement?year=2026`
      )
    })
  })

  describe('buildPageLinks', () => {
    test('also links to the PRN list, with the forwarded prefix', () => {
      expect(buildPageLinks(proxiedRequest, 'scheme-1', false, 2026)).toEqual({
        acceptRejectPath: `${PREFIX}/cso/scheme-1/prns?year=2026`,
        submitCertificatePath: `${PREFIX}/cso/scheme-1/compliance/statement?year=2026`
      })
    })
  })

  describe('buildOrganisationFields', () => {
    const organisation = { name: 'Best Foods Ltd' }

    test('names the business for a producer', () => {
      expect(buildOrganisationFields(organisation, true)).toEqual({
        organisationName: 'Best Foods Ltd',
        complianceSchemeName: null
      })
    })

    test('names the scheme for a CSO', () => {
      expect(
        buildOrganisationFields(organisation, false, 'Green Trading Name')
      ).toEqual({
        organisationName: null,
        complianceSchemeName: 'Green Trading Name'
      })
    })

    test('tolerates a missing organisation', () => {
      expect(buildOrganisationFields(undefined, true)).toEqual({
        organisationName: undefined,
        complianceSchemeName: null
      })
    })
  })

  describe('buildMaterialHref', () => {
    test('links a material row to its producer calculation page', () => {
      const materialHref = buildMaterialHref(plainRequest, producerContext)

      expect(materialHref({ material: 'Plastic' })).toBe(
        '/producer/org-1/obligations/plastic?year=2026'
      )
    })

    test('links a material row to its CSO calculation page with the prefix', () => {
      const materialHref = buildMaterialHref(proxiedRequest, csoContext)

      expect(materialHref({ material: 'Plastic' })).toBe(
        `${PREFIX}/cso/scheme-1/obligations/plastic?year=2026`
      )
    })

    test('returns undefined for a row with no calculation page', () => {
      const materialHref = buildMaterialHref(plainRequest, producerContext)

      expect(materialHref({ material: 'Not a material' })).toBeUndefined()
    })
  })
})

describe('buildDownloadPrnsPath', () => {
  test('links a producer to its CSV for the year', () => {
    expect(buildDownloadPrnsPath(plainRequest, producerContext)).toBe(
      '/producer/org-1/obligations/prns.csv?year=2026'
    )
  })

  test('links a scheme to its CSV for the year, with the forwarded prefix', () => {
    expect(buildDownloadPrnsPath(proxiedRequest, csoContext)).toBe(
      `${PREFIX}/cso/scheme-1/obligations/prns.csv?year=2026`
    )
  })
})

describe('buildChooseYearHref', () => {
  test("links a producer to its 'Choose a year' page", () => {
    expect(buildChooseYearHref(plainRequest, producerContext)).toBe(
      '/producer/org-1/obligations/choose-year'
    )
  })

  test("links a scheme to its 'Choose a year' page, with the forwarded prefix", () => {
    expect(buildChooseYearHref(proxiedRequest, csoContext)).toBe(
      `${PREFIX}/cso/scheme-1/obligations/choose-year`
    )
  })
})
