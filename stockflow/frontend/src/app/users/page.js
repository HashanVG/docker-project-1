
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import "../admin-panel.css";

const API = "/api/users";

const emptyForm = {
  name: "",
  email: "",
  password: "",
  role: "staff",
};

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    credentials: "include",
    cache: "no-store",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      result.error || `Request failed (${response.status})`
    );
  }

  return result;
}

export default function UsersPage() {
  const [users, setUsers] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null);
  const [passwordUser, setPasswordUser] = useState(null);
  const [newPassword, setNewPassword] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const auth = await apiRequest("/api/auth/me");
      setCurrentUser(auth.user);

      if (auth.user?.role !== "admin") {
        throw new Error(
          "Access denied. This page is for administrators only."
        );
      }

      const result = await apiRequest(API);
      setUsers(result.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function refreshUsers() {
    const result = await apiRequest(API);
    setUsers(result.data || []);
  }

  async function createUser(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);

    try {
      await apiRequest(API, {
        method: "POST",
        body: JSON.stringify(form),
      });

      setForm(emptyForm);
      await refreshUsers();
      setMessage("User account created successfully.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateUser(event) {
    event.preventDefault();

    if (!editing) return;

    setBusy(true);
    setError("");
    setMessage("");

    try {
      await apiRequest(`${API}/${editing.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: editing.name,
          role: editing.role,
          is_active: editing.is_active,
        }),
      });

      setEditing(null);
      await refreshUsers();
      setMessage("User updated successfully.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(user) {
    if (user.id === currentUser?.id) {
      setError("You cannot deactivate your own account.");
      return;
    }

    const action = user.is_active ? "deactivate" : "activate";

    if (!window.confirm(`Do you want to ${action} ${user.name}?`)) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      await apiRequest(`${API}/${user.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: user.name,
          role: user.role,
          is_active: !user.is_active,
        }),
      });

      await refreshUsers();
      setMessage(`User ${action}d successfully.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(event) {
    event.preventDefault();

    if (!passwordUser) return;

    setBusy(true);
    setError("");
    setMessage("");

    try {
      await apiRequest(`${API}/${passwordUser.id}/password`, {
        method: "PUT",
        body: JSON.stringify({ password: newPassword }),
      });

      setPasswordUser(null);
      setNewPassword("");
      setMessage("Password updated successfully.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const filteredUsers = users.filter((user) => {
    const text =
      `${user.name} ${user.email} ${user.role}`.toLowerCase();

    return text.includes(search.toLowerCase());
  });

  const adminCount = users.filter(
    (user) => user.role === "admin" && user.is_active
  ).length;

  const staffCount = users.filter(
    (user) => user.role === "staff" && user.is_active
  ).length;

  const inactiveCount = users.filter(
    (user) => !user.is_active
  ).length;

  return (
    <main className="sf-admin">
      <div className="sf-container">
        <header className="sf-header">
          <div>
            <div className="sf-eyebrow">STOCKFLOW / ADMINISTRATION</div>
            <h1>User Management</h1>
            <p>Manage your team and their access permissions.</p>
          </div>

          <nav className="sf-navigation">
            <Link href="/">Dashboard</Link>
            <Link href="/analytics">Analytics</Link>
            <Link href="/audit-logs">Audit Logs</Link>
          </nav>
        </header>

        {error && (
          <div className="sf-alert sf-error" role="alert">
            {error}
          </div>
        )}

        {message && (
          <div className="sf-alert sf-success" role="status">
            {message}
          </div>
        )}

        {loading ? (
          <div className="sf-card">Loading users...</div>
        ) : currentUser?.role !== "admin" ? (
          <div className="sf-card">
            Administrator access is required.
          </div>
        ) : (
          <>
            <section className="sf-stats">
              <div className="sf-stat">
                <span>Total Users</span>
                <strong>{users.length}</strong>
              </div>
              <div className="sf-stat">
                <span>Active Admins</span>
                <strong>{adminCount}</strong>
              </div>
              <div className="sf-stat">
                <span>Active Staff</span>
                <strong>{staffCount}</strong>
              </div>
              <div className="sf-stat">
                <span>Inactive Accounts</span>
                <strong>{inactiveCount}</strong>
              </div>
            </section>

            <div className="sf-two-columns">
              <section className="sf-card">
                <div className="sf-section-title">
                  <h2>Create New User</h2>
                  <p>Add an administrator or staff member.</p>
                </div>

                <form onSubmit={createUser} className="sf-form">
                  <label>
                    Full Name
                    <input
                      required
                      maxLength={100}
                      value={form.name}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          name: e.target.value,
                        })
                      }
                      placeholder="Enter full name"
                    />
                  </label>

                  <label>
                    Email Address
                    <input
                      required
                      type="email"
                      maxLength={255}
                      value={form.email}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          email: e.target.value,
                        })
                      }
                      placeholder="user@example.com"
                    />
                  </label>

                  <label>
                    Password
                    <input
                      required
                      type="password"
                      minLength={8}
                      maxLength={72}
                      autoComplete="new-password"
                      value={form.password}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          password: e.target.value,
                        })
                      }
                      placeholder="Minimum 8 characters"
                    />
                  </label>

                  <label>
                    Account Role
                    <select
                      value={form.role}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          role: e.target.value,
                        })
                      }
                    >
                      <option value="staff">Staff</option>
                      <option value="admin">Admin</option>
                    </select>
                  </label>

                  <button
                    className="sf-button sf-primary"
                    disabled={busy}
                    type="submit"
                  >
                    {busy ? "Please wait..." : "Create Account"}
                  </button>
                </form>
              </section>

              <section className="sf-card">
                <div className="sf-section-title">
                  <h2>Account Permissions</h2>
                  <p>Understand the two available roles.</p>
                </div>

                <div className="sf-permission">
                  <span className="sf-pill sf-pill-admin">
                    ADMIN
                  </span>
                  <h3>Administrator</h3>
                  <p>
                    Full inventory access, product management,
                    user administration and audit history.
                  </p>
                </div>

                <div className="sf-permission">
                  <span className="sf-pill sf-pill-staff">
                    STAFF
                  </span>
                  <h3>Staff Member</h3>
                  <p>
                    Read-only access to inventory, dashboard
                    and analytics.
                  </p>
                </div>

                <div className="sf-info">
                  Signed in as <strong>{currentUser.name}</strong>
                  <div>{currentUser.email}</div>
                </div>
              </section>
            </div>

            <section className="sf-card">
              <div className="sf-section-heading">
                <div className="sf-section-title">
                  <h2>Team Members</h2>
                  <p>Manage existing StockFlow accounts.</p>
                </div>

                <div className="sf-toolbar">
                  <input
                    aria-label="Search users"
                    placeholder="Search users..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <button
                    className="sf-button sf-secondary"
                    onClick={loadData}
                    disabled={busy}
                  >
                    Refresh
                  </button>
                </div>
              </div>

              <div className="sf-table-wrap">
                <table className="sf-table">
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Joined</th>
                      <th>Actions</th>
                    </tr>
                  </thead>

                  <tbody>
                    {filteredUsers.map((user) => (
                      <tr key={user.id}>
                        <td>
                          <strong>{user.name}</strong>
                          <div className="sf-muted">
                            {user.email}
                          </div>
                        </td>

                        <td>
                          <span
                            className={`sf-pill ${
                              user.role === "admin"
                                ? "sf-pill-admin"
                                : "sf-pill-staff"
                            }`}
                          >
                            {user.role}
                          </span>
                        </td>

                        <td>
                          <span
                            className={`sf-pill ${
                              user.is_active
                                ? "sf-pill-active"
                                : "sf-pill-inactive"
                            }`}
                          >
                            {user.is_active
                              ? "Active"
                              : "Inactive"}
                          </span>
                        </td>

                        <td>
                          {new Date(
                            user.created_at
                          ).toLocaleDateString()}
                        </td>

                        <td>
                          <div className="sf-actions">
                            <button
                              className="sf-small-button"
                              disabled={busy}
                              onClick={() =>
                                setEditing({ ...user })
                              }
                            >
                              Edit
                            </button>

                            <button
                              className="sf-small-button"
                              disabled={busy}
                              onClick={() => {
                                setPasswordUser(user);
                                setNewPassword("");
                              }}
                            >
                              Password
                            </button>

                            <button
                              className="sf-small-button"
                              disabled={
                                busy ||
                                user.id === currentUser.id
                              }
                              onClick={() =>
                                toggleActive(user)
                              }
                            >
                              {user.is_active
                                ? "Deactivate"
                                : "Activate"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}

                    {filteredUsers.length === 0 && (
                      <tr>
                        <td colSpan={5} className="sf-empty">
                          No users found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {editing && (
              <section className="sf-card sf-editor">
                <h2>Edit User</h2>
                <p className="sf-muted">
                  Updating {editing.email}
                </p>

                <form onSubmit={updateUser} className="sf-form">
                  <label>
                    Name
                    <input
                      required
                      maxLength={100}
                      value={editing.name}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          name: e.target.value,
                        })
                      }
                    />
                  </label>

                  <label>
                    Role
                    <select
                      value={editing.role}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          role: e.target.value,
                        })
                      }
                    >
                      <option value="staff">Staff</option>
                      <option value="admin">Admin</option>
                    </select>
                  </label>

                  <label className="sf-check">
                    <input
                      type="checkbox"
                      checked={editing.is_active}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          is_active: e.target.checked,
                        })
                      }
                    />
                    Account is active
                  </label>

                  <div className="sf-actions">
                    <button
                      type="submit"
                      disabled={busy}
                      className="sf-button sf-primary"
                    >
                      Save Changes
                    </button>
                    <button
                      type="button"
                      className="sf-button sf-secondary"
                      onClick={() => setEditing(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </section>
            )}

            {passwordUser && (
              <section className="sf-card sf-editor">
                <h2>Reset Password</h2>
                <p className="sf-muted">
                  Set a new password for {passwordUser.email}.
                </p>

                <form
                  onSubmit={resetPassword}
                  className="sf-form"
                >
                  <label>
                    New Password
                    <input
                      type="password"
                      required
                      minLength={8}
                      maxLength={72}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) =>
                        setNewPassword(e.target.value)
                      }
                    />
                  </label>

                  <div className="sf-actions">
                    <button
                      type="submit"
                      disabled={busy}
                      className="sf-button sf-primary"
                    >
                      Update Password
                    </button>
                    <button
                      type="button"
                      className="sf-button sf-secondary"
                      onClick={() => {
                        setPasswordUser(null);
                        setNewPassword("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
