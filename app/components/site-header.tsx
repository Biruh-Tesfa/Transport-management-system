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

  const hasNavigation = showNavigation || Boolean(superAdminSession);

  return (
    <header className="border-b border-border" style={{ background: "var(--header-bg)" }}>
      <div
        className={
          hasNavigation
            ? "mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8"
            : "mx-auto flex max-w-[1200px] flex-nowrap items-center justify-between gap-2 px-2.5 py-3 sm:gap-4 sm:px-8 sm:py-5"
        }
      >
        <Link
          className={
            hasNavigation
              ? "flex min-w-0 items-center gap-3 no-underline"
              : "flex min-w-0 items-center gap-1.5 no-underline sm:gap-3"
          }
          href={brandHref ?? "/"}
          aria-label="Menaheriya home"
          onClick={onBrandClick}
          style={{ color: "var(--header-foreground)" }}
        >
          <span
            className={
              hasNavigation
                ? "brand-mark relative grid size-10 shrink-0 place-items-center rounded-full border-2"
                : "brand-mark relative grid size-8 shrink-0 place-items-center rounded-full border-2 sm:size-10"
            }
            style={{ borderColor: "color-mix(in oklch, var(--header-foreground) 38%, transparent)" }}
            aria-hidden="true"
          >
            <span />
          </span>
          <span className="min-w-0">
            <strong
              className={
                hasNavigation
                  ? "block text-base font-semibold tracking-tight"
                  : "block whitespace-nowrap text-sm font-semibold tracking-tight sm:text-base"
              }
            >
              Menaheriya
            </strong>
            <small
              className={
                hasNavigation
                  ? "mt-0.5 block truncate whitespace-nowrap text-[11px]"
                  : "mt-0.5 block truncate whitespace-nowrap text-[10px] sm:text-[11px]"
              }
              style={{ color: "var(--header-foreground)", opacity: 0.65 }}
            >
              {subtitle}
            </small>
          </span>
        </Link>

        {hasNavigation && (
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
                    boxShadow: active ? "inset 0 -2px 0 var(--highlight)" : "none",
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
          <div
            className={
              hasNavigation
                ? "flex w-full flex-wrap items-center gap-3 sm:w-auto sm:justify-end"
                : "flex shrink-0 flex-nowrap items-center justify-end gap-1.5 sm:gap-3"
            }
          >
            {isStaffRoute ? <DemoLogoutButton /> : null}
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}
