import { vi } from 'vitest'

import { formatDate } from './format-date.js'

describe('#formatDate', () => {
  beforeAll(() => {
    vi.useFakeTimers({
      now: new Date('2023-02-01')
    })
  })

  afterAll(() => {
    vi.useRealTimers()
  })

  describe('With defaults', () => {
    test('Date should be in expected format', () => {
      expect(formatDate('2023-02-01T11:40:02.242Z')).toBe(
        'Wed 1st February 2023'
      )
    })
  })

  describe('With Date object', () => {
    test('Date should be in expected format', () => {
      expect(formatDate(new Date())).toBe('Wed 1st February 2023')
    })
  })

  describe('With a locale', () => {
    test('Month should be in Welsh when the locale is cy', () => {
      expect(formatDate('2023-05-10', 'dd MMM yyyy', 'cy')).toBe('10 Mai 2023')
    })

    test.each(['en', undefined])(
      'Month should be in English when the locale is %s',
      (locale) => {
        expect(formatDate('2023-09-10', 'dd MMM yyyy', locale)).toBe(
          '10 Sep 2023'
        )
      }
    )
  })

  describe('With format attribute', () => {
    test('Date should be in provided format', () => {
      expect(
        formatDate(
          '2023-02-01T11:40:02.242Z',
          "h:mm aaa 'on' EEEE do MMMM yyyy"
        )
      ).toBe('11:40 am on Wednesday 1st February 2023')
    })
  })
})
