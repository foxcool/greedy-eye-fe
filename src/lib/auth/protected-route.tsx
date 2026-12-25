"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "./auth-context";
import { SignOutButton } from "./sign-out-button";

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, email, emailTaken } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-muted-foreground text-sm">Loading...</div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  if (emailTaken) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="max-w-md space-y-4 rounded-lg border border-border bg-card p-6">
          <h1 className="text-xl font-semibold text-foreground">This account cannot be used here</h1>
          <p className="text-sm text-muted-foreground">
            {email ? `The email ${email}` : "Your email"} already belongs to another account, so there is
            nothing to show. Contact the administrator, or sign out and use a different email.
          </p>
          <SignOutButton />
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
