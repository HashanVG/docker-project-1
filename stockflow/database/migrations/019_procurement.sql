
BEGIN;

-- ==========================================
-- SUPPLIERS
-- ==========================================

CREATE TABLE IF NOT EXISTS suppliers (
    id SERIAL PRIMARY KEY,

    name VARCHAR(150) NOT NULL,

    contact_person VARCHAR(100),

    email VARCHAR(255),

    phone VARCHAR(30),

    address TEXT,

    tax_number VARCHAR(50),

    notes TEXT,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS
    idx_suppliers_unique_name
ON suppliers (LOWER(name));


-- ==========================================
-- PURCHASE ORDERS
-- ==========================================

CREATE TABLE IF NOT EXISTS purchase_orders (
    id SERIAL PRIMARY KEY,

    order_number VARCHAR(50) NOT NULL UNIQUE,

    supplier_id INTEGER NOT NULL
        REFERENCES suppliers(id)
        ON DELETE RESTRICT,

    created_by INTEGER
        REFERENCES users(id)
        ON DELETE SET NULL,

    status VARCHAR(30) NOT NULL DEFAULT 'DRAFT'
        CHECK (
            status IN (
                'DRAFT',
                'ORDERED',
                'PARTIALLY_RECEIVED',
                'RECEIVED',
                'CANCELLED'
            )
        ),

    order_date DATE NOT NULL DEFAULT CURRENT_DATE,

    expected_date DATE,

    notes TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CHECK (
        expected_date IS NULL
        OR expected_date >= order_date
    )
);


-- ==========================================
-- PURCHASE ORDER ITEMS
-- ==========================================

CREATE TABLE IF NOT EXISTS purchase_order_items (
    id SERIAL PRIMARY KEY,

    order_id INTEGER NOT NULL
        REFERENCES purchase_orders(id)
        ON DELETE RESTRICT,

    product_id INTEGER NOT NULL
        REFERENCES products(id)
        ON DELETE RESTRICT,

    quantity INTEGER NOT NULL
        CHECK (quantity > 0),

    unit_cost NUMERIC(12, 2) NOT NULL
        CHECK (unit_cost >= 0),

    received_quantity INTEGER NOT NULL DEFAULT 0
        CHECK (received_quantity >= 0),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CHECK (received_quantity <= quantity),

    UNIQUE (order_id, product_id),

    UNIQUE (id, order_id)
);


-- ==========================================
-- PURCHASE RECEIPTS
-- ==========================================

CREATE TABLE IF NOT EXISTS purchase_receipts (
    id BIGSERIAL PRIMARY KEY,

    order_id INTEGER NOT NULL
        REFERENCES purchase_orders(id)
        ON DELETE RESTRICT,

    item_id INTEGER NOT NULL,

    stock_movement_id BIGINT NOT NULL UNIQUE
        REFERENCES stock_movements(id)
        ON DELETE RESTRICT,

    received_by INTEGER
        REFERENCES users(id)
        ON DELETE SET NULL,

    quantity INTEGER NOT NULL
        CHECK (quantity > 0),

    reference_number VARCHAR(100),

    notes TEXT,

    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    FOREIGN KEY (item_id, order_id)
        REFERENCES purchase_order_items(id, order_id)
        ON DELETE RESTRICT
);


-- ==========================================
-- DATABASE INDEXES
-- ==========================================

CREATE INDEX IF NOT EXISTS
    idx_purchase_orders_supplier
ON purchase_orders(supplier_id);

CREATE INDEX IF NOT EXISTS
    idx_purchase_orders_status
ON purchase_orders(status);

CREATE INDEX IF NOT EXISTS
    idx_purchase_orders_date
ON purchase_orders(order_date DESC);

CREATE INDEX IF NOT EXISTS
    idx_purchase_order_items_order
ON purchase_order_items(order_id);

CREATE INDEX IF NOT EXISTS
    idx_purchase_order_items_product
ON purchase_order_items(product_id);

CREATE INDEX IF NOT EXISTS
    idx_purchase_receipts_order
ON purchase_receipts(order_id);

CREATE INDEX IF NOT EXISTS
    idx_purchase_receipts_item
ON purchase_receipts(item_id);

CREATE INDEX IF NOT EXISTS
    idx_purchase_receipts_date
ON purchase_receipts(received_at DESC);

COMMIT;
