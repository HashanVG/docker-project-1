
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const pool = require("./db");
const { redisClient, connectRedis } = require("./redis");

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
    res.json({ message: "Welcome to StockFlow API" });
});

app.get("/api/health", (req, res) => {
    res.json({
        service: "StockFlow Backend",
        status: "healthy",
    });
});

app.get("/api/db-health", async (req, res) => {
    try {
        const result = await pool.query("SELECT NOW() AS time");
        res.json({
            status: "connected",
            time: result.rows[0].time,
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get("/api/redis-health", async (req, res) => {
    try {
        const response = await redisClient.ping();
        res.json({ status: "connected", response });
    } catch (error) {
        res.status(500).json({ error: error.message });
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
        res.status(500).json({ error: error.message });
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
        res.status(500).json({ error: error.message });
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
        res.status(500).json({ error: error.message });
    }
});

function validateProduct(body) {
    const { name, sku, category_id, price, quantity, reorder_level } = body;

    if (
        typeof name !== "string" ||
        !name.trim() ||
        typeof sku !== "string" ||
        !sku.trim()
    ) {
        return "Product name and SKU are required.";
    }

    if (
        price === "" ||
        price === null ||
        price === undefined ||
        !Number.isFinite(Number(price)) ||
        Number(price) < 0
    ) {
        return "Price must be a valid non-negative number.";
    }

    if (
        !Number.isInteger(Number(quantity)) ||
        quantity === "" ||
        Number(quantity) < 0
    ) {
        return "Quantity must be a non-negative integer.";
    }

    if (
        !Number.isInteger(Number(reorder_level)) ||
        reorder_level === "" ||
        Number(reorder_level) < 0
    ) {
        return "Reorder level must be a non-negative integer.";
    }

    if (
        category_id !== null &&
        category_id !== "" &&
        category_id !== undefined &&
        (!Number.isInteger(Number(category_id)) ||
            Number(category_id) <= 0)
    ) {
        return "Invalid category.";
    }

    return null;
}

function handleDatabaseError(error, res) {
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

    if (error.code === "23514" || error.code === "22003") {
        return res.status(400).json({
            error: "One or more product values are invalid.",
        });
    }

    console.error("Database error:", error);

    return res.status(500).json({
        error: "An unexpected database error occurred.",
    });
}

app.post("/api/products", async (req, res) => {
    const validationError = validateProduct(req.body);

    if (validationError) {
        return res.status(400).json({ error: validationError });
    }

    const {
        name,
        sku,
        category_id,
        price,
        quantity,
        reorder_level,
    } = req.body;

    try {
        const result = await pool.query(
            `INSERT INTO products
        (name, sku, category_id, price, quantity, reorder_level)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
            [
                name.trim(),
                sku.trim(),
                category_id === "" || category_id == null
                    ? null
                    : Number(category_id),
                Number(price),
                Number(quantity),
                Number(reorder_level),
            ]
        );

        await redisClient.del("products");

        res.status(201).json({
            message: "Product created successfully.",
            data: result.rows[0],
        });
    } catch (error) {
        handleDatabaseError(error, res);
    }
});

app.put("/api/products/:id", async (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: "Invalid product ID." });
    }

    const validationError = validateProduct(req.body);

    if (validationError) {
        return res.status(400).json({ error: validationError });
    }

    const {
        name,
        sku,
        category_id,
        price,
        quantity,
        reorder_level,
    } = req.body;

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
            [
                name.trim(),
                sku.trim(),
                category_id === "" || category_id == null
                    ? null
                    : Number(category_id),
                Number(price),
                Number(quantity),
                Number(reorder_level),
                id,
            ]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({
                error: "Product not found.",
            });
        }

        await redisClient.del("products");

        res.json({
            message: "Product updated successfully.",
            data: result.rows[0],
        });
    } catch (error) {
        handleDatabaseError(error, res);
    }
});

app.delete("/api/products/:id", async (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: "Invalid product ID." });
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

        await redisClient.del("products");

        res.json({
            message: "Product deleted successfully.",
            data: result.rows[0],
        });
    } catch (error) {
        handleDatabaseError(error, res);
    }
});

connectRedis()
    .then(() => {
        app.listen(PORT, "0.0.0.0", () => {
            console.log(`StockFlow Backend running on port ${PORT}`);
        });
    })
    .catch((error) => {
        console.error("Startup failed:", error);
        process.exit(1);
    });
