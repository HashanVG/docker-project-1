"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import "./app-shell.css";

function NavIcon({ name }) {
  const props = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
  };

  switch (name) {
    case "dashboard":
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "analytics":
      return (
        <svg {...props}>
          <path d="M3 3v18h18" />
          <path d="M7 14l4-4 4 3 5-6" />
        </svg>
      );
    case "movements":
      return (
        <svg {...props}>
          <path d="M7 16V4m0 0L3 8m4-4l4 4" />
          <path d="M17 8v12m0 0l4-4m-4 4l-4-4" />
        </svg>
      );
    case "suppliers":
      return (
        <svg {...props}>
          <path d="M3 21h18" />
          <path d="M5 21V7l8-4v18" />
          <path d="M19 21V11l-6-4" />
          <path d="M9 9v.01M9 12v.01M9 15v.01" />
        </svg>
      );
    case "orders":
      return (
        <svg {...props}>
          <circle cx="9" cy="20" r="1.5" />
          <circle cx="18" cy="20" r="1.5" />
          <path d="M2 3h3l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h9.5a1.5 1.5 0 0 0 1.4-1.1L21 7H6" />
        </svg>
      );
    case "procurement":
      return (
        <svg {...props}>
          <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />
          <path d="M22 12A10 10 0 0 0 12 2v10z" />
        </svg>
      );
    case "users":
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "audit":
    default:
      return (
        <svg {...props}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="M8 13h8M8 17h5" />
        </svg>
      );
  }
}

const navigation = [
  {
    title: "MENU",
    items: [
      { name: "Dashboard", href: "/", icon: "dashboard" },
      { name: "Inventory Analytics", href: "/analytics", icon: "analytics" },
      { name: "Stock Movements", href: "/stock-movements", icon: "movements" },
    ],
  },
  {
    title: "PROCUREMENT",
    items: [
      { name: "Suppliers", href: "/suppliers", icon: "suppliers" },
      { name: "Purchase Orders", href: "/purchase-orders", icon: "orders" },
      {
        name: "Procurement Analytics",
        href: "/procurement-analytics",
        icon: "procurement",
      },
    ],
  },
  {
    title: "ADMINISTRATION",
    items: [
      { name: "User Management", href: "/users", icon: "users", admin: true },
      { name: "Audit Logs", href: "/audit-logs", icon: "audit", admin: true },
    ],
  },
];

