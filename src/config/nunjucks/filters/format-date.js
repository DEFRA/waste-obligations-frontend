import { format, isDate, parseISO } from 'date-fns'
import { cy } from 'date-fns/locale'

export function formatDate(
  value,
  formattedDateStr = 'EEE do MMMM yyyy',
  locale = 'en'
) {
  const date = isDate(value) ? value : parseISO(value)

  return format(date, formattedDateStr, {
    locale: locale === 'cy' ? cy : undefined
  })
}
