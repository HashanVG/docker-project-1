
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import "../admin-panel.css";

async function apiRequest(url) {
  const response = await fetch(url, {
    credentials: "include",
    cache: "no-store",
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      result.error || `Request failed (${response.status})`
    );
  }

  return result;
}

function actionLabel(action) {
  const labels = {
    CREATE: "Product Created",
    UPDATE: "Product Updated",
    DELETE: "Product Deleted",
    CREATE_USER: "User Created",
    UPDATE_USER: "User Updated",
    RESET_PASSWORD: "Password Reset",
  };

  return labels[action] || action.replaceAll("_", " ");
}

function actionClass(action) {
  if (action === "CREATE" || action === "CREATE_USER") {
    return "sf-pill-active";
  }

  if (action === "DELETE") {
    return "sf-pill-inactive";
  }

  return "sf-pill-admin";
}

function formatDate(date) {
  if (!date) return "-";

  return new Date(date).toLocaleString();
}

function getEntityName(log) {
  const details = log.details || {};

  return (
    details.after?.name ||
    details.before?.name ||
    details.user_email ||
    `${log.entity_type} #${log.entity_id ?? "unknown"}`
  );
}

export default function AuditLogsPage() {
  const [logs, setLogs] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [limit, setLimit] = useState(100);
  const [selectedLog, setSelectedLog] = useState(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const auth = await apiRequest("/api/auth/me");
      setCurrentUser(auth.user);

      if (auth.user?.role !== "admin") {
        throw new Error(
          "Administrator access is required."
        );
      }

      const result = await apiRequest(
        `/api/audit-logs?limit=${limit}`
      );

      setLogs(result.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [limit]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const filteredLogs = logs.filter((log) => {
    const matchesAction =
      actionFilter === "all" || log.action === actionFilter;

    const text = [
      log.user_name,
      log.action,
      log.entity_type,
      log.entity_id,
      getEntityName(log),
    ]
      .join(" ")
      .toLowerCase();

    return (
      matchesAction &&
      text.includes(search.trim().toLowerCase())
    );
  });

  const productChanges = logs.filter(
    (log) => log.entity_type === "product"
  ).length;

  const userChanges = logs.filter(
    (log) => log.entity_type === "user"
  ).length;

  const uniqueUsers = new Set(
    logs.map((log) => log.user_id).filter(Boolean)
  ).size;

  function exportCSV() {
    const columns = [
      "ID",
      "Date",
      "User",
      "Action",
      "Entity Type",
      "Entity ID",
      "Entity Name",
    ];

    function csvCell(value) {
      const raw = String(value ?? "");
      const safe = /^[\s]*[=+\-@\t\r]/.test(raw)
        ? `'${raw}`
        : raw;

      return `"${safe.replaceAll('"', '""')}"`;
    }

    const rows = filteredLogs.map((log) => [
      log.id,
      formatDate(log.created_at),
      log.user_name || "Unknown",
      log.action,
      log.entity_type,
      log.entity_id,
      getEntityName(log),
    ]);

    const csv = [columns, ...rows]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n");

    const blob = new Blob([csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "stockflow-audit-logs.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);
  }

  return (
    <main className="sf-admin">
      <div className="sf-container">
        <header className="sf-header">
          <div>
            <div className="sf-eyebrow">
              STOCKFLOW / SECURITY & ACTIVITY
            </div>
            <h1>Audit Logs</h1>
            <p>
              Track inventory operations and user account changes.
            </p>
          </div>

          <nav className="sf-navigation">
            <Link href="/">Dashboard</Link>
            <Link href="/analytics">Analytics</Link>
            <Link href="/users">Users</Link>
          </nav>
        </header>

        {error && (
          <div className="sf-alert sf-error" role="alert">
            {error}
          </div>
        )}

        {loading ? (
          <section className="sf-card">
            Loading audit history...
          </section>
        ) : currentUser?.role !== "admin" ? (
          <section className="sf-card">
            Administrator access is required.
          </section>
        ) : (
          <>
            <section className="sf-stats">
              <div className="sf-stat">
                <span>Loaded Events</span>
                <strong>{logs.length}</strong>
              </div>
              <div className="sf-stat">
                <span>Product Changes</span>
                <strong>{productChanges}</strong>
              </div>
              <div className="sf-stat">
                <span>User Changes</span>
                <strong>{userChanges}</strong>
              </div>
              <div className="sf-stat">
                <span>Unique Actors</span>
                <strong>{uniqueUsers}</strong>
              </div>
            </section>

            <section className="sf-card">
              <div className="sf-section-heading">
                <div className="sf-section-title">
                  <h2>Activity History</h2>
                  <p>
                    Recent events recorded in PostgreSQL.
                  </p>
                </div>

                <div className="sf-actions">
                  <button
                    className="sf-button sf-secondary"
                    onClick={loadLogs}
                  >
                    Refresh
                  </button>

                  <button
                    className="sf-button sf-primary"
                    onClick={exportCSV}
                    disabled={filteredLogs.length === 0}
                  >
                    Export CSV
                  </button>
                </div>
              </div>

              <div className="sf-filters">
                <input
                  aria-label="Search audit logs"
                  placeholder="Search user, product or action..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />

                <select
                  aria-label="Filter action"
                  value={actionFilter}
                  onChange={(e) =>
                    setActionFilter(e.target.value)
                  }
                >
                  <option value="all">All Actions</option>
                  <option value="CREATE">Product Created</option>
                  <option value="UPDATE">Product Updated</option>
                  <option value="DELETE">Product Deleted</option>
                  <option value="CREATE_USER">User Created</option>
                  <option value="UPDATE_USER">User Updated</option>
                  <option value="RESET_PASSWORD">
                    Password Reset
                  </option>
                </select>

                <select
                  aria-label="Number of records"
                  value={limit}
                  onChange={(e) =>
                    setLimit(Number(e.target.value))
                  }
                >
                  <option value={25}>Latest 25</option>
                  <option value={50}>Latest 50</option>
                  <option value={100}>Latest 100</option>
                  <option value={200}>Latest 200</option>
                </select>
              </div>

              <div className="sf-table-wrap">
                <table className="sf-table">
                  <thead>
                    <tr>
                      <th>Date & Time</th>
                      <th>Performed By</th>
                      <th>Action</th>
                      <th>Target</th>
                      <th>Details</th>
                    </tr>
                  </thead>

                  <tbody>
                    {filteredLogs.map((log) => (
                      <tr key={log.id}>
                        <td>{formatDate(log.created_at)}</td>

                        <td>
                          <strong>
                            {log.user_name || "Unknown"}
                          </strong>
                          <div className="sf-muted">
                            User ID: {log.user_id ?? "-"}
                          </div>
                        </td>

                        <td>
                          <span
                            className={`sf-pill ${actionClass(
                              log.action
                            )}`}
                          >
                            {actionLabel(log.action)}
                          </span>
                        </td>

                        <td>
                          <strong>{getEntityName(log)}</strong>
                          <div className="sf-muted">
                            {log.entity_type} #
                            {log.entity_id ?? "-"}
                          </div>
                        </td>

                        <td>
                          <button
                            className="sf-small-button"
                            onClick={() => setSelectedLog(log)}
                          >
                            View Details
                          </button>
                        </td>
                      </tr>
                    ))}

                    {filteredLogs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="sf-empty">
                          No matching audit records found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <p className="sf-footer-note">
                Showing {filteredLogs.length} of {logs.length} loaded
                records. Filters and CSV export apply to the loaded
                records only.
              </p>
            </section>

            {selectedLog && (
              <section className="sf-card sf-editor">
                <div className="sf-section-heading">
                  <div>
                    <h2>Activity Details</h2>
                    <p className="sf-muted">
                      Event #{selectedLog.id} —{" "}
                      {actionLabel(selectedLog.action)}
                    </p>
                  </div>

                  <button
                    className="sf-button sf-secondary"
                    onClick={() => setSelectedLog(null)}
                  >
                    Close
                  </button>
                </div>

                <div className="sf-detail-grid">
                  <div>
                    <span>Performed By</span>
                    <strong>
                      {selectedLog.user_name || "Unknown"}
                    </strong>
                  </div>

                  <div>
                    <span>Date & Time</span>
                    <strong>
                      {formatDate(selectedLog.created_at)}
                    </strong>
                  </div>

                  <div>
                    <span>Action</span>
                    <strong>
                      {actionLabel(selectedLog.action)}
                    </strong>
                  </div>

                  <div>
                    <span>Target</span>
                    <strong>
                      {getEntityName(selectedLog)}
                    </strong>
                  </div>
                </div>

                <h3>Recorded Changes</h3>
                <pre className="sf-json">
                  {JSON.stringify(
                    selectedLog.details || {},
                    null,
                    2
                  )}
                </pre>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
