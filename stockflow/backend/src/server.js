
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

require("dotenv").config();

const pool = require("./db");
const { redisClient, connectRedis } = require("./redis");

const createStockMovementRouter = require("./routes/stockMovements");
const createSupplierRouter = require("./routes/suppliers");
const createPurchaseOrderRouter = require("./routes/purchaseOrders");
const createProcurementAnalyticsRouter = require("./routes/procurementAnalytics");

const app = express();

const PORT = Number(process.env.PORT || 5000);
const JWT_SECRET = process.env.JWT_SECRET;
const COOKIE_NAME = "token";

if (!JWT_SECRET || JWT_SECRET.length < 32) {
    throw new Error(
        "JWT_SECRET must be at least 32 characters long."
    );
}

app.use(cors({
    origin: true,
    credentials: true
}));

app.use(cookieParser());
app.use(express.json({ limit: "100kb" }));

// ==========================================
// HELPERS
// ==========================================

function sendError(res, error) {
    console.error("StockFlow API error:", error);

    if (error.status) {
        return res.status(error.status).json({
            error: error.message
        });
    }

    if (error.code === "23505") {
        return res.status(409).json({
            error: "A record with this unique value already exists."
        });
    }

    if (error.code === "23503") {
        if (error.constraint === "stock_movements_product_id_fkey") {
            return res.status(409).json({
                error: "Cannot delete a product with stock movement history."
            });
        }

        return res.status(400).json({
            error: "The referenced record does not exist or is in use."
        });
    }

    if (["23514", "22003", "22P02"].includes(error.code)) {
        return res.status(400).json({
            error: "Invalid data supplied."
        });
    }

    return res.status(500).json({
        error: "An unexpected server error occurred."
    });
}

function apiError(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

function route(handler) {
    return async (req, res) => {
        try {
            await handler(req, res);
        } catch (error) {
            sendError(res, error);
        }
    };
}

async function transaction(handler, begin = "BEGIN") {
    const client = await pool.connect();

    try {
        await client.query(begin);

        const result = await handler(client);

        await client.query("COMMIT");

        return result;
    } catch (error) {
        await client.query("ROLLBACK").catch(() => { });
        throw error;
    } finally {
        client.release();
    }
}

function validId(value) {
    const id = Number(value);

    return Number.isInteger(id) &&
        id > 0 &&
        id <= 2147483647
        ? id
        : null;
}

function validProduct(body) {
    if (!body || typeof body !== "object") {
        return "Product details are required.";
    }

    const {
        name,
        sku,
        category_id,
        price,
        quantity,
        reorder_level
    } = body;

    if (
        typeof name !== "string" ||
        !name.trim() ||
        name.trim().length > 150
    ) {
        return "Enter a valid product name.";
    }

    if (
        typeof sku !== "string" ||
        !sku.trim() ||
        sku.trim().length > 50
    ) {
        return "Enter a valid SKU.";
    }

    if (
        price === "" ||
        price == null ||
        !Number.isFinite(Number(price)) ||
        Number(price) < 0 ||
        Number(price) > 99999999.99
    ) {
        return "Enter a valid price.";
    }

    if (
        quantity === "" ||
        quantity == null ||
        !Number.isInteger(Number(quantity)) ||
        Number(quantity) < 0 ||
        Number(quantity) > 2147483647
    ) {
        return "Quantity must be a non-negative integer.";
    }

    if (
        reorder_level === "" ||
        reorder_level == null ||
        !Number.isInteger(Number(reorder_level)) ||
        Number(reorder_level) < 0 ||
        Number(reorder_level) > 2147483647
    ) {
        return "Reorder level must be a non-negative integer.";
    }

    if (
        category_id != null &&
        category_id !== "" &&
        !validId(category_id)
    ) {
        return "Invalid category ID.";
    }

    return null;
}

function productValues(body) {
    return [
        body.name.trim(),
        body.sku.trim(),
        body.category_id == null ||
            body.category_id === ""
            ? null
            : Number(body.category_id),
        Number(body.price),
        Number(body.quantity),
        Number(body.reorder_level)
    ];
}

function publicUser(user) {
    return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        is_active: user.is_active,
        created_at: user.created_at
    };
}

function validPassword(password) {
    return typeof password === "string" &&
        password.length >= 8 &&
        Buffer.byteLength(password, "utf8") <= 72;
}

