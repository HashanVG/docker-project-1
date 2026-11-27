
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import "./app-shell.css";

const navigation = [
    {
        title: "WORKSPACE",
        items: [
            { name: "Dashboard", href: "/", icon: "▦" },
            { name: "Inventory Analytics", href: "/analytics", icon: "▥" },
            { name: "Stock Movements", href: "/stock-movements", icon: "⇄" }
        ]
    },
    {
        title: "PROCUREMENT",
        items: [
            { name: "Suppliers", href: "/suppliers", icon: "◇" },
            { name: "Purchase Orders", href: "/purchase-orders", icon: "▤" },
            { name: "Procurement Analytics", href: "/procurement-analytics", icon: "▥" }
        ]
    },
    {
        title: "ADMINISTRATION",
        items: [
            { name: "User Management", href: "/users", icon: "♙", admin: true },
            { name: "Audit Logs", href: "/audit-logs", icon: "☷", admin: true }
        ]
    }
];

export default function AppShell({ children }) {

    const pathname = usePathname();
    const router = useRouter();

    const [user, setUser] = useState(null);
    const [collapsed, setCollapsed] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [loggingOut, setLoggingOut] = useState(false);
    const [error, setError] = useState("");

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
                    signal: controller.signal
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

        return pathname === href ||
            pathname.startsWith(href + "/");
    }

    async function logout() {

        if (loggingOut) return;

        setLoggingOut(true);
        setError("");

        try {

            const response = await fetch("/api/auth/logout", {
                method: "POST",
                credentials: "include"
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
        .flatMap(group => group.items)
        .find(item => isActive(item.href));

    const initials = (user?.name || "User")
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map(word => word[0].toUpperCase())
        .join("");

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

                    <div className="sf-shell-logo">
                        S
                    </div>

                    <div className="sf-shell-brand-text">
                        <strong>StockFlow</strong>
                        <small>Inventory Management</small>
                    </div>

                </div>

                <nav className="sf-shell-navigation">

                    {navigation.map(group => {

                        const items = group.items.filter(
                            item => !item.admin || user?.role === "admin"
                        );

                        if (!items.length) return null;

                        return (

                            <section key={group.title}>

                                <h3>{group.title}</h3>

                                {items.map(item => (

                                    <Link
                                        key={item.href}
                                        href={item.href}
                                        title={item.name}
                                        aria-label={item.name}
                                        aria-current={isActive(item.href) ? "page" : undefined}
                                        className={
                                            isActive(item.href)
                                                ? "sf-shell-link sf-shell-active"
                                                : "sf-shell-link"
                                        }
                                    >

                                        <span className="sf-shell-icon" aria-hidden="true">
                                            {item.icon}
                                        </span>

                                        <span className="sf-shell-label">
                                            {item.name}
                                        </span>

                                    </Link>

                                ))}

                            </section>

                        );
                    })}

                </nav>

                <div className="sf-shell-bottom">

                    <div className="sf-shell-user">

                        <div className="sf-shell-avatar">
                            {initials}
                        </div>

                        <div className="sf-shell-user-text">

                            <strong>
                                {user?.name || "StockFlow User"}
                            </strong>

                            <small>
                                {user?.role || "User"}
                            </small>

                        </div>

                    </div>

                    <button
                        className="sf-shell-logout"
                        onClick={logout}
                        disabled={loggingOut}
                        title="Logout"
                        aria-label="Logout"
                    >

                        <span aria-hidden="true">↪</span>

                        <span className="sf-shell-label">
                            {loggingOut ? "Logging out..." : "Logout"}
                        </span>

                    </button>

                </div>

            </aside>

            <div className="sf-shell-main">

                <header className="sf-shell-header">

                    <div className="sf-shell-header-left">

                        <button
                            className="sf-shell-toggle sf-shell-desktop-toggle"
                            onClick={() => setCollapsed(value => !value)}
                            aria-label="Toggle sidebar"
                            aria-expanded={!collapsed}
                        >
                            ☰
                        </button>

                        <button
                            className="sf-shell-toggle sf-shell-mobile-toggle"
                            onClick={() => setMobileOpen(value => !value)}
                            aria-label="Open navigation"
                            aria-expanded={mobileOpen}
                        >
                            ☰
                        </button>

                        <div className="sf-shell-breadcrumb">

                            <span>StockFlow</span>

                            <span>/</span>

                            <strong>
                                {currentPage?.name || "Workspace"}
                            </strong>

                        </div>

                    </div>

                    <div className="sf-shell-header-right">

                        <span className="sf-shell-role">
                            {user?.role || "User"}
                        </span>

                        <div className="sf-shell-avatar">
                            {initials}
                        </div>

                    </div>

                </header>

                {error && (
                    <div className="sf-shell-error" role="alert">
                        {error}
                    </div>
                )}

                <div className="sf-shell-content">
                    {children}
                </div>

            </div>

        </div>
    );
}
