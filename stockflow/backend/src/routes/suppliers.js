
const express = require("express");
const pool = require("../db");

module.exports = function createSupplierRouter({
    requireAuth,
    requireAdmin,
    writeAudit
}) {

    const router = express.Router();

    router.use(requireAuth);

    // ==========================================
    // HELPERS
    // ==========================================

    function validId(value) {
        const id = Number(value);

        return Number.isInteger(id) &&
            id > 0 &&
            id <= 2147483647
            ? id
            : null;
    }

    function apiError(status, message) {
        const error = new Error(message);
        error.status = status;
        return error;
    }

    function sendError(res, error) {

        console.error("Supplier API error:", error);

        if (error.status) {
            return res.status(error.status).json({
                error: error.message
            });
        }

        if (error.code === "23505") {
            return res.status(409).json({
                error: "A supplier with this name already exists."
            });
        }

        if (["23514", "22001", "22P02"].includes(error.code)) {
            return res.status(400).json({
                error: "Invalid supplier information."
            });
        }

        return res.status(500).json({
            error: "An unexpected supplier API error occurred."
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

            await client.query("ROLLBACK").catch(() => {});

            throw error;

        } finally {
            client.release();
        }
    }

    // ==========================================
    // SUPPLIER VALIDATION
    // ==========================================

    function validateSupplier(body) {

        if (!body || typeof body !== "object") {
            return "Supplier information is required.";
        }

        if (
            typeof body.name !== "string" ||
            !body.name.trim() ||
            body.name.trim().length > 150
        ) {
            return "Enter a valid supplier name.";
        }

        const optionalFields = {
            contact_person: 100,
            email: 255,
            phone: 30,
            address: 2000,
            tax_number: 50,
            notes: 2000
        };

        for (const [field, maxLength] of Object.entries(optionalFields)) {

            const value = body[field];

            if (value == null) {
                continue;
            }

            if (
                typeof value !== "string" ||
                value.trim().length > maxLength
            ) {
                return `Invalid ${field.replace(/_/g, " ")}.`;
            }
        }

        if (
            body.email &&
            body.email.trim() &&
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())
        ) {
            return "Enter a valid email address.";
        }

        return null;
    }

    function optionalText(value) {

        if (typeof value !== "string") {
            return null;
        }

        return value.trim() || null;
    }

    function supplierValues(body) {

        return [
            body.name.trim(),
            optionalText(body.contact_person),
            optionalText(body.email)?.toLowerCase() || null,
            optionalText(body.phone),
            optionalText(body.address),
            optionalText(body.tax_number),
            optionalText(body.notes)
        ];
    }

    // ==========================================
    // GET ALL SUPPLIERS
    // ==========================================

    router.get("/", route(async (req, res) => {

        const search = String(
            req.query.search || ""
        ).trim();

        const status = String(
            req.query.status || "ALL"
        ).toUpperCase();

        if (!["ALL", "ACTIVE", "INACTIVE"].includes(status)) {
            throw apiError(400, "Invalid supplier status.");
        }

        const values = [];
        const conditions = [];

        if (search) {

            values.push(`%${search}%`);

            conditions.push(`
                (
                    s.name ILIKE $${values.length}
                    OR s.contact_person ILIKE $${values.length}
                    OR s.email ILIKE $${values.length}
                    OR s.phone ILIKE $${values.length}
                )
            `);
        }

        if (status === "ACTIVE") {
            conditions.push("s.is_active = TRUE");
        }

        if (status === "INACTIVE") {
            conditions.push("s.is_active = FALSE");
        }

        const where = conditions.length
            ? `WHERE ${conditions.join(" AND ")}`
            : "";

        const result = await pool.query(`
            SELECT
                s.*,

                (
                    SELECT COUNT(*)::INTEGER
                    FROM purchase_orders po
                    WHERE po.supplier_id = s.id
                ) AS total_orders,

                (
                    SELECT COUNT(*)::INTEGER
                    FROM purchase_orders po
                    WHERE po.supplier_id = s.id
                    AND po.status IN (
                        'ORDERED',
                        'PARTIALLY_RECEIVED'
                    )
                ) AS pending_orders

            FROM suppliers s

            ${where}

            ORDER BY s.name ASC, s.id ASC
        `, values);

        res.json({
            status: "success",
            count: result.rowCount,
            data: result.rows
        });
    }));

    // ==========================================
    // GET SUPPLIER STATISTICS
    // ==========================================

    router.get("/stats", route(async (req, res) => {

        const result = await pool.query(`
            SELECT
                COUNT(*)::INTEGER
                    AS total_suppliers,

                COUNT(*) FILTER (
                    WHERE is_active = TRUE
                )::INTEGER
                    AS active_suppliers,

                COUNT(*) FILTER (
                    WHERE is_active = FALSE
                )::INTEGER
                    AS inactive_suppliers

            FROM suppliers
        `);

        res.json({
            status: "success",
            data: result.rows[0]
        });
    }));

    // ==========================================
    // GET SINGLE SUPPLIER
    // ==========================================

    router.get("/:id", route(async (req, res) => {

        const id = validId(req.params.id);

        if (!id) {
            throw apiError(400, "Invalid supplier ID.");
        }

        const result = await pool.query(`
            SELECT
                s.*,

                (
                    SELECT COUNT(*)::INTEGER
                    FROM purchase_orders po
                    WHERE po.supplier_id = s.id
                ) AS total_orders

            FROM suppliers s

            WHERE s.id = $1
        `, [id]);

        if (result.rowCount === 0) {
            throw apiError(404, "Supplier not found.");
        }

        res.json({
            status: "success",
            data: result.rows[0]
        });
    }));

    // ==========================================
    // CREATE SUPPLIER - ADMIN ONLY
    // ==========================================

    router.post(
        "/",
        requireAdmin,
        route(async (req, res) => {

            const validationError =
                validateSupplier(req.body);

            if (validationError) {
                throw apiError(400, validationError);
            }

            const supplier = await transaction(
                async (client) => {

                    const result = await client.query(`
                        INSERT INTO suppliers (
                            name,
                            contact_person,
                            email,
                            phone,
                            address,
                            tax_number,
                            notes
                        )

                        VALUES (
                            $1, $2, $3, $4,
                            $5, $6, $7
                        )

                        RETURNING *
                    `, supplierValues(req.body));

                    const supplier = result.rows[0];

                    await writeAudit(
                        client,
                        req.user,
                        "CREATE_SUPPLIER",
                        "supplier",
                        supplier.id,
                        { after: supplier }
                    );

                    return supplier;
                }
            );

            res.status(201).json({
                status: "success",
                message: "Supplier created successfully.",
                data: supplier
            });
        })
    );

    // ==========================================
    // UPDATE SUPPLIER - ADMIN ONLY
    // ==========================================

    router.put(
        "/:id",
        requireAdmin,
        route(async (req, res) => {

            const id = validId(req.params.id);

            if (!id) {
                throw apiError(400, "Invalid supplier ID.");
            }

            const validationError =
                validateSupplier(req.body);

            if (validationError) {
                throw apiError(400, validationError);
            }

            const supplier = await transaction(
                async (client) => {

                    const existing = await client.query(`
                        SELECT *
                        FROM suppliers
                        WHERE id = $1
                        FOR UPDATE
                    `, [id]);

                    if (existing.rowCount === 0) {
                        throw apiError(
                            404,
                            "Supplier not found."
                        );
                    }

                    const before = existing.rows[0];

                    const result = await client.query(`
                        UPDATE suppliers

                        SET
                            name = $1,
                            contact_person = $2,
                            email = $3,
                            phone = $4,
                            address = $5,
                            tax_number = $6,
                            notes = $7,
                            updated_at = NOW()

                        WHERE id = $8

                        RETURNING *
                    `, [
                        ...supplierValues(req.body),
                        id
                    ]);

                    const after = result.rows[0];

                    await writeAudit(
                        client,
                        req.user,
                        "UPDATE_SUPPLIER",
                        "supplier",
                        id,
                        { before, after }
                    );

                    return after;
                }
            );

            res.json({
                status: "success",
                message: "Supplier updated successfully.",
                data: supplier
            });
        })
    );

    // ==========================================
    // ACTIVATE / DEACTIVATE SUPPLIER
    // ==========================================

    router.patch(
        "/:id/status",
        requireAdmin,
        route(async (req, res) => {

            const id = validId(req.params.id);

            const { is_active } = req.body || {};

            if (!id) {
                throw apiError(400, "Invalid supplier ID.");
            }

            if (typeof is_active !== "boolean") {
                throw apiError(
                    400,
                    "is_active must be true or false."
                );
            }

            const supplier = await transaction(
                async (client) => {

                    const existing = await client.query(`
                        SELECT *
                        FROM suppliers
                        WHERE id = $1
                        FOR UPDATE
                    `, [id]);

                    if (existing.rowCount === 0) {
                        throw apiError(
                            404,
                            "Supplier not found."
                        );
                    }

                    const before = existing.rows[0];

                    if (before.is_active === is_active) {
                        return before;
                    }

                    const result = await client.query(`
                        UPDATE suppliers

                        SET
                            is_active = $1,
                            updated_at = NOW()

                        WHERE id = $2

                        RETURNING *
                    `, [is_active, id]);

                    const after = result.rows[0];

                    await writeAudit(
                        client,
                        req.user,
                        is_active
                            ? "ACTIVATE_SUPPLIER"
                            : "DEACTIVATE_SUPPLIER",
                        "supplier",
                        id,
                        { before, after }
                    );

                    return after;
                }
            );

            res.json({
                status: "success",
                message: is_active
                    ? "Supplier activated successfully."
                    : "Supplier deactivated successfully.",
                data: supplier
            });
        })
    );

    return router;
};
