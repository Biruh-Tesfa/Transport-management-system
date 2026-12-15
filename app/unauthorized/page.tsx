import Link from "next/link";

export default function UnauthorizedPage() {
  return (
    <main className="auth-screen">
      <section className="auth-message">
        <p className="eyebrow dark">Staff access</p>
        <h1>Admin access required</h1>
        <p>Your account is signed in, but it is not assigned the admin role.</p>
        <Link href="/">Return to ticket booking</Link>
      </section>
    </main>
  );
}
