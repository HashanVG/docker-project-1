
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
require("dotenv").config();

const pool = require("./db");
const { redisClient, connectRedis } = require("./redis");

const app = express();
const PORT = Number(process.env.PORT || 5000);
const JWT_SECRET = process.env.JWT_SECRET || "default_jwt_secret";
const COOKIE_NAME = "token";

app.use(cors({
    origin: true,
    credentials: true,
}));
app.use(cookieParser());
app.use(express.json({ limit: "100kb" }));

function getAuthToken(req) {
    if (req.cookies && req.cookies[COOKIE_NAME]) {
        return req.cookies[COOKIE_NAME];
    }
    if (req.cookies && req.cookies.stockflow_token) {
        return req.cookies.stockflow_token;
    }
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
        return authHeader.substring(7);
    }
    return null;
}

function sendError(res, error) {
    console.error("StockFlow API error:", error);

    if (error.code === "23505") {
        return res.status(409).json({
            error: "A product with this SKU already exists.",
        });
    }

    if (error.code === "23503") {
        return res.status(400).json({
            error: "The selected category does not exist.",
        });
    }

    if (["23514", "22003", "22P02"].includes(error.code)) {
        return res.status(400).json({
            error: "Invalid product data.",
        });
    }

    return res.status(500).json({
        error: "An unexpected server error occurred.",
    });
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
        reorder_level,
    } = body;

    if (typeof name !== "string" || !name.trim()) {
        return "Product name is required.";
    }

    if (name.trim().length > 150) {
        return "Product name is too long.";
    }

    if (typeof sku !== "string" || !sku.trim()) {
        return "SKU is required.";
    }

    if (sku.trim().length > 50) {
        return "SKU is too long.";
    }

    if (
        price === "" ||
        price === null ||
        price === undefined ||
        !Number.isFinite(Number(price)) ||
        Number(price) < 0 ||
        Number(price) > 99999999.99
    ) {
        return "Enter a valid price between 0 and 99999999.99.";
    }

    if (
        quantity === "" ||
        quantity === null ||
        quantity === undefined ||
        !Number.isInteger(Number(quantity)) ||
        Number(quantity) < 0 ||
        Number(quantity) > 2147483647
    ) {
        return "Quantity must be a non-negative integer.";
    }

    if (
        reorder_level === "" ||
        reorder_level === null ||
        reorder_level === undefined ||
        !Number.isInteger(Number(reorder_level)) ||
        Number(reorder_level) < 0 ||
        Number(reorder_level) > 2147483647
    ) {
        return "Reorder level must be a non-negative integer.";
    }

    if (
        category_id !== null &&
        category_id !== undefined &&
        category_id !== "" &&
        (!Number.isInteger(Number(category_id)) ||
            Number(category_id) <= 0)
    ) {
        return "Invalid category ID.";
    }

    return null;
}

function productValues(body) {
    return [
        body.name.trim(),
        body.sku.trim(),
        body.category_id === null ||
            body.category_id === undefined ||
            body.category_id === ""
            ? null
            : Number(body.category_id),
        Number(body.price),
        Number(body.quantity),
        Number(body.reorder_level),
    ];
}

function validId(value) {
    const id = Number(value);

    if (
        !Number.isInteger(id) ||
        id <= 0 ||
        id > 2147483647
    ) {
        return null;
    }

    return id;
}

async function clearProductCache() {
    await redisClient.del("products");
}

app.get("/", (req, res) => {
    res.json({
        service: "StockFlow Backend",
        message: "StockFlow API is running.",
    });
});

app.get("/api/health", (req, res) => {
    res.json({
        service: "StockFlow Backend",
        status: "healthy",
    });
});

// =====================================
// AUTHENTICATION ROUTES
// =====================================

