import { describe, expect, test } from 'vitest'

import { renderValidationFailAction } from '#/server/common/helpers/validation-fail-action.js'
import { currentOrganisation } from '#/server/common/routes/middleware/current-organisation.js'
import { currentComplianceScheme } from '#/server/routes/_shared/compliance/_middlewares/current-compliance-scheme.js'
import { noteUser } from '#/server/common/routes/middleware/approved-user.js'
import {
  canAcceptOrRejectPrns,
  prnsRouteOptions,
  prnRouteOptions,
  prnsCheckSelectionRouteOptions,
  selectProducerPrns,
  singlePrn,
  selectSchemePrns,
  singleSchemePrn,
  viewProducerPrns,
  viewSchemePrns,
  viewSinglePrn,
  viewSingleSchemePrn
} from './prns-route-options.js'
import {
  prnsParamsSchema,
  prnsQuerySchema,
  yearQuerySchema,
  prnIdParamsSchema
} from './schema.js'

describe('pre-handler chains, open to every user who can act on notes', () => {
  test.each([
    ['viewSinglePrn', viewSinglePrn, currentOrganisation],
    ['viewProducerPrns', viewProducerPrns, currentOrganisation],
    ['singlePrn', singlePrn, currentOrganisation],
    ['selectProducerPrns', selectProducerPrns, currentOrganisation],
    ['viewSingleSchemePrn', viewSingleSchemePrn, currentComplianceScheme],
    ['viewSchemePrns', viewSchemePrns, currentComplianceScheme],
    ['singleSchemePrn', singleSchemePrn, currentComplianceScheme],
    ['selectSchemePrns', selectSchemePrns, currentComplianceScheme]
  ])('%s prepends the access check and noteUser', (_name, chain, access) => {
    const handlerOne = () => {}
    const handlerTwo = () => {}

    expect(chain(handlerOne, handlerTwo)).toEqual([
      access,
      noteUser,
      handlerOne,
      handlerTwo
    ])
  })
})

describe('canAcceptOrRejectPrns', () => {
  test.each([
    ['a user the access check let act on notes', { canActOnNotes: true }, true],
    ['a route without the access result', {}, false]
  ])('is %s -> %s', (_label, pre, expected) => {
    expect(canAcceptOrRejectPrns({ pre })).toBe(expected)
  })
})

describe('prnRouteOptions', () => {
  test('validates params against prnIdParamsSchema and query against yearQuerySchema', () => {
    expect(prnRouteOptions.validate.params).toBe(prnIdParamsSchema)
    expect(prnRouteOptions.validate.query).toBe(yearQuerySchema)
  })

  test('uses renderValidationFailAction for failAction', () => {
    expect(prnRouteOptions.validate.failAction).toBe(renderValidationFailAction)
  })
})

describe('prnsRouteOptions', () => {
  test('validates params against prnsParamsSchema and query against prnsQuerySchema', () => {
    expect(prnsRouteOptions.validate.params).toBe(prnsParamsSchema)
    expect(prnsRouteOptions.validate.query).toBe(prnsQuerySchema)
  })

  test('uses renderValidationFailAction for failAction', () => {
    expect(prnsRouteOptions.validate.failAction).toBe(
      renderValidationFailAction
    )
  })
})

describe('prnsCheckSelectionRouteOptions', () => {
  test('validates params against prnsParamsSchema and query against yearQuerySchema', () => {
    expect(prnsCheckSelectionRouteOptions.validate.params).toBe(
      prnsParamsSchema
    )
    expect(prnsCheckSelectionRouteOptions.validate.query).toBe(yearQuerySchema)
  })

  test('uses renderValidationFailAction for failAction', () => {
    expect(prnsCheckSelectionRouteOptions.validate.failAction).toBe(
      renderValidationFailAction
    )
  })
})
