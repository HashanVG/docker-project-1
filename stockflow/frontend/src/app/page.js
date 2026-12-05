"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from "recharts";

const REFRESH_INTERVAL = 15000;

const CATEGORY_COLORS = [
  "#2563eb",
  "#16a34a",
  "#f59e0b",
  "#6366f1",
  "#dc2626",
  "#f05223",
  "#0891b2",
];

const emptyForm = {
  name: "",
  sku: "",
  category_id: "",
  price: "",
  quantity: "0",
  reorder_level: "5",
};

const emptyStats = {
  total_products: 0,
  total_categories: 0,
  low_stock_products: 0,
  inventory_value: 0,
};

function formatMoney(value) {
  return (
    "Rs. " +
    Number(value || 0).toLocaleString("en-LK", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function formatCompactMoney(value) {
  const num = Number(value) || 0;
  if (Math.abs(num) >= 1_000_000) {
    return `Rs. ${(num / 1_000_000).toFixed(2)}M`;
  }
  if (Math.abs(num) >= 1_000) {
    return `Rs. ${(num / 1_000).toFixed(1)}K`;
  }
  return `Rs. ${num.toLocaleString("en-LK", { maximumFractionDigits: 0 })}`;
}

function timeAgo(value) {
  if (!value) return "Recently";
  const diff = Math.max(0, Date.now() - new Date(value).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function getStockStatus(product) {
  const quantity = Number(product.quantity);
  const reorderLevel = Number(product.reorder_level);

  if (quantity === 0) return "out";
  if (quantity <= reorderLevel) return "low";
  return "in";
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(result.error || `Request failed (${response.status})`);
  }

  return result;
}

export default function Home() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [movements, setMovements] = useState([]);
  const [stats, setStats] = useState(emptyStats);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [perfMetric, setPerfMetric] = useState("value");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const q = params.get("search");
      if (q) setSearch(q);
    }
  }, []);

  const loadData = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);

    try {
      const [dashboard, productResult, categoryResult, movementResult] =
        await Promise.all([
          apiRequest("/api/dashboard"),
          apiRequest("/api/products"),
          apiRequest("/api/categories"),
          apiRequest("/api/stock-movements?limit=5").catch(() => ({
            data: [],
          })),
        ]);

      if (
        !dashboard.data ||
        !Array.isArray(productResult.data) ||
        !Array.isArray(categoryResult.data)
      ) {
        throw new Error("Unexpected API response format.");
      }

      setStats(dashboard.data);
      setProducts(productResult.data);
      setCategories(categoryResult.data);
      setMovements(
        Array.isArray(movementResult?.data) ? movementResult.data : []
      );
      setLastUpdated(new Date());
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();

    const interval = setInterval(() => {
      loadData();
    }, REFRESH_INTERVAL);

    return () => clearInterval(interval);
  }, [loadData]);

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase();

    return products.filter((product) => {
      const matchesSearch =
        product.name.toLowerCase().includes(query) ||
        product.sku.toLowerCase().includes(query);

      const matchesCategory =
        categoryFilter === "all" ||
        String(product.category_id) === categoryFilter;

      const matchesStatus =
        statusFilter === "all" || getStockStatus(product) === statusFilter;

      return matchesSearch && matchesCategory && matchesStatus;
    });
  }, [products, search, categoryFilter, statusFilter]);

  const lowStockProducts = useMemo(() => {
    return products
      .filter((product) => getStockStatus(product) !== "in")
      .sort((a, b) => Number(a.quantity) - Number(b.quantity));
  }, [products]);

  const outOfStockCount = products.filter(
    (product) => getStockStatus(product) === "out"
  ).length;

  const healthyStockCount = products.filter(
    (product) => getStockStatus(product) === "in"
  ).length;

  const totalCount = products.length;
  const healthPct =
    totalCount > 0 ? Math.round((healthyStockCount / totalCount) * 100) : 100;
  const lowPct = totalCount > 0 ? 100 - healthPct : 0;

  const categoryBreakdown = useMemo(() => {
    const map = new Map();

    categories.forEach((cat) => {
      map.set(cat.id, {
        id: cat.id,
        name: cat.name,
        count: 0,
        units: 0,
        value: 0,
      });
    });

    products.forEach((product) => {
      const key = product.category_id ?? "uncategorized";
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          name: "Uncategorized",
          count: 0,
          units: 0,
          value: 0,
        });
      }
      const entry = map.get(key);
      const qty = Number(product.quantity) || 0;
      const price = Number(product.price) || 0;
      entry.count += 1;
      entry.units += qty;
      entry.value += qty * price;
    });

    const list = Array.from(map.values())
      .filter((item) => item.count > 0 || item.id !== "uncategorized")
      .sort((a, b) => b.value - a.value);

    const totalProducts = list.reduce((sum, item) => sum + item.count, 0);

    return list.map((item, idx) => ({
      ...item,
      color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
      share:
        totalProducts > 0 ? Math.round((item.count / totalProducts) * 100) : 0,
    }));
  }, [products, categories]);

  const topCategoryByCount = useMemo(() => {
    if (!categoryBreakdown.length) return null;
    return [...categoryBreakdown].sort((a, b) => b.count - a.count)[0];
  }, [categoryBreakdown]);

  const highestValueCategory = categoryBreakdown[0] || null;

  const performanceBars = useMemo(() => {
    const items = [...categoryBreakdown]
      .sort((a, b) =>
        perfMetric === "value" ? b.value - a.value : b.units - a.units
      )
      .slice(0, 6);

    const maxVal = Math.max(
      1,
      ...items.map((item) => (perfMetric === "value" ? item.value : item.units))
    );
    const avgVal =
      items.length > 0
        ? items.reduce(
            (sum, item) =>
              sum + (perfMetric === "value" ? item.value : item.units),
            0
          ) / items.length
        : 0;

    return {
      items: items.map((item, idx) => {
        const raw = perfMetric === "value" ? item.value : item.units;
        const segments = raw > 0 ? Math.max(1, Math.round((raw / maxVal) * 6)) : 1;
        return {
          ...item,
          raw,
          segments,
          isTop: idx === 0 && raw > 0,
        };
      }),
      avgVal,
    };
  }, [categoryBreakdown, perfMetric]);

  const activityItems = useMemo(() => {
    if (movements.length > 0) {
      return movements.slice(0, 5).map((m) => ({
        id: `mov-${m.id}`,
        title: m.product_name || "Stock Movement",
        subtitle: `${m.movement_type === "IN" ? "+" : "-"}${m.quantity} units · ${
          m.reason || m.movement_type
        }`,
        time: timeAgo(m.created_at),
        isOut: m.movement_type === "OUT",
      }));
    }

    return lowStockProducts.slice(0, 5).map((p) => ({
      id: `alert-${p.id}`,
      title: p.name,
      subtitle: `${p.quantity} units left (reorder at ${p.reorder_level})`,
      time: "Attention needed",
      isOut: getStockStatus(p) === "out",
    }));
  }, [movements, lowStockProducts]);

  function openAdd() {
    setEditingId(null);
    setForm(emptyForm);
    setError("");
    setNotice("");
    setModalOpen(true);
  }

  function openEdit(product) {
    setEditingId(product.id);

    setForm({
      name: product.name,
      sku: product.sku,
      category_id: product.category_id ?? "",
      price: String(product.price),
      quantity: String(product.quantity),
      reorder_level: String(product.reorder_level),
    });

    setError("");
    setNotice("");
    setModalOpen(true);
  }

  function updateField(event) {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  }

  async function saveProduct(event) {
    event.preventDefault();

    setSaving(true);
    setError("");
    setNotice("");

    const payload = {
      name: form.name.trim(),
      sku: form.sku.trim(),
      category_id: form.category_id ? Number(form.category_id) : null,
      price: Number(form.price),
      quantity: Number(form.quantity),
      reorder_level: Number(form.reorder_level),
    };

    const isEditing = editingId !== null;

    try {
      await apiRequest(
        isEditing ? `/api/products/${editingId}` : "/api/products",
        {
          method: isEditing ? "PUT" : "POST",
          body: JSON.stringify(payload),
        }
      );

      setModalOpen(false);
      setEditingId(null);
      setForm(emptyForm);

      setNotice(
        isEditing
          ? "Product updated successfully."
          : "Product created successfully."
      );

      await loadData(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteProduct(product) {
    const confirmed = window.confirm(
      `Are you sure you want to delete "${product.name}"?`
    );

    if (!confirmed) return;

    setDeletingId(product.id);
    setError("");
    setNotice("");

    try {
      await apiRequest(`/api/products/${product.id}`, {
        method: "DELETE",
      });

      setNotice("Product deleted successfully.");
      await loadData(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  function clearFilters() {
    setSearch("");
    setCategoryFilter("all");
    setStatusFilter("all");
  }

  const donutData = categoryBreakdown.filter((item) => item.count > 0);

  return (
    <div className="dashboard">
      <main className="main-content" id="dashboard">
        <div className="dash-subbar">
          <div className="dash-subbar-left">
            <h2 className="dash-subbar-title">Inventory Overview</h2>
            <div className="refresh-info">
              <span className="refresh-dot" />
              Auto-refresh every 15 seconds
              {lastUpdated && (
                <span> · Last updated {lastUpdated.toLocaleTimeString()}</span>
              )}
            </div>
          </div>

          <div className="dash-subbar-actions">
            <button
              className="refresh-button"
              type="button"
              onClick={() => loadData(true)}
              disabled={refreshing || loading}
            >
              ↻ {refreshing ? "Refreshing..." : "Refresh Data"}
            </button>

            <button
              className="primary-button"
              type="button"
              onClick={openAdd}
            >
              + Add Product
            </button>
          </div>
        </div>

        {notice && (
          <div className="notice success-notice" role="status">
            {notice}
          </div>
        )}

        {error && (
          <div className="notice error-notice" role="alert">
            {error}
          </div>
        )}

        {/* ROW 1: 2x2 KPI BENTO + CATEGORY DONUT */}
        <section className="bento-top-grid">
          <div className="kpi-shell-card">
            <div className="stats-grid">
              <article className="stat-card hero">
                <div>
                  <div className="stat-card-top">
                    <div className="stat-card-label-group">
                      <span className="stat-icon hero-icon" aria-hidden="true">
                        ◫
                      </span>
                      <span className="stat-title">Total Products</span>
                    </div>
                    <a
                      href="#inventory"
                      className="stat-jump"
                      title="Jump to products"
                      aria-label="Jump to products"
                    >
                      ↗
                    </a>
                  </div>

                  <h2 className="stat-value">
                    {loading ? "..." : Number(stats.total_products).toLocaleString()}
                  </h2>
                </div>

                <div>
                  <div className="stat-divider" />
                  <div className="stat-meta-row">
                    <span className="stat-pill hero-pill">
                      {healthyStockCount} healthy
                    </span>
                    <span className="stat-delta">{healthPct}% in stock ↗</span>
                  </div>
                </div>
              </article>

              <article className="stat-card">
                <div>
                  <div className="stat-card-top">
                    <div className="stat-card-label-group">
                      <span className="stat-icon blue" aria-hidden="true">
                        ▤
                      </span>
                      <span className="stat-title">Categories</span>
                    </div>
                    <Link
                      href="/analytics"
                      className="stat-jump"
                      title="View category analytics"
                      aria-label="View category analytics"
                    >
                      ↗
                    </Link>
                  </div>

                  <h2 className="stat-value">
                    {loading
                      ? "..."
                      : String(Number(stats.total_categories)).padStart(2, "0")}
                  </h2>
                </div>

                <div>
                  <div className="stat-divider" />
                  <div className="stat-meta-row">
                    <span className="stat-pill good">Active</span>
                    <span className="stat-delta good">
                      {donutData.length} populated ↗
                    </span>
                  </div>
                </div>
              </article>

              <article className="stat-card">
                <div>
                  <div className="stat-card-top">
                    <div className="stat-card-label-group">
                      <span className="stat-icon indigo" aria-hidden="true">
                        ◈
                      </span>
                      <span className="stat-title">Inventory Value</span>
                    </div>
                    <Link
                      href="/analytics"
                      className="stat-jump"
                      title="View valuation analytics"
                      aria-label="View valuation analytics"
                    >
                      ↗
                    </Link>
                  </div>

                  <h2
                    className="stat-value"
                    title={formatMoney(stats.inventory_value)}
                  >
                    {loading ? "..." : formatCompactMoney(stats.inventory_value)}
                  </h2>
                </div>

                <div>
                  <div className="stat-divider" />
                  <div className="stat-meta-row">
                    <span className="stat-pill good">Valuation</span>
                    <span className="stat-delta good">Live total ↗</span>
                  </div>
                </div>
              </article>

              <article className="stat-card">
                <div>
                  <div className="stat-card-top">
                    <div className="stat-card-label-group">
                      <span className="stat-icon red" aria-hidden="true">
                        !
                      </span>
                      <span className="stat-title">Low Stock</span>
                    </div>
                    <a
                      href="#stock-alerts"
                      className="stat-jump"
                      title="Jump to stock alerts"
                      aria-label="Jump to stock alerts"
                    >
                      ↗
                    </a>
                  </div>

                  <h2 className="stat-value">
                    {loading ? "..." : lowStockProducts.length}
                  </h2>
                </div>

                <div>
                  <div className="stat-divider" />
                  <div className="stat-meta-row">
                    <span
                      className={`stat-pill ${
                        lowStockProducts.length > 0 ? "warn" : "good"
                      }`}
                    >
                      {outOfStockCount} out of stock
                    </span>
                    <span
                      className={`stat-delta ${
                        lowStockProducts.length > 0 ? "warn" : "good"
                      }`}
                    >
                      {lowStockProducts.length > 0 ? "Reorder" : "Optimal"}
                    </span>
                  </div>
                </div>
              </article>
            </div>
          </div>

          {/* RIGHT: INVENTORY BY CATEGORY DONUT */}
          <article className="bento-card">
            <div className="bento-card-header">
              <div>
                <h2>Inventory by Category</h2>
                <p>Product distribution across inventory</p>
              </div>
              <Link
                href="/analytics"
                className="bento-more"
                title="Open Analytics"
                aria-label="Open Analytics"
              >
                •••
              </Link>
            </div>

            <div className="donut-body">
              <div className="donut-chart-wrap">
                {donutData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={donutData}
                        dataKey="count"
                        nameKey="name"
                        innerRadius={56}
                        outerRadius={82}
                        paddingAngle={2}
                        stroke="none"
                      >
                        {donutData.map((entry) => (
                          <Cell key={entry.id} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val, name) => [`${val} products`, name]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div
                    style={{
                      width: "100%",
                      height: "100%",
                      borderRadius: "50%",
                      border: "14px solid #f0f2f5",
                    }}
                  />
                )}

                <div className="donut-center">
                  <strong>
                    {loading ? "—" : Number(stats.total_products).toLocaleString()}
                  </strong>
                  <span>Products</span>
                </div>
              </div>

              <div className="donut-legend">
                {donutData.slice(0, 5).map((item) => (
                  <div className="donut-legend-row" key={item.id}>
                    <span className="donut-legend-name" title={item.name}>
                      <i
                        className="donut-dot"
                        style={{ backgroundColor: item.color }}
                      />
                      {item.name}
                    </span>
                    <strong>{item.share}%</strong>
                  </div>
                ))}

                {donutData.length === 0 && !loading && (
                  <span style={{ fontSize: 12, color: "#9ca3af" }}>
                    No category data yet.
                  </span>
                )}
              </div>
            </div>

            <div className="donut-summary-strip">
              <div>
                <span>Top Category</span>
                <strong>{topCategoryByCount?.name || "—"}</strong>
              </div>
              <div>
                <span>Total Categories</span>
                <strong>{Number(stats.total_categories)}</strong>
              </div>
              <div>
                <span>Highest Value</span>
                <strong>
                  {highestValueCategory
                    ? formatCompactMoney(highestValueCategory.value)
                    : "—"}
                </strong>
              </div>
            </div>
          </article>
        </section>

        {/* ROW 2: CATEGORY PERFORMANCE + STOCK STATUS + RECENT ACTIVITY */}
        <section className="bento-mid-grid">
          <article className="bento-card">
            <div className="bento-card-header">
              <div>
                <h2>Category Performance</h2>
                <p>
                  {perfMetric === "value"
                    ? "Total inventory value per category"
                    : "Total stock units per category"}
                </p>
              </div>

              <div className="segmented-pills">
                <button
                  type="button"
                  className={`seg-pill ${perfMetric === "value" ? "active" : ""}`}
                  onClick={() => setPerfMetric("value")}
                >
                  By Value
                </button>
                <button
                  type="button"
                  className={`seg-pill ${perfMetric === "units" ? "active" : ""}`}
                  onClick={() => setPerfMetric("units")}
                >
                  By Units
                </button>
              </div>
            </div>

            <div className="pill-chart-box">
              <div className="pill-avg-line">
                <span className="pill-avg-badge">
                  Avg{" "}
                  {perfMetric === "value"
                    ? formatCompactMoney(performanceBars.avgVal)
                    : `${Math.round(performanceBars.avgVal)} units`}
                </span>
                <span className="pill-avg-rule" />
              </div>

              {performanceBars.items.length > 0 ? (
                <div className="pill-columns">
                  {performanceBars.items.map((item) => (
                    <div
                      key={item.id}
                      className={`pill-col ${item.isTop ? "top" : ""}`}
                      title={`${item.name}: ${
                        perfMetric === "value"
                          ? formatMoney(item.value)
                          : `${item.units} units`
                      }`}
                    >
                      <span className="pill-col-val">
                        {perfMetric === "value"
                          ? formatCompactMoney(item.raw)
                          : item.raw.toLocaleString()}
                      </span>

                      {item.isTop && <span className="pill-top-dot" />}

                      <div className="pill-stack">
                        {Array.from({ length: item.segments }).map((_, i) => (
                          <span
                            key={i}
                            className={`pill-block ${
                              i >= 4
                                ? "peak"
                                : i >= 2
                                  ? "lvl-3"
                                  : i >= 1
                                    ? "lvl-2"
                                    : ""
                            }`}
                          />
                        ))}
                      </div>

                      <span className="pill-col-label">{item.name}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: 12.5, color: "#9ca3af", margin: "24px 0" }}>
                  No category metrics available yet.
                </p>
              )}
            </div>
          </article>

          <article className="bento-card">
            <div className="bento-card-header">
              <div>
                <h2>Stock Status</h2>
                <p>Current health overview</p>
              </div>
              <Link
                href="/analytics"
                className="bento-more"
                aria-label="View stock analytics"
              >
                •••
              </Link>
            </div>

            <div className="status-metric-block">
              <div className="status-metric-label">
                <i className="status-metric-dot in" />
                In Stock
              </div>
              <div className="status-metric-num">
                <strong>{healthyStockCount}</strong>
                <span className="good">{healthPct}%</span>
              </div>
              <div className="status-track">
                <div
                  className="status-fill in"
                  style={{ width: `${healthPct}%` }}
                />
              </div>
            </div>

            <div className="status-metric-block">
              <div className="status-metric-label">
                <i className="status-metric-dot low" />
                Low &amp; Out of Stock
              </div>
              <div className="status-metric-num">
                <strong>{lowStockProducts.length}</strong>
                <span className="bad">{lowPct}%</span>
              </div>
              <div className="status-track">
                <div
                  className="status-fill low"
                  style={{ width: `${lowPct}%` }}
                />
              </div>
            </div>

            <div className="status-summary-rows">
              <div className="status-summary-row">
                <span>Total Items</span>
                <strong>{Number(stats.total_products).toLocaleString()}</strong>
              </div>
              <div className="status-summary-row">
                <span>Inventory Health</span>
                <strong>{healthPct}%</strong>
              </div>
            </div>
          </article>

          <article className="bento-card">
            <div className="bento-card-header">
              <div>
                <h2>Recent Activity</h2>
                <p>Latest stock updates</p>
              </div>
              <Link
                href="/stock-movements"
                className="bento-more"
                aria-label="Open stock movements"
              >
                •••
              </Link>
            </div>

            {activityItems.length > 0 ? (
              <div className="activity-timeline">
                {activityItems.map((act) => (
                  <div className="activity-item" key={act.id}>
                    <span
                      className={`activity-node ${act.isOut ? "out" : ""}`}
                      aria-hidden="true"
                    >
                      {act.isOut ? "•" : "✓"}
                    </span>
                    <div className="activity-content">
                      <strong>{act.title}</strong>
                      <span>{act.subtitle}</span>
                      <small>{act.time}</small>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ fontSize: 12.5, color: "#9ca3af", margin: "12px 0" }}>
                All products are stocked and no recent movements logged.
              </p>
            )}
          </article>
        </section>

        {/* STOCK ALERTS */}
        <section className="stock-alerts-panel" id="stock-alerts">
          <div className="alerts-header">
            <div>
              <h2>Stock Alerts</h2>
              <p>Products that need attention or restocking.</p>
            </div>

            <span className="alert-count">
              {lowStockProducts.length} Alerts
            </span>
          </div>

          {loading ? (
            <p className="alerts-empty">Loading alerts...</p>
          ) : lowStockProducts.length === 0 ? (
            <div className="all-good">
              <span>✓</span>
              All products have healthy stock levels.
            </div>
          ) : (
            <div className="alert-list">
              {lowStockProducts.map((product) => {
                const status = getStockStatus(product);

                return (
                  <div className="alert-item" key={product.id}>
                    <div className="alert-product">
                      <strong>{product.name}</strong>
                      <small>SKU: {product.sku}</small>
                    </div>

                    <div className="alert-details">
                      <span
                        className={`status-badge ${
                          status === "out" ? "status-out" : "status-low"
                        }`}
                      >
                        {status === "out" ? "Out of Stock" : "Low Stock"}
                      </span>

                      <span className="alert-quantity">
                        {product.quantity} units left
                      </span>

                      <button
                        className="edit-button"
                        type="button"
                        onClick={() => openEdit(product)}
                      >
                        Restock
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* PRODUCT INVENTORY */}
        <section className="inventory-panel" id="inventory">
          <div className="panel-heading">
            <div>
              <h2>Product Inventory</h2>
              <p>Search, filter and manage your products.</p>
            </div>

            <button
              className="primary-button"
              type="button"
              onClick={openAdd}
            >
              + Add Product
            </button>
          </div>

          <div className="inventory-toolbar">
            <input
              type="search"
              className="search-input"
              placeholder="Search by name or SKU..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Search products"
            />

            <select
              className="filter-select"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              aria-label="Filter by category"
            >
              <option value="all">All Categories</option>

              {categories.map((category) => (
                <option key={category.id} value={String(category.id)}>
                  {category.name}
                </option>
              ))}
            </select>

            <select
              className="filter-select"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter by stock status"
            >
              <option value="all">All Stock Statuses</option>
              <option value="in">In Stock</option>
              <option value="low">Low Stock</option>
              <option value="out">Out of Stock</option>
            </select>

            <button
              className="clear-button"
              type="button"
              onClick={clearFilters}
            >
              Clear
            </button>
          </div>

          <div className="inventory-summary">
            <span>
              Showing <strong>{filteredProducts.length}</strong> of{" "}
              <strong>{products.length}</strong> products
            </span>

            <span>{refreshing ? "Updating..." : "Data synchronized"}</span>
          </div>

          <div className="table-wrapper">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>PRODUCT</th>
                  <th>SKU</th>
                  <th>CATEGORY</th>
                  <th>PRICE</th>
                  <th>QUANTITY</th>
                  <th>STATUS</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="empty-state">
                      Loading inventory...
                    </td>
                  </tr>
                ) : filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="empty-state">
                      No matching products found.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((product) => {
                    const status = getStockStatus(product);

                    const category = categories.find(
                      (item) => item.id === product.category_id
                    );

                    const letter = (product.name || "P")[0].toUpperCase();

                    return (
                      <tr key={product.id}>
                        <td>
                          <div className="product-name">
                            <span className="product-avatar">{letter}</span>

                            <div>
                              <strong>{product.name}</strong>
                              <small>Product #{product.id}</small>
                            </div>
                          </div>
                        </td>

                        <td className="sku-cell">{product.sku}</td>

                        <td>{category?.name || "Uncategorized"}</td>

                        <td>{formatMoney(product.price)}</td>

                        <td>{product.quantity}</td>

                        <td>
                          <span
                            className={`status-badge ${
                              status === "out"
                                ? "status-out"
                                : status === "low"
                                  ? "status-low"
                                  : "status-good"
                            }`}
                          >
                            {status === "out"
                              ? "Out of Stock"
                              : status === "low"
                                ? "Low Stock"
                                : "In Stock"}
                          </span>
                        </td>

                        <td>
                          <div className="action-buttons">
                            <button
                              className="edit-button"
                              type="button"
                              onClick={() => openEdit(product)}
                            >
                              Edit
                            </button>

                            <button
                              className="delete-button"
                              type="button"
                              disabled={deletingId === product.id}
                              onClick={() => deleteProduct(product)}
                            >
                              {deletingId === product.id
                                ? "Deleting..."
                                : "Delete"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="footer">
          <span>StockFlow Inventory Management</span>
          <span>Docker Compose Full-Stack Project</span>
        </footer>
      </main>

      {/* ADD / EDIT PRODUCT MODAL */}
      {modalOpen && (
        <div
          className="modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) {
              setModalOpen(false);
            }
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-modal-title"
          >
            <div className="modal-header">
              <div>
                <h2 id="product-modal-title">
                  {editingId !== null ? "Edit Product" : "Add New Product"}
                </h2>

                <p>Enter the product details below.</p>
              </div>

              <button
                className="close-button"
                type="button"
                onClick={() => setModalOpen(false)}
                disabled={saving}
                aria-label="Close form"
              >
                ×
              </button>
            </div>

            <form className="product-form" onSubmit={saveProduct}>
              <label>
                Product Name
                <input
                  name="name"
                  value={form.name}
                  onChange={updateField}
                  placeholder="Wireless Mouse"
                  maxLength={150}
                  required
                />
              </label>

              <label>
                SKU
                <input
                  name="sku"
                  value={form.sku}
                  onChange={updateField}
                  placeholder="MOUSE-001"
                  maxLength={50}
                  required
                />
              </label>

              <label>
                Category
                <select
                  name="category_id"
                  value={form.category_id}
                  onChange={updateField}
                >
                  <option value="">No Category</option>

                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="form-grid">
                <label>
                  Price (Rs.)
                  <input
                    type="number"
                    name="price"
                    value={form.price}
                    onChange={updateField}
                    min="0"
                    max="99999999.99"
                    step="0.01"
                    required
                  />
                </label>

                <label>
                  Quantity
                  <input
                    type="number"
                    name="quantity"
                    value={form.quantity}
                    onChange={updateField}
                    min="0"
                    step="1"
                    required
                  />
                </label>
              </div>

              <label>
                Reorder Level
                <input
                  type="number"
                  name="reorder_level"
                  value={form.reorder_level}
                  onChange={updateField}
                  min="0"
                  step="1"
                  required
                />
              </label>

              <div className="modal-actions">
                <button
                  className="cancel-button"
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  className="primary-button"
                  type="submit"
                  disabled={saving}
                >
                  {saving
                    ? "Saving..."
                    : editingId !== null
                      ? "Save Changes"
                      : "Add Product"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
