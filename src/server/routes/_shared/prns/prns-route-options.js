import { renderValidationFailAction } from '#/server/common/helpers/validation-fail-action.js'
import { currentOrganisation } from '#/server/common/routes/middleware/current-organisation.js'
import { noteUser } from '#/server/common/routes/middleware/approved-user.js'
import { currentComplianceScheme } from '#/server/routes/_shared/compliance/_middlewares/current-compliance-scheme.js'
import {
  prnsParamsSchema,
  prnsQuerySchema,
  yearQuerySchema,
  prnIdParamsSchema
} from './schema.js'

// Approved, delegated and basic users can all view, accept and reject notes.
// Viewing and acting keep separate chains so the two can differ again. A page
// shows the accept and reject options only when its access check (noteUser)
// let the user act on notes; without that result, they're hidden.
export function canAcceptOrRejectPrns(request) {
  return request.pre?.canActOnNotes === true
}

export function viewSinglePrn(...handlers) {
  return [currentOrganisation, noteUser, ...handlers]
}
export function viewProducerPrns(...handlers) {
  return [currentOrganisation, noteUser, ...handlers]
}
export function singlePrn(...handlers) {
  return [currentOrganisation, noteUser, ...handlers]
}
export function selectProducerPrns(...handlers) {
  return [currentOrganisation, noteUser, ...handlers]
}

// CSO routes carry `{schemeId}` in the path, not `{organisationId}`, so they
// authorise access via the compliance scheme the user operates rather than a
// direct organisation enrolment.
export function viewSingleSchemePrn(...handlers) {
  return [currentComplianceScheme, noteUser, ...handlers]
}
export function viewSchemePrns(...handlers) {
  return [currentComplianceScheme, noteUser, ...handlers]
}
export function singleSchemePrn(...handlers) {
  return [currentComplianceScheme, noteUser, ...handlers]
}
export function selectSchemePrns(...handlers) {
  return [currentComplianceScheme, noteUser, ...handlers]
}
export const prnRouteOptions = {
  validate: {
    params: prnIdParamsSchema,
    query: yearQuerySchema,
    failAction: renderValidationFailAction
  }
}

export const prnsRouteOptions = {
  validate: {
    params: prnsParamsSchema,
    query: prnsQuerySchema,
    failAction: renderValidationFailAction
  }
}

export const prnsCheckSelectionRouteOptions = {
  validate: {
    params: prnsParamsSchema,
    query: yearQuerySchema,
    failAction: renderValidationFailAction
  }
}
