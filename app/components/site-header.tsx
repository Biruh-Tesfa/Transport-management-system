"use client";

import { type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import DemoLogoutButton from "@/app/components/demo-logout-button";
import { useDemoAdminSession } from "@/app/components/use-demo-admin-session";
import { useDemoSuperAdminSession } from "@/lib/super-admin-session";

export default function SiteHeader({
  subtitle,
  actions,
  onBrandClick,
  showNavigation = true,
  brandHref,
}: {
  subtitle: string;
  actions?: ReactNode;
  onBrandClick?: () => void;
  showNavigation?: boolean;
  brandHref?: string;
}) {
  const pathname = usePathname();
  const adminSession = useDemoAdminSession();
  const superAdminSession = useDemoSuperAdminSession();
  const isStaffRoute =
    pathname.startsWith("/admin") ||
    pathname.startsWith("/passanger") ||
    pathname.startsWith("/boarding");
  const navItems = superAdminSession
    ? [
        { href: "/", label: "Passenger view" },
        { href: "/super-admin", label: "Super Admin" },
      ]
    : isStaffRoute
    ? [
        { href: "/passanger", label: "Passenger view" },
        { href: "/admin", label: "My dashboard" },
      ]
    : adminSession
    ? [
        { href: "/passanger", label: "Passenger view" },
        { href: "/admin", label: "My dashboard" },
      ]
    : [
        { href: "/", label: "Passenger" },
      ];

  return (
    <header className="border-b border-border" style={{ background: "var(--header-bg)" }}>
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Link
          className="flex items-center gap-3 no-underline"
          href={brandHref ?? "/"}
          aria-label="Menaheriya home"
          onClick={onBrandClick}
          style={{ color: "var(--header-foreground)" }}
        >
          <span
            className="brand-mark relative grid size-10 shrink-0 place-items-center rounded-full border-2 border-primary"
            aria-hidden="true"
          >
            <span />
          </span>
          <span>
            <strong className="block text-base font-semibold tracking-tight">Menaheriya</strong>
            <small className="mt-0.5 block text-[11px]" style={{ color: "var(--header-foreground)", opacity: 0.65 }}>{subtitle}</small>
          </span>
        </Link>

        {(showNavigation || Boolean(superAdminSession)) && (
          <nav
            className="order-3 flex w-full items-center gap-1 overflow-x-auto sm:order-none sm:w-auto"
            aria-label="Main navigation"
          >
            {navItems.map((item) => {
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  className="inline-flex min-h-10 shrink-0 items-center rounded-xl px-3 text-xs font-semibold transition-colors"
                  style={{
                    color: active ? "var(--header-foreground)" : "var(--header-foreground)",
                    opacity: active ? 1 : 0.65,
                    background: active ? "var(--primary)" : "transparent",
                  }}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}

        {isStaffRoute || actions ? (
          <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto sm:justify-end">
            {isStaffRoute ? <DemoLogoutButton /> : null}
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}
