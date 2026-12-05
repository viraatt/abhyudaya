/* global process */
/**
 * Idempotent Database Migration: Admin Activity & Audit Logs
 * ------------------------------------------------------------------
 * Backfills `createdAtMs`, `module`, and `status` on any legacy `audit_logs`
 * documents so real-time queries and filters work uniformly.
 *
 * Usage:
 *   node scripts/migrate-audit-logs.js
 */
import "dotenv/config";
import { getFirebaseAdmin } from "../server/time-capsule/utils.js";

async function migrateAuditLogs() {
  console.log("[migrate-audit-logs] Initializing Firebase Admin SDK...");
  const { db } = getFirebaseAdmin();

  const snap = await db.collection("audit_logs").get();
  console.log(`[migrate-audit-logs] Found ${snap.size} existing audit_logs document(s).`);

  let updated = 0;
  const batch = db.batch();

  for (const docSnap of snap.docs) {
    const d = docSnap.data() || {};
    const patch = {};

    if (typeof d.createdAtMs !== "number") {
      patch.createdAtMs = d.timestamp?.toMillis?.() || Date.now();
    }
    if (!d.module) {
      patch.module = d.capsuleId ? "time_capsules" : "general";
    }
    if (!d.status) {
      patch.status = "success";
    }

    if (Object.keys(patch).length > 0) {
      batch.update(docSnap.ref, patch);
      updated++;
    }
  }

  if (updated > 0) {
    await batch.commit();
  }

  console.log(`[migrate-audit-logs] Backfilled ${updated} document(s). Migration complete.`);
  process.exit(0);
}

migrateAuditLogs().catch((err) => {
  console.error("[migrate-audit-logs] Migration failed:", err);
  process.exit(1);
});
