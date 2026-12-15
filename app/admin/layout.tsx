import { Suspense } from "react";
import type { ReactNode } from "react";
import DemoStaffGate from "@/app/components/demo-staff-gate";

export default async function AdminLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <Suspense fallback={<main className="auth-screen"><p role="status">Loading staff dashboard...</p></main>}>
      <DemoStaffGate>{children}</DemoStaffGate>
    </Suspense>
  );
}
