/* global process */
import assert from "node:assert";
import handler, { sanitizeAuditPayload } from "../server/admin/audit-logs.js";

let passed = 0;
let failed = 0;

function pass(name) {
  console.log(`  PASS: ${name}`);
  passed++;
}

function fail(name, err) {
  console.error(`  FAIL: ${name}`);
  console.error(`        ${err?.message || err}`);
  failed++;
}

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    data: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.data = payload;
      return this;
    },
    setHeader(k, v) {
      this.headers[k] = v;
      return this;
    },
  };
}

async function runTests() {
  console.log("=========================================================");
  console.log("  ABHYUDAYA ADMIN AUDIT LOGS — VERIFICATION SUITE        ");
  console.log("=========================================================\n");

  // 1. Server Auth Gate
  try {
    const res = createMockRes();
    await handler({ method: "GET", headers: {}, socket: {} }, res);
    assert.strictEqual(res.statusCode, 401);
    pass("Unauthenticated GET /api/admin/audit-logs rejected with 401");
  } catch (err) {
    fail("Unauthenticated GET rejected with 401", err);
  }

  try {
    const res = createMockRes();
    await handler(
      {
        method: "POST",
        headers: { authorization: "Bearer invalid.token.here" },
        body: { action: "CREATE", module: "events" },
        socket: {},
      },
      res
    );
    assert.strictEqual(res.statusCode, 401);
    pass("Forged Bearer POST /api/admin/audit-logs rejected with 401");
  } catch (err) {
    fail("Forged Bearer POST rejected with 401", err);
  }

  // 2. Secret & Credential Redaction
  try {
    const sanitized = sanitizeAuditPayload({
      name: "Test Admin",
      password: "super-secret-password",
      nested: {
        apiKey: "AIza-secret",
        idToken: "eyJ-secret",
        role: "super_admin",
      },
    });
    assert.strictEqual(sanitized.name, "Test Admin");
    assert.strictEqual(sanitized.password, "[REDACTED]");
    assert.strictEqual(sanitized.nested.apiKey, "[REDACTED]");
    assert.strictEqual(sanitized.nested.idToken, "[REDACTED]");
    assert.strictEqual(sanitized.nested.role, "super_admin");
    pass("Sensitive fields (password, apiKey, idToken) are recursively redacted");
  } catch (err) {
    fail("Sensitive fields redaction", err);
  }

  // 3. Nested array & Date sanitization
  try {
    const now = new Date("2026-12-05T10:00:00.000Z");
    const out = sanitizeAuditPayload({
      createdAt: now,
      items: [{ secret: "abc", title: "Event A" }],
    });
    assert.strictEqual(out.createdAt, "2026-12-05T10:00:00.000Z");
    assert.strictEqual(out.items[0].secret, "[REDACTED]");
    assert.strictEqual(out.items[0].title, "Event A");
    pass("Nested arrays and Date values sanitize cleanly without leaking secrets");
  } catch (err) {
    fail("Nested arrays and Date sanitization", err);
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
  process.exit(0);
}

runTests().catch((err) => {
  console.error("Test suite fatal error:", err);
  process.exit(1);
});
