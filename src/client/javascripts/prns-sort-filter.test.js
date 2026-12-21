import { afterEach, describe, expect, test, vi } from 'vitest'
import { initPrnsSortFilter } from './prns-sort-filter.js'

function buildSessionStorage(initial = {}) {
  const store = { ...initial }
  return {
    getItem: vi.fn((key) => store[key] ?? null),
    setItem: vi.fn((key, value) => {
      store[key] = value
    }),
    removeItem: vi.fn((key) => {
      delete store[key]
    })
  }
}

function stubGlobals(form) {
  globalThis.document = { querySelector: vi.fn(() => form) }
  globalThis.sessionStorage = buildSessionStorage()
  globalThis.addEventListener = vi.fn()
}

describe('prns-sort-filter', () => {
  afterEach(() => {})

  test('initPrnsSortFilter returns immediately when no form exists', () => {
    const querySelector = vi.fn(() => null)
    globalThis.document = { querySelector }
    globalThis.sessionStorage = buildSessionStorage()

    initPrnsSortFilter()

    expect(querySelector).toHaveBeenCalledWith('[data-prns-sort-filter]')
  })

  test('submits the form when a select changes, remembering which select was focused', () => {
    const handlers = []
    const select = {
      id: 'sort',
      addEventListener: vi.fn((event, handler) =>
        handlers.push([event, handler])
      )
    }
    const form = {
      addEventListener: vi.fn(),
      submit: vi.fn(),
      querySelectorAll: vi.fn(() => [select])
    }
    stubGlobals(form)

    initPrnsSortFilter()

    expect(form.querySelectorAll).toHaveBeenCalledWith('select')
    expect(handlers[0][0]).toBe('change')

    handlers[0][1]()

    expect(sessionStorage.setItem).toHaveBeenCalledWith(
      'prnsSortFilterFocusId',
      'sort'
    )
    expect(form.submit).toHaveBeenCalledTimes(1)
  })

  test('disables the other select when one changes', () => {
    let changeHandler
    const sortSelect = {
      id: 'sort',
      addEventListener: vi.fn((event, handler) => {
        if (event === 'change') changeHandler = handler
      })
    }
    const materialSelect = { id: 'filter', addEventListener: vi.fn() }
    const form = {
      addEventListener: vi.fn(),
      submit: vi.fn(),
      querySelectorAll: vi.fn(() => [sortSelect, materialSelect])
    }
    stubGlobals(form)

    initPrnsSortFilter()
    changeHandler()

    expect(materialSelect.disabled).toBe(true)
    expect(sortSelect.disabled).toBeUndefined()
  })

  test('removes empty select values from the submitted form data', () => {
    let formDataHandler
    const selects = [
      { name: 'sort', value: 'IssuedAtDescending', addEventListener: vi.fn() },
      { name: 'material', value: '', addEventListener: vi.fn() }
    ]
    const form = {
      addEventListener: vi.fn((event, handler) => {
        if (event === 'formdata') formDataHandler = handler
      }),
      querySelectorAll: vi.fn(() => selects)
    }
    stubGlobals(form)
    const formData = { delete: vi.fn(), set: vi.fn() }

    initPrnsSortFilter()
    formDataHandler({ formData })

    expect(formData.delete).toHaveBeenCalledTimes(1)
    expect(formData.delete).toHaveBeenCalledWith('material')
    expect(formData.set).not.toHaveBeenCalled()
  })

  test('restores a disabled select value into the submitted form data instead of dropping it', () => {
    let formDataHandler
    const selects = [
      {
        name: 'sort',
        value: 'TonnageDescending',
        disabled: false,
        addEventListener: vi.fn()
      },
      {
        name: 'material',
        value: 'Aluminium',
        disabled: true,
        addEventListener: vi.fn()
      }
    ]
    const form = {
      addEventListener: vi.fn((event, handler) => {
        if (event === 'formdata') formDataHandler = handler
      }),
      querySelectorAll: vi.fn(() => selects)
    }
    stubGlobals(form)
    const formData = { delete: vi.fn(), set: vi.fn() }

    initPrnsSortFilter()
    formDataHandler({ formData })

    expect(formData.set).toHaveBeenCalledWith('material', 'Aluminium')
    expect(formData.delete).not.toHaveBeenCalled()
  })

  test('does not reintroduce an empty disabled select into the submitted form data', () => {
    let formDataHandler
    const selects = [
      {
        name: 'material',
        value: '',
        disabled: true,
        addEventListener: vi.fn()
      }
    ]
    const form = {
      addEventListener: vi.fn((event, handler) => {
        if (event === 'formdata') formDataHandler = handler
      }),
      querySelectorAll: vi.fn(() => selects)
    }
    stubGlobals(form)
    const formData = { delete: vi.fn(), set: vi.fn() }

    initPrnsSortFilter()
    formDataHandler({ formData })

    expect(formData.set).not.toHaveBeenCalled()
    expect(formData.delete).not.toHaveBeenCalled()
  })

  test('restores focus to the select that triggered the reload', () => {
    const sortSelect = { id: 'sort', addEventListener: vi.fn(), focus: vi.fn() }
    const materialSelect = {
      id: 'filter',
      addEventListener: vi.fn(),
      focus: vi.fn()
    }
    const form = {
      addEventListener: vi.fn(),
      querySelectorAll: vi.fn(() => [sortSelect, materialSelect])
    }
    globalThis.document = {
      readyState: 'complete',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      querySelector: vi.fn(() => form)
    }
    globalThis.sessionStorage = buildSessionStorage({
      prnsSortFilterFocusId: 'filter'
    })
    globalThis.addEventListener = vi.fn()
    vi.useFakeTimers()

    initPrnsSortFilter()
    vi.runAllTimers()

    expect(materialSelect.focus).toHaveBeenCalledTimes(1)
    expect(sortSelect.focus).not.toHaveBeenCalled()
    expect(sessionStorage.removeItem).toHaveBeenCalledWith(
      'prnsSortFilterFocusId'
    )
  })

  test('restores focus to the clear all link after it reloaded the page', () => {
    const sortSelect = { id: 'sort', addEventListener: vi.fn(), focus: vi.fn() }
    const clearAll = { id: 'clearSortFilter', focus: vi.fn() }
    const form = {
      addEventListener: vi.fn(),
      querySelectorAll: vi.fn((selector) =>
        selector === 'select' ? [sortSelect] : [sortSelect, clearAll]
      )
    }
    globalThis.document = {
      readyState: 'complete',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      querySelector: vi.fn(() => form)
    }
    globalThis.sessionStorage = buildSessionStorage({
      prnsSortFilterFocusId: 'clearSortFilter'
    })
    globalThis.addEventListener = vi.fn()
    vi.useFakeTimers()

    initPrnsSortFilter()
    vi.runAllTimers()

    expect(clearAll.focus).toHaveBeenCalledTimes(1)
    expect(sortSelect.focus).not.toHaveBeenCalled()
  })

  test('waits for the page to finish loading before restoring focus', () => {
    const sortSelect = { id: 'sort', addEventListener: vi.fn(), focus: vi.fn() }
    const form = {
      addEventListener: vi.fn(),
      querySelectorAll: vi.fn(() => [sortSelect])
    }
    const listeners = {}
    globalThis.document = {
      readyState: 'loading',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      querySelector: vi.fn(() => form)
    }
    globalThis.sessionStorage = buildSessionStorage({
      prnsSortFilterFocusId: 'sort'
    })
    globalThis.addEventListener = vi.fn((event, handler) => {
      listeners[event] = handler
    })
    vi.useFakeTimers()

    initPrnsSortFilter()
    vi.runAllTimers()

    expect(sortSelect.focus).not.toHaveBeenCalled()

    listeners.load()
    expect(sortSelect.focus).not.toHaveBeenCalled()

    vi.runAllTimers()

    expect(sortSelect.focus).toHaveBeenCalledTimes(1)
  })

  test('leaves focus where the user has moved it while waiting to restore it', () => {
    const sortSelect = { id: 'sort', addEventListener: vi.fn(), focus: vi.fn() }
    const body = {}
    const form = {
      addEventListener: vi.fn(),
      querySelectorAll: vi.fn(() => [sortSelect])
    }
    globalThis.document = {
      readyState: 'complete',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      body,
      activeElement: body,
      querySelector: vi.fn(() => form)
    }
    globalThis.sessionStorage = buildSessionStorage({
      prnsSortFilterFocusId: 'sort'
    })
    globalThis.addEventListener = vi.fn()
    vi.useFakeTimers()

    initPrnsSortFilter()
    globalThis.document.activeElement = { id: 'somewhere-else' }
    vi.runAllTimers()

    expect(sortSelect.focus).not.toHaveBeenCalled()
  })

  test('restores focus only once the half second delay has passed', () => {
    const sortSelect = { id: 'sort', addEventListener: vi.fn(), focus: vi.fn() }
    const body = {}
    const form = {
      addEventListener: vi.fn(),
      querySelectorAll: vi.fn(() => [sortSelect])
    }
    globalThis.document = {
      readyState: 'complete',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      body,
      activeElement: body,
      querySelector: vi.fn(() => form)
    }
    globalThis.sessionStorage = buildSessionStorage({
      prnsSortFilterFocusId: 'sort'
    })
    globalThis.addEventListener = vi.fn()
    vi.useFakeTimers()

    initPrnsSortFilter()
    vi.advanceTimersByTime(499)

    expect(sortSelect.focus).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)

    expect(sortSelect.focus).toHaveBeenCalledTimes(1)
  })

  test('restores focus when the browser reports no focused element', () => {
    const sortSelect = { id: 'sort', addEventListener: vi.fn(), focus: vi.fn() }
    const body = {}
    const form = {
      addEventListener: vi.fn(),
      querySelectorAll: vi.fn(() => [sortSelect])
    }
    globalThis.document = {
      readyState: 'complete',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      body,
      activeElement: null,
      querySelector: vi.fn(() => form)
    }
    globalThis.sessionStorage = buildSessionStorage({
      prnsSortFilterFocusId: 'sort'
    })
    globalThis.addEventListener = vi.fn()
    vi.useFakeTimers()

    initPrnsSortFilter()
    vi.advanceTimersByTime(500)

    expect(sortSelect.focus).toHaveBeenCalledTimes(1)
  })

  function focusScenario() {
    const sortSelect = { id: 'sort', addEventListener: vi.fn(), focus: vi.fn() }
    const body = {}
    const form = {
      addEventListener: vi.fn(),
      querySelectorAll: vi.fn(() => [sortSelect])
    }
    const listeners = {}
    globalThis.document = {
      readyState: 'complete',
      body,
      activeElement: body,
      addEventListener: vi.fn((event, handler) => {
        listeners[event] = handler
      }),
      removeEventListener: vi.fn(),
      querySelector: vi.fn(() => form)
    }
    globalThis.sessionStorage = buildSessionStorage({
      prnsSortFilterFocusId: 'sort'
    })
    globalThis.addEventListener = vi.fn()
    vi.useFakeTimers()
    return { sortSelect, listeners }
  }

  test('restores focus without scrolling the page', () => {
    const { sortSelect } = focusScenario()

    initPrnsSortFilter()
    vi.advanceTimersByTime(500)

    expect(sortSelect.focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  test.each(['keydown', 'pointerdown', 'focusin'])(
    'cancels the pending focus restore on %s',
    (eventName) => {
      const { sortSelect, listeners } = focusScenario()

      initPrnsSortFilter()
      listeners[eventName]()
      vi.runAllTimers()

      expect(sortSelect.focus).not.toHaveBeenCalled()
      expect(document.removeEventListener).toHaveBeenCalledWith(
        eventName,
        expect.any(Function)
      )
    }
  )

  test('does not focus anything when no select was remembered', () => {
    const select = { id: 'sort', addEventListener: vi.fn(), focus: vi.fn() }
    const form = {
      addEventListener: vi.fn(),
      querySelectorAll: vi.fn(() => [select])
    }
    stubGlobals(form)

    initPrnsSortFilter()

    expect(select.focus).not.toHaveBeenCalled()
  })

  test('does not throw when sessionStorage is unavailable', () => {
    const select = {
      id: 'sort',
      addEventListener: vi.fn((event, handler) => {
        select.changeHandler = handler
      })
    }
    const form = {
      addEventListener: vi.fn(),
      submit: vi.fn(),
      querySelectorAll: vi.fn(() => [select])
    }
    globalThis.document = { querySelector: vi.fn(() => form) }
    globalThis.addEventListener = vi.fn()
    globalThis.sessionStorage = {
      getItem: vi.fn(() => {
        throw new Error('SecurityError')
      }),
      setItem: vi.fn(() => {
        throw new Error('SecurityError')
      }),
      removeItem: vi.fn()
    }

    expect(() => initPrnsSortFilter()).not.toThrow()
    expect(() => select.changeHandler()).not.toThrow()
    expect(form.submit).toHaveBeenCalledTimes(1)
  })

  test('re-enables all selects when the page is restored from the back/forward cache', () => {
    let pageshowHandler
    const sortSelect = { id: 'sort', addEventListener: vi.fn(), disabled: true }
    const materialSelect = {
      id: 'filter',
      addEventListener: vi.fn(),
      disabled: true
    }
    const form = {
      addEventListener: vi.fn(),
      querySelectorAll: vi.fn(() => [sortSelect, materialSelect])
    }
    globalThis.document = { querySelector: vi.fn(() => form) }
    globalThis.sessionStorage = buildSessionStorage()
    globalThis.addEventListener = vi.fn((event, handler) => {
      if (event === 'pageshow') pageshowHandler = handler
    })

    initPrnsSortFilter()
    pageshowHandler({ persisted: true })

    expect(sortSelect.disabled).toBe(false)
    expect(materialSelect.disabled).toBe(false)
  })

  test('does not touch selects on an ordinary (non-persisted) pageshow', () => {
    let pageshowHandler
    const select = { id: 'sort', addEventListener: vi.fn(), disabled: true }
    const form = {
      addEventListener: vi.fn(),
      querySelectorAll: vi.fn(() => [select])
    }
    globalThis.document = { querySelector: vi.fn(() => form) }
    globalThis.sessionStorage = buildSessionStorage()
    globalThis.addEventListener = vi.fn((event, handler) => {
      if (event === 'pageshow') pageshowHandler = handler
    })

    initPrnsSortFilter()
    pageshowHandler({ persisted: false })

    expect(select.disabled).toBe(true)
  })

  function clickInForm({
    onClearAll = true,
    hasTarget = false,
    target,
    ...modifiers
  } = {}) {
    let clickHandler
    const form = {
      addEventListener: vi.fn((event, handler) => {
        if (event === 'click') clickHandler = handler
      }),
      querySelectorAll: vi.fn(() => [])
    }
    stubGlobals(form)
    initPrnsSortFilter()

    clickHandler({
      button: 0,
      target: target ?? {
        closest: (selector) =>
          onClearAll && selector === '#clearSortFilter'
            ? { id: 'clearSortFilter', hasAttribute: () => hasTarget }
            : null
      },
      ...modifiers
    })
  }

  test('remembers the clear all link when it is activated', () => {
    clickInForm()

    expect(sessionStorage.setItem).toHaveBeenCalledWith(
      'prnsSortFilterFocusId',
      'clearSortFilter'
    )
  })

  test.each([
    ['a click elsewhere in the form', { onClearAll: false }],
    ['a click with a button other than the main one', { button: 1 }],
    ['opening clear all in a new tab with Command', { metaKey: true }],
    ['opening clear all in a new tab with Control', { ctrlKey: true }],
    ['opening clear all in a new window with Shift', { shiftKey: true }],
    ['downloading the clear all link with Alt', { altKey: true }],
    ['a click another handler has cancelled', { defaultPrevented: true }],
    ['a clear all link that opens in another tab', { hasTarget: true }],
    ['a click on a target without closest, such as a text node', { target: {} }]
  ])('remembers nothing for %s', (_case, click) => {
    clickInForm(click)

    expect(sessionStorage.setItem).not.toHaveBeenCalled()
  })
})