app.post("/api/auth/login", async (req, res) => {
    try {
        const { email, password } = req.body || {};

        if (!email || !password) {
            return res.status(400).json({
                error: "Email and password are required.",
            });
        }

        const normalizedEmail = String(email).trim().toLowerCase();

        const result = await pool.query(
            "SELECT id, name, email, password_hash, role, is_active FROM users WHERE LOWER(email) = $1",
            [normalizedEmail]
        );

        if (result.rowCount === 0) {
            return res.status(401).json({
                error: "Invalid email or password.",
            });
        }

        const user = result.rows[0];

        if (!user.is_active) {
            return res.status(403).json({
                error: "This account has been deactivated.",
            });
        }

        const match = await bcrypt.compare(String(password), user.password_hash);
        if (!match) {
            return res.status(401).json({
                error: "Invalid email or password.",
            });
        }

        const token = jwt.sign(
            { id: user.id, email: user.email, role: user.role },
            JWT_SECRET,
            { expiresIn: "7d" }
        );

        const cookieOptions = {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
            maxAge: 7 * 24 * 60 * 60 * 1000,
        };

        res.cookie(COOKIE_NAME, token, cookieOptions);
        res.cookie("stockflow_token", token, cookieOptions);

        return res.json({
            message: "Logged in successfully.",
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role,
            },
        });
    } catch (error) {
        console.error("Login error:", error);
        return res.status(500).json({
            error: "Unable to process login request.",
        });
    }
});

app.get("/api/auth/me", async (req, res) => {
    try {
        const token = getAuthToken(req);

        if (!token) {
            return res.status(401).json({
                error: "Not authenticated.",
            });
        }

        let decoded;
        try {
            decoded = jwt.verify(token, JWT_SECRET);
        } catch {
            return res.status(401).json({
                error: "Session expired or invalid.",
            });
        }

        const result = await pool.query(
            "SELECT id, name, email, role, is_active FROM users WHERE id = $1",
            [decoded.id]
        );

        if (result.rowCount === 0 || !result.rows[0].is_active) {
            return res.status(401).json({
                error: "User not found or deactivated.",
            });
        }

        const user = result.rows[0];

        return res.json({
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role,
            },
        });
    } catch (error) {
        console.error("Auth me error:", error);
        return res.status(500).json({
            error: "Authentication check failed.",
        });
    }
});

app.post("/api/auth/logout", (req, res) => {
    res.clearCookie(COOKIE_NAME, { path: "/" });
    res.clearCookie("stockflow_token", { path: "/" });
    return res.json({
        message: "Logged out successfully.",
    });
});

app.get("/api/db-health", async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT NOW() AS time"
        );

        res.json({
            status: "connected",
            time: result.rows[0].time,
        });
    } catch (error) {
        sendError(res, error);
    }
});

app.get("/api/redis-health", async (req, res) => {
    try {
        const response = await redisClient.ping();

        res.json({
            status: "connected",
            response,
        });
    } catch (error) {
        sendError(res, error);
    }
});

app.get("/api/categories", async (req, res) => {
    try {
        const cached = await redisClient.get("categories");

        if (cached) {
            return res.json({
                source: "Redis Cache",
                data: JSON.parse(cached),
            });
        }

        const result = await pool.query(
            "SELECT * FROM categories ORDER BY id"
        );

        await redisClient.setEx(
            "categories",
            60,
            JSON.stringify(result.rows)
        );

        res.json({
            source: "PostgreSQL Database",
            data: result.rows,
        });
    } catch (error) {
        sendError(res, error);
    }
});

app.get("/api/products", async (req, res) => {
    try {
        const cached = await redisClient.get("products");

        if (cached) {
            return res.json({
                source: "Redis Cache",
                data: JSON.parse(cached),
            });
        }

        const result = await pool.query(
            "SELECT * FROM products ORDER BY id DESC"
        );

        await redisClient.setEx(
            "products",
            60,
            JSON.stringify(result.rows)
        );

        res.json({
            source: "PostgreSQL Database",
            data: result.rows,
        });
    } catch (error) {
        sendError(res, error);
    }
});

