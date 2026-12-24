"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  checkAuth as apiCheckAuth,
  login as apiLogin,
  logout as apiLogout,
  register as apiRegister,
} from "./api";
import { setUnauthenticatedHandler } from "@/lib/api/client";
import { forgetSession } from "@/lib/config/session-cache";

interface AuthState {
  isAuthenticated: boolean;
  isLoading: boolean;
  email: string | null;
  // From psina Verify; role-gated UI only — the backend enforces the real check.
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [email, setEmail] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const router = useRouter();
  const queryClient = useQueryClient();

  useEffect(() => {
    // The session ran out: whoever signs in next may be somebody else.
    setUnauthenticatedHandler(() => {
      forgetSession(queryClient);
      setIsAuthenticated(false);
      setEmail(null);
      setIsAdmin(false);
      router.replace("/login");
    });
  }, [router, queryClient]);

  useEffect(() => {
    apiCheckAuth().then(({ authenticated, email: verifiedEmail, roles }) => {
      setIsAuthenticated(authenticated);
      setEmail(verifiedEmail);
      setIsAdmin(roles.includes("admin"));
      setIsLoading(false);
    });
  }, []);

  async function login(userEmail: string, password: string) {
    const res = await apiLogin(userEmail, password);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error((body as { message?: string }).message || "Invalid credentials");
    }
    const body = await res.json().catch(() => ({}));
    // Here as well as on the way out: a session can also end in another tab.
    forgetSession(queryClient);
    setIsAdmin(false);
    setEmail((body as { email?: string }).email || userEmail);
    setIsAuthenticated(true);
    // Roles come from Verify, not the login response.
    apiCheckAuth().then(({ roles }) => setIsAdmin(roles.includes("admin")));
  }

  async function register(userEmail: string, password: string) {
    const res = await apiRegister(userEmail, password);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error((body as { message?: string }).message || "Registration failed");
    }
    const body = await res.json().catch(() => ({}));
    forgetSession(queryClient);
    setIsAdmin(false);
    setEmail((body as { email?: string }).email || userEmail);
    setIsAuthenticated(true);
  }

  async function logout() {
    await apiLogout();
    forgetSession(queryClient);
    setIsAuthenticated(false);
    setEmail(null);
    setIsAdmin(false);
  }

  return (
    <AuthContext.Provider value={{ isAuthenticated, isLoading, email, isAdmin, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
