
const express = require("express");
const pool = require("../db");

module.exports = function createProcurementAnalyticsRouter({
    requireAuth
}) {
    const router = express.Router();

    router.use(requireAuth);

    router.get("/", async (req, res) => {

        let client;

        try {

            client = await pool.connect();

            await client.query(
                "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
            );

            // ==========================================
            // 1. PROCUREMENT SUMMARY
            // ==========================================

            const summary = await client.query(`
                SELECT
                    COUNT(*)::INTEGER AS total_orders,

                    COUNT(*) FILTER (
                        WHERE status = 'DRAFT'
                    )::INTEGER AS draft_orders,

                    COUNT(*) FILTER (
                        WHERE status IN (
                            'ORDERED',
                            'PARTIALLY_RECEIVED'
                        )
                    )::INTEGER AS pending_orders,

                    COUNT(*) FILTER (
                        WHERE status = 'RECEIVED'
                    )::INTEGER AS completed_orders,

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
                        SELECT COUNT(*)::INTEGER
                        FROM suppliers
                        WHERE is_active = TRUE
                    ) AS active_suppliers

                FROM purchase_orders
            `);

            // ==========================================
            // 2. PURCHASE VALUES
            // ==========================================

            const values = await client.query(`
                SELECT
                    COALESCE(
                        SUM(poi.quantity * poi.unit_cost),
                        0
                    ) AS total_purchase_value,

                    COALESCE(
                        SUM(
                            poi.received_quantity *
                            poi.unit_cost
                        ),
                        0
                    ) AS received_value,

                    COALESCE(
                        SUM(
                            (
                                poi.quantity -
                                poi.received_quantity
                            ) * poi.unit_cost
                        ),
                        0
                    ) AS pending_value

                FROM purchase_order_items poi

                JOIN purchase_orders po
                    ON po.id = poi.order_id

                WHERE po.status IN (
                    'ORDERED',
                    'PARTIALLY_RECEIVED',
                    'RECEIVED'
                )
            `);

            // ==========================================
            // 3. MONTHLY PURCHASING TRENDS
            // ==========================================

            const monthlyTrends = await client.query(`
                WITH months AS (

                    SELECT generate_series(
                        date_trunc('month', CURRENT_DATE)
                            - INTERVAL '11 months',

                        date_trunc('month', CURRENT_DATE),

                        INTERVAL '1 month'
                    ) AS month

                ),

                ordered AS (

                    SELECT
                        date_trunc(
                            'month',
                            po.order_date
                        ) AS month,

                        SUM(
                            poi.quantity * poi.unit_cost
                        ) AS purchase_value

                    FROM purchase_orders po

                    JOIN purchase_order_items poi
                        ON poi.order_id = po.id

                    WHERE po.status IN (
                        'ORDERED',
                        'PARTIALLY_RECEIVED',
                        'RECEIVED'
                    )

                    GROUP BY 1
                ),

                received AS (

                    SELECT
                        date_trunc(
                            'month',
                            pr.received_at
                        ) AS month,

                        SUM(
                            pr.quantity * poi.unit_cost
                        ) AS received_value

                    FROM purchase_receipts pr

                    JOIN purchase_order_items poi
                        ON poi.id = pr.item_id

                    GROUP BY 1
                )

                SELECT
                    TO_CHAR(
                        months.month,
                        'Mon YYYY'
                    ) AS month,

                    COALESCE(
                        ordered.purchase_value,
                        0
                    ) AS purchase_value,

                    COALESCE(
                        received.received_value,
                        0
                    ) AS received_value

                FROM months

                LEFT JOIN ordered
                    ON ordered.month = months.month

                LEFT JOIN received
                    ON received.month = months.month

                ORDER BY months.month
            `);

            // ==========================================
            // 4. ORDER STATUS DISTRIBUTION
            // ==========================================

            const statusDistribution = await client.query(`
                SELECT
                    status,
                    COUNT(*)::INTEGER AS total

                FROM purchase_orders

                GROUP BY status

                ORDER BY total DESC
            `);

            // ==========================================
            // 5. SUPPLIER PERFORMANCE
            // ==========================================

            const supplierPerformance = await client.query(`
                WITH order_summary AS (

                    SELECT
                        po.id,
                        po.supplier_id,
                        po.status,

                        SUM(
                            poi.quantity
                        ) AS ordered_quantity,

                        SUM(
                            poi.received_quantity
                        ) AS received_quantity,

                        SUM(
                            poi.quantity * poi.unit_cost
                        ) AS purchase_value

                    FROM purchase_orders po

                    JOIN purchase_order_items poi
                        ON poi.order_id = po.id

                    WHERE po.status IN (
                        'ORDERED',
                        'PARTIALLY_RECEIVED',
                        'RECEIVED'
                    )

                    GROUP BY
                        po.id,
                        po.supplier_id,
                        po.status
                )

                SELECT
                    s.id,
                    s.name,
                    s.is_active,

                    COUNT(os.id)::INTEGER
                        AS total_orders,

                    COUNT(os.id) FILTER (
                        WHERE os.status = 'RECEIVED'
                    )::INTEGER AS completed_orders,

                    COALESCE(
                        SUM(os.purchase_value),
                        0
                    ) AS purchase_value,

                    COALESCE(
                        SUM(os.ordered_quantity),
                        0
                    ) AS ordered_quantity,

                    COALESCE(
                        SUM(os.received_quantity),
                        0
                    ) AS received_quantity,

                    ROUND(
                        100.0 *
                        SUM(os.received_quantity) /
                        NULLIF(
                            SUM(os.ordered_quantity),
                            0
                        ),
                        2
                    ) AS delivery_completion_rate

                FROM suppliers s

                LEFT JOIN order_summary os
                    ON os.supplier_id = s.id

                GROUP BY
                    s.id,
                    s.name,
                    s.is_active

                ORDER BY purchase_value DESC, s.id
            `);

            // ==========================================
            // 6. TOP PURCHASED PRODUCTS
            // ==========================================

            const topProducts = await client.query(`
                SELECT
                    p.id,
                    p.name,
                    p.sku,

                    SUM(
                        poi.quantity
                    ) AS ordered_quantity,

                    SUM(
                        poi.received_quantity
                    ) AS received_quantity,

                    SUM(
                        poi.quantity * poi.unit_cost
                    ) AS purchase_value

                FROM purchase_order_items poi

                JOIN products p
                    ON p.id = poi.product_id

                JOIN purchase_orders po
                    ON po.id = poi.order_id

                WHERE po.status IN (
                    'ORDERED',
                    'PARTIALLY_RECEIVED',
                    'RECEIVED'
                )

                GROUP BY
                    p.id,
                    p.name,
                    p.sku

                ORDER BY purchase_value DESC, p.id

                LIMIT 10
            `);

            // ==========================================
            // 7. OVERDUE PURCHASE ORDERS
            // ==========================================

            const overdueOrders = await client.query(`
                SELECT
                    po.id,
                    po.order_number,
                    s.name AS supplier_name,
                    po.order_date,
                    po.expected_date,
                    po.status,

                    CURRENT_DATE -
                        po.expected_date AS days_overdue,

                    SUM(
                        poi.quantity -
                        poi.received_quantity
                    ) AS remaining_quantity,

                    SUM(
                        (
                            poi.quantity -
                            poi.received_quantity
                        ) * poi.unit_cost
                    ) AS pending_value

                FROM purchase_orders po

                JOIN suppliers s
                    ON s.id = po.supplier_id

                JOIN purchase_order_items poi
                    ON poi.order_id = po.id

                WHERE po.status IN (
                    'ORDERED',
                    'PARTIALLY_RECEIVED'
                )

                AND po.expected_date < CURRENT_DATE

                GROUP BY po.id, s.name

                ORDER BY
                    days_overdue DESC,
                    po.id
            `);

            // ==========================================
            // 8. PENDING DELIVERIES
            // ==========================================

            const pendingDeliveries = await client.query(`
                SELECT
                    po.id,
                    po.order_number,
                    s.name AS supplier_name,
                    po.expected_date,
                    po.status,

                    SUM(
                        poi.quantity
                    ) AS ordered_quantity,

                    SUM(
                        poi.received_quantity
                    ) AS received_quantity,

                    SUM(
                        poi.quantity -
                        poi.received_quantity
                    ) AS remaining_quantity,

                    SUM(
                        (
                            poi.quantity -
                            poi.received_quantity
                        ) * poi.unit_cost
                    ) AS pending_value

                FROM purchase_orders po

                JOIN suppliers s
                    ON s.id = po.supplier_id

                JOIN purchase_order_items poi
                    ON poi.order_id = po.id

                WHERE po.status IN (
                    'ORDERED',
                    'PARTIALLY_RECEIVED'
                )

                GROUP BY po.id, s.name

                ORDER BY
                    po.expected_date ASC NULLS LAST,
                    po.id
            `);

            await client.query("COMMIT");

            res.json({
                status: "success",

                generated_at: new Date().toISOString(),

                data: {

                    summary: {
                        ...summary.rows[0],
                        ...values.rows[0]
                    },

                    monthly_trends:
                        monthlyTrends.rows,

                    status_distribution:
                        statusDistribution.rows,

                    supplier_performance:
                        supplierPerformance.rows,

                    top_products:
                        topProducts.rows,

                    overdue_orders:
                        overdueOrders.rows,

                    pending_deliveries:
                        pendingDeliveries.rows
                }
            });

        } catch (error) {

            if (client) {
                await client.query("ROLLBACK")
                    .catch(() => { });
            }

            console.error(
                "Procurement Analytics Error:",
                error
            );

            res.status(500).json({
                status: "error",
                error: "Failed to load procurement analytics."
            });

        } finally {

            if (client) {
                client.release();
            }
        }
    });

    return router;
};
