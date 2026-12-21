const FOCUS_STORAGE_KEY = 'prnsSortFilterFocusId'

// How long to wait after the page has loaded before restoring focus. A screen
// reader begins reading the new page a moment after it loads, and a focus move
// made before then is followed by it reading from the top.
const FOCUS_DELAY_MS = 500

// Changing a select auto-submits the form as a full-page GET, which drops
// focus to the top of the reloaded document. Remember which control the user
// was on before the reload and refocus it once the new page has loaded, so a
// keyboard or screen reader user doesn't lose their place.
function rememberFocus(control) {
  try {
    sessionStorage.setItem(FOCUS_STORAGE_KEY, control.id)
  } catch {
    // Storage may be unavailable (e.g. private browsing) - focus just won't
    // be restored on the next page.
  }
}

// A screen reader starts reading a page from the top once the page has
// finished loading, which overrides a focus move made while it was still
// loading. Wait for the load event and then a short delay, so the focus move is
// the last thing to happen and the screen reader announces the focused control.
// A user who has already moved focus in that time keeps it where they put it.
function focusAfterLoad(target) {
  const interactions = ['keydown', 'pointerdown', 'focusin']
  let timer

  const cancel = () => {
    clearTimeout(timer)
    interactions.forEach((name) => document.removeEventListener(name, cancel))
  }

  const focus = () => {
    // Once the user starts interacting, focus stays where they put it.
    interactions.forEach((name) => document.addEventListener(name, cancel))

    timer = setTimeout(() => {
      cancel()

      // Leave focus alone if the user has already moved it during the delay.
      const { activeElement } = document

      if (!activeElement || activeElement === document.body) {
        // Don't scroll the page back if the user has scrolled meanwhile.
        target.focus({ preventScroll: true })
      }
    }, FOCUS_DELAY_MS)
  }

  if (document.readyState === 'complete') {
    focus()
  } else {
    globalThis.addEventListener('load', focus, { once: true })
  }
}

function restoreFocus(form) {
  let id
  try {
    id = sessionStorage.getItem(FOCUS_STORAGE_KEY)
    sessionStorage.removeItem(FOCUS_STORAGE_KEY)
  } catch {
    return
  }

  if (!id) {
    return
  }

  const target = Array.from(form.querySelectorAll('select, a')).find(
    (control) => control.id === id
  )
  if (target) {
    focusAfterLoad(target)
  }
}

// Disabling the other select stops a user acting on it while the reload it
// triggered is in flight. A disabled control is excluded from the submitted
// form data though, so its current value is restored explicitly in the
// `formdata` handler below rather than being silently dropped from the query.
function disableOtherSelects(form, changedSelect) {
  form.querySelectorAll('select').forEach((select) => {
    if (select !== changedSelect) {
      select.disabled = true
    }
  })
}

// A page restored from the back/forward cache keeps whatever disabled state
// it had when the user navigated away.
function reenableSelectsOnBfcacheRestore(form) {
  globalThis.addEventListener('pageshow', (event) => {
    if (!event.persisted) {
      return
    }

    form.querySelectorAll('select').forEach((select) => {
      select.disabled = false
    })
  })
}

// "Clear all" is a link, so it also reloads the page. Remember the link so the
// user stays on it after the reload. A modified click opens the list elsewhere and
// leaves this page as it is, so there is nothing to remember.
function rememberFocusOnClearAll(form) {
  form.addEventListener('click', (event) => {
    const { target, button, altKey, ctrlKey, metaKey, shiftKey } = event
    const isModified = altKey || ctrlKey || metaKey || shiftKey

    const clearAll = target?.closest?.('#clearSortFilter') ?? null

    if (
      button === 0 &&
      !isModified &&
      !event.defaultPrevented &&
      clearAll &&
      !clearAll.hasAttribute('target')
    ) {
      rememberFocus(clearAll)
    }
  })
}

export function initPrnsSortFilter() {
  const form = document.querySelector('[data-prns-sort-filter]')

  if (!form) {
    return
  }

  restoreFocus(form)
  reenableSelectsOnBfcacheRestore(form)
  rememberFocusOnClearAll(form)

  form.addEventListener('formdata', ({ formData }) => {
    form.querySelectorAll('select').forEach(({ name, value, disabled }) => {
      if (!name) {
        return
      }

      // Keep empty selections (e.g. "All materials") out of the query string.
      if (disabled) {
        if (value) {
          formData.set(name, value)
        }
        return
      }

      if (!value) {
        formData.delete(name)
      }
    })
  })

  form.querySelectorAll('select').forEach((select) => {
    select.addEventListener('change', () => {
      rememberFocus(select)
      disableOtherSelects(form, select)
      form.submit()
    })
  })
}
