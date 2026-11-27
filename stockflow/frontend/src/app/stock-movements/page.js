
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import "./stock-movements.css";

const initialForm = {
    product_id: "",
    movement_type: "IN",
    quantity: "",
    reason: "",
    reference_number: "",
    notes: ""
};

async function request(url, options = {}) {
    const response = await fetch(url, {
        credentials: "include",
        cache: "no-store",
        ...options
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || "Request failed.");
    }

    return data;
}

export default function StockMovementsPage() {

    const [user, setUser] = useState(null);
    const [products, setProducts] = useState([]);
    const [movements, setMovements] = useState([]);

    const [form, setForm] = useState(initialForm);

    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);

    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    const [search, setSearch] = useState("");
    const [typeFilter, setTypeFilter] = useState("ALL");
    const [productFilter, setProductFilter] = useState("ALL");

    const [selectedMovement, setSelectedMovement] = useState(null);

    const isAdmin = user?.role === "admin";

    async function loadData() {
        const [auth, productData, movementData] =
            await Promise.all([
                request("/api/auth/me"),
                request("/api/products"),
                request("/api/stock-movements?limit=200")
            ]);

        setUser(auth.user);
        setProducts(productData.data || []);
        setMovements(movementData.data || []);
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

    const selectedProduct = products.find(
        product =>
            String(product.id) === String(form.product_id)
    );

    const currentStock = Number(
        selectedProduct?.quantity || 0
    );

    const amount = Number(form.quantity || 0);

    const projectedStock =
        form.movement_type === "IN"
            ? currentStock + amount
            : currentStock - amount;

    const stockIn = movements
        .filter(m => m.movement_type === "IN")
        .reduce((sum, m) => sum + Number(m.quantity), 0);

    const stockOut = movements
        .filter(m => m.movement_type === "OUT")
        .reduce((sum, m) => sum + Number(m.quantity), 0);

    const filteredMovements = movements.filter(movement => {

        const text = [
            movement.product_name,
            movement.sku,
            movement.reason,
            movement.reference_number,
            movement.user_name,
            movement.notes
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

        const matchesSearch = text.includes(
            search.trim().toLowerCase()
        );

        const matchesType =
            typeFilter === "ALL" ||
            movement.movement_type === typeFilter;

        const matchesProduct =
            productFilter === "ALL" ||
            String(movement.product_id) === productFilter;

        return matchesSearch &&
            matchesType &&
            matchesProduct;
    });

    function updateForm(field, value) {
        setForm(previous => ({
            ...previous,
            [field]: value
        }));
    }

    async function handleSubmit(event) {
        event.preventDefault();

        setError("");
        setSuccess("");

        if (!isAdmin) {
            setError("Admin access required.");
            return;
        }

        if (!selectedProduct) {
            setError("Please select a product.");
            return;
        }

        if (!Number.isInteger(amount) || amount <= 0) {
            setError("Enter a valid positive quantity.");
            return;
        }

        if (projectedStock < 0) {
            setError("Insufficient stock.");
            return;
        }

        if (projectedStock > 2147483647) {
            setError("Maximum stock quantity exceeded.");
            return;
        }

        if (!form.reason.trim()) {
            setError("Please enter a reason.");
            return;
        }

        setSubmitting(true);

        try {
            const result = await request(
                "/api/stock-movements",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        ...form,
                        product_id: Number(form.product_id),
                        quantity: amount
                    })
                }
            );

            setSuccess(result.message);
            setForm({ ...initialForm });

            try {
                await loadData();
            } catch {
                setError(
                    "Movement saved, but refresh failed. Please refresh the dashboard."
                );
            }

        } catch (err) {
            setError(err.message);
        } finally {
            setSubmitting(false);
        }
    }

    function formatDate(value) {
        return value
            ? new Date(value).toLocaleString()
            : "—";
    }

    function exportCSV() {

        const headers = [
            "Movement ID",
            "Date",
            "Product",
            "SKU",
            "Type",
            "Quantity",
            "Before",
            "After",
            "Reason",
            "Reference",
            "User",
            "Notes"
        ];

        const rows = filteredMovements.map(m => [
            m.id,
            formatDate(m.created_at),
            m.product_name,
            m.sku,
            m.movement_type,
            m.quantity,
            m.quantity_before,
            m.quantity_after,
            m.reason,
            m.reference_number,
            m.user_name,
            m.notes
        ]);

        function escapeCSV(value) {
            let text = String(value ?? "");

            if (/^[\s]*[=+\-@]/.test(text) ||
                /^[\t\r\n]/.test(text)) {
                text = "'" + text;
            }

            return `"${text.replace(/"/g, '""')}"`;
        }

        const csv = [headers, ...rows]
            .map(row => row.map(escapeCSV).join(","))
            .join("\r\n");

        const blob = new Blob(
            ["\uFEFF", csv],
            { type: "text/csv;charset=utf-8;" }
        );

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = url;
        link.download = "stockflow-stock-movements.csv";

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return (
        <main className="sm-page">

            <div className="sm-container">

                <header className="sm-header">

                    <div>
                        <div className="sm-brand">
                            STOCKFLOW / INVENTORY
                        </div>

                        <h1>Stock Movements</h1>

                        <p>
                            Track inventory receipts, issues
                            and stock adjustments.
                        </p>
                    </div>

                    <div className="sm-profile">
                        <strong>
                            {user?.name || "StockFlow"}
                        </strong>

                        <span className="sm-role">
                            {user?.role || "User"}
                        </span>
                    </div>

                </header>

                <nav className="sm-nav">

                    <Link href="/">
                        Dashboard
                    </Link>

                    <Link href="/analytics">
                        Analytics
                    </Link>

                    <Link
                        href="/stock-movements"
                        className="sm-nav-active"
                    >
                        Stock Movements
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
                    <div className="sm-alert sm-error" role="alert">
                        {error}
                    </div>
                )}

                {success && (
                    <div className="sm-alert sm-success" role="status">
                        {success}
                    </div>
                )}

                <section className="sm-stats">

                    <div className="sm-stat">
                        <span>Total Movements</span>
                        <strong>{movements.length}</strong>
                        <small>Latest records loaded</small>
                    </div>

                    <div className="sm-stat sm-stat-in">
                        <span>Stock Received</span>
                        <strong>+{stockIn}</strong>
                        <small>Units added</small>
                    </div>

                    <div className="sm-stat sm-stat-out">
                        <span>Stock Issued</span>
                        <strong>-{stockOut}</strong>
                        <small>Units removed</small>
                    </div>

                    <div className="sm-stat">
                        <span>Net Movement</span>
                        <strong>{stockIn - stockOut}</strong>
                        <small>Received minus issued</small>
                    </div>

                </section>

                <p className="sm-scope-note">
                    Statistics are based on the latest
                    200 movement records, not lifetime totals.
                </p>

                <section className="sm-layout">

                    <div className="sm-card">

                        <h2>Record Stock Movement</h2>

                        <p className="sm-muted">
                            Receive or issue inventory.
                        </p>

                        {!isAdmin ? (
                            <div className="sm-readonly">
                                Staff accounts can view movement
                                history. Only administrators
                                can record movements.
                            </div>
                        ) : (

                            <form
                                className="sm-form"
                                onSubmit={handleSubmit}
                            >

                                <div className="sm-type-selector">

                                    <button
                                        type="button"
                                        className={
                                            form.movement_type === "IN"
                                                ? "sm-type sm-in-active"
                                                : "sm-type"
                                        }
                                        onClick={() =>
                                            updateForm(
                                                "movement_type",
                                                "IN"
                                            )
                                        }
                                    >
                                        ↓ Stock IN
                                    </button>

                                    <button
                                        type="button"
                                        className={
                                            form.movement_type === "OUT"
                                                ? "sm-type sm-out-active"
                                                : "sm-type"
                                        }
                                        onClick={() =>
                                            updateForm(
                                                "movement_type",
                                                "OUT"
                                            )
                                        }
                                    >
                                        ↑ Stock OUT
                                    </button>

                                </div>

                                <label>
                                    Product

                                    <select
                                        required
                                        value={form.product_id}
                                        onChange={e =>
                                            updateForm(
                                                "product_id",
                                                e.target.value
                                            )
                                        }
                                    >
                                        <option value="">
                                            Select a product
                                        </option>

                                        {products.map(product => (
                                            <option
                                                key={product.id}
                                                value={product.id}
                                            >
                                                {product.name}
                                                {" — "}
                                                {product.sku}
                                            </option>
                                        ))}
                                    </select>
                                </label>

                                {selectedProduct && (
                                    <div className="sm-stock-preview">

                                        <div>
                                            <span>Current Stock</span>
                                            <strong>{currentStock}</strong>
                                        </div>

                                        <div>
                                            <span>After Movement</span>

                                            <strong
                                                className={
                                                    projectedStock < 0
                                                        ? "sm-negative"
                                                        : ""
                                                }
                                            >
                                                {projectedStock}
                                            </strong>
                                        </div>

                                    </div>
                                )}

                                <label>
                                    Quantity

                                    <input
                                        type="number"
                                        min="1"
                                        max="2147483647"
                                        step="1"
                                        required
                                        placeholder="Enter quantity"
                                        value={form.quantity}
                                        onChange={e =>
                                            updateForm(
                                                "quantity",
                                                e.target.value
                                            )
                                        }
                                    />
                                </label>

                                <label>
                                    Reason

                                    <input
                                        required
                                        maxLength={255}
                                        placeholder="e.g. Supplier delivery"
                                        value={form.reason}
                                        onChange={e =>
                                            updateForm(
                                                "reason",
                                                e.target.value
                                            )
                                        }
                                    />
                                </label>

                                <label>
                                    Reference Number (Optional)

                                    <input
                                        maxLength={100}
                                        placeholder="e.g. INV-2026-001"
                                        value={form.reference_number}
                                        onChange={e =>
                                            updateForm(
                                                "reference_number",
                                                e.target.value
                                            )
                                        }
                                    />
                                </label>

                                <label>
                                    Notes (Optional)

                                    <textarea
                                        rows={3}
                                        maxLength={2000}
                                        placeholder="Additional information"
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
                                    className="sm-primary"
                                    type="submit"
                                    disabled={
                                        submitting ||
                                        loading ||
                                        projectedStock < 0
                                    }
                                >
                                    {submitting
                                        ? "Recording..."
                                        : form.movement_type === "IN"
                                            ? "Record Stock IN"
                                            : "Record Stock OUT"}
                                </button>

                            </form>
                        )}

                    </div>

                    <div className="sm-card">

                        <h2>Inventory Overview</h2>

                        <p className="sm-muted">
                            Current inventory quantities.
                        </p>

                        <div className="sm-inventory-list">

                            {products.length === 0 && (
                                <p className="sm-muted">
                                    No products available.
                                </p>
                            )}

                            {products.map(product => {

                                const quantity =
                                    Number(product.quantity);

                                const reorderLevel =
                                    Number(product.reorder_level);

                                const status =
                                    quantity === 0
                                        ? "out"
                                        : quantity <= reorderLevel
                                            ? "low"
                                            : "available";

                                return (
                                    <div
                                        className="sm-inventory-item"
                                        key={product.id}
                                    >

                                        <div>
                                            <strong>
                                                {product.name}
                                            </strong>

                                            <small>
                                                {product.sku}
                                            </small>
                                        </div>

                                        <div className="sm-inventory-right">

                                            <strong>
                                                {quantity} units
                                            </strong>

                                            <span
                                                className={
                                                    `sm-status sm-${status}`
                                                }
                                            >
                                                {status === "out"
                                                    ? "Out of stock"
                                                    : status === "low"
                                                        ? "Low stock"
                                                        : "In stock"}
                                            </span>

                                        </div>

                                    </div>
                                );
                            })}

                        </div>

                    </div>

                </section>

                <section className="sm-card sm-history">

                    <div className="sm-section-header">

                        <div>
                            <h2>Movement History</h2>

                            <p className="sm-muted">
                                {filteredMovements.length} records
                            </p>
                        </div>

                        <div className="sm-actions">

                            <button
                                className="sm-secondary"
                                onClick={refresh}
                                disabled={loading || submitting}
                            >
                                {loading ? "Loading..." : "Refresh"}
                            </button>

                            <button
                                className="sm-primary"
                                onClick={exportCSV}
                                disabled={loading}
                            >
                                Export CSV
                            </button>

                        </div>

                    </div>

                    <div className="sm-filters">

                        <input
                            placeholder="Search movements..."
                            value={search}
                            onChange={e =>
                                setSearch(e.target.value)
                            }
                        />

                        <select
                            value={typeFilter}
                            onChange={e =>
                                setTypeFilter(e.target.value)
                            }
                        >
                            <option value="ALL">All Types</option>
                            <option value="IN">Stock IN</option>
                            <option value="OUT">Stock OUT</option>
                        </select>

                        <select
                            value={productFilter}
                            onChange={e =>
                                setProductFilter(e.target.value)
                            }
                        >
                            <option value="ALL">
                                All Products
                            </option>

                            {products.map(product => (
                                <option
                                    key={product.id}
                                    value={product.id}
                                >
                                    {product.name}
                                </option>
                            ))}
                        </select>

                    </div>

                    <div className="sm-table-wrapper">

                        <table className="sm-table">

                            <thead>
                                <tr>
                                    <th>Date</th>
                                    <th>Product</th>
                                    <th>Type</th>
                                    <th>Quantity</th>
                                    <th>Before</th>
                                    <th>After</th>
                                    <th>Reason</th>
                                    <th>User</th>
                                    <th>Action</th>
                                </tr>
                            </thead>

                            <tbody>

                                {loading ? (
                                    <tr>
                                        <td colSpan={9}>
                                            Loading movements...
                                        </td>
                                    </tr>
                                ) : filteredMovements.length === 0 ? (
                                    <tr>
                                        <td colSpan={9}>
                                            No stock movements found.
                                        </td>
                                    </tr>
                                ) : filteredMovements.map(movement => (

                                    <tr key={movement.id}>

                                        <td>
                                            {formatDate(
                                                movement.created_at
                                            )}
                                        </td>

                                        <td>
                                            <strong>
                                                {movement.product_name}
                                            </strong>

                                            <small className="sm-table-sku">
                                                {movement.sku}
                                            </small>
                                        </td>

                                        <td>
                                            <span
                                                className={
                                                    movement.movement_type === "IN"
                                                        ? "sm-status sm-available"
                                                        : "sm-status sm-out"
                                                }
                                            >
                                                {movement.movement_type}
                                            </span>
                                        </td>

                                        <td
                                            className={
                                                movement.movement_type === "IN"
                                                    ? "sm-positive"
                                                    : "sm-negative"
                                            }
                                        >
                                            {movement.movement_type === "IN"
                                                ? "+"
                                                : "-"}
                                            {movement.quantity}
                                        </td>

                                        <td>
                                            {movement.quantity_before}
                                        </td>

                                        <td>
                                            <strong>
                                                {movement.quantity_after}
                                            </strong>
                                        </td>

                                        <td>{movement.reason}</td>

                                        <td>
                                            {movement.user_name || "—"}
                                        </td>

                                        <td>
                                            <button
                                                className="sm-view"
                                                onClick={() =>
                                                    setSelectedMovement(
                                                        movement
                                                    )
                                                }
                                            >
                                                View
                                            </button>
                                        </td>

                                    </tr>
                                ))}

                            </tbody>

                        </table>

                    </div>

                </section>

                {selectedMovement && (

                    <div className="sm-card sm-details">

                        <div className="sm-section-header">

                            <h2>Movement Details</h2>

                            <button
                                className="sm-secondary"
                                onClick={() =>
                                    setSelectedMovement(null)
                                }
                            >
                                Close
                            </button>

                        </div>

                        <div className="sm-detail-grid">

                            {[
                                ["Movement ID", selectedMovement.id],
                                ["Product", selectedMovement.product_name],
                                ["SKU", selectedMovement.sku],
                                ["Type", selectedMovement.movement_type],
                                ["Quantity", selectedMovement.quantity],
                                ["Previous Stock", selectedMovement.quantity_before],
                                ["New Stock", selectedMovement.quantity_after],
                                ["Reason", selectedMovement.reason],
                                ["Reference", selectedMovement.reference_number],
                                ["Recorded By", selectedMovement.user_name],
                                ["Date", formatDate(selectedMovement.created_at)],
                                ["Notes", selectedMovement.notes]
                            ].map(([label, value]) => (

                                <div
                                    className="sm-detail-item"
                                    key={label}
                                >
                                    <span>{label}</span>
                                    <strong>{value ?? "—"}</strong>
                                </div>

                            ))}

                        </div>

                    </div>

                )}

                <footer className="sm-footer">
                    StockFlow Inventory Management System
                    {" · "}
                    Stock Movement Tracking
                </footer>

            </div>

        </main>
    );
}