async function clearProductCache() {
    try {
        await redisClient.del("products");
    } catch (error) {
        console.error("Cache invalidation failed:", error);
    }
}

function getAuthToken(req) {
    if (req.cookies?.[COOKIE_NAME]) {
        return req.cookies[COOKIE_NAME];
    }

    if (req.cookies?.stockflow_token) {
        return req.cookies.stockflow_token;
    }

    const header = req.headers.authorization;

    if (header && header.startsWith("Bearer ")) {
        return header.substring(7);
    }

    return null;
}

// ==========================================
// AUTHENTICATION MIDDLEWARE
// ==========================================

async function requireAuth(req, res, next) {
    try {
        const token = getAuthToken(req);

        if (!token) {
            return res.status(401).json({
                error: "Authentication required. Please sign in."
            });
        }

        let decoded;

        try {
            decoded = jwt.verify(token, JWT_SECRET);
        } catch {
            return res.status(401).json({
                error: "Session expired or invalid."
            });
        }

        const result = await pool.query(
            `SELECT id, name, email, role,
                    is_active, created_at
             FROM users
             WHERE id = $1`,
            [decoded.id]
        );

        if (
            result.rowCount === 0 ||
            !result.rows[0].is_active
        ) {
            return res.status(401).json({
                error: "User not found or account deactivated."
            });
        }

        req.user = result.rows[0];

        next();

    } catch (error) {
        sendError(res, error);
    }
}

function requireAdmin(req, res, next) {
    if (!req.user || req.user.role !== "admin") {
        return res.status(403).json({
            error: "Admin access required."
        });
    }

    next();
}

// ==========================================
// AUDIT LOG HELPER
// ==========================================

async function writeAudit(
    client,
    user,
    action,
    entityType,
    entityId,
    details = {}
) {
    await client.query(
        `INSERT INTO audit_logs
         (
             user_id,
             user_name,
             action,
             entity_type,
             entity_id,
             details
         )
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
            user.id,
            user.name,
            action,
            entityType,
            entityId,
            JSON.stringify(details)
        ]
    );
}

// ==========================================
// AUTOMATIC STOCK MOVEMENT HELPER
// ==========================================

async function recordQuantityChange(
    client,
    user,
    productId,
    before,
    after,
    reason
) {
    before = Number(before);
    after = Number(after);

    if (before === after) {
        return;
    }

    const movementType = after > before
        ? "IN"
        : "OUT";

    const quantity = Math.abs(after - before);

    const result = await client.query(
        `INSERT INTO stock_movements
         (
             product_id,
             user_id,
             movement_type,
             quantity,
             quantity_before,
             quantity_after,
             reason
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
            productId,
            user.id,
            movementType,
            quantity,
            before,
            after,
            reason
        ]
    );

    await writeAudit(
        client,
        user,
        movementType === "IN"
            ? "STOCK_IN"
            : "STOCK_OUT",
        "product",
        productId,
        {
            movement_id: result.rows[0].id,
            quantity,
            quantity_before: before,
            quantity_after: after,
            reason
        }
    );
}

// ==========================================
// HEALTH ROUTES
// ==========================================

app.get("/", (req, res) => {
    res.json({
        service: "StockFlow Backend",
        message: "StockFlow API is running."
    });
});

app.get("/api/health", (req, res) => {
    res.json({
        service: "StockFlow Backend",
        status: "healthy"
    });
});

app.get("/api/db-health", route(async (req, res) => {
    const result = await pool.query(
        "SELECT NOW() AS time"
    );

    res.json({
        status: "connected",
        time: result.rows[0].time
    });
}));

app.get("/api/redis-health", route(async (req, res) => {
    const response = await redisClient.ping();

    res.json({
        status: "connected",
        response
    });
}));

// ==========================================
// AUTHENTICATION ROUTES
// ==========================================

