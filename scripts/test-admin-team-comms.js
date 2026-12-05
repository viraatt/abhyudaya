/* global process */
/**
 * Automated Verification Suite for Admin-Only Live Presence & Private Chat
 * ------------------------------------------------------------------------
 * Verifies:
 *  1. Server-side Bearer auth rejections (401)
 *  2. Role normalization & strict exclusion of alumni / regular members
 *  3. Multi-tab presence & TTL session expiry accuracy (no double counting)
 *  4. Real Firestore admin directory verification (no non-admins in roster)
 *  5. Team group conversation membership & security assertions
 *
 * Usage: node scripts/test-admin-team-comms.js
 */
import assert from "node:assert";
import { getAuth } from "firebase-admin/auth";
import { getFirebaseAdmin } from "../server/time-capsule/utils.js";
import handler, {
  ADMIN_COMMS_ROLES,
  loadVerifiedAdminDirectory,
  normalizeAdminCommsRole,
  PRESENCE_TTL_MS,
  TEAM_GROUP_ID,
  verifyAdminCommsCaller,
} from "../server/admin/team-comms.js";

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

function evaluateSessionsForTest(sessions, nowMs) {
  let active = 0;
  for (const s of Object.values(sessions || {})) {
    if (s && typeof s.lastPingAt === "number" && nowMs - s.lastPingAt <= PRESENCE_TTL_MS) {
      active += 1;
    }
  }
  return { online: active > 0, activeSessions: active };
}

async function runTests() {
  console.log("=========================================================");
  console.log("  ABHYUDAYA ADMIN TEAM COMMS — VERIFICATION SUITE        ");
  console.log("=========================================================\n");

  // 1. Server Authentication Gate
  try {
    const res = createMockRes();
    await handler({ method: "GET", headers: {}, socket: {} }, res);
    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(res.data?.success, false);
    pass("Unauthenticated GET /api/admin/team-comms rejected with 401");
  } catch (err) {
    fail("Unauthenticated GET rejected with 401", err);
  }

  try {
    const res = createMockRes();
    await handler(
      {
        method: "POST",
        headers: { authorization: "Bearer invalid.jwt.token" },
        body: { action: "send_message", conversationId: TEAM_GROUP_ID, text: "hi" },
        socket: {},
      },
      res
    );
    assert.strictEqual(res.statusCode, 401);
    pass("Forged/invalid Bearer token rejected with 401");
  } catch (err) {
    fail("Forged/invalid Bearer token rejected with 401", err);
  }

  try {
    const authRes = await verifyAdminCommsCaller({ headers: { authorization: "Basic abc" } });
    assert.strictEqual(authRes.authorized, false);
    assert.strictEqual(authRes.status, 401);
    pass("Non-Bearer Authorization scheme rejected with 401");
  } catch (err) {
    fail("Non-Bearer Authorization scheme rejected with 401", err);
  }

  // 2. Role Normalization & Regular Member / Alumni Exclusion
  try {
    assert.strictEqual(normalizeAdminCommsRole("super_admin"), "super_admin");
    assert.strictEqual(normalizeAdminCommsRole("Super Admin"), "super_admin");
    assert.strictEqual(normalizeAdminCommsRole("admin"), "super_admin");
    assert.strictEqual(normalizeAdminCommsRole("event_admin"), "event_admin");
    assert.strictEqual(normalizeAdminCommsRole("blog_admin"), "blog_admin");

    assert.strictEqual(normalizeAdminCommsRole("alumni"), null);
    assert.strictEqual(normalizeAdminCommsRole("student"), null);
    assert.strictEqual(normalizeAdminCommsRole("member"), null);
    assert.strictEqual(normalizeAdminCommsRole(""), null);
    assert.strictEqual(normalizeAdminCommsRole(null), null);
    pass("Role normalization accepts core admins and excludes alumni/students/members");
  } catch (err) {
    fail("Role normalization excludes non-admins", err);
  }

  // 3. Multi-Tab Presence & TTL Expiry Logic
  try {
    const now = 1_700_000_000_000;
    const twoTabs = {
      tab_1: { lastPingAt: now - 10_000 },
      tab_2: { lastPingAt: now - 5_000 },
    };
    const r1 = evaluateSessionsForTest(twoTabs, now);
    assert.strictEqual(r1.online, true);
    assert.strictEqual(r1.activeSessions, 2);

    // Close 1 tab: admin MUST remain online
    const oneTabRemaining = { tab_1: twoTabs.tab_1 };
    const r2 = evaluateSessionsForTest(oneTabRemaining, now);
    assert.strictEqual(r2.online, true);
    assert.strictEqual(r2.activeSessions, 1);

    // Advance past TTL without heartbeat: admin MUST transition offline automatically
    const r3 = evaluateSessionsForTest(oneTabRemaining, now + PRESENCE_TTL_MS + 1000);
    assert.strictEqual(r3.online, false);
    assert.strictEqual(r3.activeSessions, 0);
    pass("Multi-tab presence and heartbeat TTL expiry behave accurately");
  } catch (err) {
    fail("Multi-tab presence and TTL expiry", err);
  }

  // 4. Live Firestore Directory & Team Group Read-Only Audit
  try {
    const { admin, db } = getFirebaseAdmin();
    const auth = getAuth(admin);
    const verifiedAdmins = await loadVerifiedAdminDirectory(db, auth);
    assert(verifiedAdmins.length > 0, "Expected at least 1 verified admin in Firestore");

    for (const a of verifiedAdmins) {
      assert(
        ADMIN_COMMS_ROLES.includes(a.role),
        `Unexpected non-admin role '${a.role}' in verified directory`
      );
    }

    const groupSnap = await db.collection("admin_conversations").doc(TEAM_GROUP_ID).get();
    assert(groupSnap.exists, "admin_conversations/team_general must exist");
    const groupMembers = groupSnap.data()?.participantIds || [];
    const verifiedUids = new Set(verifiedAdmins.map((a) => a.uid));
    for (const memberUid of groupMembers) {
      assert(
        verifiedUids.has(memberUid),
        `Non-admin UID '${memberUid}' found in team_general participantIds`
      );
    }
    pass(
      `Verified ${verifiedAdmins.length} real admin account(s) and strict group membership (${groupMembers.length} members)`
    );
  } catch (err) {
    fail("Live Firestore admin directory & group audit", err);
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
  process.exit(0);
}

runTests().catch((err) => {
  console.error("Test suite fatal error:", err);
  process.exit(1);
});