app.get("/api/dashboard", async (req, res) => {
    try {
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
            data: result.rows[0],
        });
    } catch (error) {
        sendError(res, error);
    }
});

/*
 * STEP 15 - ANALYTICS API
 *
 * All analytics are calculated from PostgreSQL.
 * Redis product-list caching does not affect these
 * reports.
 */

app.get("/api/analytics", async (req, res) => {
    try {
        const summaryQuery = `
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
    `;

        const categoryQuery = `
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
    `;

        const topProductsQuery = `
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
    `;

        const reportQuery = `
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
          WHEN p.quantity = 0 THEN 'Out of Stock'
          WHEN p.quantity <= p.reorder_level
            THEN 'Low Stock'
          ELSE 'In Stock'
        END AS stock_status
      FROM products p
      LEFT JOIN categories c
        ON c.id = p.category_id
      ORDER BY p.name ASC, p.id ASC
    `;

        // Use a consistent database snapshot for the report.
        const client = await pool.connect();

        let summary;
        let categories;
        let topProducts;
        let report;

        try {
            await client.query(
                "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"
            );

            summary = await client.query(summaryQuery);
            categories = await client.query(categoryQuery);
            topProducts = await client.query(topProductsQuery);
            report = await client.query(reportQuery);

            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK").catch(() => { });
            throw error;
        } finally {
            client.release();
        }

        res.json({
            status: "success",
            generated_at: new Date().toISOString(),
            data: {
                summary: summary.rows[0],
                categories: categories.rows,
                top_products: topProducts.rows,
                report: report.rows,
            },
        });
    } catch (error) {
        sendError(res, error);
    }
});

/*
 * PRODUCT CRUD
 */

app.post("/api/products", async (req, res) => {
    const validationError = validProduct(req.body);

    if (validationError) {
        return res.status(400).json({
            error: validationError,
        });
    }

    try {
        const result = await pool.query(
            `INSERT INTO products
        (name, sku, category_id, price, quantity, reorder_level)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
            productValues(req.body)
        );

        await clearProductCache();

        res.status(201).json({
            message: "Product created successfully.",
            data: result.rows[0],
        });
    } catch (error) {
        sendError(res, error);
    }
});

app.put("/api/products/:id", async (req, res) => {
    const id = validId(req.params.id);

    if (!id) {
        return res.status(400).json({
            error: "Invalid product ID.",
        });
    }

    const validationError = validProduct(req.body);

    if (validationError) {
        return res.status(400).json({
            error: validationError,
        });
    }

    try {
        const result = await pool.query(
            `UPDATE products
       SET name = $1,
           sku = $2,
           category_id = $3,
           price = $4,
           quantity = $5,
           reorder_level = $6
       WHERE id = $7
       RETURNING *`,
            [...productValues(req.body), id]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                error: "Product not found.",
            });
        }

        await clearProductCache();

        res.json({
            message: "Product updated successfully.",
            data: result.rows[0],
        });
    } catch (error) {
        sendError(res, error);
    }
});

app.delete("/api/products/:id", async (req, res) => {
    const id = validId(req.params.id);

    if (!id) {
        return res.status(400).json({
            error: "Invalid product ID.",
        });
    }

    try {
        const result = await pool.query(
            "DELETE FROM products WHERE id = $1 RETURNING *",
            [id]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                error: "Product not found.",
            });
        }

        await clearProductCache();

        res.json({
            message: "Product deleted successfully.",
            data: result.rows[0],
        });
    } catch (error) {
        sendError(res, error);
    }
});

connectRedis()
    .then(() => {
        app.listen(PORT, "0.0.0.0", () => {
            console.log(
                `StockFlow Backend running on port ${PORT}`
            );
        });
    })
    .catch((error) => {
        console.error("Backend startup failed:", error);
        process.exit(1);
    });
