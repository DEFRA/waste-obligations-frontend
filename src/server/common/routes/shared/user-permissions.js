import {
  EPR_PACKAGING_APPROVED_PERSON_SERVICE_ROLE,
  EPR_PACKAGING_DELEGATED_PERSON_SERVICE_ROLE,
  EPR_PACKAGING_BASIC_USER_SERVICE_ROLE
} from '#/server/auth/constants.js'

export function isApprovedOrDelegatedUser(user) {
  const serviceRole = user?.serviceRole

  return (
    serviceRole === EPR_PACKAGING_APPROVED_PERSON_SERVICE_ROLE ||
    serviceRole === EPR_PACKAGING_DELEGATED_PERSON_SERVICE_ROLE
  )
}

export function isBasicUser(user) {
  const serviceRole = user?.serviceRole

  return serviceRole === EPR_PACKAGING_BASIC_USER_SERVICE_ROLE
}

// Approved, delegated and basic users can all accept and reject their
// organisation's PRNs and PERNs, as on the Packaging service.
export function canActOnNotes(user) {
  return isApprovedOrDelegatedUser(user) || isBasicUser(user)
}
