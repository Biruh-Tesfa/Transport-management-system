import { Suspense } from "react";
import { SignIn } from "@clerk/nextjs";

export const instant = false;

export default function SignInPage() {
  return (
    <main className="auth-screen">
      <Suspense fallback={<p role="status">Loading sign in…</p>}>
        <SignIn />
      </Suspense>
    </main>
  );
}