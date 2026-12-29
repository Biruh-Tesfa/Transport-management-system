"use client";

import { useEffect, useState, type ReactNode } from "react";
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
  const [menuOpen, setMenuOpen] = useState(false);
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

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  return (
    <header className="site-header" style={{ background: "var(--header-bg)" }}>
      <div className="site-header-inner">
        <Link
          className="site-header-brand"
          href={brandHref ?? "/"}
          aria-label="Menaheriya home"
          onClick={onBrandClick}
          style={{ color: "var(--header-foreground)" }}
        >
          <span
            className={hasNavigation ? "brand-mark site-header-mark" : "brand-mark site-header-mark site-header-mark-sm"}
            style={{ borderColor: "color-mix(in oklch, var(--header-foreground) 38%, transparent)" }}
            aria-hidden="true"
          >
            <span />
          </span>
          <span className="site-header-brand-text">
            <strong>Menaheriya</strong>
            <small style={{ color: "var(--header-foreground)", opacity: 0.65 }}>
              {subtitle}
            </small>
          </span>
        </Link>

        {hasNavigation && (
          <nav
            id="site-header-nav"
            className={menuOpen ? "site-header-nav is-open" : "site-header-nav"}
            aria-label="Main navigation"
          >
            {navItems.map((item) => {
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  className={active ? "site-header-link is-active" : "site-header-link"}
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

        {isStaffRoute || actions || hasNavigation ? (
          <div className="site-header-actions">
            {isStaffRoute ? <DemoLogoutButton /> : null}
            {actions}
            {hasNavigation ? (
              <button
                type="button"
                className="nav-toggle"
                aria-label="Menu"
                aria-expanded={menuOpen}
                aria-controls="site-header-nav"
                onClick={() => setMenuOpen((open) => !open)}
              >
                <span />
                <span />
                <span />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </header>
  );
}
