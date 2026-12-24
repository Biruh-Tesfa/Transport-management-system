"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function SignOutPage() {
  const router = useRouter();
  useEffect(() => {
    fetch("/api/auth/logout", { method: "POST" }).finally(() => router.replace("/"));
  }, [router]);
  return <main className="auth-screen"><p role="status">Signing out…</p></main>;
}