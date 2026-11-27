
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import {
    ResponsiveContainer,
    BarChart,
    Bar,
    PieChart,
    Pie,
    Cell,
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend
} from "recharts";

import "./procurement-analytics.css";

const COLORS = [
    "#2563eb",
    "#16a34a",
    "#f59e0b",
    "#dc2626",
    "#8b5cf6"
];

const STATUS_COLORS = {
    DRAFT: "#64748b",
    ORDERED: "#2563eb",
    PARTIALLY_RECEIVED: "#f59e0b",
    RECEIVED: "#16a34a",
    CANCELLED: "#dc2626"
};

async function request(url) {

    const response = await fetch(url, {
        credentials: "include",
        cache: "no-store"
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

function money(value) {

    return "Rs. " + Number(value || 0).toLocaleString(
        "en-LK",
        {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }
    );
}

function number(value) {
    return Number(value || 0).toLocaleString();
}

function compact(value) {

    return Intl.NumberFormat("en", {
        notation: "compact",
        maximumFractionDigits: 1
    }).format(Number(value || 0));
}

function dateValue(value) {
    return value ? String(value).slice(0, 10) : "—";
}

function Status({ value }) {

    return (
        <span
            className="pa-status"
            style={{
                color: STATUS_COLORS[value] || "#475569",
                backgroundColor:
                    (STATUS_COLORS[value] || "#475569") + "15"
            }}
        >
            {String(value || "").replaceAll("_", " ")}
        </span>
    );
}

function StatCard({ title, value, description, color }) {

    return (
        <div
            className="pa-stat"
            style={{ borderTopColor: color }}
        >
            <span>{title}</span>

            <strong style={{ color }}>
                {value}
            </strong>

            <small>{description}</small>
        </div>
    );
}

function Empty({ message = "No records available." }) {

    return (
        <div className="pa-empty">
            {message}
        </div>
    );
}

function exportCSV(filename, headers, rows) {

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
    link.download = filename;

    document.body.appendChild(link);

    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ProcurementAnalyticsPage() {

    const [user, setUser] = useState(null);
    const [data, setData] = useState(null);

    const [generatedAt, setGeneratedAt] = useState("");

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [supplierSearch, setSupplierSearch] = useState("");
    const [supplierFilter, setSupplierFilter] = useState("ALL");

    const [chartType, setChartType] = useState("BAR");

    // ==========================================
    // LOAD ANALYTICS DATA
    // ==========================================

    async function loadData() {

        setLoading(true);
        setError("");

        try {

            const [auth, analytics] = await Promise.all([
                request("/api/auth/me"),
                request("/api/procurement-analytics")
            ]);

            setUser(auth.user);
            setData(analytics.data);
            setGeneratedAt(analytics.generated_at);

        } catch (err) {

            setError(err.message);

        } finally {

            setLoading(false);
        }
    }

    useEffect(() => {
        loadData();
    }, []);

    const summary = data?.summary || {};

    const monthlyTrends = (data?.monthly_trends || [])
        .map(item => ({
            month: item.month,
            purchase_value: Number(item.purchase_value),
            received_value: Number(item.received_value)
        }));

    const statusDistribution = (
        data?.status_distribution || []
    ).map(item => ({
        status: item.status,
        name: item.status.replaceAll("_", " "),
        total: Number(item.total)
    }));

    const suppliers = data?.supplier_performance || [];

    const topProducts = data?.top_products || [];

    const overdueOrders = data?.overdue_orders || [];

    const pendingDeliveries = data?.pending_deliveries || [];

    const totalPurchaseValue = Number(
        summary.total_purchase_value || 0
    );

    const receivedValue = Number(
        summary.received_value || 0
    );

    const pendingValue = Number(
        summary.pending_value || 0
    );

    const fulfillmentRate = totalPurchaseValue > 0
        ? receivedValue / totalPurchaseValue * 100
        : 0;

    const filteredSuppliers = suppliers.filter(supplier => {

        const matchesSearch = supplier.name
            .toLowerCase()
            .includes(
                supplierSearch.toLowerCase().trim()
            );

        const matchesStatus =
            supplierFilter === "ALL" ||
            (
                supplierFilter === "ACTIVE" &&
                supplier.is_active
            ) ||
            (
                supplierFilter === "INACTIVE" &&
                !supplier.is_active
            );

        return matchesSearch && matchesStatus;
    });

    // ==========================================
    // EXPORT PROCUREMENT REPORTS
    // ==========================================

    function exportSummary() {

        exportCSV(
            "stockflow-procurement-summary.csv",
            ["Metric", "Value"],
            Object.entries(summary)
        );
    }

    function exportMonthly() {

        exportCSV(
            "stockflow-monthly-procurement.csv",

            [
                "Month",
                "Purchase Value",
                "Received Value"
            ],

            monthlyTrends.map(item => [
                item.month,
                item.purchase_value,
                item.received_value
            ])
        );
    }

    function exportSuppliers() {

        exportCSV(
            "stockflow-supplier-performance.csv",

            [
                "Supplier",
                "Status",
                "Total Orders",
                "Completed Orders",
                "Ordered Quantity",
                "Received Quantity",
                "Delivery Completion Rate",
                "Purchase Value"
            ],

            filteredSuppliers.map(supplier => [
                supplier.name,
                supplier.is_active
                    ? "Active"
                    : "Inactive",
                supplier.total_orders,
                supplier.completed_orders,
                supplier.ordered_quantity,
                supplier.received_quantity,
                supplier.delivery_completion_rate ?? "",
                supplier.purchase_value
            ])
        );
    }

    function exportPending() {

        exportCSV(
            "stockflow-pending-deliveries.csv",

            [
                "Order Number",
                "Supplier",
                "Expected Date",
                "Status",
                "Remaining Quantity",
                "Pending Value"
            ],

            pendingDeliveries.map(order => [
                order.order_number,
                order.supplier_name,
                dateValue(order.expected_date),
                order.status,
                order.remaining_quantity,
                order.pending_value
            ])
        );
    }

    function exportOverdue() {

        exportCSV(
            "stockflow-overdue-orders.csv",

            [
                "Order Number",
                "Supplier",
                "Expected Date",
                "Days Overdue",
                "Remaining Quantity",
                "Pending Value"
            ],

            overdueOrders.map(order => [
                order.order_number,
                order.supplier_name,
                dateValue(order.expected_date),
                order.days_overdue,
                order.remaining_quantity,
                order.pending_value
            ])
        );
    }

    function exportProducts() {

        exportCSV(
            "stockflow-top-purchased-products.csv",

            [
                "Product",
                "SKU",
                "Ordered Quantity",
                "Received Quantity",
                "Purchase Value"
            ],

            topProducts.map(product => [
                product.name,
                product.sku,
                product.ordered_quantity,
                product.received_quantity,
                product.purchase_value
            ])
        );
    }

    // ==========================================
    // DASHBOARD UI
    // ==========================================

    return (

        <main className="pa-page">

            <div className="pa-container">

                <header className="pa-header">

                    <div>

                        <div className="pa-brand">
                            STOCKFLOW / BUSINESS INTELLIGENCE
                        </div>

                        <h1>Procurement Analytics</h1>

                        <p>
                            Monitor purchasing performance,
                            supplier deliveries and procurement costs.
                        </p>

                    </div>

                    <div className="pa-profile">

                        <strong>
                            {user?.name || "StockFlow"}
                        </strong>

                        <span>
                            {user?.role || "User"}
                        </span>

                    </div>

                </header>

                {/* NAVIGATION */}

                <nav className="pa-nav">

                    <Link href="/">Dashboard</Link>

                    <Link href="/analytics">
                        Inventory Analytics
                    </Link>

                    <Link href="/stock-movements">
                        Stock Movements
                    </Link>

                    <Link href="/suppliers">
                        Suppliers
                    </Link>

                    <Link href="/purchase-orders">
                        Purchase Orders
                    </Link>

                    <Link
                        href="/procurement-analytics"
                        className="pa-nav-active"
                    >
                        Procurement Analytics
                    </Link>

                    {user?.role === "admin" && (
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

                {/* TOOLBAR */}

                <div className="pa-toolbar">

                    <div>

                        <strong>
                            Procurement Overview
                        </strong>

                        <small>
                            {generatedAt
                                ? `Last updated: ${new Date(
                                    generatedAt
                                ).toLocaleString()}`
                                : "Live procurement reports"}
                        </small>

                    </div>

                    <div className="pa-actions">

                        <button
                            className="pa-secondary"
                            onClick={loadData}
                            disabled={loading}
                        >
                            {loading
                                ? "Loading..."
                                : "Refresh Data"}
                        </button>

                        <button
                            className="pa-primary"
                            onClick={exportSummary}
                            disabled={!data || loading}
                        >
                            Export Summary
                        </button>

                    </div>

                </div>

                {error && (
                    <div className="pa-error" role="alert">
                        {error}
                    </div>
                )}

                {loading && !data && (
                    <div className="pa-card">
                        Loading procurement analytics...
                    </div>
                )}

                {!loading && !data && (
                    <Empty message="Analytics data is unavailable."/>
                )}

                {data && (

                    <>

                        {/* KPI STATISTICS */}

                        <section className="pa-stats">

                            <StatCard
                                title="Total Purchase Value"
                                value={money(totalPurchaseValue)}
                                description="Confirmed purchase orders"
                                color="#2563eb"
                            />

                            <StatCard
                                title="Received Value"
                                value={money(receivedValue)}
                                description="Value of goods received"
                                color="#16a34a"
                            />

                            <StatCard
                                title="Pending Value"
                                value={money(pendingValue)}
                                description="Outstanding goods value"
                                color="#d97706"
                            />

                            <StatCard
                                title="Total Orders"
                                value={number(summary.total_orders)}
                                description="All purchase orders"
                                color="#7c3aed"
                            />

                            <StatCard
                                title="Active Suppliers"
                                value={number(summary.active_suppliers)}
                                description="Available suppliers"
                                color="#0891b2"
                            />

                            <StatCard
                                title="Pending Orders"
                                value={number(summary.pending_orders)}
                                description="Awaiting delivery"
                                color="#ea580c"
                            />

                            <StatCard
                                title="Completed Orders"
                                value={number(summary.completed_orders)}
                                description="Fully received orders"
                                color="#15803d"
                            />

                            <StatCard
                                title="Overdue Orders"
                                value={number(summary.overdue_orders)}
                                description="Past expected delivery date"
                                color="#dc2626"
                            />

                        </section>

                        {/* FULFILLMENT OVERVIEW */}

                        <section className="pa-card">

                            <div className="pa-section-header">

                                <div>

                                    <h2>
                                        Procurement Fulfillment
                                    </h2>

                                    <p>
                                        Received value as a percentage
                                        of confirmed purchase value.
                                    </p>

                                </div>

                                <strong className="pa-rate">
                                    {totalPurchaseValue > 0
                                        ? `${fulfillmentRate.toFixed(1)}%`
                                        : "N/A"}
                                </strong>

                            </div>

                            <div className="pa-progress">

                                <div
                                    className="pa-progress-fill"
                                    style={{
                                        width: `${Math.min(
                                            100,
                                            Math.max(
                                                0,
                                                fulfillmentRate
                                            )
                                        )}%`
                                    }}
                                />

                            </div>

                            <div className="pa-progress-labels">

                                <span>
                                    Received: {money(receivedValue)}
                                </span>

                                <span>
                                    Pending: {money(pendingValue)}
                                </span>

                            </div>

                        </section>

                        {/* MONTHLY TRENDS */}

                        <section className="pa-card">

                            <div className="pa-section-header">

                                <div>

                                    <h2>
                                        Monthly Procurement Trends
                                    </h2>

                                    <p>
                                        Purchase and receipt values
                                        over the last 12 months.
                                    </p>

                                </div>

                                <div className="pa-actions">

                                    <button
                                        className={
                                            chartType === "BAR"
                                                ? "pa-primary"
                                                : "pa-secondary"
                                        }
                                        onClick={() =>
                                            setChartType("BAR")
                                        }
                                    >
                                        Bar Chart
                                    </button>

                                    <button
                                        className={
                                            chartType === "LINE"
                                                ? "pa-primary"
                                                : "pa-secondary"
                                        }
                                        onClick={() =>
                                            setChartType("LINE")
                                        }
                                    >
                                        Line Chart
                                    </button>

                                    <button
                                        className="pa-secondary"
                                        onClick={exportMonthly}
                                    >
                                        Export CSV
                                    </button>

                                </div>

                            </div>

                            <div className="pa-chart-large">

                                <ResponsiveContainer
                                    width="100%"
                                    height="100%"
                                >

                                    {chartType === "BAR" ? (

                                        <BarChart data={monthlyTrends}>

                                            <CartesianGrid
                                                strokeDasharray="3 3"
                                                vertical={false}
                                            />

                                            <XAxis
                                                dataKey="month"
                                                fontSize={11}
                                            />

                                            <YAxis
                                                tickFormatter={compact}
                                                fontSize={12}
                                            />

                                            <Tooltip formatter={money}/>

                                            <Legend/>

                                            <Bar
                                                dataKey="purchase_value"
                                                name="Purchase Value"
                                                fill="#2563eb"
                                                radius={[5, 5, 0, 0]}
                                            />

                                            <Bar
                                                dataKey="received_value"
                                                name="Received Value"
                                                fill="#16a34a"
                                                radius={[5, 5, 0, 0]}
                                            />

                                        </BarChart>

                                    ) : (

                                        <LineChart data={monthlyTrends}>

                                            <CartesianGrid
                                                strokeDasharray="3 3"
                                                vertical={false}
                                            />

                                            <XAxis
                                                dataKey="month"
                                                fontSize={11}
                                            />

                                            <YAxis
                                                tickFormatter={compact}
                                                fontSize={12}
                                            />

                                            <Tooltip formatter={money}/>

                                            <Legend/>

                                            <Line
                                                type="monotone"
                                                dataKey="purchase_value"
                                                name="Purchase Value"
                                                stroke="#2563eb"
                                                strokeWidth={3}
                                            />

                                            <Line
                                                type="monotone"
                                                dataKey="received_value"
                                                name="Received Value"
                                                stroke="#16a34a"
                                                strokeWidth={3}
                                            />

                                        </LineChart>

                                    )}

                                </ResponsiveContainer>

                            </div>

                        </section>

                        {/* CHARTS */}

                        <div className="pa-two-columns">

                            <section className="pa-card">

                                <h2>
                                    Order Status Distribution
                                </h2>

                                <p className="pa-description">
                                    Breakdown of purchase orders.
                                </p>

                                {statusDistribution.length ? (

                                    <div className="pa-chart">

                                        <ResponsiveContainer
                                            width="100%"
                                            height="100%"
                                        >

                                            <PieChart>

                                                <Pie
                                                    data={statusDistribution}
                                                    dataKey="total"
                                                    nameKey="name"
                                                    innerRadius={65}
                                                    outerRadius={105}
                                                    paddingAngle={3}
                                                >

                                                    {statusDistribution.map(
                                                        (item, index) => (

                                                            <Cell
                                                                key={item.status}
                                                                fill={
                                                                    STATUS_COLORS[
                                                                        item.status
                                                                    ] ||
                                                                    COLORS[
                                                                        index %
                                                                        COLORS.length
                                                                    ]
                                                                }
                                                            />

                                                        )
                                                    )}

                                                </Pie>

                                                <Tooltip/>

                                                <Legend/>

                                            </PieChart>

                                        </ResponsiveContainer>

                                    </div>

                                ) : (

                                    <Empty message="No purchase orders yet."/>

                                )}

                            </section>

                            <section className="pa-card">

                                <h2>
                                    Top Purchased Products
                                </h2>

                                <p className="pa-description">
                                    Ranked by confirmed purchase value.
                                </p>

                                {topProducts.length ? (

                                    <div className="pa-chart">

                                        <ResponsiveContainer
                                            width="100%"
                                            height="100%"
                                        >

                                            <BarChart
                                                layout="vertical"
                                                data={topProducts
                                                    .slice(0, 5)
                                                    .map(product => ({
                                                        ...product,
                                                        purchase_value:
                                                            Number(
                                                                product.purchase_value
                                                            )
                                                    }))}
                                            >

                                                <CartesianGrid
                                                    strokeDasharray="3 3"
                                                />

                                                <XAxis
                                                    type="number"
                                                    tickFormatter={compact}
                                                />

                                                <YAxis
                                                    type="category"
                                                    dataKey="name"
                                                    width={110}
                                                    fontSize={11}
                                                />

                                                <Tooltip formatter={money}/>

                                                <Bar
                                                    dataKey="purchase_value"
                                                    name="Purchase Value"
                                                    fill="#8b5cf6"
                                                    radius={[0, 5, 5, 0]}
                                                />

                                            </BarChart>

                                        </ResponsiveContainer>

                                    </div>

                                ) : (

                                    <Empty message="No purchased products yet."/>

                                )}

                            </section>

                        </div>

                        {/* SUPPLIER PERFORMANCE */}

                        <section className="pa-card">

                            <div className="pa-section-header">

                                <div>

                                    <h2>
                                        Supplier Performance
                                    </h2>

                                    <p>
                                        Compare order values and
                                        quantity fulfillment rates.
                                    </p>

                                </div>

                                <button
                                    className="pa-primary"
                                    onClick={exportSuppliers}
                                    disabled={!filteredSuppliers.length}
                                >
                                    Export CSV
                                </button>

                            </div>

                            <div className="pa-filters">

                                <input
                                    placeholder="Search suppliers..."
                                    value={supplierSearch}
                                    onChange={e =>
                                        setSupplierSearch(
                                            e.target.value
                                        )
                                    }
                                />

                                <select
                                    value={supplierFilter}
                                    onChange={e =>
                                        setSupplierFilter(
                                            e.target.value
                                        )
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

                            <div className="pa-table-wrap">

                                <table className="pa-table">

                                    <thead>

                                        <tr>
                                            <th>Supplier</th>
                                            <th>Status</th>
                                            <th>Orders</th>
                                            <th>Completed</th>
                                            <th>Ordered Units</th>
                                            <th>Received Units</th>
                                            <th>Fulfillment</th>
                                            <th>Purchase Value</th>
                                        </tr>

                                    </thead>

                                    <tbody>

                                        {filteredSuppliers.length === 0 && (

                                            <tr>
                                                <td colSpan={8}>
                                                    No suppliers found.
                                                </td>
                                            </tr>

                                        )}

                                        {filteredSuppliers.map(supplier => {

                                            const rate = Number(
                                                supplier.delivery_completion_rate || 0
                                            );

                                            return (

                                                <tr key={supplier.id}>

                                                    <td>
                                                        <strong>
                                                            {supplier.name}
                                                        </strong>
                                                    </td>

                                                    <td>

                                                        <span
                                                            className={
                                                                supplier.is_active
                                                                    ? "pa-active"
                                                                    : "pa-inactive"
                                                            }
                                                        >
                                                            {supplier.is_active
                                                                ? "Active"
                                                                : "Inactive"}
                                                        </span>

                                                    </td>

                                                    <td>
                                                        {supplier.total_orders}
                                                    </td>

                                                    <td>
                                                        {supplier.completed_orders}
                                                    </td>

                                                    <td>
                                                        {number(
                                                            supplier.ordered_quantity
                                                        )}
                                                    </td>

                                                    <td>
                                                        {number(
                                                            supplier.received_quantity
                                                        )}
                                                    </td>

                                                    <td>

                                                        {supplier.delivery_completion_rate
                                                            == null ? (

                                                            <span>N/A</span>

                                                        ) : (

                                                            <div className="pa-mini-progress">

                                                                <strong>
                                                                    {rate.toFixed(1)}%
                                                                </strong>

                                                                <div className="pa-progress">

                                                                    <div
                                                                        className="pa-progress-fill"
                                                                        style={{
                                                                            width: `${Math.min(
                                                                                100,
                                                                                Math.max(0, rate)
                                                                            )}%`
                                                                        }}
                                                                    />

                                                                </div>

                                                            </div>

                                                        )}

                                                    </td>

                                                    <td>
                                                        {money(
                                                            supplier.purchase_value
                                                        )}
                                                    </td>

                                                </tr>

                                            );
                                        })}

                                    </tbody>

                                </table>

                            </div>

                        </section>

                        {/* TOP PRODUCTS TABLE */}

                        <section className="pa-card">

                            <div className="pa-section-header">

                                <div>

                                    <h2>Top Purchased Products Report</h2>

                                    <p>
                                        Top 10 products by purchase value.
                                    </p>

                                </div>

                                <button
                                    className="pa-secondary"
                                    onClick={exportProducts}
                                    disabled={!topProducts.length}
                                >
                                    Export CSV
                                </button>

                            </div>

                            <div className="pa-table-wrap">

                                <table className="pa-table">

                                    <thead>

                                        <tr>
                                            <th>Rank</th>
                                            <th>Product</th>
                                            <th>SKU</th>
                                            <th>Ordered Units</th>
                                            <th>Received Units</th>
                                            <th>Purchase Value</th>
                                        </tr>

                                    </thead>

                                    <tbody>

                                        {!topProducts.length && (
                                            <tr>
                                                <td colSpan={6}>
                                                    No records available.
                                                </td>
                                            </tr>
                                        )}

                                        {topProducts.map((product, index) => (

                                            <tr key={product.id}>

                                                <td>#{index + 1}</td>

                                                <td>{product.name}</td>

                                                <td>{product.sku}</td>

                                                <td>
                                                    {number(product.ordered_quantity)}
                                                </td>

                                                <td>
                                                    {number(product.received_quantity)}
                                                </td>

                                                <td>
                                                    <strong>
                                                        {money(product.purchase_value)}
                                                    </strong>
                                                </td>

                                            </tr>

                                        ))}

                                    </tbody>

                                </table>

                            </div>

                        </section>

                        {/* PENDING DELIVERIES */}

                        <section className="pa-card">

                            <div className="pa-section-header">

                                <div>

                                    <h2>Pending Deliveries</h2>

                                    <p>
                                        Purchase orders awaiting goods.
                                    </p>

                                </div>

                                <button
                                    className="pa-primary"
                                    onClick={exportPending}
                                    disabled={!pendingDeliveries.length}
                                >
                                    Export CSV
                                </button>

                            </div>

                            <div className="pa-table-wrap">

                                <table className="pa-table">

                                    <thead>

                                        <tr>
                                            <th>Order Number</th>
                                            <th>Supplier</th>
                                            <th>Expected Date</th>
                                            <th>Status</th>
                                            <th>Remaining Units</th>
                                            <th>Pending Value</th>
                                        </tr>

                                    </thead>

                                    <tbody>

                                        {!pendingDeliveries.length && (

                                            <tr>
                                                <td colSpan={6}>
                                                    No pending deliveries.
                                                </td>
                                            </tr>

                                        )}

                                        {pendingDeliveries.map(order => (

                                            <tr key={order.id}>

                                                <td>
                                                    <strong>
                                                        {order.order_number}
                                                    </strong>
                                                </td>

                                                <td>{order.supplier_name}</td>

                                                <td>
                                                    {dateValue(order.expected_date)}
                                                </td>

                                                <td>
                                                    <Status value={order.status}/>
                                                </td>

                                                <td>
                                                    {number(order.remaining_quantity)}
                                                </td>

                                                <td>
                                                    {money(order.pending_value)}
                                                </td>

                                            </tr>

                                        ))}

                                    </tbody>

                                </table>

                            </div>

                        </section>

                        {/* OVERDUE ORDERS */}

                        <section className="pa-card pa-overdue-card">

                            <div className="pa-section-header">

                                <div>

                                    <h2>Overdue Purchase Orders</h2>

                                    <p>
                                        Orders that have passed their
                                        expected delivery date.
                                    </p>

                                </div>

                                <button
                                    className="pa-secondary"
                                    onClick={exportOverdue}
                                    disabled={!overdueOrders.length}
                                >
                                    Export CSV
                                </button>

                            </div>

                            <div className="pa-table-wrap">

                                <table className="pa-table">

                                    <thead>

                                        <tr>
                                            <th>Order Number</th>
                                            <th>Supplier</th>
                                            <th>Expected Date</th>
                                            <th>Days Overdue</th>
                                            <th>Remaining Units</th>
                                            <th>Pending Value</th>
                                        </tr>

                                    </thead>

                                    <tbody>

                                        {!overdueOrders.length && (

                                            <tr>
                                                <td colSpan={6}>
                                                    No overdue purchase orders.
                                                </td>
                                            </tr>

                                        )}

                                        {overdueOrders.map(order => (

                                            <tr key={order.id}>

                                                <td>
                                                    {order.order_number}
                                                </td>

                                                <td>
                                                    {order.supplier_name}
                                                </td>

                                                <td>
                                                    {dateValue(order.expected_date)}
                                                </td>

                                                <td>
                                                    <span className="pa-overdue">
                                                        {order.days_overdue} days
                                                    </span>
                                                </td>

                                                <td>
                                                    {number(order.remaining_quantity)}
                                                </td>

                                                <td>
                                                    {money(order.pending_value)}
                                                </td>

                                            </tr>

                                        ))}

                                    </tbody>

                                </table>

                            </div>

                        </section>

                    </>

                )}

                <footer className="pa-footer">

                    StockFlow Inventory Management System
                    {" · "}
                    Procurement Business Intelligence

                </footer>

            </div>

        </main>
    );
}
