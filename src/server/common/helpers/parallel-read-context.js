import { AsyncLocalStorage } from 'node:async_hooks'

// API clients are shared across requests. Scope cancellation to one prerequisite.
export const parallelReadSignal = new AsyncLocalStorage()

export class SupersededReadError extends Error {}
