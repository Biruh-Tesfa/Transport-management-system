"use client";

import { useClerk } from "@clerk/nextjs";
import { useEffect } from "react";

export default function SignOutPage() {
  const { signOut } = useClerk();
  useEffect(() => {
    void signOut({ redirectUrl: "/sign-in" });
  }, [signOut]);
  return <main className="auth-screen"><p role="status">Signing out…</p></main>;
}