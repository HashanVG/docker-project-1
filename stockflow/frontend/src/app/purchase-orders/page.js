
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import "./purchase-orders.css";

const emptyItem = () => ({
    product_id: "",
    quantity: "",
    unit_cost: ""
});

function emptyForm() {
    return {
        supplier_id: "",
        order_date: "",
        expected_date: "",
        notes: "",
        items: [emptyItem()]
    };
}

const statuses = [
    "DRAFT",
    "ORDERED",
    "PARTIALLY_RECEIVED",
    "RECEIVED",
    "CANCELLED"
];

async function request(url, options = {}) {

    const response = await fetch(url, {
        credentials: "include",
        cache: "no-store",
        ...options
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(
            data.error ||
            data.message ||
            "Request failed."
        );
    }

    return data;
}

function jsonRequest(method, body) {
    return {
        method,
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
    };
}

function money(value) {

    return "Rs. " + Number(value || 0).toLocaleString(
        "en-LK",
        {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }
    );
}

function dateValue(value) {
    return value ? String(value).slice(0, 10) : "";
}

function formatDate(value) {
    return value
        ? new Date(value).toLocaleString()
        : "—";
}

function Status({ value }) {

    return (
        <span className={`po-status po-${value.toLowerCase()}`}>
            {value.replaceAll("_", " ")}
        </span>
    );
}

export default function PurchaseOrdersPage() {

    const [user, setUser] = useState(null);
    const [orders, setOrders] = useState([]);
    const [suppliers, setSuppliers] = useState([]);
    const [products, setProducts] = useState([]);
    const [stats, setStats] = useState({});

    const [form, setForm] = useState(emptyForm);
    const [editingId, setEditingId] = useState(null);

    const [selected, setSelected] = useState(null);
    const [receiveItems, setReceiveItems] = useState({});
    const [reference, setReference] = useState("");
    const [receiveNotes, setReceiveNotes] = useState("");

    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState("ALL");

    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    const isAdmin = user?.role === "admin";

    // ==========================================
    // LOAD DASHBOARD
    // ==========================================

    async function loadData() {

        const [
            auth,
            orderData,
            supplierData,
            productData,
            statistics
        ] = await Promise.all([
            request("/api/auth/me"),
            request("/api/purchase-orders"),
            request("/api/suppliers"),
            request("/api/products"),
            request("/api/purchase-orders/stats")
        ]);

        setUser(auth.user);
        setOrders(orderData.data || []);
        setSuppliers(supplierData.data || []);
        setProducts(productData.data || []);
        setStats(statistics.data || {});
    }

    async function refresh() {

        setLoading(true);
        setError("");

        try {

            await loadData();

            if (selected) {
                await loadDetails(selected.id);
            }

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
    // FILTER ORDERS
    // ==========================================

    const filteredOrders = orders.filter(order => {

        const text = [
            order.order_number,
            order.supplier_name,
            order.created_by_name
        ].filter(Boolean).join(" ").toLowerCase();

        return text.includes(search.toLowerCase().trim()) &&
            (filter === "ALL" || order.status === filter);
    });

    const activeSuppliers = suppliers.filter(
        supplier => supplier.is_active
    );

    const orderTotal = form.items.reduce(
        (total, item) =>
            total +
            (Number(item.quantity) || 0) *
            (Number(item.unit_cost) || 0),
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

    function updateItem(index, field, value) {

        setForm(previous => ({
            ...previous,
            items: previous.items.map((item, i) =>
                i === index
                    ? { ...item, [field]: value }
                    : item
            )
        }));
    }

    function addItem() {

        setForm(previous => ({
            ...previous,
            items: [...previous.items, emptyItem()]
        }));
    }

    function removeItem(index) {

        setForm(previous => ({
            ...previous,
            items: previous.items.filter(
                (_, i) => i !== index
            )
        }));
    }

    function resetForm() {

        setForm(emptyForm());
        setEditingId(null);
    }

    function resetReceiving() {

        setReceiveItems({});
        setReference("");
        setReceiveNotes("");
    }

    // ==========================================
    // CREATE / UPDATE PURCHASE ORDER
    // ==========================================

    async function saveOrder(event) {

        event.preventDefault();

        if (!isAdmin || busy) return;

        setError("");
        setSuccess("");

        if (!form.supplier_id) {
            setError("Select an active supplier.");
            return;
        }

        if (
            form.order_date &&
            form.expected_date &&
            form.expected_date < form.order_date
        ) {
            setError(
                "Expected delivery cannot be before order date."
            );
            return;
        }

        const items = form.items.map(item => ({
            product_id: Number(item.product_id),
            quantity: Number(item.quantity),
            unit_cost: Number(item.unit_cost)
        }));

        if (
            items.some((item, index) =>
                !item.product_id ||
                !Number.isInteger(item.quantity) ||
                item.quantity <= 0 ||
                form.items[index].unit_cost === "" ||
                !Number.isFinite(item.unit_cost) ||
                item.unit_cost < 0
            )
        ) {
            setError("Enter valid product quantities and costs.");
            return;
        }

        if (
            new Set(items.map(item => item.product_id)).size
            !== items.length
        ) {
            setError("Duplicate products are not allowed.");
            return;
        }

        setBusy(true);

        try {

            const result = await request(
                editingId
                    ? `/api/purchase-orders/${editingId}`
                    : "/api/purchase-orders",
                jsonRequest(
                    editingId ? "PUT" : "POST",
                    {
                        supplier_id: Number(form.supplier_id),
                        order_date: form.order_date || null,
                        expected_date: form.expected_date || null,
                        notes: form.notes,
                        items
                    }
                )
            );

            setSuccess(result.message);
            setSelected(result.data);

            resetForm();
            resetReceiving();

            try {
                await loadData();
            } catch {
                setError(
                    "Order saved, but dashboard refresh failed."
                );
            }

        } catch (err) {

            setError(err.message);

        } finally {

            setBusy(false);
        }
    }

    // ==========================================
    // VIEW ORDER DETAILS
    // ==========================================

    async function loadDetails(id) {

        const result = await request(
            `/api/purchase-orders/${id}`
        );

        setSelected(result.data);
        resetReceiving();

        return result.data;
    }

    async function viewOrder(id) {

        if (busy) return;

        setBusy(true);
        setError("");

        try {

            await loadDetails(id);

        } catch (err) {

            setError(err.message);

        } finally {

            setBusy(false);
        }
    }

    // ==========================================
    // EDIT DRAFT
    // ==========================================

    function editOrder(order) {

        if (!isAdmin || order.status !== "DRAFT") return;

        setEditingId(order.id);

        setForm({
            supplier_id: String(order.supplier_id),
            order_date: dateValue(order.order_date),
            expected_date: dateValue(order.expected_date),
            notes: order.notes || "",
            items: order.items.map(item => ({
                product_id: String(item.product_id),
                quantity: String(item.quantity),
                unit_cost: String(item.unit_cost)
            }))
        });

        setError("");
        setSuccess("");

        window.scrollTo({
            top: 0,
            behavior: "smooth"
        });
    }

    // ==========================================
    // CONFIRM / CANCEL ORDER
    // ==========================================

    async function changeStatus(order, action) {

        if (!isAdmin || busy) return;

        const confirmed = window.confirm(
            `Are you sure you want to ${action} ${order.order_number}?`
        );

        if (!confirmed) return;

        let body = {};

        if (action === "cancel") {

            const reason = window.prompt(
                "Enter cancellation reason (optional):",
                ""
            );

            if (reason === null) return;

            body = { reason };
        }

        setBusy(true);
        setError("");
        setSuccess("");

        try {

            const result = await request(
                `/api/purchase-orders/${order.id}/${action}`,
                jsonRequest("PATCH", body)
            );

            setSelected(result.data);
            setSuccess(result.message);

            resetReceiving();

            if (editingId === order.id) {
                resetForm();
            }

            try {
                await loadData();
            } catch {
                setError(
                    "Order updated, but dashboard refresh failed."
                );
            }

        } catch (err) {

            setError(err.message);

        } finally {

            setBusy(false);
        }
    }

    // ==========================================
    // RECEIVE GOODS
    // ==========================================

    function receiveAll() {

        if (!selected) return;

        const quantities = {};

        selected.items.forEach(item => {

            quantities[item.id] = String(
                item.quantity - item.received_quantity
            );
        });

        setReceiveItems(quantities);
    }

    async function receiveGoods(event) {

        event.preventDefault();

        if (!selected || !isAdmin || busy) return;

        setError("");
        setSuccess("");

        const items = selected.items.map(item => ({
            item_id: item.id,
            quantity: Number(receiveItems[item.id] || 0),
            remaining: item.quantity - item.received_quantity
        }));

        if (
            items.some(item =>
                !Number.isInteger(item.quantity) ||
                item.quantity < 0 ||
                item.quantity > item.remaining
            )
        ) {
            setError("Enter valid receiving quantities.");
            return;
        }

        const deliveries = items
            .filter(item => item.quantity > 0)
            .map(item => ({
                item_id: item.item_id,
                quantity: item.quantity
            }));

        if (!deliveries.length) {
            setError("Enter at least one receiving quantity.");
            return;
        }

        const total = deliveries.reduce(
            (sum, item) => sum + item.quantity,
            0
        );

        if (!window.confirm(
            `Receive ${total} units and increase inventory?`
        )) {
            return;
        }

        setBusy(true);

        try {

            const result = await request(
                `/api/purchase-orders/${selected.id}/receive`,
                jsonRequest("POST", {
                    reference_number: reference,
                    notes: receiveNotes,
                    items: deliveries
                })
            );

            setSelected(result.data);
            setSuccess(result.message);

            resetReceiving();

            try {
                await loadData();
            } catch {
                setError(
                    "Goods received, but dashboard refresh failed."
                );
            }

        } catch (err) {

            resetReceiving();

            setError(
                err.message +
                " Refresh order details and verify receipt history before retrying."
            );

        } finally {

            setBusy(false);
        }
    }

    // ==========================================
    // EXPORT CSV
    // ==========================================

    function exportCSV() {

        const headers = [
            "Order Number",
            "Supplier",
            "Order Date",
            "Expected Date",
            "Status",
            "Total Quantity",
            "Received Quantity",
            "Total Amount"
        ];

        const rows = filteredOrders.map(order => [
            order.order_number,
            order.supplier_name,
            dateValue(order.order_date),
            dateValue(order.expected_date),
            order.status,
            order.total_quantity,
            order.received_quantity,
            order.total_amount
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
            .map(row => row.map(escapeCSV).join(","))
            .join("\r\n");

        const blob = new Blob(
            ["\uFEFF", csv],
            { type: "text/csv;charset=utf-8;" }
        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");

        link.href = url;
        link.download = "stockflow-purchase-orders.csv";

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // ==========================================
    // DASHBOARD UI
    // ==========================================

    return (

        <main className="po-page">

            <div className="po-container">

                <header className="po-header">

                    <div>
                        <div className="po-brand">
                            STOCKFLOW / PROCUREMENT
                        </div>

                        <h1>Purchase Orders</h1>

                        <p>
                            Manage procurement, deliveries
                            and incoming inventory.
                        </p>
                    </div>

                    <div className="po-profile">
                        <strong>{user?.name || "StockFlow"}</strong>
                        <span>{user?.role || "User"}</span>
                    </div>

                </header>

                <nav className="po-nav">

                    <Link href="/">Dashboard</Link>

                    <Link href="/analytics">Analytics</Link>

                    <Link href="/stock-movements">
                        Stock Movements
                    </Link>

                    <Link href="/suppliers">Suppliers</Link>

                    <Link
                        href="/purchase-orders"
                        className="po-nav-active"
                    >
                        Purchase Orders
                    </Link>

                    {isAdmin && (
                        <>
                            <Link href="/users">Users</Link>
                            <Link href="/audit-logs">Audit Logs</Link>
                        </>
                    )}

                </nav>

                {error && (
                    <div className="po-alert po-error" role="alert">
                        {error}
                    </div>
                )}

                {success && (
                    <div className="po-alert po-success" role="status">
                        {success}
                    </div>
                )}

                <section className="po-stats">

                    {[
                        ["Total Orders", stats.total_orders || 0],
                        ["Draft Orders", stats.draft_orders || 0],
                        [
                            "Pending Deliveries",
                            Number(stats.ordered_orders || 0) +
                            Number(stats.partial_orders || 0)
                        ],
                        ["Completed", stats.received_orders || 0],
                        ["Overdue", stats.overdue_orders || 0],
                        [
                            "Purchase Value",
                            money(stats.total_purchase_value)
                        ],
                        [
                            "Received Value",
                            money(stats.total_received_value)
                        ],
                        ["Cancelled", stats.cancelled_orders || 0]
                    ].map(([label, value]) => (

                        <div className="po-stat" key={label}>
                            <span>{label}</span>
                            <strong>{loading ? "..." : value}</strong>
                        </div>
                    ))}

                </section>

                {isAdmin && (

                    <section className="po-card">

                        <div className="po-section-header">

                            <div>
                                <h2>
                                    {editingId
                                        ? "Edit Draft Purchase Order"
                                        : "Create Purchase Order"}
                                </h2>

                                <p>
                                    Select a supplier and add products.
                                </p>
                            </div>

                            {editingId && (
                                <button
                                    className="po-secondary"
                                    onClick={resetForm}
                                    disabled={busy}
                                >
                                    Cancel Edit
                                </button>
                            )}

                        </div>

                        <form onSubmit={saveOrder}>

                            <fieldset disabled={busy || loading}>

                                <div className="po-form-grid">

                                    <label>
                                        Supplier *

                                        <select
                                            required
                                            value={form.supplier_id}
                                            onChange={e =>
                                                updateForm(
                                                    "supplier_id",
                                                    e.target.value
                                                )
                                            }
                                        >
                                            <option value="">
                                                Select active supplier
                                            </option>

                                            {activeSuppliers.map(supplier => (
                                                <option
                                                    key={supplier.id}
                                                    value={supplier.id}
                                                >
                                                    {supplier.name}
                                                </option>
                                            ))}
                                        </select>
                                    </label>

                                    <label>
                                        Order Date

                                        <input
                                            type="date"
                                            value={form.order_date}
                                            onChange={e =>
                                                updateForm(
                                                    "order_date",
                                                    e.target.value
                                                )
                                            }
                                        />
                                    </label>

                                    <label>
                                        Expected Delivery

                                        <input
                                            type="date"
                                            min={form.order_date || undefined}
                                            value={form.expected_date}
                                            onChange={e =>
                                                updateForm(
                                                    "expected_date",
                                                    e.target.value
                                                )
                                            }
                                        />
                                    </label>

                                </div>

                                <div className="po-items-heading">

                                    <h3>Order Items</h3>

                                    <button
                                        type="button"
                                        className="po-secondary"
                                        onClick={addItem}
                                        disabled={form.items.length >= 100}
                                    >
                                        + Add Product
                                    </button>

                                </div>

                                <div className="po-table-wrap">

                                    <table className="po-table po-item-table">

                                        <thead>
                                            <tr>
                                                <th>Product</th>
                                                <th>Quantity</th>
                                                <th>Unit Cost</th>
                                                <th>Line Total</th>
                                                <th>Action</th>
                                            </tr>
                                        </thead>

                                        <tbody>

                                            {form.items.map((item, index) => (

                                                <tr key={index}>

                                                    <td>

                                                        <select
                                                            required
                                                            aria-label="Product"
                                                            value={item.product_id}
                                                            onChange={e =>
                                                                updateItem(
                                                                    index,
                                                                    "product_id",
                                                                    e.target.value
                                                                )
                                                            }
                                                        >
                                                            <option value="">
                                                                Select product
                                                            </option>

                                                            {products.map(product => (
                                                                <option
                                                                    key={product.id}
                                                                    value={product.id}
                                                                >
                                                                    {product.name}
                                                                    {" - "}
                                                                    {product.sku}
                                                                </option>
                                                            ))}
                                                        </select>

                                                    </td>

                                                    <td>

                                                        <input
                                                            required
                                                            aria-label="Quantity"
                                                            type="number"
                                                            min="1"
                                                            max="2147483647"
                                                            step="1"
                                                            value={item.quantity}
                                                            onChange={e =>
                                                                updateItem(
                                                                    index,
                                                                    "quantity",
                                                                    e.target.value
                                                                )
                                                            }
                                                        />

                                                    </td>

                                                    <td>

                                                        <input
                                                            required
                                                            aria-label="Unit cost"
                                                            type="number"
                                                            min="0"
                                                            max="9999999999.99"
                                                            step="0.01"
                                                            value={item.unit_cost}
                                                            onChange={e =>
                                                                updateItem(
                                                                    index,
                                                                    "unit_cost",
                                                                    e.target.value
                                                                )
                                                            }
                                                        />

                                                    </td>

                                                    <td>
                                                        {money(
                                                            Number(item.quantity || 0) *
                                                            Number(item.unit_cost || 0)
                                                        )}
                                                    </td>

                                                    <td>

                                                        <button
                                                            type="button"
                                                            className="po-danger"
                                                            disabled={
                                                                form.items.length === 1
                                                            }
                                                            onClick={() =>
                                                                removeItem(index)
                                                            }
                                                        >
                                                            Remove
                                                        </button>

                                                    </td>

                                                </tr>
                                            ))}

                                        </tbody>

                                    </table>

                                </div>

                                <label className="po-notes">
                                    Order Notes

                                    <textarea
                                        rows={3}
                                        maxLength={2000}
                                        value={form.notes}
                                        onChange={e =>
                                            updateForm(
                                                "notes",
                                                e.target.value
                                            )
                                        }
                                        placeholder="Delivery instructions..."
                                    />
                                </label>

                                <div className="po-total">

                                    <div>
                                        <span>Total Purchase Amount</span>
                                        <strong>{money(orderTotal)}</strong>
                                    </div>

                                    <button
                                        type="submit"
                                        className="po-primary"
                                    >
                                        {busy
                                            ? "Processing..."
                                            : editingId
                                                ? "Update Draft"
                                                : "Create Purchase Order"}
                                    </button>

                                </div>

                            </fieldset>

                        </form>

                    </section>
                )}

                {!loading && user && !isAdmin && (
                    <div className="po-card">
                        Staff access: You can view purchase orders
                        and delivery history.
                    </div>
                )}

                {/* PURCHASE ORDER DIRECTORY */}

                <section className="po-card">

                    <div className="po-section-header">

                        <div>
                            <h2>Purchase Order History</h2>
                            <p>{filteredOrders.length} orders found</p>
                        </div>

                        <div className="po-actions">

                            <button
                                className="po-secondary"
                                onClick={refresh}
                                disabled={busy || loading}
                            >
                                Refresh
                            </button>

                            <button
                                className="po-primary"
                                onClick={exportCSV}
                                disabled={
                                    loading ||
                                    filteredOrders.length === 0
                                }
                            >
                                Export CSV
                            </button>

                        </div>

                    </div>

                    <div className="po-filters">

                        <input
                            placeholder="Search order number or supplier..."
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                        />

                        <select
                            value={filter}
                            onChange={e => setFilter(e.target.value)}
                        >
                            <option value="ALL">All Statuses</option>

                            {statuses.map(status => (
                                <option key={status} value={status}>
                                    {status.replaceAll("_", " ")}
                                </option>
                            ))}
                        </select>

                    </div>

                    <div className="po-table-wrap">

                        <table className="po-table">

                            <thead>
                                <tr>
                                    <th>Order Number</th>
                                    <th>Supplier</th>
                                    <th>Order Date</th>
                                    <th>Expected Date</th>
                                    <th>Amount</th>
                                    <th>Delivery</th>
                                    <th>Status</th>
                                    <th>Action</th>
                                </tr>
                            </thead>

                            <tbody>

                                {loading ? (

                                    <tr>
                                        <td colSpan={8}>
                                            Loading purchase orders...
                                        </td>
                                    </tr>

                                ) : filteredOrders.length === 0 ? (

                                    <tr>
                                        <td colSpan={8}>
                                            No purchase orders found.
                                        </td>
                                    </tr>

                                ) : filteredOrders.map(order => (

                                    <tr key={order.id}>

                                        <td>
                                            <strong>
                                                {order.order_number}
                                            </strong>
                                        </td>

                                        <td>{order.supplier_name}</td>

                                        <td>
                                            {dateValue(order.order_date)}
                                        </td>

                                        <td>
                                            {dateValue(order.expected_date) || "—"}
                                        </td>

                                        <td>
                                            {money(order.total_amount)}
                                        </td>

                                        <td>
                                            {order.received_quantity}
                                            {" / "}
                                            {order.total_quantity}
                                        </td>

                                        <td>
                                            <Status value={order.status} />
                                        </td>

                                        <td>
                                            <button
                                                className="po-secondary"
                                                disabled={busy}
                                                onClick={() =>
                                                    viewOrder(order.id)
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

                {/* ORDER DETAILS */}

                {selected && (

                    <section className="po-card">

                        <div className="po-section-header">

                            <div>
                                <h2>{selected.order_number}</h2>
                                <p>{selected.supplier_name}</p>
                            </div>

                            <div className="po-actions">

                                <Status value={selected.status} />

                                <button
                                    className="po-secondary"
                                    disabled={busy}
                                    onClick={() => {
                                        setSelected(null);
                                        resetReceiving();
                                    }}
                                >
                                    Close
                                </button>

                            </div>

                        </div>

                        <div className="po-detail-grid">

                            {[
                                ["Supplier", selected.supplier_name],
                                ["Order Date", dateValue(selected.order_date)],
                                [
                                    "Expected Delivery",
                                    dateValue(selected.expected_date) || "—"
                                ],
                                ["Created By", selected.created_by_name],
                                ["Total Amount", money(selected.total_amount)],
                                [
                                    "Received Units",
                                    `${selected.received_quantity} / ${selected.total_quantity}`
                                ],
                                ["Notes", selected.notes || "—"]
                            ].map(([label, value]) => (

                                <div className="po-detail" key={label}>
                                    <span>{label}</span>
                                    <strong>{value ?? "—"}</strong>
                                </div>
                            ))}

                        </div>

                        <div className="po-actions po-order-actions">

                            {isAdmin && selected.status === "DRAFT" && (
                                <>
                                    <button
                                        className="po-secondary"
                                        disabled={busy}
                                        onClick={() => editOrder(selected)}
                                    >
                                        Edit Draft
                                    </button>

                                    <button
                                        className="po-primary"
                                        disabled={busy}
                                        onClick={() =>
                                            changeStatus(selected, "confirm")
                                        }
                                    >
                                        Confirm Order
                                    </button>
                                </>
                            )}

                            {isAdmin &&
                                ["DRAFT", "ORDERED"].includes(
                                    selected.status
                                ) && (

                                    <button
                                        className="po-danger"
                                        disabled={busy}
                                        onClick={() =>
                                            changeStatus(selected, "cancel")
                                        }
                                    >
                                        Cancel Order
                                    </button>
                                )}

                        </div>

                        <h3>Ordered Products</h3>

                        <div className="po-table-wrap">

                            <table className="po-table">

                                <thead>
                                    <tr>
                                        <th>Product</th>
                                        <th>Ordered</th>
                                        <th>Received</th>
                                        <th>Remaining</th>
                                        <th>Unit Cost</th>
                                        <th>Total</th>
                                    </tr>
                                </thead>

                                <tbody>

                                    {selected.items.map(item => (

                                        <tr key={item.id}>

                                            <td>
                                                <strong>{item.product_name}</strong>
                                                <small>{item.sku}</small>
                                            </td>

                                            <td>{item.quantity}</td>

                                            <td>{item.received_quantity}</td>

                                            <td>
                                                {item.quantity -
                                                    item.received_quantity}
                                            </td>

                                            <td>{money(item.unit_cost)}</td>

                                            <td>{money(item.line_total)}</td>

                                        </tr>
                                    ))}

                                </tbody>

                            </table>

                        </div>

                        {/* GOODS RECEIVING */}

                        {isAdmin &&
                            ["ORDERED", "PARTIALLY_RECEIVED"].includes(
                                selected.status
                            ) && (

                                <form
                                    className="po-receiving"
                                    onSubmit={receiveGoods}
                                >

                                    <fieldset disabled={busy}>

                                        <div className="po-section-header">

                                            <div>
                                                <h2>Receive Goods</h2>
                                                <p>
                                                    Received quantities automatically
                                                    increase product inventory.
                                                </p>
                                            </div>

                                            <button
                                                type="button"
                                                className="po-secondary"
                                                onClick={receiveAll}
                                            >
                                                Receive All Remaining
                                            </button>

                                        </div>

                                        <div className="po-table-wrap">

                                            <table className="po-table">

                                                <thead>
                                                    <tr>
                                                        <th>Product</th>
                                                        <th>Remaining</th>
                                                        <th>Receive Now</th>
                                                    </tr>
                                                </thead>

                                                <tbody>

                                                    {selected.items
                                                        .filter(item =>
                                                            item.quantity >
                                                            item.received_quantity
                                                        )
                                                        .map(item => (

                                                            <tr key={item.id}>

                                                                <td>
                                                                    {item.product_name}
                                                                </td>

                                                                <td>
                                                                    {item.quantity -
                                                                        item.received_quantity}
                                                                </td>

                                                                <td>

                                                                    <input
                                                                        type="number"
                                                                        aria-label={
                                                                            `Receive ${item.product_name}`
                                                                        }
                                                                        min="0"
                                                                        step="1"
                                                                        max={
                                                                            item.quantity -
                                                                            item.received_quantity
                                                                        }
                                                                        value={
                                                                            receiveItems[item.id] || ""
                                                                        }
                                                                        onChange={e =>
                                                                            setReceiveItems(
                                                                                previous => ({
                                                                                    ...previous,
                                                                                    [item.id]: e.target.value
                                                                                })
                                                                            )
                                                                        }
                                                                    />

                                                                </td>

                                                            </tr>
                                                        ))}

                                                </tbody>

                                            </table>

                                        </div>

                                        <label className="po-notes">
                                            Delivery Reference

                                            <input
                                                maxLength={100}
                                                value={reference}
                                                onChange={e =>
                                                    setReference(e.target.value)
                                                }
                                                placeholder="Invoice or delivery note number"
                                            />
                                        </label>

                                        <label className="po-notes">
                                            Receiving Notes

                                            <textarea
                                                rows={3}
                                                maxLength={2000}
                                                value={receiveNotes}
                                                onChange={e =>
                                                    setReceiveNotes(e.target.value)
                                                }
                                            />
                                        </label>

                                        <button
                                            type="submit"
                                            className="po-green"
                                        >
                                            {busy
                                                ? "Processing..."
                                                : "Confirm Goods Receiving"}
                                        </button>

                                    </fieldset>

                                </form>
                            )}

                        {/* RECEIPT HISTORY */}

                        <h3 className="po-receipt-heading">
                            Delivery Receipt History
                        </h3>

                        <div className="po-table-wrap">

                            <table className="po-table">

                                <thead>
                                    <tr>
                                        <th>Receipt ID</th>
                                        <th>Product</th>
                                        <th>Quantity</th>
                                        <th>Reference</th>
                                        <th>Received By</th>
                                        <th>Date</th>
                                    </tr>
                                </thead>

                                <tbody>

                                    {selected.receipts.length === 0 ? (

                                        <tr>
                                            <td colSpan={6}>
                                                No deliveries received yet.
                                            </td>
                                        </tr>

                                    ) : selected.receipts.map(receipt => (

                                        <tr key={receipt.id}>

                                            <td>#{receipt.id}</td>

                                            <td>{receipt.product_name}</td>

                                            <td>{receipt.quantity}</td>

                                            <td>
                                                {receipt.reference_number || "—"}
                                            </td>

                                            <td>
                                                {receipt.received_by_name || "—"}
                                            </td>

                                            <td>
                                                {formatDate(receipt.received_at)}
                                            </td>

                                        </tr>
                                    ))}

                                </tbody>

                            </table>

                        </div>

                    </section>
                )}

                <footer className="po-footer">
                    StockFlow Inventory Management System
                    {" · "}
                    Procurement Management
                </footer>

            </div>

        </main>
    );
}
