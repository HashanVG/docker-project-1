"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

const REFRESH_INTERVAL = 15000;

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
  return new Intl.NumberFormat("en-LK", {
    style: "currency",
    currency: "LKR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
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
    cache: "no-store",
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

export default function Home() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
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

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);

  const loadData = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);

    try {
      const [dashboard, productResult, categoryResult] =
        await Promise.all([
          apiRequest("/api/dashboard"),
          apiRequest("/api/products"),
          apiRequest("/api/categories"),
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
        statusFilter === "all" ||
        getStockStatus(product) === statusFilter;

      return matchesSearch && matchesCategory && matchesStatus;
    });
  }, [products, search, categoryFilter, statusFilter]);

  const lowStockProducts = useMemo(() => {
    return products
      .filter((product) => getStockStatus(product) !== "in")
      .sort(
        (a, b) => Number(a.quantity) - Number(b.quantity)
      );
  }, [products]);

  const outOfStockCount = products.filter(
    (product) => getStockStatus(product) === "out"
  ).length;

  const healthyStockCount = products.filter(
    (product) => getStockStatus(product) === "in"
  ).length;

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
      category_id: form.category_id
        ? Number(form.category_id)
        : null,
      price: Number(form.price),
      quantity: Number(form.quantity),
      reorder_level: Number(form.reorder_level),
    };

    const isEditing = editingId !== null;

    try {
      await apiRequest(
        isEditing
          ? `/api/products/${editingId}`
          : "/api/products",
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

  const cards = [
    {
      label: "Total Products",
      value: Number(stats.total_products),
      icon: "📦",
      color: "blue",
      description: "Products in inventory",
    },
    {
      label: "Inventory Value",
      value: formatMoney(stats.inventory_value),
      icon: "💰",
      color: "green",
      description: "Current stock value",
    },
    {
      label: "Low Stock",
      value: lowStockProducts.filter(
        (product) => getStockStatus(product) === "low"
      ).length,
      icon: "⚠️",
      color: "orange",
      description: "Products below threshold",
    },
    {
      label: "Out of Stock",
      value: outOfStockCount,
      icon: "🚨",
      color: "red",
      description: "Products with zero quantity",
    },
    {
      label: "Categories",
      value: Number(stats.total_categories),
      icon: "🗂️",
      color: "purple",
      description: "Available categories",
    },
    {
      label: "Healthy Stock",
      value: healthyStockCount,
      icon: "✅",
      color: "teal",
      description: "Products above reorder level",
    },
  ];

  return (
    <div className="dashboard">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-icon">▣</span>

          <div>
            <h2>StockFlow</h2>
            <p>Inventory Management</p>
          </div>
        </div>

        {/* MAIN NAVIGATION */}
        <nav className="navigation">
          <a className="nav-link active" href="#dashboard">
            ◫ Dashboard
          </a>

          <a className="nav-link" href="#inventory">
            ▤ Inventory
          </a>

          <a className="nav-link" href="#stock-alerts">
            ⚠ Stock Alerts
          </a>

          <Link className="nav-link" href="/analytics">
            ▥ Analytics & Reports
          </Link>
        </nav>

        <div className="sidebar-footer">
          <span className="online-indicator" />
          Docker Environment

          <p>
            Next.js · Express
            <br />
            PostgreSQL · Redis · Nginx
          </p>
        </div>
      </aside>

      <main className="main-content" id="dashboard">
        <header className="topbar">
          <div>
            <p className="eyebrow">
              STOCKFLOW / OVERVIEW
            </p>

            <h1>Inventory Dashboard</h1>

            <p className="subtitle">
              Monitor inventory, manage products and track stock.
            </p>

            <div className="refresh-info">
              <span className="refresh-dot" />

              Auto-refresh every 15 seconds

              {lastUpdated && (
                <span>
                  {" "}· Last updated{" "}
                  {lastUpdated.toLocaleTimeString()}
                </span>
              )}
            </div>
          </div>

          <button
            className="refresh-button"
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing || loading}
          >
            ↻ {refreshing ? "Refreshing..." : "Refresh Data"}
          </button>
        </header>

        {notice && (
          <div
            className="notice success-notice"
            role="status"
          >
            {notice}
          </div>
        )}

        {error && (
          <div
            className="notice error-notice"
            role="alert"
          >
            {error}
          </div>
        )}

        {/* DASHBOARD STATISTICS */}
        <section className="stats-grid">
          {cards.map((card) => (
            <div className="stat-card" key={card.label}>
              <div className="stat-card-top">
                <span className="stat-title">
                  {card.label}
                </span>

                <span
                  className={`stat-icon ${card.color}`}
                >
                  {card.icon}
                </span>
              </div>

              <h2 className="stat-value">
                {loading ? "..." : card.value}
              </h2>

              <p className="stat-description">
                {card.description}
              </p>
            </div>
          ))}
        </section>

        {/* STOCK ALERTS */}
        <section
          className="stock-alerts-panel"
          id="stock-alerts"
        >
          <div className="alerts-header">
            <div>
              <h2>⚠ Stock Alerts</h2>
              <p>
                Products that need attention or restocking.
              </p>
            </div>

            <span className="alert-count">
              {lowStockProducts.length} Alerts
            </span>
          </div>

          {loading ? (
            <p className="alerts-empty">
              Loading alerts...
            </p>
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
                  <div
                    className="alert-item"
                    key={product.id}
                  >
                    <div className="alert-product">
                      <strong>{product.name}</strong>

                      <small>
                        SKU: {product.sku}
                      </small>
                    </div>

                    <div className="alert-details">
                      <span
                        className={`status-badge ${status === "out"
                            ? "status-out"
                            : "status-low"
                          }`}
                      >
                        {status === "out"
                          ? "Out of Stock"
                          : "Low Stock"}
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
        <section
          className="inventory-panel"
          id="inventory"
        >
          <div className="panel-heading">
            <div>
              <h2>Product Inventory</h2>

              <p>
                Search, filter and manage your products.
              </p>
            </div>

            <button
              className="primary-button"
              type="button"
              onClick={openAdd}
            >
              + Add Product
            </button>
          </div>

          {/* SEARCH AND FILTERS */}
          <div className="inventory-toolbar">
            <input
              type="search"
              className="search-input"
              placeholder="Search by name or SKU..."
              value={search}
              onChange={(event) =>
                setSearch(event.target.value)
              }
              aria-label="Search products"
            />

            <select
              className="filter-select"
              value={categoryFilter}
              onChange={(event) =>
                setCategoryFilter(event.target.value)
              }
              aria-label="Filter by category"
            >
              <option value="all">
                All Categories
              </option>

              {categories.map((category) => (
                <option
                  key={category.id}
                  value={String(category.id)}
                >
                  {category.name}
                </option>
              ))}
            </select>

            <select
              className="filter-select"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value)
              }
              aria-label="Filter by stock status"
            >
              <option value="all">
                All Stock Statuses
              </option>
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
              Showing{" "}
              <strong>
                {filteredProducts.length}
              </strong>{" "}
              of{" "}
              <strong>{products.length}</strong>{" "}
              products
            </span>

            <span>
              {refreshing
                ? "Updating..."
                : "Data synchronized"}
            </span>
          </div>

          {/* INVENTORY TABLE */}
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
                    <td
                      colSpan={7}
                      className="empty-state"
                    >
                      Loading inventory...
                    </td>
                  </tr>
                ) : filteredProducts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="empty-state"
                    >
                      No matching products found.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((product) => {
                    const status =
                      getStockStatus(product);

                    const category = categories.find(
                      (item) =>
                        item.id === product.category_id
                    );

                    return (
                      <tr key={product.id}>
                        <td>
                          <div className="product-name">
                            <span className="product-avatar">
                              📦
                            </span>

                            <div>
                              <strong>
                                {product.name}
                              </strong>

                              <small>
                                Product #{product.id}
                              </small>
                            </div>
                          </div>
                        </td>

                        <td className="sku-cell">
                          {product.sku}
                        </td>

                        <td>
                          {category?.name ||
                            "Uncategorized"}
                        </td>

                        <td>
                          {formatMoney(product.price)}
                        </td>

                        <td>
                          {product.quantity}
                        </td>

                        <td>
                          <span
                            className={`status-badge ${status === "out"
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
                              onClick={() =>
                                openEdit(product)
                              }
                            >
                              Edit
                            </button>

                            <button
                              className="delete-button"
                              type="button"
                              disabled={
                                deletingId === product.id
                              }
                              onClick={() =>
                                deleteProduct(product)
                              }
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
          <span>
            StockFlow Inventory Management
          </span>

          <span>
            Docker Compose Full-Stack Project
          </span>
        </footer>
      </main>

      {/* ADD / EDIT PRODUCT MODAL */}
      {modalOpen && (
        <div
          className="modal-overlay"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !saving
            ) {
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
                  {editingId !== null
                    ? "Edit Product"
                    : "Add New Product"}
                </h2>

                <p>
                  Enter the product details below.
                </p>
              </div>

              <button
                className="close-button"
                type="button"
                onClick={() =>
                  setModalOpen(false)
                }
                disabled={saving}
                aria-label="Close form"
              >
                ×
              </button>
            </div>

            <form
              className="product-form"
              onSubmit={saveProduct}
            >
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
                  <option value="">
                    No Category
                  </option>

                  {categories.map((category) => (
                    <option
                      key={category.id}
                      value={category.id}
                    >
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="form-grid">
                <label>
                  Price (LKR)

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
                  onClick={() =>
                    setModalOpen(false)
                  }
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
