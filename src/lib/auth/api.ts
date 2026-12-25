// Auth API — psina service, cookie flow.
//
// Psina sets HttpOnly cookies (psina_access + psina_refresh) on login.
// All requests use credentials:'include' so cookies are sent automatically.
// Traefik forwardAuth calls psina /verify which reads the cookie server-side.
//
// JWT/Bearer flow (KrakenD etc.) is not implemented here intentionally.
// When needed, introduce NEXT_PUBLIC_AUTH_MODE=jwt and a separate implementation
// that stores tokens in memory (not localStorage — XSS risk) and sends Bearer headers.

const AUTH_BASE = "/auth.v1.AuthService";

export async function login(email: string, password: string): Promise<Response> {
  return fetch(`${AUTH_BASE}/Login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
    credentials: "include",
  });
}

export async function register(email: string, password: string): Promise<Response> {
  return fetch(`${AUTH_BASE}/Register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
    credentials: "include",
  });
}

/** Throws unless the service ended the session: until then the person is still signed in. */
export async function logout(): Promise<void> {
  // A fixed user has no session to end.
  if (process.env.NEXT_PUBLIC_MOCK_USER_ID) return;
  const res = await fetch(`${AUTH_BASE}/Logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    credentials: "include",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Logout failed: HTTP ${res.status}`);
}

export interface AuthCheckResult {
  authenticated: boolean
  email: string | null
  roles: string[]
  /** Nobody said who is signed in: the network or the auth service is down. */
  noAnswer?: boolean
}

const UNAUTHENTICATED: AuthCheckResult = { authenticated: false, email: null, roles: [] }
const NO_ANSWER: AuthCheckResult = { ...UNAUTHENTICATED, noAnswer: true }
const refused = (status: number) => status === 401 || status === 403

interface VerifyBody {
  email?: string
  roles?: string[]
}

export async function checkAuth(): Promise<AuthCheckResult> {
  if (process.env.NEXT_PUBLIC_MOCK_USER_ID) {
    return { authenticated: true, email: "demo@greedyeye.local", roles: [] }
  }

  try {
    const res = await fetch(`${AUTH_BASE}/Verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      credentials: "include",
    })
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as VerifyBody
      return { authenticated: true, email: body.email ?? null, roles: body.roles ?? [] }
    }
    // Access token expired — attempt silent refresh via refresh cookie
    if (res.status === 401) return refreshSession()
    return refused(res.status) ? UNAUTHENTICATED : NO_ANSWER
  } catch {
    return NO_ANSWER
  }
}

// Single Verify call without refresh retry (avoids refresh loops).
async function checkAuthOnce(): Promise<AuthCheckResult> {
  try {
    const res = await fetch(`${AUTH_BASE}/Verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      credentials: "include",
    })
    if (!res.ok) return refused(res.status) ? UNAUTHENTICATED : NO_ANSWER
    const body = (await res.json().catch(() => ({}))) as VerifyBody
    return { authenticated: true, email: body.email ?? null, roles: body.roles ?? [] }
  } catch {
    return NO_ANSWER
  }
}

// Single-flight guard for token refresh.
//
// Psina rotates refresh tokens: each successful Refresh revokes the presented
// token and issues a new one, and re-presenting a revoked token trips reuse
// detection, which revokes the whole token family and logs the user out. On
// load the auth check and every data request can hit a 401 at once — without
// coalescing, they would each POST /Refresh with the same cookie, so the first
// rotates it and the rest replay the now-revoked token and kill the session.
// Sharing one in-flight promise means exactly one rotation happens per burst.
let inflightRefresh: Promise<AuthCheckResult> | null = null

// Goes up whenever the person may have changed: what was asked before that is
// not answered to whoever is here now.
let session = 0
export const currentSession = () => session

export function startNewSession(): void {
  session++
  // Its answer is about the session before.
  inflightRefresh = null
}

/**
 * Renew the session and say whose it is: tabs share the cookie, so it may belong
 * to somebody who signed in elsewhere meanwhile. Only a refusal means that nobody
 * is signed in; without an answer the session may well be alive.
 */
export function refreshSession(): Promise<AuthCheckResult> {
  if (inflightRefresh) return inflightRefresh
  const refresh = doRefresh().finally(() => {
    if (inflightRefresh === refresh) inflightRefresh = null
  })
  inflightRefresh = refresh
  return refresh
}

async function doRefresh(): Promise<AuthCheckResult> {
  try {
    // Psina reads refresh_token from psina_refresh cookie (body field empty → cookie fallback)
    const res = await fetch(`${AUTH_BASE}/Refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      credentials: "include",
    });
    if (res.ok) return checkAuthOnce()
    // 400: there is no refresh cookie. Any other 4xx, such as a proxy's 429, is
    // not a verdict on the session.
    return res.status === 400 || refused(res.status) ? UNAUTHENTICATED : NO_ANSWER
  } catch {
    return NO_ANSWER
  }
}
