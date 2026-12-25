"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useAuth } from "./auth-context";

const TOAST = "sign-out";

export function SignOutButton() {
  const { logout } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Signed out after all, here or in another tab: the message is no longer true.
  useEffect(() => () => { toast.dismiss(TOAST) }, []);

  async function signOut() {
    setBusy(true);
    try {
      await logout();
      router.replace("/login");
    } catch {
      // Stays until closed: somebody walking away must not take this for a sign-out.
      toast.error("You are still signed in", {
        id: TOAST,
        description: "Signing out did not work. Try again.",
        duration: Infinity,
        closeButton: true,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={signOut}
      disabled={busy}
      className="px-3 py-1.5 bg-secondary hover:bg-secondary/80 rounded-md text-sm font-medium text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
    >
      Sign out
    </button>
  );
}
