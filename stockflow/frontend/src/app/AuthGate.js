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

  if (loading && !user) {
    return (
      <div style={styles.loading}>
        <div style={styles.loadingCard}>
          <div style={styles.logoMark}>
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="white"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 2L2 7l10 5 10-5-10-5z" />
              <path d="M2 17l10 5 10-5" />
              <path d="M2 12l10 5 10-5" />
            </svg>
          </div>
          <h2 style={styles.title}>StockFlow</h2>
          <p style={styles.subtitle}>Preparing your workspace...</p>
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
    background: "#f6f7f9",
    padding: 20,
  },
  loadingCard: {
    background: "#ffffff",
    border: "1px solid #eceef2",
    borderRadius: 22,
    padding: "38px 44px",
    textAlign: "center",
    boxShadow: "0 18px 40px rgba(17, 24, 39, 0.06)",
    minWidth: 280,
  },
  logoMark: {
    width: 52,
    height: 52,
    borderRadius: 14,
    margin: "0 auto 16px",
    display: "grid",
    placeItems: "center",
    background: "linear-gradient(135deg, #ff7e47 0%, #f05223 100%)",
    boxShadow: "0 10px 22px rgba(240, 82, 35, 0.28)",
  },
  title: {
    margin: "0 0 6px",
    fontSize: 20,
    fontWeight: 800,
    color: "#111827",
  },
  subtitle: {
    margin: 0,
    fontSize: 13,
    color: "#6b7280",
  },
};
