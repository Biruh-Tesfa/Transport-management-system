"use client";

import { useRouter } from "next/navigation";
import { signOutStaff } from "@/lib/use-staff-session";

export default function DemoLogoutButton() {
  const router = useRouter();

  return (
    <button
      className="logout-button"
      type="button"
      onClick={async () => {
        await signOutStaff();
        router.replace("/sign-in");
      }}
    >
      Sign out
    </button>
  );
}
