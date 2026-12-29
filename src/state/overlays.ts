import { useEffect, useRef } from 'react'
import { historyState, type RouteHistoryState } from './route'

/**
 * Open sheets and popovers, innermost last. Each has a history entry of its own on top of the page's, with the same address, so
 * Back (or a phone's back swipe) closes it before it leaves the page. Escape closes the innermost one too.
 */
const open: (() => void)[] = []
/** How many of them the entry we are on stands for. */
const depth = () => historyState().heOverlay ?? 0
/** The page's address (all of it is in the hash, see route.ts). It can change under an open sheet: another group, another day. */
let address = window.location.hash
/** A step back of our own is on its way. */
let stepping = false
let timer: ReturnType<typeof setTimeout> | undefined

// The app puts the scroll back itself (heScrollY): closing a sheet with Back must not move the page.
window.history.scrollRestoration = 'manual'
// Refreshed with a sheet open: that is just the page now.
if (depth()) window.history.replaceState({ ...historyState(), heOverlay: undefined } satisfies RouteHistoryState, '')

const saveScroll = () => window.history.replaceState({ ...historyState(), heScrollY: window.scrollY } satisfies RouteHistoryState, '')

/** Makes the history match what is open. Only once a tap has played out: closing one sheet to open the next takes no step at all. */
function settleSoon() {
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (stepping) return
    const extra = depth() - open.length
    if (extra > 0) {
      stepping = true
      window.history.go(-extra)
    } else if (extra < 0) {
      if (!depth()) saveScroll()
      while (depth() < open.length) window.history.pushState({ ...historyState(), heOverlay: depth() + 1 } satisfies RouteHistoryState, '')
    }
  })
}

// Added when this file loads, so it comes before the app's own listener.
window.addEventListener('popstate', () => {
  // Still the same page: what changed on it under the sheet comes along. (Without a state it is a new address, from a tapped
  // phone notification.)
  const samePage = window.history.state !== null && (stepping || depth() < open.length)
  if (samePage && window.location.hash !== address) window.history.replaceState(window.history.state, '', address)
  if (!stepping) for (const close of open.slice(depth()).reverse()) close()
  stepping = false
  address = window.location.hash
  settleSoon()
})

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') open.at(-1)?.()
})

/** Go to another page (push), or change this one's address. A page opened from a sheet takes the place of the sheet's entry. */
export function navigate(url: string, mode: 'push' | 'replace', state: RouteHistoryState | null) {
  if (mode === 'push' && !depth()) {
    saveScroll()
    window.history.pushState(state, '', url)
  } else {
    window.history.replaceState(mode === 'push' ? state : { ...state, heOverlay: historyState().heOverlay }, '', url)
  }
  address = window.location.hash
}

/** For anything that covers the page while `isOpen`: Back and Escape close it. */
export function useOverlay(isOpen: boolean, onClose: () => void) {
  // The latest one, without taking its place in the line again: callers pass inline arrows.
  const latest = useRef(onClose)
  useEffect(() => {
    latest.current = onClose
  })
  useEffect(() => {
    if (!isOpen) return
    const close = () => latest.current()
    open.push(close)
    settleSoon()
    return () => {
      open.splice(open.indexOf(close), 1)
      settleSoon()
    }
  }, [isOpen])
}
