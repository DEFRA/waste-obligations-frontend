export function formatOrganisationAddress(address) {
  if (address == null) {
    return ''
  }

  if (typeof address !== 'object') {
    return String(address).trim()
  }

  return [
    address.addressLine1,
    address.addressLine2,
    address.town,
    address.county,
    address.postcode,
    address.country
  ]
    .filter(Boolean)
    .map((p) => p.toString().trim())
    .filter(Boolean)
    .join(', ')
}

// The trading name when the registration used for the year is a compliance
// scheme's and the name is not blank; otherwise undefined.
function complianceSchemeTradingName(organisation, year) {
  const registrations = organisation.registrations ?? []
  const matchingRegistrations = registrations
    .filter((x) => x.registrationYear === Number(year))
    .sort((a, b) => new Date(b.updated) - new Date(a.updated))
  const registration =
    matchingRegistrations.find((x) => x.status === 'REGISTERED') ??
    matchingRegistrations[0]

  const tradingName =
    registration?.type === 'COMPLIANCE_SCHEME'
      ? organisation.tradingName
      : undefined

  return tradingName?.trim() ? tradingName : undefined
}

export function formatOrganisationName(organisation, year) {
  if (organisation == null || typeof organisation !== 'object') {
    return ''
  }

  return complianceSchemeTradingName(organisation, year) ?? organisation.name
}

// The name a compliance scheme is shown by on its own pages: the trading name
// for the year, then the name on its compliance scheme record, so a scheme is
// not shown by its operator organisation's name when it has no trading name.
export function formatComplianceSchemeDisplayName(
  organisation,
  year,
  schemeName
) {
  const hasOrganisation =
    organisation != null && typeof organisation === 'object'
  const tradingName = hasOrganisation
    ? complianceSchemeTradingName(organisation, year)
    : undefined

  if (tradingName) {
    return tradingName
  }

  if (schemeName?.trim()) {
    return schemeName
  }

  return hasOrganisation ? (organisation.name ?? '') : ''
}

export function formatSchemeOperatorName(organisation) {
  return organisation?.name ?? ''
}
