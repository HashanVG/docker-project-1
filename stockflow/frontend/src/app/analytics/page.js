"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import "./analytics.css";

const REFRESH_MS = 30000;

const initialData = {
  summary: {
    total_products: 0,
    total_units: 0,
    inventory_value: 0,
    in_stock: 0,
    low_stock: 0,
    out_of_stock: 0,
  },
  categories: [],
  top_products: [],
  report: [],
};

function number(value) {
  return new Intl.NumberFormat("en-LK").format(
    Number(value) || 0
  );
}

function money(value) {
  return new Intl.NumberFormat("en-LK", {
    style: "currency",
    currency: "LKR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

function statusClass(status) {
  if (status === "Out of Stock") return "out";
  if (status === "Low Stock") return "low";
  return "good";
}

function csvCell(value) {
  const text = String(value ?? "");

  // Prevent spreadsheet programs from interpreting
  // imported text as executable formulas.
  const safe = /^[\s]*[=+\-@\t\r]/.test(text)
    ? "'" + text
    : text;

  return `"${safe.replaceAll('"', '""')}"`;
}

function downloadCsv(rows) {
  const columns = [
    ["id", "ID"],
    ["name", "Product Name"],
    ["sku", "SKU"],
    ["category", "Category"],
    ["price", "Unit Price (LKR)"],
    ["quantity", "Quantity"],
    ["reorder_level", "Reorder Level"],
    ["inventory_value", "Inventory Value (LKR)"],
    ["stock_status", "Stock Status"],
  ];

  const csvRows = [
    columns.map((column) => csvCell(column[1])).join(","),
    ...rows.map((row) =>
      columns
        .map(([key]) => csvCell(row[key]))
        .join(",")
    ),
  ];

  const csv = "\uFEFF" + csvRows.join("\r\n");
  const blob = new Blob([csv], {
    type: "text/csv;charset=utf-8;",
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download =
    "stockflow-inventory-" +
    new Date().toISOString().slice(0, 10) +
    ".csv";

  document.body.appendChild(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(url);
}

function MetricCard({ label, value, description, icon }) {
  return (
    <article className="analytics-metric">
      <div className="metric-heading">
        <span>{label}</span>
        <span className="metric-icon">{icon}</span>
      </div>

      <strong className="metric-number">{value}</strong>
      <p>{description}</p>
    </article>
  );
}

function HorizontalBarChart({
  rows,
  labelKey,
  valueKey,
  formatValue = number,
  emptyMessage = "No data available.",
}) {
  const maxValue = Math.max(
    0,
    ...rows.map((row) => Number(row[valueKey]) || 0)
  );

  if (!rows.length) {
    return <p className="analytics-empty">{emptyMessage}</p>;
  }

  return (
    <div className="analytics-bars">
      {rows.map((row, index) => {
        const value = Number(row[valueKey]) || 0;

        const percentage =
          maxValue > 0 ? (value / maxValue) * 100 : 0;

        return (
          <div
            className="analytics-bar-item"
            key={row.id ?? `${row[labelKey]}-${index}`}
          >
            <div className="analytics-bar-labels">
              <span title={row[labelKey]}>
                {row[labelKey]}
              </span>

              <strong>{formatValue(value)}</strong>
            </div>

            <div className="analytics-bar-track">
              <div
                className="analytics-bar-fill"
                style={{ width: `${percentage}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function AnalyticsPage() {
  const [data, setData] = useState(initialData);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const loadAnalytics = useCallback(async (signal, manual = false) => {
    if (manual) setRefreshing(true);

    try {
      const response = await fetch("/api/analytics", {
        cache: "no-store",
        signal,
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || `API error: ${response.status}`
        );
      }

      if (
        result.status !== "success" ||
        !result.data?.summary ||
        !Array.isArray(result.data.categories) ||
        !Array.isArray(result.data.top_products) ||
        !Array.isArray(result.data.report)
      ) {
        throw new Error("Unexpected analytics API response.");
      }

      if (signal?.aborted) return;

      setData(result.data);
      setLastUpdated(
        result.generated_at
          ? new Date(result.generated_at)
          : new Date()
      );
      setError("");
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message);
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let busy = false;

    async function refresh() {
      if (busy || document.visibilityState === "hidden") return;

      busy = true;
      try {
        await loadAnalytics(controller.signal);
      } finally {
        busy = false;
      }
    }

    refresh();

    const timer = setInterval(refresh, REFRESH_MS);

    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [loadAnalytics]);

  const summary = data.summary;

  const filteredReport = useMemo(() => {
    const query = search.trim().toLowerCase();

    return data.report.filter((product) => {
      const matchesSearch =
        product.name.toLowerCase().includes(query) ||
        product.sku.toLowerCase().includes(query);

      const matchesCategory =
        categoryFilter === "all" ||
        product.category === categoryFilter;

      const matchesStatus =
        statusFilter === "all" ||
        product.stock_status === statusFilter;

      return (
        matchesSearch &&
        matchesCategory &&
        matchesStatus
      );
    });
  }, [data.report, search, categoryFilter, statusFilter]);

  const filteredValue = filteredReport.reduce(
    (total, product) =>
      total + Number(product.inventory_value),
    0
  );

  const stockDistribution = [
    {
      name: "In Stock",
      value: Number(summary.in_stock),
      className: "good",
    },
    {
      name: "Low Stock",
      value: Number(summary.low_stock),
      className: "low",
    },
    {
      name: "Out of Stock",
      value: Number(summary.out_of_stock),
      className: "out",
    },
  ];

  const totalProducts = Number(summary.total_products);

  const stockPercent = (value) =>
    totalProducts > 0
      ? (Number(value) / totalProducts) * 100
      : 0;

  const clearFilters = () => {
    setSearch("");
    setCategoryFilter("all");
    setStatusFilter("all");
  };

  return (
    <div className="analytics-page">
      <aside className="analytics-sidebar">
        <div className="analytics-brand">
          <div className="analytics-logo">▣</div>
          <div>
            <strong>StockFlow</strong>
            <small>Inventory Management</small>
          </div>
        </div>

        <nav className="analytics-nav">
          <Link href="/">◫ Dashboard</Link>
          <Link href="/#inventory">▤ Inventory</Link>
          <Link href="/#stock-alerts">⚠ Stock Alerts</Link>
          <Link className="selected" href="/analytics">
            ▥ Analytics & Reports
          </Link>
        </nav>

        <div className="analytics-sidebar-footer">
          <span className="analytics-live-dot" />
          Docker Compose Environment
          <small>
            Next.js · Express
            <br />
            PostgreSQL · Redis · Nginx
          </small>
        </div>
      </aside>

      <main className="analytics-main">
        <header className="analytics-topbar">
          <div>
            <p className="analytics-eyebrow">
              STOCKFLOW / ANALYTICS
            </p>

            <h1>Analytics & Reports</h1>

            <p className="analytics-subtitle">
              Understand your inventory value, stock levels
              and category performance.
            </p>

            <p className="analytics-update">
              <span className="analytics-live-dot" />
              Auto-refresh every 30 seconds
              {lastUpdated &&
                ` · Updated ${lastUpdated.toLocaleTimeString()}`}
            </p>
          </div>

          <button
            type="button"
            className="analytics-primary"
            disabled={refreshing}
            onClick={async () => {
              setRefreshing(true);
              await loadAnalytics(undefined, true);
            }}
          >
            {refreshing ? "Refreshing..." : "↻ Refresh"}
          </button>
        </header>

        {error && (
          <div className="analytics-error" role="alert">
            {error}
          </div>
        )}

        <section className="analytics-metrics">
          <MetricCard
            label="Inventory Value"
            value={
              loading
                ? "..."
                : money(summary.inventory_value)
            }
            description="Total value of current stock"
            icon="💰"
          />

          <MetricCard
            label="Total Products"
            value={
              loading ? "..." : number(summary.total_products)
            }
            description="Unique product records"
            icon="📦"
          />

          <MetricCard
            label="Total Units"
            value={
              loading ? "..." : number(summary.total_units)
            }
            description="Units across all products"
            icon="📊"
          />

          <MetricCard
            label="Low Stock"
            value={
              loading ? "..." : number(summary.low_stock)
            }
            description="Products needing restocking"
            icon="⚠️"
          />

          <MetricCard
            label="Out of Stock"
            value={
              loading ? "..." : number(summary.out_of_stock)
            }
            description="Products with zero units"
            icon="🚨"
          />

          <MetricCard
            label="Healthy Stock"
            value={
              loading ? "..." : number(summary.in_stock)
            }
            description="Products above reorder level"
            icon="✅"
          />
        </section>

        <section className="analytics-chart-grid">
          <article className="analytics-panel">
            <div className="analytics-panel-header">
              <div>
                <h2>Inventory Value by Category</h2>
                <p>
                  Stock value calculated as price × quantity.
                </p>
              </div>
            </div>

            <HorizontalBarChart
              rows={data.categories}
              labelKey="name"
              valueKey="inventory_value"
              formatValue={money}
            />
          </article>

          <article className="analytics-panel">
            <div className="analytics-panel-header">
              <div>
                <h2>Stock Distribution</h2>
                <p>
                  Product counts by current stock status.
                </p>
              </div>
            </div>

            <div className="analytics-distribution">
              {stockDistribution.map((item) => (
                <div
                  className="analytics-distribution-item"
                  key={item.name}
                >
                  <div className="analytics-distribution-label">
                    <span>
                      <i
                        className={`analytics-status-dot ${item.className}`}
                      />
                      {item.name}
                    </span>

                    <strong>
                      {number(item.value)} (
                      {stockPercent(item.value).toFixed(1)}%)
                    </strong>
                  </div>

                  <div className="analytics-bar-track">
                    <div
                      className={`analytics-bar-fill ${item.className}`}
                      style={{
                        width: `${stockPercent(item.value)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </article>
        </section>

        <section className="analytics-chart-grid">
          <article className="analytics-panel">
            <div className="analytics-panel-header">
              <div>
                <h2>Top 10 Products by Stock Value</h2>
                <p>
                  Products with the highest inventory value.
                </p>
              </div>
            </div>

            <HorizontalBarChart
              rows={data.top_products}
              labelKey="name"
              valueKey="inventory_value"
              formatValue={money}
            />
          </article>

          <article className="analytics-panel">
            <div className="analytics-panel-header">
              <div>
                <h2>Category Summary</h2>
                <p>
                  Products, units and inventory value.
                </p>
              </div>
            </div>

            <div className="analytics-table-scroll">
              <table className="analytics-table">
                <thead>
                  <tr>
                    <th>CATEGORY</th>
                    <th>PRODUCTS</th>
                    <th>UNITS</th>
                    <th>VALUE</th>
                  </tr>
                </thead>
                <tbody>
                  {data.categories.map((category) => (
                    <tr key={category.id ?? "uncategorized"}>
                      <td>{category.name}</td>
                      <td>{number(category.product_count)}</td>
                      <td>{number(category.total_units)}</td>
                      <td>{money(category.inventory_value)}</td>
                    </tr>
                  ))}

                  {data.categories.length === 0 && (
                    <tr>
                      <td colSpan={4} className="analytics-empty">
                        No categories found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>

        <section className="analytics-panel analytics-report">
          <div className="analytics-report-heading">
            <div>
              <h2>Inventory Report</h2>
              <p>
                Search, filter and export your inventory.
              </p>
            </div>

            <button
              className="analytics-primary"
              type="button"
              onClick={() => downloadCsv(filteredReport)}
              disabled={loading}
            >
              ↓ Export CSV
            </button>
          </div>

          <div className="analytics-filters">
            <input
              type="search"
              placeholder="Search product or SKU..."
              value={search}
              onChange={(event) =>
                setSearch(event.target.value)
              }
              aria-label="Search report"
            />

            <select
              value={categoryFilter}
              onChange={(event) =>
                setCategoryFilter(event.target.value)
              }
              aria-label="Filter report by category"
            >
              <option value="all">All Categories</option>

              {data.categories.map((category) => (
                <option
                  key={category.id ?? "uncategorized"}
                  value={category.name}
                >
                  {category.name}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value)
              }
              aria-label="Filter report by stock status"
            >
              <option value="all">All Stock Statuses</option>
              <option value="In Stock">In Stock</option>
              <option value="Low Stock">Low Stock</option>
              <option value="Out of Stock">
                Out of Stock
              </option>
            </select>

            <button
              className="analytics-clear"
              type="button"
              onClick={clearFilters}
            >
              Clear
            </button>
          </div>

          <div className="analytics-report-summary">
            <span>
              Showing {number(filteredReport.length)} of{" "}
              {number(data.report.length)} products
            </span>

            <strong>
              Filtered Value: {money(filteredValue)}
            </strong>
          </div>

          <div className="analytics-table-scroll">
            <table className="analytics-table">
              <thead>
                <tr>
                  <th>PRODUCT</th>
                  <th>SKU</th>
                  <th>CATEGORY</th>
                  <th>PRICE</th>
                  <th>QUANTITY</th>
                  <th>STOCK VALUE</th>
                  <th>STATUS</th>
                </tr>
              </thead>

              <tbody>
                {filteredReport.map((product) => (
                  <tr key={product.id}>
                    <td>
                      <strong>{product.name}</strong>
                    </td>
                    <td>{product.sku}</td>
                    <td>{product.category}</td>
                    <td>{money(product.price)}</td>
                    <td>{number(product.quantity)}</td>
                    <td>{money(product.inventory_value)}</td>
                    <td>
                      <span
                        className={`analytics-badge ${statusClass(
                          product.stock_status
                        )}`}
                      >
                        {product.stock_status}
                      </span>
                    </td>
                  </tr>
                ))}

                {filteredReport.length === 0 && (
                  <tr>
                    <td colSpan={7} className="analytics-empty">
                      {loading
                        ? "Loading report..."
                        : "No matching products found."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="analytics-footer">
          <span>StockFlow Analytics & Reports</span>
          <span>Powered by PostgreSQL and Docker Compose</span>
        </footer>
      </main>
    </div>
  );
}
