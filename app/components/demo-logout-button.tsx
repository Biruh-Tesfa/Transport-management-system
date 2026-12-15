"use client";

import { useRouter } from "next/navigation";
import { clearDemoAdminSession } from "@/lib/admin-session";

export default function DemoLogoutButton() {
  const router = useRouter();

  return (
    <button
      className="logout-button"
      type="button"
      onClick={() => {
        clearDemoAdminSession();
        router.replace("/auth_admin");
      }}
    >
      Sign out
    </button>
  );
}
