/**
 * A compliance scheme is named by its Waste Organisations trading name, as on
 * the statement of compliance. Without one, the scheme record's name is used,
 * then the operator organisation's.
 */
export function complianceSchemeName(request) {
  const tradingName = request.pre.organisation?.tradingName

  if (tradingName) {
    return tradingName
  }

  request.logger?.warn(
    `Compliance scheme has no trading name: schemeId=${request.params?.schemeId}`
  )

  return (
    request.pre.currentComplianceScheme?.scheme?.name ||
    request.pre.organisation?.name
  )
}
