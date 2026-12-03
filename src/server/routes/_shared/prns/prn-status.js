import { PRN_STATUS } from '#/server/services/schemas/waste-obligations.schemas.js'

/**
 * Whether the PRN's status still allows it to be accepted or rejected. Passed
 * to `views/prn.njk` as `isStatusEditable`. The confirm-accept, confirm-reject
 * and choose-year routes use `isPrnActionable`, which adds that the note has
 * not expired.
 *
 * Only `AwaitingAcceptance` is editable. Missing/unknown statuses are not —
 * the schema allows status to be omitted, and treating that as editable would
 * surface accept/reject for incomplete API payloads.
 *
 * @param {{ status?: string } | undefined} prn
 * @returns {boolean}
 */
export function isPrnStatusEditable(prn) {
  return prn?.status === PRN_STATUS.AWAITING_ACCEPTANCE
}
