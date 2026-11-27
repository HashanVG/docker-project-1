
const express = require("express");

const pool = require("../db");
const { redisClient } = require("../redis");

module.exports = function createStockMovementRouter({
    requireAuth,
    requireAdmin,
    writeAudit,
}) {
    const router = express.Router();

    router.use(requireAuth);

    // =====================================
    // HELPER FUNCTIONS
    // =====================================

    function validId(value) {
        const id = Number(value);

        return Number.isInteger(id) &&
            id > 0 &&
            id <= 2147483647
            ? id
            : null;
    }

    function sendError(res, error) {
        console.error("Stock movement error:", error);

        return res.status(500).json({
            error: "Unable to process stock movement.",
        });
    }

    // =====================================
    // GET ALL STOCK MOVEMENTS
    // =====================================

    router.get("/", async (req, res) => {
        try {
            const requestedLimit = Number(req.query.limit);

            const limit = Number.isInteger(requestedLimit)
                ? Math.max(1, Math.min(requestedLimit, 200))
                : 100;

            const result = await pool.query(
                `SELECT
           sm.*,
           p.name AS product_name,
           p.sku,
           u.name AS user_name
         FROM stock_movements sm
         JOIN products p
           ON p.id = sm.product_id
         LEFT JOIN users u
           ON u.id = sm.user_id
         ORDER BY sm.created_at DESC, sm.id DESC
         LIMIT $1`,
                [limit]
            );

            res.json({
                status: "success",
                count: result.rowCount,
                data: result.rows,
            });
        } catch (error) {
            sendError(res, error);
        }
    });

    // =====================================
    // GET MOVEMENTS FOR A SPECIFIC PRODUCT
    // =====================================

    router.get("/product/:id", async (req, res) => {
        const productId = validId(req.params.id);

        if (!productId) {
            return res.status(400).json({
                error: "Invalid product ID.",
            });
        }

        try {
            const result = await pool.query(
                `SELECT
           sm.*,
           p.name AS product_name,
           p.sku,
           u.name AS user_name
         FROM stock_movements sm
         JOIN products p
           ON p.id = sm.product_id
         LEFT JOIN users u
           ON u.id = sm.user_id
         WHERE sm.product_id = $1
         ORDER BY sm.created_at DESC, sm.id DESC
         LIMIT 200`,
                [productId]
            );

            res.json({
                status: "success",
                count: result.rowCount,
                data: result.rows,
            });
        } catch (error) {
            sendError(res, error);
        }
    });

    // =====================================
    // CREATE STOCK MOVEMENT
    // ADMIN ONLY
    // =====================================

    router.post("/", requireAdmin, async (req, res) => {
        const {
            product_id,
            movement_type,
            quantity,
            reason,
            reference_number,
            notes,
        } = req.body || {};

        const productId = validId(product_id);
        const amount = Number(quantity);

        if (!productId) {
            return res.status(400).json({
                error: "A valid product is required.",
            });
        }

        if (!["IN", "OUT"].includes(movement_type)) {
            return res.status(400).json({
                error: "Movement type must be IN or OUT.",
            });
        }

        if (
            !Number.isInteger(amount) ||
            amount <= 0 ||
            amount > 2147483647
        ) {
            return res.status(400).json({
                error: "Quantity must be a positive integer.",
            });
        }

        if (
            typeof reason !== "string" ||
            !reason.trim() ||
            reason.trim().length > 255
        ) {
            return res.status(400).json({
                error: "A valid reason is required.",
            });
        }

        if (
            reference_number != null &&
            (
                typeof reference_number !== "string" ||
                reference_number.length > 100
            )
        ) {
            return res.status(400).json({
                error: "Invalid reference number.",
            });
        }

        if (
            notes != null &&
            (
                typeof notes !== "string" ||
                notes.length > 2000
            )
        ) {
            return res.status(400).json({
                error: "Notes cannot exceed 2000 characters.",
            });
        }

        let client;

        try {
            client = await pool.connect();

            await client.query("BEGIN");

            // Lock the product row to prevent
            // concurrent stock updates.

            const productResult = await client.query(
                `SELECT id, name, sku, quantity
         FROM products
         WHERE id = $1
         FOR UPDATE`,
                [productId]
            );

            if (productResult.rowCount === 0) {
                await client.query("ROLLBACK");

                return res.status(404).json({
                    error: "Product not found.",
                });
            }

            const product = productResult.rows[0];

            const quantityBefore = Number(product.quantity);

            const quantityAfter =
                movement_type === "IN"
                    ? quantityBefore + amount
                    : quantityBefore - amount;

            // Prevent negative inventory.

            if (quantityAfter < 0) {
                await client.query("ROLLBACK");

                return res.status(400).json({
                    error: "Insufficient stock.",
                    available_quantity: quantityBefore,
                });
            }

            if (quantityAfter > 2147483647) {
                await client.query("ROLLBACK");

                return res.status(400).json({
                    error: "Maximum stock quantity exceeded.",
                });
            }

            // Update product inventory.

            await client.query(
                `UPDATE products
         SET quantity = $1
         WHERE id = $2`,
                [quantityAfter, productId]
            );

            // Record stock movement.

            const movementResult = await client.query(
                `INSERT INTO stock_movements (
           product_id,
           user_id,
           movement_type,
           quantity,
           quantity_before,
           quantity_after,
           reason,
           reference_number,
           notes
         )
         VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9
         )
         RETURNING *`,
                [
                    productId,
                    req.user.id,
                    movement_type,
                    amount,
                    quantityBefore,
                    quantityAfter,
                    reason.trim(),
                    reference_number?.trim() || null,
                    notes?.trim() || null,
                ]
            );

            const movement = movementResult.rows[0];

            // Record audit event.

            await writeAudit(
                client,
                req.user,
                movement_type === "IN"
                    ? "STOCK_IN"
                    : "STOCK_OUT",
                "product",
                productId,
                {
                    movement_id: movement.id,
                    product_name: product.name,
                    sku: product.sku,
                    quantity: amount,
                    quantity_before: quantityBefore,
                    quantity_after: quantityAfter,
                    reason: reason.trim(),
                }
            );

            await client.query("COMMIT");

            // Clear Redis product cache.

            try {
                await redisClient.del("products");
            } catch (cacheError) {
                console.error(
                    "Cache invalidation failed:",
                    cacheError
                );
            }

            return res.status(201).json({
                status: "success",
                message:
                    movement_type === "IN"
                        ? "Stock received successfully."
                        : "Stock issued successfully.",
                data: {
                    ...movement,
                    product_name: product.name,
                    sku: product.sku,
                    user_name: req.user.name,
                },
            });
        } catch (error) {
            if (client) {
                await client.query("ROLLBACK").catch(() => { });
            }

            return sendError(res, error);
        } finally {
            if (client) {
                client.release();
            }
        }
    });

    return router;
};
