import { vi } from 'vitest'

const mockReadFileSync = vi.fn()
const mockLoggerError = vi.fn()

vi.mock('node:fs', async () => {
  const nodeFs = await import('node:fs')

  return {
    ...nodeFs,
    readFileSync: (filePath, encoding) => {
      if (String(filePath).includes('/locales/')) {
        return nodeFs.readFileSync(filePath, encoding)
      }

      return mockReadFileSync(filePath)
    }
  }
})
vi.mock('../../../server/common/helpers/logging/logger.js', () => ({
  createLogger: () => ({ error: (...args) => mockLoggerError(...args) })
}))
vi.mock(import('#/config/config.js'), async (importOriginal) => {
  const originalModule = await importOriginal()
  return {
    config: {
      get(key) {
        if (key === 'isProduction') return true
        return originalModule.config.get(key)
      }
    }
  }
})

describe('context and cache', () => {
  function authenticatedRequest(overrides = {}) {
    const yarStore = new Map([['credentials', { profile: { id: 'user-1' } }]])

    return {
      path: '/',
      query: {},
      yar: {
        get(key) {
          return yarStore.get(key)
        }
      },
      ...overrides
    }
  }

  beforeEach(() => {
    mockReadFileSync.mockReset()
    mockLoggerError.mockReset()
    vi.resetModules()
  })

  describe('#context', () => {
    const mockRequest = authenticatedRequest()

    describe('When Vite manifest file read succeeds', () => {
      let contextImport
      let contextResult

      beforeAll(async () => {
        contextImport = await import('./context.js')
      })

      beforeEach(() => {
        // Return JSON string
        mockReadFileSync.mockReturnValue(`{
        "application.js": "javascripts/application.js",
        "stylesheets/application.scss": "stylesheets/application.css"
      }`)

        contextResult = contextImport.context(mockRequest)
      })

      test('Should provide expected context', () => {
        expect(contextResult).toEqual({
          assetPath: '/public/assets',
          cookiesHref: '/cookies',
          consentCookieName: '.waste_obligations_cookie_policy',
          analyticsCookiePath: '/',
          analyticsCookieExpires: 34560000,
          csrfCookieName: 'waste-obligations-csrf',
          analyticsEnabled: false,
          googleTagManagerKey: '',
          googleAnalyticsMeasurementId: '',
          eprPackaging: {
            homeUrl: 'https://localhost:7084/report-data?lang=en',
            accessibilityUrl:
              'https://www.gov.uk/guidance/extended-producer-responsibility-for-packaging-accessibility-statement',
            feedbackUrl:
              'https://defragroup.eu.qualtrics.com/jfe/form/SV_e5HK8ijKACZGi1M',
            manageYourRecyclingObligationsUrl:
              'https://localhost:7084/report-data/manage-your-recycling-obligations',
            privacyUrl:
              'https://www.gov.uk/guidance/extended-producer-responsibility-for-packaging-privacy-policy',
            serviceNowUrl:
              'https://eprdev.service-now.com/gsp?id=main_get_support_page_1',
            supportEmail: 'eprcustomerservice@defra.gov.uk',
            supportTelephone: '0300 060 0002'
          },
          getAssetPath: expect.any(Function),
          languageSwitcher: {
            en: '/?lang=en',
            cy: '/?lang=cy'
          },
          locale: 'en',
          navigation: [
            {
              text: 'Home',
              href: 'https://localhost:7084/report-data?lang=en'
            },
            {
              text: 'Manage account',
              href: 'https://localhost:7084/manage-account?lang=en'
            },
            {
              text: 'Sign out',
              href: '/sign-out'
            }
          ],
          backLink: 'https://localhost:7084/report-data?lang=en',
          serviceName: 'waste-obligations-frontend',
          serviceUrl: 'https://localhost:7084/report-data?lang=en'
        })
      })

      describe('With valid asset path', () => {
        test('Should provide expected asset path', () => {
          expect(contextResult.getAssetPath('application.js')).toBe(
            '/public/application.js'
          )
        })
      })

      describe('With invalid asset path', () => {
        test('Should provide expected asset', () => {
          expect(contextResult.getAssetPath('an-image.png')).toBe(
            '/public/an-image.png'
          )
        })
      })

      test('adds the forwarded prefix to asset paths', () => {
        const proxiedContext = contextImport.context(
          authenticatedRequest({
            headers: { 'x-forwarded-prefix': '/manage-recycling-obligations' }
          })
        )

        expect(proxiedContext.assetPath).toBe(
          '/manage-recycling-obligations/public/assets'
        )
        expect(proxiedContext.cookiesHref).toBe(
          '/manage-recycling-obligations/cookies'
        )
        expect(proxiedContext.getAssetPath('application.js')).toBe(
          '/manage-recycling-obligations/public/application.js'
        )
      })
    })

    describe('When Vite manifest file read fails', () => {
      let contextImport

      beforeAll(async () => {
        contextImport = await import('./context.js')
      })

      beforeEach(() => {
        mockReadFileSync.mockImplementation(() => {
          throw new Error('File not found')
        })

        contextImport.context(mockRequest)
      })

      test('Should log that the Vite Manifest file is not available', () => {
        expect(mockLoggerError).toHaveBeenCalledWith(
          'Vite manifest.json not found'
        )
      })
    })
  })

  describe('#context footer links', () => {
    const privacy =
      'https://www.gov.uk/guidance/extended-producer-responsibility-for-packaging-privacy-policy'
    const accessibility =
      'https://www.gov.uk/guidance/extended-producer-responsibility-for-packaging-accessibility-statement'

    test.each([
      ['en', privacy, accessibility],
      ['cy', `${privacy}.cy`, `${accessibility}.cy`]
    ])(
      'links to the privacy notice and accessibility statement in %s',
      async (lang, privacyUrl, accessibilityUrl) => {
        const { context } = await import('./context.js')

        const { eprPackaging } = context(
          authenticatedRequest({ query: { lang } })
        )

        expect(eprPackaging).toMatchObject({ privacyUrl, accessibilityUrl })
      }
    )
  })

  describe('#context cache', () => {
    const mockRequest = authenticatedRequest()
    let contextResult

    describe('Vite manifest file cache', () => {
      let contextImport

      beforeAll(async () => {
        contextImport = await import('./context.js')
      })

      beforeEach(() => {
        // Return JSON string
        mockReadFileSync.mockReturnValue(`{
        "application.js": "javascripts/application.js",
        "stylesheets/application.scss": "stylesheets/application.css"
      }`)

        contextResult = contextImport.context(mockRequest)
      })

      test('Should read file', () => {
        expect(mockReadFileSync).toHaveBeenCalled()
      })

      test('Should use cache', () => {
        expect(mockReadFileSync).not.toHaveBeenCalled()
      })

      test('Should provide expected context', () => {
        expect(contextResult).toEqual({
          assetPath: '/public/assets',
          cookiesHref: '/cookies',
          consentCookieName: '.waste_obligations_cookie_policy',
          analyticsCookiePath: '/',
          analyticsCookieExpires: 34560000,
          csrfCookieName: 'waste-obligations-csrf',
          analyticsEnabled: false,
          googleTagManagerKey: '',
          googleAnalyticsMeasurementId: '',
          eprPackaging: {
            homeUrl: 'https://localhost:7084/report-data?lang=en',
            accessibilityUrl:
              'https://www.gov.uk/guidance/extended-producer-responsibility-for-packaging-accessibility-statement',
            feedbackUrl:
              'https://defragroup.eu.qualtrics.com/jfe/form/SV_e5HK8ijKACZGi1M',
            manageYourRecyclingObligationsUrl:
              'https://localhost:7084/report-data/manage-your-recycling-obligations',
            privacyUrl:
              'https://www.gov.uk/guidance/extended-producer-responsibility-for-packaging-privacy-policy',
            serviceNowUrl:
              'https://eprdev.service-now.com/gsp?id=main_get_support_page_1',
            supportEmail: 'eprcustomerservice@defra.gov.uk',
            supportTelephone: '0300 060 0002'
          },
          getAssetPath: expect.any(Function),
          languageSwitcher: {
            en: '/?lang=en',
            cy: '/?lang=cy'
          },
          locale: 'en',
          navigation: [
            {
              text: 'Home',
              href: 'https://localhost:7084/report-data?lang=en'
            },
            {
              text: 'Manage account',
              href: 'https://localhost:7084/manage-account?lang=en'
            },
            {
              text: 'Sign out',
              href: '/sign-out'
            }
          ],
          backLink: 'https://localhost:7084/report-data?lang=en',
          serviceName: 'waste-obligations-frontend',
          serviceUrl: 'https://localhost:7084/report-data?lang=en'
        })
      })
    })
  })
})
