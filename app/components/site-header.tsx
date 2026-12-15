"use client";

import { useState, type ReactNode } from "react";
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
  const [language, setLanguage] = useState<"EN" | "AM">("EN");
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
    <header className="topbar">
      <div className="topbar-inner">
        <Link className="brand" href={brandHref ?? "/"} aria-label="Menaheriya home" onClick={onBrandClick}>
          <span className="brand-mark"><span /></span>
          <span>
            <strong>Menaheriya</strong>
            <small>{subtitle}</small>
          </span>
        </Link>

        {(showNavigation || Boolean(superAdminSession)) && (
          <nav className="primary-nav" aria-label="Main navigation">
            {navItems.map((item) => {
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  className={`nav-link ${active ? "active" : ""}`}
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
          <div className="header-actions">
            {isStaffRoute ? <DemoLogoutButton /> : null}
            {actions}
            {isStaffRoute ? (
              <div className="language-switch" aria-label="Language">
                <button
                  type="button"
                  className={language === "EN" ? "active" : ""}
                  onClick={() => setLanguage("EN")}
                >
                  EN
                </button>
                <button
                  type="button"
                  className={language === "AM" ? "active" : ""}
                  onClick={() => setLanguage("AM")}
                >
                  አማ
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </header>
  );
}
