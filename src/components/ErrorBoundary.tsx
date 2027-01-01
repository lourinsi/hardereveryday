import { Component, type ReactNode } from 'react'
import { Splash } from './Splash'

/** When something can't be drawn, React takes everything off the page. This says so, and starts over. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }

  static getDerivedStateFromError() {
    return { broken: true }
  }

  /** From the first page, in case it was the one in the address that broke. */
  restart() {
    window.history.replaceState(null, '', window.location.pathname)
    window.location.reload()
  }

  render() {
    if (!this.state.broken) return this.props.children
    return <Splash message="Oops, something broke. What you saved is still there." onRetry={this.restart} />
  }
}