app.post("/api/auth/login", route(async (req, res) => {
    const { email, password } = req.body || {};

    if (
        typeof email !== "string" ||
        !email.trim() ||
        typeof password !== "string" ||
        !password
    ) {
        throw apiError(400, "Email and password are required.");
    }

    const result = await pool.query(
        `SELECT id, name, email, password_hash,
                role, is_active, created_at
         FROM users
         WHERE LOWER(email) = $1`,
        [email.trim().toLowerCase()]
    );

    if (result.rowCount === 0) {
        throw apiError(401, "Invalid email or password.");
    }

    const user = result.rows[0];

    if (!user.is_active) {
        throw apiError(403, "This account has been deactivated.");
    }

    const match = await bcrypt.compare(
        password,
        user.password_hash
    );

    if (!match) {
        throw apiError(401, "Invalid email or password.");
    }

    const token = jwt.sign(
        {
            id: user.id,
            email: user.email,
            role: user.role
        },
        JWT_SECRET,
        { expiresIn: "7d" }
    );

    const cookieOptions = {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 24 * 60 * 60 * 1000
    };

    res.cookie(COOKIE_NAME, token, cookieOptions);
    res.cookie("stockflow_token", token, cookieOptions);

    res.json({
        message: "Logged in successfully.",
        user: publicUser(user)
    });
}));

app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({
        user: publicUser(req.user)
    });
});

app.post("/api/auth/logout", (req, res) => {
    res.clearCookie(COOKIE_NAME, { path: "/" });
    res.clearCookie("stockflow_token", { path: "/" });

    res.json({
        message: "Logged out successfully."
    });
});

// ==========================================
// PROTECTED ROUTES
// ==========================================

app.use(
    [
        "/api/categories",
        "/api/products",
        "/api/dashboard",
        "/api/analytics",
        "/api/users",
        "/api/audit-logs"
    ],
    requireAuth
);

// ==========================================
// STOCK MOVEMENT ROUTES
// ==========================================

app.use(
    "/api/stock-movements",
    createStockMovementRouter({
        requireAuth,
        requireAdmin,
        writeAudit
    })
);

// ==========================================
// SUPPLIER MANAGEMENT ROUTES
// ==========================================

app.use(
    "/api/suppliers",
    createSupplierRouter({
        requireAuth,
        requireAdmin,
        writeAudit
    })
);

// ==========================================
// PURCHASE ORDER MANAGEMENT ROUTES
// ==========================================

app.use(
    "/api/purchase-orders",
    createPurchaseOrderRouter({
        requireAuth,
        requireAdmin,
        writeAudit
    })
);

// ==========================================
// PROCUREMENT ANALYTICS ROUTES
// ==========================================

app.use(
    "/api/procurement-analytics",
    createProcurementAnalyticsRouter({
        requireAuth
    })
);

// ==========================================
// CATEGORIES AND PRODUCTS CACHE
// ==========================================

async function cachedQuery(key, sql) {
    try {
        const cached = await redisClient.get(key);

        if (cached) {
            return {
                source: "Redis Cache",
                data: JSON.parse(cached)
            };
        }
    } catch (error) {
        console.error("Cache read failed:", error);
    }

    const result = await pool.query(sql);

    try {
        await redisClient.setEx(
            key,
            60,
            JSON.stringify(result.rows)
        );
    } catch (error) {
        console.error("Cache write failed:", error);
    }

    return {
        source: "PostgreSQL Database",
        data: result.rows
    };
}

app.get("/api/categories", route(async (req, res) => {
    res.json(await cachedQuery(
        "categories",
        "SELECT * FROM categories ORDER BY id"
    ));
}));

app.get("/api/products", route(async (req, res) => {
    res.json(await cachedQuery(
        "products",
        "SELECT * FROM products ORDER BY id DESC"
    ));
}));

// ==========================================
// DASHBOARD
// ==========================================

app.get("/api/dashboard", route(async (req, res) => {
    const result = await pool.query(`
        SELECT
            (SELECT COUNT(*) FROM products)::INTEGER
                AS total_products,

            (SELECT COUNT(*) FROM categories)::INTEGER
                AS total_categories,

            (SELECT COUNT(*) FROM products
             WHERE quantity <= reorder_level)::INTEGER
                AS low_stock_products,

            (SELECT COALESCE(SUM(price * quantity), 0)
             FROM products)::NUMERIC
                AS inventory_value
    `);

    res.json({
        status: "success",
        data: result.rows[0]
    });
}));

// ==========================================
// ANALYTICS
// ==========================================

