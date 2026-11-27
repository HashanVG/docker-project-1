const { test } = require("node:test");
const assert = require("node:assert/strict");

const BASE_URL = process.env.TEST_BASE_URL || "http://nginx";

async function request(path, options = {}) {
    return fetch(`${BASE_URL}${path}`, {
        ...options,
        redirect: "manual",
        signal: AbortSignal.timeout(15000)
    });
}

async function checkStatus(path, expectedStatus) {
    const response = await request(path);

    assert.equal(
        response.status,
        expectedStatus,
        `${path}: expected ${expectedStatus}, received ${response.status}`
    );
}

// ==========================================
// INFRASTRUCTURE TESTS
// ==========================================

test("01 - Backend API is accessible", async () => {
    const response = await request("/api/health");
    assert.equal(response.status, 200);

    const data = await response.json();
    assert.ok(data && typeof data === "object");
});

test("02 - PostgreSQL health endpoint", async () => {
    await checkStatus("/api/db-health", 200);
});

test("03 - Redis health endpoint", async () => {
    await checkStatus("/api/redis-health", 200);
});

test("04 - Frontend login page", async () => {
    const response = await request("/login");

    assert.equal(response.status, 200);
    assert.match(
        response.headers.get("content-type") || "",
        /text\/html/
    );
});

// ==========================================
// AUTHENTICATION TESTS
// ==========================================

test("05 - Unauthenticated session is rejected", async () => {
    await checkStatus("/api/auth/me", 401);
});

test("06 - Invalid login is rejected", async () => {
    const response = await request("/api/auth/login", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            email: "invalid-test-user@example.invalid",
            password: "InvalidTestPassword123!"
        })
    });

    assert.equal(response.status, 401);
});

// ==========================================
// PROTECTED API TESTS
// ==========================================

const protectedEndpoints = [
    ["Products", "/api/products"],
    ["Categories", "/api/categories"],
    ["Dashboard", "/api/dashboard"],
    ["Analytics", "/api/analytics"],
    ["Stock movements", "/api/stock-movements"],
    ["Suppliers", "/api/suppliers"],
    ["Purchase orders", "/api/purchase-orders"],
    ["Procurement analytics", "/api/procurement-analytics"],
    ["User management", "/api/users"],
    ["Audit logs", "/api/audit-logs"]
];

protectedEndpoints.forEach(([name, path], index) => {
    test(`${String(index + 7).padStart(2, "0")} - ${name} requires authentication`, async () => {
        await checkStatus(path, 401);
    });
});