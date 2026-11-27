
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import "./suppliers.css";

const initialForm = {
    name: "",
    contact_person: "",
    email: "",
    phone: "",
    address: "",
    tax_number: "",
    notes: ""
};

async function request(url, options = {}) {

    const response = await fetch(url, {
        credentials: "include",
        cache: "no-store",
        ...options
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(
            data.error || data.message || "Request failed."
        );
    }

    return data;
}

export default function SuppliersPage() {

    const [user, setUser] = useState(null);
    const [suppliers, setSuppliers] = useState([]);

    const [stats, setStats] = useState({
        total_suppliers: 0,
        active_suppliers: 0,
        inactive_suppliers: 0
    });

    const [form, setForm] = useState(initialForm);

    const [editingId, setEditingId] = useState(null);
    const [selectedSupplier, setSelectedSupplier] = useState(null);

    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState("ALL");

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    const isAdmin = user?.role === "admin";

    // ==========================================
    // LOAD DATA
    // ==========================================

    async function loadData() {

        const [auth, supplierData, statistics] =
            await Promise.all([
                request("/api/auth/me"),
                request("/api/suppliers"),
                request("/api/suppliers/stats")
            ]);

        setUser(auth.user);
        setSuppliers(supplierData.data || []);
        setStats(statistics.data);
    }

    async function refresh() {

        setLoading(true);
        setError("");

        try {
            await loadData();
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        refresh();
    }, []);

    // ==========================================
    // SEARCH AND FILTER
    // ==========================================

    const filteredSuppliers = suppliers.filter(supplier => {

        const text = [
            supplier.name,
            supplier.contact_person,
            supplier.email,
            supplier.phone,
            supplier.address,
            supplier.tax_number
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

        const matchesSearch = text.includes(
            search.trim().toLowerCase()
        );

        const matchesStatus =
            statusFilter === "ALL" ||
            (statusFilter === "ACTIVE" && supplier.is_active) ||
            (statusFilter === "INACTIVE" && !supplier.is_active);

        return matchesSearch && matchesStatus;
    });

    const pendingOrders = suppliers.reduce(
        (total, supplier) =>
            total + Number(supplier.pending_orders || 0),
        0
    );

    // ==========================================
    // FORM MANAGEMENT
    // ==========================================

    function updateForm(field, value) {

        setForm(previous => ({
            ...previous,
            [field]: value
        }));
    }

    function resetForm() {
        setForm({ ...initialForm });
        setEditingId(null);
    }

    function editSupplier(supplier) {

        setEditingId(supplier.id);

        setForm({
            name: supplier.name || "",
            contact_person: supplier.contact_person || "",
            email: supplier.email || "",
            phone: supplier.phone || "",
            address: supplier.address || "",
            tax_number: supplier.tax_number || "",
            notes: supplier.notes || ""
        });

        setError("");
        setSuccess("");

        window.scrollTo({
            top: 0,
            behavior: "smooth"
        });
    }

    // ==========================================
    // CREATE / UPDATE SUPPLIER
    // ==========================================

    async function handleSubmit(event) {

        event.preventDefault();

        setError("");
        setSuccess("");

        if (!isAdmin) {
            setError("Admin access required.");
            return;
        }

        if (!form.name.trim()) {
            setError("Supplier name is required.");
            return;
        }

        setSaving(true);

        try {

            const url = editingId
                ? `/api/suppliers/${editingId}`
                : "/api/suppliers";

            const result = await request(url, {
                method: editingId ? "PUT" : "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify(form)
            });

            setSuccess(
                result.message || "Supplier saved successfully."
            );

            resetForm();
            setSelectedSupplier(null);

            try {
                await loadData();
            } catch {
                setError(
                    "Supplier saved, but refresh failed. Please refresh."
                );
            }

        } catch (err) {

            setError(err.message);

        } finally {

            setSaving(false);
        }
    }

    // ==========================================
    // ACTIVATE / DEACTIVATE
    // ==========================================

    async function toggleSupplierStatus(supplier) {

        if (!isAdmin || saving) return;

        const nextStatus = !supplier.is_active;

        const action = nextStatus
            ? "activate"
            : "deactivate";

        const confirmed = window.confirm(
            `Are you sure you want to ${action} ${supplier.name}?`
        );

        if (!confirmed) return;

        setSaving(true);
        setError("");
        setSuccess("");

        try {

            const result = await request(
                `/api/suppliers/${supplier.id}/status`,
                {
                    method: "PATCH",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({
                        is_active: nextStatus
                    })
                }
            );

            setSuccess(result.message);
            setSelectedSupplier(null);

            try {
                await loadData();
            } catch {
                setError(
                    "Status updated, but refresh failed. Please refresh."
                );
            }

        } catch (err) {

            setError(err.message);

        } finally {

            setSaving(false);
        }
    }

    // ==========================================
    // FORMAT DATE
    // ==========================================

    function formatDate(value) {

        return value
            ? new Date(value).toLocaleString()
            : "—";
    }

    // ==========================================
    // EXPORT CSV
    // ==========================================

    function exportCSV() {

        const headers = [
            "Supplier ID",
            "Company Name",
            "Contact Person",
            "Email",
            "Phone",
            "Address",
            "Tax Number",
            "Status",
            "Total Orders",
            "Pending Orders",
            "Notes",
            "Created At"
        ];

        const rows = filteredSuppliers.map(supplier => [
            supplier.id,
            supplier.name,
            supplier.contact_person,
            supplier.email,
            supplier.phone,
            supplier.address,
            supplier.tax_number,
            supplier.is_active ? "Active" : "Inactive",
            supplier.total_orders,
            supplier.pending_orders,
            supplier.notes,
            formatDate(supplier.created_at)
        ]);

        function escapeCSV(value) {

            let text = String(value ?? "");

            if (
                /^[\s]*[=+\-@]/.test(text) ||
                /^[\t\r\n]/.test(text)
            ) {
                text = "'" + text;
            }

            return `"${text.replace(/"/g, '""')}"`;
        }

        const csv = [headers, ...rows]
            .map(row =>
                row.map(escapeCSV).join(",")
            )
            .join("\r\n");

        const blob = new Blob(
            ["\uFEFF", csv],
            { type: "text/csv;charset=utf-8;" }
        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");

        link.href = url;
        link.download = "stockflow-suppliers.csv";

        document.body.appendChild(link);

        link.click();
        link.remove();

        setTimeout(
            () => URL.revokeObjectURL(url),
            1000
        );
    }

    // ==========================================
    // USER INTERFACE
    // ==========================================

    return (

        <main className="sp-page">

            <div className="sp-container">

                <header className="sp-header">

                    <div>

                        <div className="sp-brand">
                            STOCKFLOW / PROCUREMENT
                        </div>

                        <h1>Supplier Management</h1>

                        <p>
                            Manage supplier information,
                            contacts and procurement relationships.
                        </p>

                    </div>

                    <div className="sp-profile">

                        <strong>
                            {user?.name || "StockFlow"}
                        </strong>

                        <span>
                            {user?.role || "User"}
                        </span>

                    </div>

                </header>

                <nav className="sp-nav">

                    <Link href="/">
                        Dashboard
                    </Link>

                    <Link href="/analytics">
                        Analytics
                    </Link>

                    <Link href="/stock-movements">
                        Stock Movements
                    </Link>

                    <Link
                        href="/suppliers"
                        className="sp-nav-active"
                    >
                        Suppliers
                    </Link>

                    {isAdmin && (
                        <>
                            <Link href="/users">
                                Users
                            </Link>

                            <Link href="/audit-logs">
                                Audit Logs
                            </Link>
                        </>
                    )}

                </nav>

                {error && (
                    <div className="sp-alert sp-error" role="alert">
                        {error}
                    </div>
                )}

                {success && (
                    <div className="sp-alert sp-success" role="status">
                        {success}
                    </div>
                )}

                <section className="sp-stats">

                    <div className="sp-stat">

                        <span>Total Suppliers</span>

                        <strong>
                            {stats.total_suppliers}
                        </strong>

                        <small>Registered suppliers</small>

                    </div>

                    <div className="sp-stat sp-stat-green">

                        <span>Active Suppliers</span>

                        <strong>
                            {stats.active_suppliers}
                        </strong>

                        <small>Available for procurement</small>

                    </div>

                    <div className="sp-stat sp-stat-red">

                        <span>Inactive Suppliers</span>

                        <strong>
                            {stats.inactive_suppliers}
                        </strong>

                        <small>Deactivated suppliers</small>

                    </div>

                    <div className="sp-stat sp-stat-orange">

                        <span>Pending Orders</span>

                        <strong>{pendingOrders}</strong>

                        <small>Awaiting full delivery</small>

                    </div>

                </section>

                <section className="sp-layout">

                    <div className="sp-card">

                        <div className="sp-section-header">

                            <div>

                                <h2>
                                    {editingId
                                        ? "Edit Supplier"
                                        : "Register New Supplier"}
                                </h2>

                                <p className="sp-muted">
                                    Manage supplier information.
                                </p>

                            </div>

                            {editingId && (
                                <button
                                    className="sp-secondary"
                                    onClick={resetForm}
                                    disabled={saving}
                                >
                                    Cancel
                                </button>
                            )}

                        </div>

                        {loading ? (

                            <p className="sp-muted">
                                Loading supplier information...
                            </p>

                        ) : !isAdmin ? (

                            <div className="sp-readonly">
                                Staff users can view supplier
                                information. Only administrators
                                can register or modify suppliers.
                            </div>

                        ) : (

                            <form
                                className="sp-form"
                                onSubmit={handleSubmit}
                            >

                                <label>
                                    Company Name *

                                    <input
                                        required
                                        maxLength={150}
                                        placeholder="Enter company name"
                                        value={form.name}
                                        onChange={e =>
                                            updateForm(
                                                "name",
                                                e.target.value
                                            )
                                        }
                                    />
                                </label>

                                <label>
                                    Contact Person

                                    <input
                                        maxLength={100}
                                        placeholder="Enter contact person"
                                        value={form.contact_person}
                                        onChange={e =>
                                            updateForm(
                                                "contact_person",
                                                e.target.value
                                            )
                                        }
                                    />
                                </label>

                                <div className="sp-form-grid">

                                    <label>
                                        Email Address

                                        <input
                                            type="email"
                                            maxLength={255}
                                            placeholder="supplier@example.com"
                                            value={form.email}
                                            onChange={e =>
                                                updateForm(
                                                    "email",
                                                    e.target.value
                                                )
                                            }
                                        />
                                    </label>

                                    <label>
                                        Phone Number

                                        <input
                                            type="tel"
                                            maxLength={30}
                                            placeholder="+94 XX XXX XXXX"
                                            value={form.phone}
                                            onChange={e =>
                                                updateForm(
                                                    "phone",
                                                    e.target.value
                                                )
                                            }
                                        />
                                    </label>

                                </div>

                                <label>
                                    Business Address

                                    <textarea
                                        rows={3}
                                        maxLength={2000}
                                        placeholder="Enter supplier address"
                                        value={form.address}
                                        onChange={e =>
                                            updateForm(
                                                "address",
                                                e.target.value
                                            )
                                        }
                                    />
                                </label>

                                <label>
                                    Tax Number

                                    <input
                                        maxLength={50}
                                        placeholder="Tax registration number"
                                        value={form.tax_number}
                                        onChange={e =>
                                            updateForm(
                                                "tax_number",
                                                e.target.value
                                            )
                                        }
                                    />
                                </label>

                                <label>
                                    Additional Notes

                                    <textarea
                                        rows={3}
                                        maxLength={2000}
                                        placeholder="Payment terms, delivery details..."
                                        value={form.notes}
                                        onChange={e =>
                                            updateForm(
                                                "notes",
                                                e.target.value
                                            )
                                        }
                                    />
                                </label>

                                <button
                                    type="submit"
                                    className="sp-primary"
                                    disabled={saving || loading}
                                >
                                    {saving
                                        ? "Saving..."
                                        : editingId
                                            ? "Update Supplier"
                                            : "+ Register Supplier"}
                                </button>

                            </form>
                        )}

                    </div>

                    <div className="sp-card">

                        <h2>Supplier Overview</h2>

                        <p className="sp-muted">
                            Supplier network and availability.
                        </p>

                        <div className="sp-overview">

                            <div className="sp-progress-header">

                                <span>Active supplier rate</span>

                                <strong>
                                    {stats.total_suppliers
                                        ? Math.round(
                                            stats.active_suppliers /
                                            stats.total_suppliers * 100
                                        )
                                        : 0}%
                                </strong>

                            </div>

                            <div className="sp-progress">

                                <div
                                    style={{
                                        width: `${
                                            stats.total_suppliers
                                                ? stats.active_suppliers /
                                                  stats.total_suppliers * 100
                                                : 0
                                        }%`
                                    }}
                                />

                            </div>

                            <div className="sp-summary-row">
                                <span>Registered Suppliers</span>
                                <strong>{stats.total_suppliers}</strong>
                            </div>

                            <div className="sp-summary-row">
                                <span>Active Suppliers</span>
                                <strong className="sp-green-text">
                                    {stats.active_suppliers}
                                </strong>
                            </div>

                            <div className="sp-summary-row">
                                <span>Inactive Suppliers</span>
                                <strong className="sp-red-text">
                                    {stats.inactive_suppliers}
                                </strong>
                            </div>

                            <div className="sp-summary-row">
                                <span>Pending Purchase Orders</span>
                                <strong>{pendingOrders}</strong>
                            </div>

                        </div>

                        <h3 className="sp-subtitle">
                            Supplier Contacts
                        </h3>

                        <div className="sp-contact-list">

                            {suppliers.length === 0 && (
                                <p className="sp-muted">
                                    No suppliers registered yet.
                                </p>
                            )}

                            {suppliers.map(supplier => (

                                <div
                                    className="sp-contact-item"
                                    key={supplier.id}
                                >

                                    <div className="sp-avatar">
                                        {supplier.name
                                            .substring(0, 2)
                                            .toUpperCase()}
                                    </div>

                                    <div className="sp-contact-info">

                                        <strong>
                                            {supplier.name}
                                        </strong>

                                        <small>
                                            {supplier.phone ||
                                             supplier.email ||
                                             "No contact details"}
                                        </small>

                                    </div>

                                    <span
                                        className={
                                            supplier.is_active
                                                ? "sp-pill sp-active"
                                                : "sp-pill sp-inactive"
                                        }
                                    >
                                        {supplier.is_active
                                            ? "Active"
                                            : "Inactive"}
                                    </span>

                                </div>
                            ))}

                        </div>

                    </div>

                </section>

                <section className="sp-card">

                    <div className="sp-section-header">

                        <div>

                            <h2>Supplier Directory</h2>

                            <p className="sp-muted">
                                {filteredSuppliers.length} suppliers found
                            </p>

                        </div>

                        <div className="sp-actions">

                            <button
                                className="sp-secondary"
                                onClick={refresh}
                                disabled={loading || saving}
                            >
                                {loading ? "Loading..." : "Refresh"}
                            </button>

                            <button
                                className="sp-primary"
                                onClick={exportCSV}
                                disabled={
                                    loading ||
                                    filteredSuppliers.length === 0
                                }
                            >
                                Export CSV
                            </button>

                        </div>

                    </div>

                    <div className="sp-filters">

                        <input
                            placeholder="Search name, email, phone..."
                            value={search}
                            onChange={e =>
                                setSearch(e.target.value)
                            }
                        />

                        <select
                            value={statusFilter}
                            onChange={e =>
                                setStatusFilter(e.target.value)
                            }
                        >
                            <option value="ALL">
                                All Suppliers
                            </option>

                            <option value="ACTIVE">
                                Active Suppliers
                            </option>

                            <option value="INACTIVE">
                                Inactive Suppliers
                            </option>
                        </select>

                    </div>

                    <div className="sp-table-wrapper">

                        <table className="sp-table">

                            <thead>
                                <tr>
                                    <th>Company</th>
                                    <th>Contact Person</th>
                                    <th>Email / Phone</th>
                                    <th>Total Orders</th>
                                    <th>Pending</th>
                                    <th>Status</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>

                            <tbody>

                                {loading ? (

                                    <tr>
                                        <td colSpan={7}>
                                            Loading suppliers...
                                        </td>
                                    </tr>

                                ) : filteredSuppliers.length === 0 ? (

                                    <tr>
                                        <td colSpan={7}>
                                            No suppliers found.
                                        </td>
                                    </tr>

                                ) : filteredSuppliers.map(supplier => (

                                    <tr key={supplier.id}>

                                        <td>

                                            <strong>
                                                {supplier.name}
                                            </strong>

                                            <small>
                                                SUP-{String(supplier.id)
                                                    .padStart(4, "0")}
                                            </small>

                                        </td>

                                        <td>
                                            {supplier.contact_person || "—"}
                                        </td>

                                        <td>

                                            <div>
                                                {supplier.email || "—"}
                                            </div>

                                            <small>
                                                {supplier.phone || "—"}
                                            </small>

                                        </td>

                                        <td>
                                            {supplier.total_orders || 0}
                                        </td>

                                        <td>
                                            {supplier.pending_orders || 0}
                                        </td>

                                        <td>

                                            <span
                                                className={
                                                    supplier.is_active
                                                        ? "sp-pill sp-active"
                                                        : "sp-pill sp-inactive"
                                                }
                                            >
                                                {supplier.is_active
                                                    ? "Active"
                                                    : "Inactive"}
                                            </span>

                                        </td>

                                        <td>

                                            <div className="sp-row-actions">

                                                <button
                                                    className="sp-small sp-view"
                                                    onClick={() =>
                                                        setSelectedSupplier(
                                                            supplier
                                                        )
                                                    }
                                                >
                                                    View
                                                </button>

                                                {isAdmin && (
                                                    <>
                                                        <button
                                                            className="sp-small sp-edit"
                                                            disabled={saving}
                                                            onClick={() =>
                                                                editSupplier(
                                                                    supplier
                                                                )
                                                            }
                                                        >
                                                            Edit
                                                        </button>

                                                        <button
                                                            className={
                                                                supplier.is_active
                                                                    ? "sp-small sp-deactivate"
                                                                    : "sp-small sp-activate"
                                                            }
                                                            disabled={saving}
                                                            onClick={() =>
                                                                toggleSupplierStatus(
                                                                    supplier
                                                                )
                                                            }
                                                        >
                                                            {supplier.is_active
                                                                ? "Deactivate"
                                                                : "Activate"}
                                                        </button>
                                                    </>
                                                )}

                                            </div>

                                        </td>

                                    </tr>
                                ))}

                            </tbody>

                        </table>

                    </div>

                </section>

                {selectedSupplier && (

                    <section className="sp-card sp-details">

                        <div className="sp-section-header">

                            <h2>Supplier Details</h2>

                            <button
                                className="sp-secondary"
                                onClick={() =>
                                    setSelectedSupplier(null)
                                }
                            >
                                Close
                            </button>

                        </div>

                        <div className="sp-detail-grid">

                            {[
                                ["Supplier ID", selectedSupplier.id],
                                ["Company", selectedSupplier.name],
                                ["Contact Person", selectedSupplier.contact_person],
                                ["Email", selectedSupplier.email],
                                ["Phone", selectedSupplier.phone],
                                ["Address", selectedSupplier.address],
                                ["Tax Number", selectedSupplier.tax_number],
                                ["Status", selectedSupplier.is_active
                                    ? "Active" : "Inactive"],
                                ["Total Orders", selectedSupplier.total_orders],
                                ["Pending Orders", selectedSupplier.pending_orders],
                                ["Created At", formatDate(selectedSupplier.created_at)],
                                ["Updated At", formatDate(selectedSupplier.updated_at)],
                                ["Notes", selectedSupplier.notes]
                            ].map(([label, value]) => (

                                <div
                                    className="sp-detail-item"
                                    key={label}
                                >

                                    <span>{label}</span>

                                    <strong>
                                        {value ?? "—"}
                                    </strong>

                                </div>
                            ))}

                        </div>

                    </section>
                )}

                <footer className="sp-footer">
                    StockFlow Inventory Management System
                    {" · "}
                    Supplier Management
                </footer>

            </div>

        </main>
    );
}
