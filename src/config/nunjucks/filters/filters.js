import assign from 'lodash/assign.js'

export function capitalize(value) {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : ''
}

export { assign }
export { formatDate } from './format-date.js'
export { formatCurrency } from './format-currency.js'
export { spokenDescription, spokenDigits } from './spoken-digits.js'