export default function AppShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();

  const [user, setUser] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");
  const [quickSearch, setQuickSearch] = useState("");

  const isLogin = pathname === "/login";

  useEffect(() => {
    if (isLogin) {
      setUser(null);
      return;
    }

    const controller = new AbortController();

    async function loadUser() {
      try {
        const response = await fetch("/api/auth/me", {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });

        if (response.status === 401) {
          router.replace("/login");
          return;
        }

        if (!response.ok) {
          throw new Error("Unable to load user profile.");
        }

        const data = await response.json();
        setUser(data.user);
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(err.message);
        }
      }
    }

    loadUser();

    return () => controller.abort();
  }, [isLogin, router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  function isActive(href) {
    if (href === "/") {
      return pathname === "/";
    }

    return pathname === href || pathname.startsWith(href + "/");
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    const q = quickSearch.trim();
    if (!q) {
      router.push("/#inventory");
      return;
    }
    router.push(`/?search=${encodeURIComponent(q)}#inventory`);
  }

  async function logout() {
    if (loggingOut) return;

    setLoggingOut(true);
    setError("");

    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Logout failed. Please try again.");
      }

      setUser(null);
      router.replace("/login");
      router.refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoggingOut(false);
    }
  }

  if (isLogin) {
    return children;
  }

  const currentPage = navigation
    .flatMap((group) => group.items)
    .find((item) => isActive(item.href));

  const initials = (user?.name || "SF")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");

  const roleLabel = user?.role
    ? user.role.charAt(0).toUpperCase() + user.role.slice(1) + " Access"
    : "Workspace";

  return (
    <div className={`sf-shell ${collapsed ? "sf-shell-collapsed" : ""}`}>
      {mobileOpen && (
        <button
          className="sf-shell-overlay"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside className={`sf-shell-sidebar ${mobileOpen ? "sf-shell-open" : ""}`}>
        <div className="sf-shell-brand">
          <Link href="/" className="sf-shell-brand-link">
            <div className="sf-shell-logo" aria-hidden="true">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="white"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 2L2 7l10 5 10-5-10-5z" />
                <path d="M2 17l10 5 10-5" />
                <path d="M2 12l10 5 10-5" />
              </svg>
            </div>

            <div className="sf-shell-brand-text">
              <strong>StockFlow</strong>
              <small>Inventory Suite</small>
            </div>
          </Link>
        </div>

        <nav className="sf-shell-navigation" aria-label="Main navigation">
          {navigation.map((group) => {
            const items = group.items.filter(
              (item) => !item.admin || user?.role === "admin"
            );

            if (!items.length) return null;

            return (
              <section key={group.title}>
                <h3>{group.title}</h3>

                {items.map((item) => {
                  const active = isActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={item.name}
                      aria-label={item.name}
                      aria-current={active ? "page" : undefined}
                      className={
                        active ? "sf-shell-link sf-shell-active" : "sf-shell-link"
                      }
                    >
                      <span className="sf-shell-icon">
                        <NavIcon name={item.icon} />
                      </span>

                      <span className="sf-shell-label">{item.name}</span>

                      <span className="sf-shell-chevron" aria-hidden="true">
                        ›
                      </span>
                    </Link>
                  );
                })}
              </section>
            );
          })}
        </nav>

        <div className="sf-shell-bottom">
          <div className="sf-shell-promo">
            <div className="sf-shell-promo-head">
              <span className="sf-shell-live-pill">
                <i className="sf-shell-live-dot" />
                Live Stack
              </span>
              <span className="sf-shell-promo-role">
                {(user?.role || "user").toUpperCase()}
              </span>
            </div>

            <p className="sf-shell-promo-text">
              Next.js · Express · PostgreSQL · Redis
            </p>

            <button
              className="sf-shell-logout"
              onClick={logout}
              disabled={loggingOut}
              title="Sign Out"
              aria-label="Logout"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>

              <span className="sf-shell-label">
                {loggingOut ? "Signing out..." : "Sign Out"}
              </span>
            </button>
          </div>
        </div>
      </aside>

      <div className="sf-shell-main">
        <header className="sf-shell-header">
          <div className="sf-shell-header-left">
            <button
              className="sf-shell-toggle sf-shell-desktop-toggle"
              onClick={() => setCollapsed((value) => !value)}
              aria-label="Toggle sidebar"
              aria-expanded={!collapsed}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <line x1="9" y1="3" x2="9" y2="21" />
              </svg>
            </button>

            <button
              className="sf-shell-toggle sf-shell-mobile-toggle"
              onClick={() => setMobileOpen((value) => !value)}
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>

            <h1 className="sf-shell-page-title">
              {currentPage?.name || "Dashboard"}
            </h1>

            <form className="sf-shell-search" onSubmit={handleSearchSubmit}>
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="search"
                placeholder="Search products, SKUs..."
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                aria-label="Global product search"
              />
            </form>
          </div>

          <div className="sf-shell-header-right">
            <Link
              href="/purchase-orders"
              className="sf-shell-icon-btn"
              title="Purchase Orders"
              aria-label="Purchase Orders"
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                <polyline points="22,6 12,13 2,6" />
              </svg>
            </Link>

            <Link
              href="/#stock-alerts"
              className="sf-shell-icon-btn"
              title="Stock Alerts"
              aria-label="Stock Alerts"
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
            </Link>

            <div className="sf-shell-divider" aria-hidden="true" />

            <div className="sf-shell-user-pill">
              <div className="sf-shell-avatar">{initials}</div>
              <div className="sf-shell-user-meta">
                <strong>{user?.name || "StockFlow User"}</strong>
                <span>{roleLabel}</span>
              </div>
            </div>
          </div>
        </header>

        {error && (
          <div className="sf-shell-error" role="alert">
            {error}
          </div>
        )}

        <div className="sf-shell-content">{children}</div>
      </div>
    </div>
  );
}
