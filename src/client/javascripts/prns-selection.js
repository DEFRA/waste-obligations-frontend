// Saves the ticks on the PRNs list page in the session as the user makes them,
// so they are still ticked when the user comes back to the list (eg with the
// back link from a PRN they opened). Each save sends the form as it is - the
// CSRF token and every ticked box - so a later save always holds the latest
// state. One save is sent at a time: a change made while one is in flight is
// sent once it finishes, so saves normally arrive in order. If the user leaves
// the page first, that waiting change is sent as the page goes, so a tick made
// just before opening a note is not lost. That save overlaps the one still in
// flight, so in theory the older save could reach the server last and win;
// that is accepted, as the earlier save was sent first and is far more likely
// to arrive first, and numbering the saves would need the server to track
// them. Without JavaScript the ticks are saved when the form is submitted.
export function initPrnsSelection() {
  const form = document.querySelector('[data-prns-selection]')
  const url = form?.dataset.selectionUrl

  if (!url) {
    return
  }

  let sending = false
  let changedWhileSending = false

  function send() {
    if (sending) {
      changedWhileSending = true
      return
    }

    sending = true
    changedWhileSending = false
    post({ leavingPage: false })
  }

  // The save sent as the page is left is not tracked in `sending`: it must not
  // clear the flag for the save still in flight, nor start another when it
  // finishes (the page may yet be kept, eg restored from the back-forward
  // cache).
  function post({ leavingPage }) {
    fetch(url, {
      method: 'POST',
      body: new URLSearchParams(new FormData(form)),
      credentials: 'same-origin',
      // Lets the save finish if the user follows a link straight after ticking.
      keepalive: true
    })
      .catch(() => {
        // Nothing on the page changes: the ticks are still saved when the form
        // is submitted.
      })
      .finally(() => {
        if (leavingPage) {
          return
        }

        sending = false

        if (changedWhileSending) {
          send()
        }
      })
  }

  // Leaving the page cancels the wait for the save in flight, so the change
  // made since is sent now. keepalive lets it finish after the page has gone.
  globalThis.addEventListener('pagehide', () => {
    if (changedWhileSending) {
      changedWhileSending = false
      post({ leavingPage: true })
    }
  })

  form.addEventListener('change', (event) => {
    if (event.target?.name === 'selectedPrnIds') {
      send()
    }
  })
}
