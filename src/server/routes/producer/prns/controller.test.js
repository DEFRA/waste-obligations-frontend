import { describe, expect, test } from 'vitest'

import { currentOrganisation } from '#/server/common/routes/middleware/current-organisation.js'
import { noteUser } from '#/server/common/routes/middleware/approved-user.js'
import * as complianceMiddlewares from '#/server/routes/_shared/compliance/_middlewares/index.js'
import * as producerPrnMiddlewares from '#/server/routes/producer/_middlewares/index.js'
import { prnsRouteOptions } from '#/server/routes/_shared/prns/prns-route-options.js'
import { prnsListPayloadSchema } from '#/server/routes/_shared/prns/schema.js'
import {
  prnsListController,
  prnsListPostController,
  prnsListRoutes,
  prnsSelectionController
} from './controller.js'

// Behaviour is covered once in
// _shared/prns/prns-list-routes.test.js; this file only asserts the
// producer-specific wiring passed to the factory.
describe('producer PRNs list routes', () => {
  test('exports the GET, POST and selection controllers', () => {
    expect(prnsListRoutes).toEqual([
      prnsListController,
      prnsListPostController,
      prnsSelectionController
    ])
    expect(prnsSelectionController.method).toBe('POST')
    expect(prnsSelectionController.path).toBe(
      `${prnsListController.path}/selection`
    )
    expect(prnsSelectionController.options.pre).toEqual(
      prnsListPostController.options.pre
    )
  })

  test('is mounted under /producer/{organisationId}/prns', () => {
    expect(prnsListController.method).toBe('GET')
    expect(prnsListPostController.method).toBe('POST')
    expect(prnsListController.path).toBe('/producer/{organisationId}/prns')
    expect(prnsListPostController.path).toBe(prnsListController.path)
  })

  test('reuses the shared PRNs query validation on GET', () => {
    expect(prnsListController.options.validate).toBe(prnsRouteOptions.validate)
  })

  test('validates the selected PRN payload on POST', () => {
    expect(prnsListPostController.options.validate.params).toBe(
      prnsRouteOptions.validate.params
    )
    expect(prnsListPostController.options.validate.query).toBe(
      prnsRouteOptions.validate.query
    )
    expect(prnsListPostController.options.validate.payload).toBe(
      prnsListPayloadSchema
    )
  })

  test('lets every user who can act on notes view the list: currentOrganisation and noteUser before loading the organisation and PRNs', () => {
    expect(prnsListController.options.pre).toEqual([
      currentOrganisation,
      noteUser,
      [
        { ...complianceMiddlewares.organisation, method: expect.any(Function) },
        {
          ...producerPrnMiddlewares.prns,
          method: expect.any(Function),
          failAction: 'ignore'
        }
      ],
      expect.any(Function)
    ])
  })

  test('lets every user who can act on notes select and accept', () => {
    expect(prnsListPostController.options.pre).toEqual([
      currentOrganisation,
      noteUser,
      [
        { ...complianceMiddlewares.organisation, method: expect.any(Function) },
        {
          ...producerPrnMiddlewares.prns,
          method: expect.any(Function),
          failAction: 'ignore'
        }
      ],
      expect.any(Function)
    ])
  })
})
