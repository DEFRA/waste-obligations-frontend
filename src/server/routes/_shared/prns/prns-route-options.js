import { renderValidationFailAction } from '#/server/common/helpers/validation-fail-action.js'
import { currentOrganisation } from '#/server/common/routes/middleware/current-organisation.js'
import {
  allUsers,
  approvedUser
} from '#/server/common/routes/middleware/approved-user.js'
import { currentComplianceScheme } from '#/server/routes/_shared/compliance/_middlewares/current-compliance-scheme.js'
import {
  prnsParamsSchema,
  prnsQuerySchema,
  yearQuerySchema,
  prnIdParamsSchema
} from './schema.js'

// Viewing notes is open to basic users too; accepting and rejecting them is not.
// A page shows the accept and reject options only when its access check found
// an approved or delegated user (allUsers sets request.pre.approvedUser to
// false for a user who can only view). Without that result, they're hidden.
export function canAcceptOrRejectPrns(request) {
  return request.pre?.approvedUser === true
}

export function viewSinglePrn(...handlers) {
  return [currentOrganisation, allUsers, ...handlers]
}
export function viewProducerPrns(...handlers) {
  return [currentOrganisation, allUsers, ...handlers]
}
export function singlePrn(...handlers) {
  return [currentOrganisation, approvedUser, ...handlers]
}
export function selectProducerPrns(...handlers) {
  return [currentOrganisation, approvedUser, ...handlers]
}

// CSO routes carry `{schemeId}` in the path, not `{organisationId}`, so they
// authorise access via the compliance scheme the user operates rather than a
// direct organisation enrolment.
export function viewSingleSchemePrn(...handlers) {
  return [currentComplianceScheme, allUsers, ...handlers]
}
export function viewSchemePrns(...handlers) {
  return [currentComplianceScheme, allUsers, ...handlers]
}
export function singleSchemePrn(...handlers) {
  return [currentComplianceScheme, approvedUser, ...handlers]
}
export function selectSchemePrns(...handlers) {
  return [currentComplianceScheme, approvedUser, ...handlers]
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
