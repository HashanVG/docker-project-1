"use client";

import {
    createContext,
    useContext,
    useEffect,
    useState,
} from "react";

import { usePathname, useRouter } from "next/navigation";

const AuthContext = createContext(null);

export function useAuth() {
    return useContext(AuthContext);
}

export default function AuthGate({ children }) {
    const pathname = usePathname();
    const router = useRouter();

    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    const isLoginPage = pathname === "/login";

    useEffect(() => {
        let active = true;

        async function checkSession() {
            setLoading(true);

            try {
                const response = await fetch("/api/auth/me", {
                    credentials: "same-origin",
                    cache: "no-store",
                });

                if (!response.ok) {
                    throw new Error("Not authenticated");
                }

                const result = await response.json();

                if (!active) return;

                setUser(result.user);

                if (isLoginPage) {
                    router.replace("/");
                }
            } catch {
                if (!active) return;

                setUser(null);

                if (!isLoginPage) {
                    router.replace("/login");
                }
            } finally {
                if (active) setLoading(false);
            }
        }

        checkSession();

        return () => {
            active = false;
        };
    }, [pathname, isLoginPage, router]);

    async function logout() {
        try {
            await fetch("/api/auth/logout", {
                method: "POST",
                credentials: "same-origin",
            });
        } finally {
            setUser(null);
            window.location.replace("/login");
        }
    }

    if (loading) {
        return (
            <div style={styles.loading}>
                <div style={styles.loadingCard}>
                    <h2>StockFlow</h2>
                    <p>Checking your session...</p>
                </div>
            </div>
        );
    }

    if (!isLoginPage && !user) {
        return null;
    }

    if (isLoginPage && user) {
        return null;
    }

    return (
        <AuthContext.Provider
            value={{
                user,
                logout,
                isAdmin: user?.role === "admin",
            }}
        >
            {user && !isLoginPage && (
                <div style={styles.accountBar}>
                    <div>
                        <strong>{user.name}</strong>
                        <span style={styles.role}>
                            {user.role.toUpperCase()}
                        </span>
                    </div>

                    <button
                        type="button"
                        style={styles.logout}
                        onClick={logout}
                    >
                        Logout
                    </button>
                </div>
            )}

            {user?.role === "staff" && (
                <style>{`
          .dashboard .primary-button,
          .dashboard .edit-button,
          .dashboard .delete-button {
            display: none !important;
          }
        `}</style>
            )}

            {children}
        </AuthContext.Provider>
    );
}

const styles = {
    loading: {
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        background: "#f1f5f9",
        fontFamily: "Arial, sans-serif",
    },
    loadingCard: {
        background: "white",
        borderRadius: 16,
        padding: 40,
        textAlign: "center",
        boxShadow: "0 8px 30px rgba(15,23,42,0.08)",
    },
    accountBar: {
        position: "fixed",
        right: 20,
        bottom: 20,
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "12px 16px",
        background: "#0f172a",
        color: "white",
        borderRadius: 12,
        boxShadow: "0 8px 25px rgba(0,0,0,0.18)",
        fontSize: 12,
    },
    role: {
        marginLeft: 10,
        color: "#93c5fd",
        fontSize: 10,
    },
    logout: {
        background: "#2563eb",
        color: "white",
        border: 0,
        borderRadius: 8,
        padding: "9px 14px",
        cursor: "pointer",
    },
};
