import { currentSession, refreshSession, shownUserHeader, type AuthCheckResult } from '@/lib/auth/api'

interface ApiClientOptions {
  baseURL?: string
  headers?: HeadersInit
  timeout?: number
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  params?: Record<string, string | number | boolean>
  timeout?: number
}

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public response?: unknown
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** The answer to a request made before the person changed. It is nobody's: neither shown nor acted on. */
class OutlivedSessionError extends ApiError {
  constructor() {
    super(401, 'The session this request belongs to is over')
    this.name = 'OutlivedSessionError'
  }
}

/** Call before a request; what it returns throws if the person has changed since. */
function sessionGuard(): () => void {
  const session = currentSession()
  return () => {
    if (session !== currentSession()) throw new OutlivedSessionError()
  }
}

/** What the client learns about the session on the way, for the auth layer to act on. */
interface SessionHandlers {
  /** Nobody is signed in any more. */
  ended: () => void
  /** The token was renewed, and this is whose session it is. */
  renewed: (found: AuthCheckResult) => void
  /** The backend will not serve this person at all. */
  emailTaken: () => void
}
let sessionHandlers: SessionHandlers | null = null

export function setSessionHandlers(handlers: SessionHandlers) {
  sessionHandlers = handlers
}

// shortcut: known by its text, as the refusal has no code of its own; replace when the backend gives it one (personal-z6k8).
const isEmailTaken = (error: unknown) =>
  error instanceof ApiError &&
  (error.response as { code?: string } | undefined)?.code === 'failed_precondition' &&
  error.message.startsWith('this email already belongs to another account')

function redirectToLogin() {
  if (sessionHandlers) {
    // Uses the Next.js router, which respects basePath.
    sessionHandlers.ended()
  } else if (typeof window !== 'undefined') {
    window.location.href = '/login'
  }
}

class ApiClient {
  // Empty string means relative URLs (behind Traefik proxy).
  private baseURL: string
  private defaultHeaders: HeadersInit
  private defaultTimeout: number

  constructor(options: ApiClientOptions = {}) {
    // Use ?? (not ||) so that empty string is preserved as "use relative URLs"
    const envUrl = process.env.NEXT_PUBLIC_API_URL
    this.baseURL = options.baseURL ?? envUrl ?? 'http://localhost:8080'
    const mockUserId = process.env.NEXT_PUBLIC_MOCK_USER_ID
    this.defaultHeaders = {
      'Content-Type': 'application/json',
      ...(mockUserId ? { 'X-User-Id': mockUserId, 'X-User-Email': 'dev@greedyeye.local' } : {}),
      ...options.headers,
    }
    // 10s suits a read. It does not suit every call, and until this default was
    // per-request overridable it was silently applied to account sync too — a
    // multi-chain operation measured at ~22s. Prod 2026-07-25 shows the result:
    // syncs aborted at 10.005s server-side, mid-write. A long call passes its
    // own timeout; see syncAccount.
    this.defaultTimeout = options.timeout ?? 10000  // 10s — fail fast
  }

  private async doFetch<T>(url: string, options: RequestInit, timeoutMs = this.defaultTimeout): Promise<T> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)

    // Attach Bearer token if available (psina JWT flow)
    const response = await fetch(url, {
      ...options,
      credentials: 'include',
      signal: controller.signal,
    })

    clearTimeout(timeout)

    if (!response.ok) {
      const error = await response.json().catch(() => ({}))
      throw new ApiError(
        response.status,
        (error as { message?: string }).message || `HTTP ${response.status}: ${response.statusText}`,
        error
      )
    }

    const text = await response.text()
    return text ? JSON.parse(text) : ({} as T)
  }

  // No retries here: that is TanStack Query's job, the only layer that knows a
  // read from a write (see query-client.ts). The one re-send is after a 401
  // refresh — the server rejected the call without running it, so it is safe
  // even for a write, as long as the same person is signed in.
  private async fetchWithRefresh<T>(url: string, options: RequestInit, timeoutMs?: number): Promise<T> {
    const checkSession = sessionGuard()
    const send = async () => {
      try {
        const answer = await this.doFetch<T>(url, { ...options, headers: { ...options.headers, ...shownUserHeader() } }, timeoutMs)
        checkSession()
        return answer
      } catch (error) {
        checkSession()
        if (isEmailTaken(error)) sessionHandlers?.emailTaken()
        throw error
      }
    }
    try {
      return await send()
    } catch (error) {
      if (error instanceof OutlivedSessionError || !(error instanceof ApiError && error.status === 401)) throw error

      const found = await refreshSession()
      checkSession()
      if (found.noAnswer) throw new ApiError(503, 'The sign-in service did not answer. Try again in a moment.')
      if (!found.authenticated) {
        redirectToLogin()
        throw error
      }
      // Starts a new session if it is another person's.
      sessionHandlers?.renewed(found)
      checkSession()
      return send()
    }
  }

  private buildURL(path: string, params?: Record<string, string | number | boolean>): string {
    if (!this.baseURL) {
      // Relative URL — served behind a proxy (e.g. Traefik)
      if (!params) return path
      const qs = new URLSearchParams(
        Object.entries(params).map(([k, v]) => [k, String(v)])
      ).toString()
      return `${path}?${qs}`
    }

    const url = new URL(path, this.baseURL)
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        url.searchParams.append(key, String(value))
      })
    }
    return url.toString()
  }

  async get<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const { params, timeout, ...fetchOptions } = options
    const url = this.buildURL(path, params)

    return this.fetchWithRefresh<T>(url, {
      method: 'GET',
      headers: { ...this.defaultHeaders, ...fetchOptions.headers },
      ...fetchOptions,
    }, timeout)
  }

  async post<T>(path: string, data?: unknown, options: RequestOptions = {}): Promise<T> {
    const { params, timeout, ...fetchOptions } = options
    const url = this.buildURL(path, params)

    return this.fetchWithRefresh<T>(url, {
      method: 'POST',
      headers: { ...this.defaultHeaders, ...fetchOptions.headers },
      body: data ? JSON.stringify(data) : undefined,
      ...fetchOptions,
    }, timeout)
  }

  async put<T>(path: string, data?: unknown, options: RequestOptions = {}): Promise<T> {
    const { params, timeout, ...fetchOptions } = options
    const url = this.buildURL(path, params)

    return this.fetchWithRefresh<T>(url, {
      method: 'PUT',
      headers: { ...this.defaultHeaders, ...fetchOptions.headers },
      body: data ? JSON.stringify(data) : undefined,
      ...fetchOptions,
    }, timeout)
  }

  async delete<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const { params, timeout, ...fetchOptions } = options
    const url = this.buildURL(path, params)

    return this.fetchWithRefresh<T>(url, {
      method: 'DELETE',
      headers: { ...this.defaultHeaders, ...fetchOptions.headers },
      ...fetchOptions,
    }, timeout)
  }
}

// Singleton instance
export const apiClient = new ApiClient()
export { ApiClient, ApiError, OutlivedSessionError }
export type { ApiClientOptions, RequestOptions }
