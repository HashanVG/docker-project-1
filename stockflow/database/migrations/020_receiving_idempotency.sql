BEGIN;

CREATE TABLE IF NOT EXISTS purchase_receipt_requests (

    id BIGSERIAL PRIMARY KEY,

    idempotency_key UUID NOT NULL UNIQUE,

    order_id INTEGER NOT NULL
        REFERENCES purchase_orders(id)
        ON DELETE RESTRICT,

    user_id INTEGER
        REFERENCES users(id)
        ON DELETE SET NULL,

    request_hash VARCHAR(64) NOT NULL,

    response_data JSONB,

    response_status INTEGER,

    created_at TIMESTAMPTZ
        NOT NULL DEFAULT NOW(),

    completed_at TIMESTAMPTZ,

    CHECK (
        (
            completed_at IS NULL
            AND response_data IS NULL
            AND response_status IS NULL
        )
        OR
        (
            completed_at IS NOT NULL
            AND response_data IS NOT NULL
            AND response_status IS NOT NULL
        )
    )
);

CREATE INDEX IF NOT EXISTS
    idx_receipt_requests_order

ON purchase_receipt_requests(order_id);

CREATE INDEX IF NOT EXISTS
    idx_receipt_requests_created

ON purchase_receipt_requests(created_at DESC);

COMMIT;