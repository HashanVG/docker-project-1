
const express = require("express");
const crypto = require("crypto");
const pool = require("../db");
const { redisClient } = require("../redis");

module.exports = function createPurchaseOrderRouter({
    requireAuth,
    requireAdmin,
    writeAudit
}) {

    const router = express.Router();

    router.use(requireAuth);

    const MAX_INT = 2147483647;

    // ==========================================
    // HELPERS
    // ==========================================

    function apiError(status, message) {
        const error = new Error(message);
        error.status = status;
        return error;
    }

    function validId(value) {
        const id = Number(value);

        return Number.isInteger(id) &&
            id > 0 &&
            id <= MAX_INT
            ? id
            : null;
    }

    function validQuantity(value) {
        return validId(value);
    }

    function optionalText(value, maxLength = 2000) {

        if (value == null || value === "") {
            return null;
        }

        if (
            typeof value !== "string" ||
            value.trim().length > maxLength
        ) {
            throw apiError(400, "Invalid text value.");
        }

        return value.trim() || null;
    }

    function sendError(res, error) {

        console.error("Purchase Order API error:", error);

        if (error.status) {
            return res.status(error.status).json({
                error: error.message
            });
        }

        if (error.code === "23505") {
            return res.status(409).json({
                error: "A duplicate record already exists."
            });
        }

        if (error.code === "23503") {
            return res.status(400).json({
                error: "Referenced supplier or product is invalid."
            });
        }

        if (
            ["23514", "22003", "22007",
                "22008", "22P02"].includes(error.code)
        ) {
            return res.status(400).json({
                error: "Invalid purchase order information."
            });
        }

        return res.status(500).json({
            error: "An unexpected purchase order error occurred."
        });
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

    async function transaction(handler) {

        const client = await pool.connect();

        try {

            await client.query("BEGIN");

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

    async function clearProductCache() {

        try {

            await redisClient.del("products");

        } catch (error) {

            console.error(
                "Product cache invalidation failed:",
                error
            );
        }
    }

    function generateOrderNumber() {

        const date = new Date()
            .toISOString()
            .slice(0, 10)
            .replace(/-/g, "");

        const random = crypto
            .randomBytes(6)
            .toString("hex")
            .toUpperCase();

        return `PO-${date}-${random}`;
    }

    function validateDate(value, field) {

        if (value == null || value === "") {
            return null;
        }

        if (
            typeof value !== "string" ||
            !/^\d{4}-\d{2}-\d{2}$/.test(value)
        ) {
            throw apiError(400, `Invalid ${field}.`);
        }

        const date = new Date(`${value}T00:00:00Z`);

        if (
            Number.isNaN(date.getTime()) ||
            date.toISOString().slice(0, 10) !== value
        ) {
            throw apiError(400, `Invalid ${field}.`);
        }

        return value;
    }

    // ==========================================
    // VALIDATE PURCHASE ORDER
    // ==========================================

    function validateOrder(body) {

        if (!body || typeof body !== "object") {
            throw apiError(
                400,
                "Purchase order details are required."
            );
        }

        const supplierId = validId(body.supplier_id);

        if (!supplierId) {
            throw apiError(400, "Select a valid supplier.");
        }

        if (
            !Array.isArray(body.items) ||
            body.items.length === 0 ||
            body.items.length > 100
        ) {
            throw apiError(
                400,
                "A purchase order must contain 1-100 products."
            );
        }

        const productIds = new Set();

        const items = body.items.map(item => {

            if (!item || typeof item !== "object") {
                throw apiError(400, "Invalid order item.");
            }

            const productId = validId(item.product_id);

            const quantity = validQuantity(item.quantity);

            const unitCost = Number(item.unit_cost);

            if (!productId || !quantity) {
                throw apiError(
                    400,
                    "Invalid product or quantity."
                );
            }

            if (
                item.unit_cost == null ||
                item.unit_cost === "" ||
                !Number.isFinite(unitCost) ||
                unitCost < 0 ||
                unitCost > 9999999999.99
            ) {
                throw apiError(
                    400,
                    "Invalid product unit cost."
                );
            }

            if (productIds.has(productId)) {
                throw apiError(
                    400,
                    "Duplicate products are not allowed."
                );
            }

            productIds.add(productId);

            return {
                product_id: productId,
                quantity,
                unit_cost: unitCost.toFixed(2)
            };
        });

        const orderDate = validateDate(
            body.order_date,
            "order date"
        );

        const expectedDate = validateDate(
            body.expected_date,
            "expected delivery date"
        );

        if (
            orderDate &&
            expectedDate &&
            expectedDate < orderDate
        ) {
            throw apiError(
                400,
                "Expected delivery cannot be before order date."
            );
        }

        return {
            supplier_id: supplierId,
            order_date: orderDate,
            expected_date: expectedDate,
            notes: optionalText(body.notes),
            items
        };
    }

    // ==========================================
    // CHECK ACTIVE SUPPLIER
    // ==========================================

    async function checkSupplier(client, supplierId) {

        const result = await client.query(`
            SELECT id, name, is_active
            FROM suppliers
            WHERE id = $1
            FOR SHARE
        `, [supplierId]);

        if (result.rowCount === 0) {
            throw apiError(404, "Supplier not found.");
        }

        if (!result.rows[0].is_active) {
            throw apiError(
                400,
                "Inactive suppliers cannot receive new orders."
            );
        }

        return result.rows[0];
    }

    // ==========================================
    // CHECK PRODUCTS
    // ==========================================

    async function checkProducts(client, items) {

        const ids = items.map(item => item.product_id);

        const result = await client.query(`
            SELECT id
            FROM products
            WHERE id = ANY($1::INTEGER[])
            ORDER BY id
            FOR KEY SHARE
        `, [ids]);

        if (result.rowCount !== ids.length) {
            throw apiError(
                400,
                "One or more products do not exist."
            );
        }
    }

    // ==========================================
    // LOCK PURCHASE ORDER
    // ==========================================

    async function lockOrder(client, id) {

        const result = await client.query(`
            SELECT *
            FROM purchase_orders
            WHERE id = $1
            FOR UPDATE
        `, [id]);

        if (result.rowCount === 0) {
            throw apiError(404, "Purchase order not found.");
        }

        return result.rows[0];
    }

    // ==========================================
    // GET COMPLETE ORDER DETAILS
    // ==========================================

    async function getOrderDetails(client, id) {

        const orderResult = await client.query(`
            SELECT
                po.*,
                s.name AS supplier_name,
                s.email AS supplier_email,
                s.phone AS supplier_phone,
                u.name AS created_by_name

            FROM purchase_orders po

            JOIN suppliers s
                ON s.id = po.supplier_id

            LEFT JOIN users u
                ON u.id = po.created_by

            WHERE po.id = $1
        `, [id]);

        if (orderResult.rowCount === 0) {
            throw apiError(404, "Purchase order not found.");
        }

        const itemResult = await client.query(`
            SELECT
                poi.*,
                p.name AS product_name,
                p.sku,
                p.quantity AS current_stock,

                (
                    poi.quantity * poi.unit_cost
                )::NUMERIC AS line_total,

                (
                    poi.quantity - poi.received_quantity
                ) AS remaining_quantity

            FROM purchase_order_items poi

            JOIN products p
                ON p.id = poi.product_id

            WHERE poi.order_id = $1

            ORDER BY poi.id
        `, [id]);

        const receiptResult = await client.query(`
            SELECT
                pr.*,
                p.name AS product_name,
                p.sku,
                u.name AS received_by_name

            FROM purchase_receipts pr

            JOIN purchase_order_items poi
                ON poi.id = pr.item_id

            JOIN products p
                ON p.id = poi.product_id

            LEFT JOIN users u
                ON u.id = pr.received_by

            WHERE pr.order_id = $1

            ORDER BY pr.received_at DESC, pr.id DESC
        `, [id]);

        const totals = await client.query(`
            SELECT
                COALESCE(
                    SUM(quantity * unit_cost), 0
                )::NUMERIC AS total_amount,

                COALESCE(
                    SUM(quantity), 0
                )::BIGINT AS total_quantity,

                COALESCE(
                    SUM(received_quantity), 0
                )::BIGINT AS received_quantity

            FROM purchase_order_items

            WHERE order_id = $1
        `, [id]);

        return {
            ...orderResult.rows[0],
            ...totals.rows[0],
            items: itemResult.rows,
            receipts: receiptResult.rows
        };
    }

    // ==========================================
    // GET ALL PURCHASE ORDERS
    // ==========================================

    router.get("/", route(async (req, res) => {

        const status = String(
            req.query.status || "ALL"
        ).toUpperCase();

        const search = String(
            req.query.search || ""
        ).trim();

        const allowedStatuses = [
            "ALL",
            "DRAFT",
            "ORDERED",
            "PARTIALLY_RECEIVED",
            "RECEIVED",
            "CANCELLED"
        ];

        if (!allowedStatuses.includes(status)) {
            throw apiError(400, "Invalid order status.");
        }

        const conditions = [];
        const values = [];

        if (status !== "ALL") {

            values.push(status);

            conditions.push(
                `po.status = $${values.length}`
            );
        }

        if (search) {

            values.push(`%${search}%`);

            conditions.push(`
                (
                    po.order_number ILIKE $${values.length}
                    OR s.name ILIKE $${values.length}
                )
            `);
        }

        const where = conditions.length
            ? `WHERE ${conditions.join(" AND ")}`
            : "";

        const result = await pool.query(`
            SELECT
                po.*,
                s.name AS supplier_name,
                u.name AS created_by_name,

                COUNT(poi.id)::INTEGER AS item_count,

                COALESCE(
                    SUM(poi.quantity * poi.unit_cost), 0
                )::NUMERIC AS total_amount,

                COALESCE(
                    SUM(poi.quantity), 0
                )::BIGINT AS total_quantity,

                COALESCE(
                    SUM(poi.received_quantity), 0
                )::BIGINT AS received_quantity

            FROM purchase_orders po

            JOIN suppliers s
                ON s.id = po.supplier_id

            LEFT JOIN users u
                ON u.id = po.created_by

            LEFT JOIN purchase_order_items poi
                ON poi.order_id = po.id

            ${where}

            GROUP BY po.id, s.name, u.name

            ORDER BY po.created_at DESC, po.id DESC
        `, values);

        res.json({
            status: "success",
            count: result.rowCount,
            data: result.rows
        });
    }));

    // ==========================================
    // PURCHASE ORDER STATISTICS
    // ==========================================

    router.get("/stats", route(async (req, res) => {

        const result = await pool.query(`
            SELECT
                COUNT(*)::INTEGER AS total_orders,

                COUNT(*) FILTER (
                    WHERE status = 'DRAFT'
                )::INTEGER AS draft_orders,

                COUNT(*) FILTER (
                    WHERE status = 'ORDERED'
                )::INTEGER AS ordered_orders,

                COUNT(*) FILTER (
                    WHERE status = 'PARTIALLY_RECEIVED'
                )::INTEGER AS partial_orders,

                COUNT(*) FILTER (
                    WHERE status = 'RECEIVED'
                )::INTEGER AS received_orders,

                COUNT(*) FILTER (
                    WHERE status = 'CANCELLED'
                )::INTEGER AS cancelled_orders,

                COUNT(*) FILTER (
                    WHERE status IN (
                        'ORDERED',
                        'PARTIALLY_RECEIVED'
                    )
                    AND expected_date < CURRENT_DATE
                )::INTEGER AS overdue_orders,

                (
                    SELECT COALESCE(
                        SUM(poi.quantity * poi.unit_cost), 0
                    )::NUMERIC

                    FROM purchase_order_items poi

                    JOIN purchase_orders p
                        ON p.id = poi.order_id

                    WHERE p.status IN (
                        'ORDERED',
                        'PARTIALLY_RECEIVED',
                        'RECEIVED'
                    )
                ) AS total_purchase_value,

                (
                    SELECT COALESCE(
                        SUM(
                            poi.received_quantity *
                            poi.unit_cost
                        ), 0
                    )::NUMERIC

                    FROM purchase_order_items poi
                ) AS total_received_value

            FROM purchase_orders
        `);

        res.json({
            status: "success",
            data: result.rows[0]
        });
    }));

    // ==========================================
    // GET SINGLE PURCHASE ORDER
    // ==========================================

    router.get("/:id", route(async (req, res) => {

        const id = validId(req.params.id);

        if (!id) {
            throw apiError(400, "Invalid order ID.");
        }

        const data = await transaction(async client => {

            await client.query(
                "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"
            );

            return getOrderDetails(client, id);
        });

        res.json({
            status: "success",
            data
        });
    }));

    // ==========================================
    // CREATE PURCHASE ORDER
    // ==========================================

    router.post(
        "/",
        requireAdmin,
        route(async (req, res) => {

            const data = validateOrder(req.body);

            const order = await transaction(async client => {

                await checkSupplier(
                    client,
                    data.supplier_id
                );

                await checkProducts(
                    client,
                    data.items
                );

                const result = await client.query(`
                    INSERT INTO purchase_orders (
                        order_number,
                        supplier_id,
                        created_by,
                        status,
                        order_date,
                        expected_date,
                        notes
                    )

                    VALUES (
                        $1,
                        $2,
                        $3,
                        'DRAFT',
                        COALESCE($4::DATE, CURRENT_DATE),
                        $5,
                        $6
                    )

                    RETURNING *
                `, [
                    generateOrderNumber(),
                    data.supplier_id,
                    req.user.id,
                    data.order_date,
                    data.expected_date,
                    data.notes
                ]);

                const order = result.rows[0];

                for (const item of data.items) {

                    await client.query(`
                        INSERT INTO purchase_order_items (
                            order_id,
                            product_id,
                            quantity,
                            unit_cost
                        )

                        VALUES ($1, $2, $3, $4)
                    `, [
                        order.id,
                        item.product_id,
                        item.quantity,
                        item.unit_cost
                    ]);
                }

                const details = await getOrderDetails(
                    client,
                    order.id
                );

                await writeAudit(
                    client,
                    req.user,
                    "CREATE_PURCHASE_ORDER",
                    "purchase_order",
                    order.id,
                    {
                        order_number: order.order_number,
                        supplier_id: order.supplier_id,
                        total_amount: details.total_amount,
                        items: data.items
                    }
                );

                return details;
            });

            res.status(201).json({
                status: "success",
                message: "Purchase order created successfully.",
                data: order
            });
        })
    );

    // ==========================================
    // UPDATE DRAFT PURCHASE ORDER
    // ==========================================

    router.put(
        "/:id",
        requireAdmin,
        route(async (req, res) => {

            const id = validId(req.params.id);

            if (!id) {
                throw apiError(400, "Invalid order ID.");
            }

            const data = validateOrder(req.body);

            const order = await transaction(async client => {

                const existing = await lockOrder(client, id);

                if (existing.status !== "DRAFT") {
                    throw apiError(
                        409,
                        "Only draft purchase orders can be edited."
                    );
                }

                const before = await getOrderDetails(
                    client,
                    id
                );

                await checkSupplier(
                    client,
                    data.supplier_id
                );

                await checkProducts(
                    client,
                    data.items
                );

                await client.query(`
                    UPDATE purchase_orders

                    SET
                        supplier_id = $1,
                        order_date = COALESCE(
                            $2::DATE, order_date
                        ),
                        expected_date = $3,
                        notes = $4,
                        updated_at = NOW()

                    WHERE id = $5
                `, [
                    data.supplier_id,
                    data.order_date,
                    data.expected_date,
                    data.notes,
                    id
                ]);

                await client.query(`
                    DELETE FROM purchase_order_items
                    WHERE order_id = $1
                `, [id]);

                for (const item of data.items) {

                    await client.query(`
                        INSERT INTO purchase_order_items (
                            order_id,
                            product_id,
                            quantity,
                            unit_cost
                        )

                        VALUES ($1, $2, $3, $4)
                    `, [
                        id,
                        item.product_id,
                        item.quantity,
                        item.unit_cost
                    ]);
                }

                const after = await getOrderDetails(
                    client,
                    id
                );

                await writeAudit(
                    client,
                    req.user,
                    "UPDATE_PURCHASE_ORDER",
                    "purchase_order",
                    id,
                    { before, after }
                );

                return after;
            });

            res.json({
                status: "success",
                message: "Purchase order updated successfully.",
                data: order
            });
        })
    );

    // ==========================================
    // CONFIRM PURCHASE ORDER
    // ==========================================

    router.patch(
        "/:id/confirm",
        requireAdmin,
        route(async (req, res) => {

            const id = validId(req.params.id);

            if (!id) {
                throw apiError(400, "Invalid order ID.");
            }

            const order = await transaction(async client => {

                const existing = await lockOrder(client, id);

                if (existing.status !== "DRAFT") {
                    throw apiError(
                        409,
                        "Only draft orders can be confirmed."
                    );
                }

                await checkSupplier(
                    client,
                    existing.supplier_id
                );

                const items = await client.query(`
                    SELECT id
                    FROM purchase_order_items
                    WHERE order_id = $1
                    LIMIT 1
                `, [id]);

                if (items.rowCount === 0) {
                    throw apiError(
                        400,
                        "Purchase order has no products."
                    );
                }

                await client.query(`
                    UPDATE purchase_orders

                    SET
                        status = 'ORDERED',
                        updated_at = NOW()

                    WHERE id = $1
                `, [id]);

                await writeAudit(
                    client,
                    req.user,
                    "CONFIRM_PURCHASE_ORDER",
                    "purchase_order",
                    id,
                    {
                        order_number: existing.order_number,
                        previous_status: "DRAFT",
                        new_status: "ORDERED"
                    }
                );

                return getOrderDetails(client, id);
            });

            res.json({
                status: "success",
                message: "Purchase order confirmed successfully.",
                data: order
            });
        })
    );

    // ==========================================
    // CANCEL PURCHASE ORDER
    // ==========================================

    router.patch(
        "/:id/cancel",
        requireAdmin,
        route(async (req, res) => {

            const id = validId(req.params.id);

            if (!id) {
                throw apiError(400, "Invalid order ID.");
            }

            const reason = optionalText(
                req.body?.reason,
                500
            );

            const order = await transaction(async client => {

                const existing = await lockOrder(client, id);

                if (
                    !["DRAFT", "ORDERED"].includes(
                        existing.status
                    )
                ) {
                    throw apiError(
                        409,
                        "This purchase order cannot be cancelled."
                    );
                }

                const receipts = await client.query(`
                    SELECT id
                    FROM purchase_order_items
                    WHERE order_id = $1
                      AND received_quantity > 0
                    LIMIT 1
                `, [id]);

                if (receipts.rowCount > 0) {
                    throw apiError(
                        409,
                        "Orders with received goods cannot be cancelled."
                    );
                }

                await client.query(`
                    UPDATE purchase_orders

                    SET
                        status = 'CANCELLED',
                        updated_at = NOW()

                    WHERE id = $1
                `, [id]);

                await writeAudit(
                    client,
                    req.user,
                    "CANCEL_PURCHASE_ORDER",
                    "purchase_order",
                    id,
                    {
                        order_number: existing.order_number,
                        previous_status: existing.status,
                        reason
                    }
                );

                return getOrderDetails(client, id);
            });

            res.json({
                status: "success",
                message: "Purchase order cancelled successfully.",
                data: order
            });
        })
    );

    // ==========================================
    // RECEIVE GOODS
    // ==========================================

    router.post(
        "/:id/receive",
        requireAdmin,
        route(async (req, res) => {

            const id = validId(req.params.id);

            if (!id) {
                throw apiError(400, "Invalid order ID.");
            }

            const body = req.body || {};

            if (
                !Array.isArray(body.items) ||
                body.items.length === 0 ||
                body.items.length > 100
            ) {
                throw apiError(
                    400,
                    "Select 1-100 items to receive."
                );
            }

            const referenceNumber = optionalText(
                body.reference_number,
                100
            );

            const notes = optionalText(body.notes);

            const itemIds = new Set();

            const receivedItems = body.items.map(item => {

                if (!item || typeof item !== "object") {
                    throw apiError(400, "Invalid receipt item.");
                }

                const itemId = validId(item.item_id);

                const quantity = validQuantity(
                    item.quantity
                );

                if (!itemId || !quantity) {
                    throw apiError(
                        400,
                        "Invalid receipt item or quantity."
                    );
                }

                if (itemIds.has(itemId)) {
                    throw apiError(
                        400,
                        "Duplicate receipt items are not allowed."
                    );
                }

                itemIds.add(itemId);

                return {
                    item_id: itemId,
                    quantity
                };
            });

            const order = await transaction(async client => {

                const existing = await lockOrder(client, id);

                if (
                    ![
                        "ORDERED",
                        "PARTIALLY_RECEIVED"
                    ].includes(existing.status)
                ) {
                    throw apiError(
                        409,
                        "This purchase order cannot receive goods."
                    );
                }

                const itemResult = await client.query(`
                    SELECT *
                    FROM purchase_order_items
                    WHERE order_id = $1
                    ORDER BY product_id
                    FOR UPDATE
                `, [id]);

                const orderItems = new Map(
                    itemResult.rows.map(item => [
                        item.id,
                        item
                    ])
                );

                const deliveries = receivedItems.map(item => {

                    const orderItem = orderItems.get(
                        item.item_id
                    );

                    if (!orderItem) {
                        throw apiError(
                            400,
                            "Item does not belong to this order."
                        );
                    }

                    const remaining =
                        orderItem.quantity -
                        orderItem.received_quantity;

                    if (item.quantity > remaining) {
                        throw apiError(
                            400,
                            `Only ${remaining} units remain for item ${item.item_id}.`
                        );
                    }

                    return {
                        ...item,
                        product_id: orderItem.product_id
                    };
                });

                // Lock products in a consistent order.

                deliveries.sort(
                    (a, b) => a.product_id - b.product_id
                );

                const receiptIds = [];

                for (const item of deliveries) {

                    const productResult = await client.query(`
                        SELECT id, name, sku, quantity
                        FROM products
                        WHERE id = $1
                        FOR UPDATE
                    `, [item.product_id]);

                    if (productResult.rowCount === 0) {
                        throw apiError(
                            404,
                            "Product not found."
                        );
                    }

                    const product = productResult.rows[0];

                    const before = Number(product.quantity);

                    const after = before + item.quantity;

                    if (after > MAX_INT) {
                        throw apiError(
                            400,
                            "Product stock exceeds the allowed limit."
                        );
                    }

                    // 1. Increase product inventory.

                    await client.query(`
                        UPDATE products
                        SET quantity = $1
                        WHERE id = $2
                    `, [
                        after,
                        product.id
                    ]);

                    // 2. Create Stock IN movement.

                    const movementResult = await client.query(`
                        INSERT INTO stock_movements (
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
                            $1, $2, 'IN', $3,
                            $4, $5, $6, $7, $8
                        )

                        RETURNING *
                    `, [
                        product.id,
                        req.user.id,
                        item.quantity,
                        before,
                        after,
                        "Purchase order goods received",
                        existing.order_number,
                        notes
                    ]);

                    const movement = movementResult.rows[0];

                    // 3. Update received order quantity.

                    await client.query(`
                        UPDATE purchase_order_items

                        SET received_quantity =
                            received_quantity + $1

                        WHERE id = $2
                    `, [
                        item.quantity,
                        item.item_id
                    ]);

                    // 4. Create purchase receipt.

                    const receiptResult = await client.query(`
                        INSERT INTO purchase_receipts (
                            order_id,
                            item_id,
                            stock_movement_id,
                            received_by,
                            quantity,
                            reference_number,
                            notes
                        )

                        VALUES (
                            $1, $2, $3, $4,
                            $5, $6, $7
                        )

                        RETURNING id
                    `, [
                        id,
                        item.item_id,
                        movement.id,
                        req.user.id,
                        item.quantity,
                        referenceNumber,
                        notes
                    ]);

                    receiptIds.push(
                        receiptResult.rows[0].id
                    );

                    // 5. Create Stock IN audit record.

                    await writeAudit(
                        client,
                        req.user,
                        "STOCK_IN",
                        "product",
                        product.id,
                        {
                            movement_id: movement.id,
                            order_number: existing.order_number,
                            product_name: product.name,
                            sku: product.sku,
                            quantity: item.quantity,
                            quantity_before: before,
                            quantity_after: after,
                            reason: "Purchase order goods received"
                        }
                    );
                }

                // 6. Check whether all goods are received.

                const remaining = await client.query(`
                    SELECT COUNT(*)::INTEGER AS total

                    FROM purchase_order_items

                    WHERE order_id = $1
                      AND received_quantity < quantity
                `, [id]);

                const newStatus =
                    remaining.rows[0].total === 0
                        ? "RECEIVED"
                        : "PARTIALLY_RECEIVED";

                // 7. Update purchase order status.

                await client.query(`
                    UPDATE purchase_orders

                    SET
                        status = $1,
                        updated_at = NOW()

                    WHERE id = $2
                `, [
                    newStatus,
                    id
                ]);

                // 8. Record goods receiving audit.

                await writeAudit(
                    client,
                    req.user,
                    "RECEIVE_PURCHASE_ORDER",
                    "purchase_order",
                    id,
                    {
                        order_number: existing.order_number,
                        previous_status: existing.status,
                        new_status: newStatus,
                        reference_number: referenceNumber,
                        receipt_ids: receiptIds,
                        items: receivedItems
                    }
                );

                return getOrderDetails(client, id);
            });

            // Invalidate cache only after successful commit.

            await clearProductCache();

            res.status(201).json({
                status: "success",
                message: order.status === "RECEIVED"
                    ? "All goods received successfully."
                    : "Partial delivery received successfully.",
                data: order
            });
        })
    );

    return router;
};
