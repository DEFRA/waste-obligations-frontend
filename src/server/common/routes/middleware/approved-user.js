import Boom from '@hapi/boom'

import {
  canActOnNotes,
  isApprovedOrDelegatedUser,
  isBasicUser
} from '../shared/user-permissions.js'

function restrictedPageKind(path) {
  if (path?.startsWith('/producer/')) {
    return 'producer'
  }

  if (path?.startsWith('/cso/')) {
    return 'cso'
  }

  return 'compliance'
}

export const approvedUser = {
  assign: 'approvedUser',
  method: (request) => {
    const user = request.yar.get('user')

    if (!isApprovedOrDelegatedUser(user)) {
      request.logger.warn(
        `User attempted to access restricted ${restrictedPageKind(request.path)} page without approved/delegated role: userId=${user?.id}, serviceRole=${user?.serviceRole}`
      )
      throw Boom.forbidden()
    }

    return true
  }
}

// Lets approved, delegated and basic users through. Only a user with no
// recognised service role is refused. request.pre.approvedUser is false for a
// basic user, who can view obligations and certificates but not submit one.
// PRN and PERN pages use noteUser instead.
export const allUsers = {
  assign: 'approvedUser',
  method: (request) => {
    const user = request.yar.get('user')

    if (!isApprovedOrDelegatedUser(user) && !isBasicUser(user)) {
      request.logger.warn(
        `User attempted to access ${restrictedPageKind(request.path)} page without a recognised service role: userId=${user?.id}, serviceRole=${user?.serviceRole}`
      )
      throw Boom.forbidden()
    }

    return isApprovedOrDelegatedUser(user)
  }
}

// For PRN and PERN pages: lets in every user who can accept and reject notes
// (approved, delegated and basic). Only a user with no recognised service role
// is refused. request.pre.canActOnNotes is true for everyone let in.
export const noteUser = {
  assign: 'canActOnNotes',
  method: (request) => {
    const user = request.yar.get('user')

    if (!canActOnNotes(user)) {
      request.logger.warn(
        `User attempted to access ${restrictedPageKind(request.path)} page without a recognised service role: userId=${user?.id}, serviceRole=${user?.serviceRole}`
      )
      throw Boom.forbidden()
    }

    return true
  }
}
