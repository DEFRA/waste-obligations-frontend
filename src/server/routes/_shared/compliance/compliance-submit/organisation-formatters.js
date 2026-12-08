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

function organisationRegistration(organisation, year, type) {
  const registrations = organisation.registrations ?? []
  const matchingRegistrations = registrations
    .filter((x) => x.registrationYear === Number(year))
    .filter((x) => !type || x.type === type)
    .sort((a, b) => new Date(b.updated) - new Date(a.updated))
  return (
    matchingRegistrations.find((x) => x.status === 'REGISTERED') ??
    matchingRegistrations[0]
  )
}

function schemeTradingName(organisation, registration) {
  const tradingName =
    registration?.type === 'COMPLIANCE_SCHEME'
      ? organisation.tradingName
      : undefined

  return tradingName?.trim()
}

export function formatOrganisationName(organisation, year) {
  if (organisation == null || typeof organisation !== 'object') {
    return ''
  }

  const registration = organisationRegistration(organisation, year)

  if (!registration) {
    throw new Error(`No registration found, using year ${year}`)
  }

  return schemeTradingName(organisation, registration) || organisation.name
}

// The name a compliance scheme is shown by on its own pages: the trading name
// for the year, then the name on its compliance scheme record, so a scheme is
// not shown by its operator organisation's name when it has no trading name.
export function formatComplianceSchemeDisplayName(
  organisation,
  year,
  schemeName
) {
  // Only the scheme's own registration counts: the same organisation can also
  // be registered as a producer for the year.
  const registration =
    organisation &&
    organisationRegistration(organisation, year, 'COMPLIANCE_SCHEME')
  const tradingName = schemeTradingName(organisation, registration)

  if (tradingName) {
    return tradingName
  }

  if (schemeName?.trim()) {
    return schemeName
  }

  return organisation?.name ?? ''
}

// The name on a statement of compliance: the same as on the scheme's other
// pages, but a statement is not made for a year with no registration.
export function formatStatementSchemeName(organisation, year, schemeName) {
  if (organisation && !organisationRegistration(organisation, year)) {
    throw new Error(`No registration found, using year ${year}`)
  }

  return formatComplianceSchemeDisplayName(organisation, year, schemeName)
}

export function formatSchemeOperatorName(organisation) {
  return organisation?.name ?? ''
}
