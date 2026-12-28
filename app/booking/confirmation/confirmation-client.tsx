"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

type ConfirmationStatus = "loading" | "approved" | "pending" | "rejected" | "not_found";

export default function BookingConfirmationClient() {
  const params = useSearchParams();
  const bookingId = params.get("bookingId");
  const orderId = params.get("orderId");
  const [status, setStatus] = useState<ConfirmationStatus>("loading");
  const [attempts, setAttempts] = useState(0);
  const displayStatus: ConfirmationStatus = bookingId ? status : "not_found";

  useEffect(() => {
    if (!bookingId) return;
    const MAX_ATTEMPTS = 10;
    const POLL_INTERVAL_MS = 3_000;
    const poll = async () => {
      try {
        const response = await fetch(
          `/api/bookings/${encodeURIComponent(bookingId)}/status`,
          { cache: "no-store" }
        );
        if (response.status === 404) {
          setStatus("not_found");
          return;
        }
        if (!response.ok) return;
        const data = (await response.json()) as { status?: string };
        if (data.status === "PAID" || data.status === "PARTIALLY_BOARDED" || data.status === "BOARDED") {
          setStatus("approved");
          return;
        }
        if (data.status === "CANCELLED" || data.status === "EXPIRED" || data.status === "REFUNDED") {
          setStatus("rejected");
          return;
        }
      } catch {}
      setAttempts((prev) => {
        const next = prev + 1;
        if (next >= MAX_ATTEMPTS) setStatus("pending");
        return next;
      });
    };
    void poll();
    const timer = setInterval(() => {
      setAttempts((current) => {
        if (current >= MAX_ATTEMPTS) {
          clearInterval(timer);
          return current;
        }
        void poll();
        return current;
      });
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [bookingId]);

  return (
    <main className="auth-screen">
      <section className="auth-message demo-login-card" style={{ maxWidth: 480 }}>
        {displayStatus === "loading" && (
          <>
            <p className="eyebrow dark">Payment confirmation</p>
            <h1>Checking your payment…</h1>
            <p style={{ color: "var(--muted-foreground)" }}>This usually takes a few seconds. Please do not close this page.</p>
            <div role="status" aria-label="Loading" style={{ margin: "24px auto", width: 36, height: 36, borderRadius: "50%", border: "3px solid var(--border)", borderTopColor: "var(--primary)", animation: "spin 0.8s linear infinite" }} />
            <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
            {attempts > 3 && <p style={{ fontSize: 12, color: "var(--muted-foreground)" }}>Still verifying your payment… ({attempts * 3}s)</p>}
          </>
        )}
        {displayStatus === "approved" && (
          <>
            <p className="eyebrow dark" style={{ color: "var(--success)" }}>Payment approved</p>
            <h1>Your ticket is confirmed ✓</h1>
            <p style={{ color: "var(--muted-foreground)" }}>Show your certificate code and QR token to station staff when boarding.</p>
            {bookingId && <div style={{ margin: "20px 0", padding: "14px 18px", background: "var(--success-soft)", borderRadius: 10, border: "1px solid color-mix(in oklch, var(--success) 24%, var(--border))", fontFamily: "monospace", fontSize: 13, color: "var(--success-ink)", wordBreak: "break-all" }}>Booking ID: {bookingId}{orderId && <><br />Order: {orderId}</>}</div>}
            <Link href="/" className="primary-button" style={{ display: "block", textAlign: "center", marginTop: 8 }}>Back to departures</Link>
          </>
        )}
        {displayStatus === "pending" && (
          <>
            <p className="eyebrow dark" style={{ color: "var(--warning-ink)" }}>Payment pending</p>
            <h1>We are verifying your payment</h1>
            <p style={{ color: "var(--muted-foreground)" }}>Your payment is being verified. Your ticket will be confirmed automatically.</p>
            {bookingId && <div style={{ margin: "16px 0", padding: "14px 18px", background: "var(--warning-soft)", borderRadius: 10, border: "1px solid color-mix(in oklch, var(--highlight) 40%, var(--border))", fontFamily: "monospace", fontSize: 13, color: "var(--warning-ink)", wordBreak: "break-all" }}>{bookingId}</div>}
            <Link href="/" className="primary-button" style={{ display: "block", textAlign: "center", marginTop: 8 }}>Back to departures</Link>
          </>
        )}
        {displayStatus === "rejected" && (
          <>
            <p className="eyebrow dark" style={{ color: "var(--danger)" }}>Payment not approved</p>
            <h1>Your booking was not completed</h1>
            <p style={{ color: "var(--muted-foreground)" }}>The payment could not be verified. The seats have been released.</p>
            <Link href="/" className="primary-button" style={{ display: "block", textAlign: "center", marginTop: 16 }}>Try again</Link>
          </>
        )}
        {displayStatus === "not_found" && (
          <>
            <p className="eyebrow dark">Booking not found</p>
            <h1>We could not find this booking</h1>
            <p style={{ color: "var(--muted-foreground)" }}>The booking ID in the URL is invalid or has expired.</p>
            <Link href="/" className="primary-button" style={{ display: "block", textAlign: "center", marginTop: 16 }}>Back to departures</Link>
          </>
        )}
      </section>
    </main>
  );
}
