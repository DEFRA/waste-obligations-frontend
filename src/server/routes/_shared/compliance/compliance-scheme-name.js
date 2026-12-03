/**
 * The compliance scheme record names the scheme; the Waste Organisations record
 * is for its operator organisation, which can have another name.
 */
export function complianceSchemeName(request) {
  return (
    request.pre.currentComplianceScheme?.scheme?.name ??
    request.pre.organisation?.name
  )
}