app.get("/api/analytics", route(async (req, res) => {
    const data = await transaction(async (client) => {

        const summary = await client.query(`
            SELECT
                COUNT(*)::INTEGER AS total_products,
                COALESCE(SUM(quantity), 0)::BIGINT
                    AS total_units,
                COALESCE(SUM(price * quantity), 0)::NUMERIC
                    AS inventory_value,

                COUNT(*) FILTER (
                    WHERE quantity > reorder_level
                )::INTEGER AS in_stock,

                COUNT(*) FILTER (
                    WHERE quantity > 0
                    AND quantity <= reorder_level
                )::INTEGER AS low_stock,

                COUNT(*) FILTER (
                    WHERE quantity = 0
                )::INTEGER AS out_of_stock

            FROM products
        `);

        const categories = await client.query(`
            SELECT
                c.id,
                c.name,
                COUNT(p.id)::INTEGER AS product_count,
                COALESCE(SUM(p.quantity), 0)::BIGINT
                    AS total_units,
                COALESCE(SUM(p.price * p.quantity), 0)::NUMERIC
                    AS inventory_value

            FROM categories c
            LEFT JOIN products p
                ON p.category_id = c.id

            GROUP BY c.id, c.name

            UNION ALL

            SELECT
                NULL AS id,
                'Uncategorized' AS name,
                COUNT(*)::INTEGER AS product_count,
                COALESCE(SUM(quantity), 0)::BIGINT
                    AS total_units,
                COALESCE(SUM(price * quantity), 0)::NUMERIC
                    AS inventory_value

            FROM products
            WHERE category_id IS NULL
            HAVING COUNT(*) > 0

            ORDER BY inventory_value DESC, name ASC
        `);

        const topProducts = await client.query(`
            SELECT
                p.id,
                p.name,
                p.sku,
                p.price,
                p.quantity,
                COALESCE(c.name, 'Uncategorized')
                    AS category,
                (p.price * p.quantity)::NUMERIC
                    AS inventory_value

            FROM products p
            LEFT JOIN categories c
                ON c.id = p.category_id

            ORDER BY inventory_value DESC, p.id ASC
            LIMIT 10
        `);

        const report = await client.query(`
            SELECT
                p.id,
                p.name,
                p.sku,
                COALESCE(c.name, 'Uncategorized')
                    AS category,
                p.price,
                p.quantity,
                p.reorder_level,
                (p.price * p.quantity)::NUMERIC
                    AS inventory_value,

                CASE
                    WHEN p.quantity = 0
                        THEN 'Out of Stock'
                    WHEN p.quantity <= p.reorder_level
                        THEN 'Low Stock'
                    ELSE 'In Stock'
                END AS stock_status

            FROM products p
            LEFT JOIN categories c
                ON c.id = p.category_id

            ORDER BY p.name ASC, p.id ASC
        `);

        return {
            summary: summary.rows[0],
            categories: categories.rows,
            top_products: topProducts.rows,
            report: report.rows
        };

    }, "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");

    res.json({
        status: "success",
        generated_at: new Date().toISOString(),
        data
    });
}));

// ==========================================
// CREATE PRODUCT - ADMIN ONLY
// ==========================================

app.post(
    "/api/products",
    requireAdmin,
    route(async (req, res) => {

        const validationError = validProduct(req.body);

        if (validationError) {
            throw apiError(400, validationError);
        }

        const product = await transaction(async (client) => {

            const result = await client.query(
                `INSERT INTO products
                 (
                     name,
                     sku,
                     category_id,
                     price,
                     quantity,
                     reorder_level
                 )
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING *`,
                productValues(req.body)
            );

            const product = result.rows[0];

            await writeAudit(
                client,
                req.user,
                "CREATE",
                "product",
                product.id,
                { after: product }
            );

            // Record initial inventory.

            await recordQuantityChange(
                client,
                req.user,
                product.id,
                0,
                product.quantity,
                "Opening stock"
            );

            return product;
        });

        await clearProductCache();

        res.status(201).json({
            message: "Product created successfully.",
            data: product
        });
    })
);

// ==========================================
// UPDATE PRODUCT - ADMIN ONLY
// ==========================================

