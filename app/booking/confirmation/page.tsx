import { Suspense } from "react";
import BookingConfirmationClient from "./confirmation-client";

export default function BookingConfirmationPage() {
  return (
    <Suspense fallback={<main className="auth-screen"><p role="status">Loading payment confirmation...</p></main>}>
      <BookingConfirmationClient />
    </Suspense>
  );
}
