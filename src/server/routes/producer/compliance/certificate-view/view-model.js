import { buildCertificateObligationTableRows } from '#/server/common/components/certificate-obligations-table/build-table-rows.js'
import { nameOnAccountFromAudit } from '#/server/routes/_shared/compliance/name-on-account.js'
import { presentObligationsForCertificateSubmit } from '#/server/routes/producer/compliance/certificate-submit/obligation-presenter.js'
import { formatOrganisationAddress } from '#/server/routes/_shared/compliance/compliance-submit/organisation-formatters.js'

import {
  formatSubmissionDate,
  formatWholeTonnes,
  formatWholeTonnesOrNull
} from './utils.js'

const CERTIFICATE_VIEW_LOCALE = 'compliance.certificateView'

function mapRowForView(row) {
  return {
    ...row,
    obligationToMeet: formatWholeTonnesOrNull(row.obligationToMeet),
    awaitingAcceptance: formatWholeTonnes(row.awaitingAcceptance),
    accepted: formatWholeTonnes(row.accepted),
    outstanding: formatWholeTonnesOrNull(row.outstanding)
  }
}

export function buildCertificateViewModel({ declaration, locale = 'en' }) {
  if (!declaration) {
    return null
  }

  const organisation = declaration.organisation
  const { overallStatus, obligationsRows, glassRows } =
    presentObligationsForCertificateSubmit(declaration.obligations, {
      locale,
      pageLocaleBase: CERTIFICATE_VIEW_LOCALE,
      dashWhenNoData: true
    })
  const obligationStatus = declaration.obligationStatus ?? overallStatus
  const presentedObligationRows = obligationsRows.map((row) =>
    mapRowForView(row)
  )
  const presentedGlassRows = glassRows.map((row) => mapRowForView(row))

  return {
    year: declaration.obligationYear,
    organisationName: organisation.name ?? '',
    organisationNumber: organisation.referenceNumber ?? '',
    organisationAddress: formatOrganisationAddress(organisation.address),
    nameOnAccount: nameOnAccountFromAudit(declaration.audit),
    submissionDate: formatSubmissionDate(
      declaration.updated ?? declaration.created,
      locale
    ),
    regulatorName: organisation.regulator,
    obligationStatus,
    obligationsRows: presentedObligationRows,
    glassRows: presentedGlassRows,
    obligationsTableRows: buildCertificateObligationTableRows(
      presentedObligationRows,
      locale
    ),
    glassTableRows: buildCertificateObligationTableRows(
      presentedGlassRows,
      locale
    ),
    submitterName: declaration.submitterName
  }
}