app.put(
    "/api/products/:id",
    requireAdmin,
    route(async (req, res) => {

        const id = validId(req.params.id);

        if (!id) {
            throw apiError(400, "Invalid product ID.");
        }

        const validationError = validProduct(req.body);

        if (validationError) {
            throw apiError(400, validationError);
        }

        const product = await transaction(async (client) => {

            const existing = await client.query(
                `SELECT *
                 FROM products
                 WHERE id = $1
                 FOR UPDATE`,
                [id]
            );

            if (existing.rowCount === 0) {
                throw apiError(404, "Product not found.");
            }

            const before = existing.rows[0];

            const result = await client.query(
                `UPDATE products
                 SET
                     name = $1,
                     sku = $2,
                     category_id = $3,
                     price = $4,
                     quantity = $5,
                     reorder_level = $6
                 WHERE id = $7
                 RETURNING *`,
                [...productValues(req.body), id]
            );

            const after = result.rows[0];

            await recordQuantityChange(
                client,
                req.user,
                id,
                before.quantity,
                after.quantity,
                "Manual product quantity adjustment"
            );

            await writeAudit(
                client,
                req.user,
                "UPDATE",
                "product",
                id,
                { before, after }
            );

            return after;
        });

        await clearProductCache();

        res.json({
            message: "Product updated successfully.",
            data: product
        });
    })
);

// ==========================================
// DELETE PRODUCT - ADMIN ONLY
// ==========================================

app.delete(
    "/api/products/:id",
    requireAdmin,
    route(async (req, res) => {

        const id = validId(req.params.id);

        if (!id) {
            throw apiError(400, "Invalid product ID.");
        }

        const product = await transaction(async (client) => {

            const existing = await client.query(
                `SELECT *
                 FROM products
                 WHERE id = $1
                 FOR UPDATE`,
                [id]
            );

            if (existing.rowCount === 0) {
                throw apiError(404, "Product not found.");
            }

            const history = await client.query(
                `SELECT id
                 FROM stock_movements
                 WHERE product_id = $1
                 LIMIT 1`,
                [id]
            );

            if (history.rowCount > 0) {
                throw apiError(
                    409,
                    "Cannot delete a product with stock movement history."
                );
            }

            const result = await client.query(
                `DELETE FROM products
                 WHERE id = $1
                 RETURNING *`,
                [id]
            );

            const product = result.rows[0];

            await writeAudit(
                client,
                req.user,
                "DELETE",
                "product",
                id,
                { before: product }
            );

            return product;
        });

        await clearProductCache();

        res.json({
            message: "Product deleted successfully.",
            data: product
        });
    })
);

// ==========================================
// USER MANAGEMENT
// ==========================================

app.get(
    "/api/users",
    requireAdmin,
    route(async (req, res) => {

        const result = await pool.query(`
            SELECT id, name, email, role,
                   is_active, created_at
            FROM users
            ORDER BY id ASC
        `);

        res.json({
            status: "success",
            data: result.rows
        });
    })
);

// ==========================================
// CREATE USER
// ==========================================

app.post(
    "/api/users",
    requireAdmin,
    route(async (req, res) => {

        const { name, email, password, role } = req.body || {};

        if (
            typeof name !== "string" ||
            !name.trim() ||
            name.trim().length > 100 ||
            typeof email !== "string" ||
            !email.trim() ||
            email.trim().length > 255 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
            !validPassword(password) ||
            !["admin", "staff"].includes(role)
        ) {
            throw apiError(
                400,
                "Provide a valid name, email, role and password."
            );
        }

        const passwordHash = await bcrypt.hash(password, 12);

        const user = await transaction(async (client) => {

            const result = await client.query(
                `INSERT INTO users
                 (name, email, password_hash, role)
                 VALUES ($1, $2, $3, $4)
                 RETURNING id, name, email, role,
                           is_active, created_at`,
                [
                    name.trim(),
                    email.trim().toLowerCase(),
                    passwordHash,
                    role
                ]
            );

            const user = result.rows[0];

            await writeAudit(
                client,
                req.user,
                "CREATE_USER",
                "user",
                user.id,
                { after: user }
            );

            return user;
        });

        res.status(201).json({
            message: "User created successfully.",
            data: user
        });
    })
);

// ==========================================
// UPDATE USER
// ==========================================

