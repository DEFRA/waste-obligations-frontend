import fs from 'node:fs'
import path from 'node:path'

import { load } from 'cheerio'
import { describe, expect, test } from 'vitest'

import { nunjucksConfig } from '#/config/nunjucks/nunjucks.js'

const environment = nunjucksConfig.options.compileOptions.environment
const sourceRoot = path.join(process.cwd(), 'src/server')

function render(viewPath, context = {}) {
  const source = fs.readFileSync(path.join(sourceRoot, viewPath), 'utf8')
  const html = environment.renderString(source, {
    locale: 'en',
    backLink: '/previous-page',
    languageSwitcher: { en: '/en', cy: '/cy' },
    eprPackaging: { homeUrl: '/home', feedbackUrl: '/feedback' },
    getAssetPath: (asset) => `/public/${asset}`,
    ...context
  })

  return load(html)
}

const prn = {
  type: 'PRN',
  tonnage: 10,
  material: 'Plastic',
  status: 'AwaitingAcceptance'
}
const acceptedPrn = { ...prn, status: 'Accepted' }
const rejectedPrn = { ...prn, status: 'Rejected' }

const pagesWithBackLink = [
  ['PRN awaiting acceptance', 'routes/_shared/prns/views/prn.njk', { prn }],
  [
    'PRN not yet confirmed',
    'routes/_shared/prns/views/prn.njk',
    { prn, isAcceptanceConfirmation: false, isRejectionConfirmation: false }
  ],
  ['cookies page', 'routes/cookies/index.njk', {}]
]

const pagesWithoutBackLink = [
  [
    'PRN accepted confirmation',
    'routes/_shared/prns/views/prn.njk',
    { prn: acceptedPrn, isAcceptanceConfirmation: true }
  ],
  [
    'PRN rejection confirmation',
    'routes/_shared/prns/views/prn.njk',
    { prn: rejectedPrn, isRejectionConfirmation: true }
  ],
  [
    'multi-select accepted confirmation',
    'routes/_shared/prns/views/prns-accepted-selection.njk',
    { count: 3, year: 2026 }
  ],
  [
    'compliance success',
    'common/templates/compliance/compliance-success.njk',
    { localeBase: 'compliance.certificateSuccess', year: 2026 }
  ],
  [
    'error page',
    'routes/error/index.njk',
    { statusCode: 500, heading: 'Error' }
  ],
  [
    'not found page',
    'routes/error/index.njk',
    { statusCode: 404, heading: 'Not found' }
  ],
  ['signed-out page', 'routes/auth/signed-out/index.njk', {}]
]

describe('page layout back link', () => {
  test.each(pagesWithBackLink)(
    '%s shows the back link',
    (_name, view, context) => {
      const $ = render(view, context)

      expect($('a.govuk-back-link').attr('href')).toBe('/previous-page')
      expect($('a.govuk-back-link').text().trim()).toBe('Back')
    }
  )

  test.each(pagesWithoutBackLink)(
    '%s shows no back link',
    (_name, view, context) => {
      const $ = render(view, context)

      expect($('a.govuk-back-link')).toHaveLength(0)
      expect($('nav[aria-label="Back"]')).toHaveLength(0)
    }
  )

  test('keeps the language switcher on a page without a back link', () => {
    const $ = render('routes/auth/signed-out/index.njk')

    expect($('.language-toggle')).toHaveLength(1)
  })

  test('shows the Welsh back link text when Cymraeg is chosen', () => {
    const $ = render('routes/_shared/prns/views/prn.njk', { prn, locale: 'cy' })

    expect($('a.govuk-back-link').text().trim()).toBe('Yn ôl')
  })

  test('puts the back link before the language links so keyboard order matches the screen', () => {
    const $ = render('routes/_shared/prns/views/prn.njk', { prn })
    const navs = $('.app-subheader nav')
      .map((_, el) => $(el).attr('aria-label'))
      .get()

    expect(navs).toEqual(['Back', 'Language'])
  })

  test('aligns the language links to the right by their own class, not their position', () => {
    const $ = render('routes/auth/signed-out/index.njk')

    expect($('.app-subheader > nav.app-subheader__language')).toHaveLength(1)
    expect($('.app-subheader__language .language-toggle')).toHaveLength(1)
  })
})

describe('the language switch', () => {
  test('names English in English on a Welsh page, with Cymraeg as the current language', () => {
    const $ = render('routes/auth/signed-out/index.njk', { locale: 'cy' })
    const englishLink = $('.language-toggle a')

    expect(englishLink).toHaveLength(1)
    expect(englishLink.text().trim()).toBe('English')
    expect(englishLink.attr('lang')).toBe('en')
    expect(englishLink.attr('href')).toBe('/en')
    expect($('.language-toggle span[lang="cy"]').text().trim()).toBe('Cymraeg')
  })

  test('names Cymraeg in Welsh on an English page, with English as the current language', () => {
    const $ = render('routes/auth/signed-out/index.njk')
    const welshLink = $('.language-toggle a')

    expect(welshLink).toHaveLength(1)
    expect(welshLink.text().trim()).toBe('Cymraeg')
    expect(welshLink.attr('lang')).toBe('cy')
    expect(welshLink.attr('href')).toBe('/cy')
    expect($('.language-toggle span[lang="en"]').text().trim()).toBe('English')
  })
})

describe('the footer help line', () => {
  test.each([
    ['en', 'Monday to Friday, 8am to 4:30pm'],
    ['cy', 'Dydd Llun i ddydd Gwener, 8am i 4:30pm']
  ])(
    'gives the opening hours in %s as the Packaging service does',
    (locale, hours) => {
      const $ = render('routes/cookies/index.njk', { locale })

      expect($('.govuk-footer').text()).toContain(hours)
    }
  )

  const serviceNowUrl = 'https://helpdesk.example/support'

  test.each([
    ['en', 'Website:', 'EPR ServiceNow helpdesk (opens in new tab)'],
    [
      'cy',
      'Gwefan:',
      'Desg Gymorth ServiceNow yr EPR (yn agor mewn tab newydd)'
    ]
  ])(
    'links to the helpdesk in %s, in a new tab, as the Packaging service does',
    (locale, label, linkText) => {
      const $ = render('routes/cookies/index.njk', {
        locale,
        eprPackaging: {
          homeUrl: '/home',
          feedbackUrl: '/feedback',
          serviceNowUrl
        }
      })
      const line = $('.govuk-footer p').filter((_, el) =>
        $(el).text().includes(label)
      )
      const link = line.find('a')

      expect(line).toHaveLength(1)
      expect(link.text().trim()).toBe(linkText)
      expect(link.attr('href')).toBe(serviceNowUrl)
      expect(link.attr('target')).toBe('_blank')
      expect(link.attr('rel')).toBe('noreferrer noopener')
    }
  )

  test('shows no helpdesk line when no helpdesk address is set', () => {
    const $ = render('routes/cookies/index.njk', {
      eprPackaging: {
        homeUrl: '/home',
        feedbackUrl: '/feedback',
        serviceNowUrl: ''
      }
    })

    expect($('.govuk-footer').text()).not.toContain('ServiceNow')
  })
})
