"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  checkAuth as apiCheckAuth,
  login as apiLogin,
  logout as apiLogout,
  register as apiRegister,
  setShownUser,
  type AuthCheckResult,
} from "./api";
import { setSessionHandlers } from "@/lib/api/client";
import { forgetSession } from "@/lib/config/session-cache";

interface AuthState {
  isAuthenticated: boolean;
  isLoading: boolean;
  email: string | null;
  // From psina Verify; role-gated UI only — the backend enforces the real check.
  isAdmin: boolean;
  // The backend knows this email under another account and serves nothing.
  emailTaken: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  /** Throws when the sign-out did not happen; the person is then still signed in. */
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

interface Person {
  authenticated: boolean;
  userId: string | null;
  email: string | null;
  isAdmin: boolean;
}

const NOBODY: Person = { authenticated: false, userId: null, email: null, isAdmin: false };

// By id: an account may have no email. By email only while an id is not known yet.
const isSamePerson = (a: Person, b: AuthCheckResult) =>
  a.authenticated === b.authenticated &&
  (a.userId && b.userId ? a.userId === b.userId : a.email?.toLowerCase() === b.email?.toLowerCase());

const CHANNEL = "greedy-eye-session";

/**
 * Tabs share the session cookie, so a sign-in or sign-out in one changes who all
 * of them are. The tab where it happened tells the others, without saying who:
 * each asks the server itself. Only that tab speaks; one that was told, or that
 * found out on waking, stays silent, or tabs would answer each other forever.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  // null: not known yet, being read.
  const [person, setPerson] = useState<Person | null>(null);
  const [emailTaken, setEmailTaken] = useState(false);
  // The same person for code that runs between renders.
  const current = useRef<Person | null>(null);
  // Goes up with every change and every reading: an older reading is out of date.
  const turn = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  const router = useRouter();
  const queryClient = useQueryClient();

  const show = useCallback((next: Person | null) => {
    turn.current++;
    current.current = next;
    setShownUser(next?.userId ?? null);
    setPerson(next);
  }, []);

  const forget = useCallback(() => {
    forgetSession(queryClient);
    setEmailTaken(false);
  }, [queryClient]);

  const startOver = useCallback(() => {
    forget();
    // Rendered at once: a mounted screen holds on to its numbers after the cache
    // is gone, and a fast answer would otherwise come before it is taken down.
    flushSync(() => show(null));
  }, [forget, show]);

  /** Show who the server says is signed in, starting over if it is another person. */
  const follow = useCallback((found: AuthCheckResult) => {
    const before = current.current;
    if (before?.authenticated && !isSamePerson(before, found)) startOver();
    const { authenticated, userId, email, roles } = found;
    show({ authenticated, userId, email, isAdmin: roles.includes("admin") });
  }, [show, startOver]);

  const readPerson = useCallback(() => {
    const mine = ++turn.current;
    apiCheckAuth().then((found) => {
      if (mine !== turn.current) return;
      // A tab often wakes before the network does; that signs nobody out.
      if (current.current && found.noAnswer) return;
      follow(found);
    });
  }, [follow]);

  const tellOtherTabs = useCallback(() => channel.current?.postMessage("changed"), []);

  useEffect(() => {
    setSessionHandlers({
      // The session ran out: whoever signs in next may be somebody else.
      ended: () => {
        // A late refusal of a request made before the change: the reading decides.
        if (!current.current?.authenticated) return;
        forget();
        show(NOBODY);
        tellOtherTabs();
        router.replace("/login");
      },
      renewed: follow,
      emailTaken: () => setEmailTaken(true),
    });
  }, [router, forget, show, follow, tellOtherTabs]);

  useEffect(() => {
    readPerson();
  }, [readPerson]);

  useEffect(() => {
    // Nobody signs in with a fixed user, so there is nothing to follow.
    if (process.env.NEXT_PUBLIC_MOCK_USER_ID) return;

    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel(CHANNEL);
      channel.current.onmessage = () => {
        startOver();
        readPerson();
      };
    }
    // A sleeping tab misses messages.
    const onWake = () => {
      if (document.visibilityState === "visible") readPerson();
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("online", onWake);
    return () => {
      channel.current?.close();
      channel.current = null;
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("online", onWake);
    };
  }, [readPerson, startOver]);

  async function signedIn(email: string) {
    // Here as well as on the way out: a session can also end in another tab.
    forget();
    tellOtherTabs();
    const mine = ++turn.current;
    // Only Verify gives the id and the roles.
    const found = await apiCheckAuth();
    if (mine !== turn.current) return;
    follow(found.noAnswer ? { authenticated: true, userId: null, email, roles: [] } : found);
  }

  async function login(userEmail: string, password: string) {
    const res = await apiLogin(userEmail, password);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error((body as { message?: string }).message || "Invalid credentials");
    }
    const body = await res.json().catch(() => ({}));
    await signedIn((body as { email?: string }).email || userEmail);
  }

  async function register(userEmail: string, password: string) {
    const res = await apiRegister(userEmail, password);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error((body as { message?: string }).message || "Registration failed");
    }
    const body = await res.json().catch(() => ({}));
    await signedIn((body as { email?: string }).email || userEmail);
  }

  async function logout() {
    await apiLogout();
    forget();
    show(NOBODY);
    tellOtherTabs();
  }

  const { authenticated: isAuthenticated, email, isAdmin } = person ?? NOBODY;
  const isLoading = person === null;

  return (
    <AuthContext.Provider value={{ isAuthenticated, isLoading, email, isAdmin, emailTaken, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