app.put(
    "/api/users/:id",
    requireAdmin,
    route(async (req, res) => {

        const id = validId(req.params.id);

        if (!id) {
            throw apiError(400, "Invalid user ID.");
        }

        const { name, role, is_active } = req.body || {};

        if (
            typeof name !== "string" ||
            !name.trim() ||
            name.trim().length > 100 ||
            !["admin", "staff"].includes(role) ||
            typeof is_active !== "boolean"
        ) {
            throw apiError(400, "Invalid user details.");
        }

        if (
            id === req.user.id &&
            (role !== "admin" || !is_active)
        ) {
            throw apiError(
                400,
                "You cannot remove your own admin access."
            );
        }

        const user = await transaction(async (client) => {

            await client.query(
                "SELECT pg_advisory_xact_lock(18001)"
            );

            const actor = await client.query(
                `SELECT id
                 FROM users
                 WHERE id = $1
                   AND role = 'admin'
                   AND is_active = TRUE`,
                [req.user.id]
            );

            if (actor.rowCount === 0) {
                throw apiError(403, "Admin access required.");
            }

            const existing = await client.query(
                `SELECT id, name, email, role,
                        is_active, created_at
                 FROM users
                 WHERE id = $1
                 FOR UPDATE`,
                [id]
            );

            if (existing.rowCount === 0) {
                throw apiError(404, "User not found.");
            }

            const before = existing.rows[0];

            if (
                before.role === "admin" &&
                before.is_active &&
                (role !== "admin" || !is_active)
            ) {
                const count = await client.query(`
                    SELECT COUNT(*)::INTEGER AS total
                    FROM users
                    WHERE role = 'admin'
                    AND is_active = TRUE
                `);

                if (count.rows[0].total <= 1) {
                    throw apiError(
                        400,
                        "Cannot deactivate the last active admin."
                    );
                }
            }

            const result = await client.query(
                `UPDATE users
                 SET name = $1,
                     role = $2,
                     is_active = $3
                 WHERE id = $4
                 RETURNING id, name, email, role,
                           is_active, created_at`,
                [name.trim(), role, is_active, id]
            );

            const after = result.rows[0];

            await writeAudit(
                client,
                req.user,
                "UPDATE_USER",
                "user",
                id,
                { before, after }
            );

            return after;
        });

        res.json({
            message: "User updated successfully.",
            data: user
        });
    })
);

// ==========================================
// RESET USER PASSWORD
// ==========================================

app.put(
    "/api/users/:id/password",
    requireAdmin,
    route(async (req, res) => {

        const id = validId(req.params.id);
        const { password } = req.body || {};

        if (!id) {
            throw apiError(400, "Invalid user ID.");
        }

        if (!validPassword(password)) {
            throw apiError(400, "Password must be 8-72 bytes.");
        }

        const passwordHash = await bcrypt.hash(password, 12);

        await transaction(async (client) => {

            const result = await client.query(
                `UPDATE users
                 SET password_hash = $1
                 WHERE id = $2
                 RETURNING id, name, email, role,
                           is_active, created_at`,
                [passwordHash, id]
            );

            if (result.rowCount === 0) {
                throw apiError(404, "User not found.");
            }

            await writeAudit(
                client,
                req.user,
                "RESET_PASSWORD",
                "user",
                id,
                { user_email: result.rows[0].email }
            );
        });

        res.json({
            message: "Password updated successfully."
        });
    })
);

// ==========================================
// AUDIT LOGS
// ==========================================

app.get(
    "/api/audit-logs",
    requireAdmin,
    route(async (req, res) => {

        const requestedLimit = Number(req.query.limit);

        const limit = Number.isInteger(requestedLimit)
            ? Math.max(1, Math.min(requestedLimit, 200))
            : 50;

        const result = await pool.query(
            `SELECT
                 id,
                 user_id,
                 user_name,
                 action,
                 entity_type,
                 entity_id,
                 details,
                 created_at
             FROM audit_logs
             ORDER BY created_at DESC, id DESC
             LIMIT $1`,
            [limit]
        );

        res.json({
            status: "success",
            count: result.rowCount,
            data: result.rows
        });
    })
);

// ==========================================
// START SERVER
// ==========================================

connectRedis()
    .then(() => {
        app.listen(PORT, "0.0.0.0", () => {

            console.log(
                `StockFlow Backend running on port ${PORT}`
            );

            console.log(
                "Authentication and role-based security enabled."
            );

            console.log(
                "User Management and Audit Logs APIs enabled."
            );

            console.log(
                "Stock Movement Tracking API enabled."
            );

        });
    })
    .catch((error) => {
        console.error("Backend startup failed:", error);
        process.exit(1);
    });
