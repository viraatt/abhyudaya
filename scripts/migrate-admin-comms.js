/* global process */
/**
 * Idempotent Database Migration: Admin Live Presence & Team Chat
 * ------------------------------------------------------------------
 * Scans Firestore `users` + Firebase Auth for verified administrators
 * (`super_admin`, `event_admin`, `blog_admin`), excludes `alumni` and
 * non-admin accounts, initializes `admin_presence/{uid}`, and creates/syncs
 * the common `admin_conversations/team_general` group conversation.
 *
 * Usage:
 *   node scripts/migrate-admin-comms.js
 */
import "dotenv/config";
import { getAuth } from "firebase-admin/auth";
import { getFirebaseAdmin } from "../server/time-capsule/utils.js";
import {
  loadVerifiedAdminDirectory,
  syncAdminPresenceAndGroup,
  TEAM_GROUP_ID,
} from "../server/admin/team-comms.js";

async function runMigration() {
  console.log("[migrate-admin-comms] Initializing Firebase Admin SDK...");
  const { admin, db } = getFirebaseAdmin();
  const auth = getAuth(admin);

  console.log("[migrate-admin-comms] Scanning verified admin accounts...");
  const admins = await loadVerifiedAdminDirectory(db, auth);

  if (admins.length === 0) {
    console.warn("[migrate-admin-comms] No verified admin accounts found in Firestore `users`.");
    process.exit(0);
  }

  console.log(`[migrate-admin-comms] Found ${admins.length} verified admin account(s):`);
  admins.forEach((a, idx) => {
    console.log(`  ${idx + 1}. ${a.name} (${a.email || a.uid}) — role: ${a.role}`);
  });

  await syncAdminPresenceAndGroup(db, admins);

  console.log(
    `[migrate-admin-comms] Synced ${admins.length} admin_presence doc(s) and group conversation '${TEAM_GROUP_ID}'.`
  );
  console.log("[migrate-admin-comms] Migration complete.");
  process.exit(0);
}

runMigration().catch((err) => {
  console.error("[migrate-admin-comms] Migration failed:", err);
  process.exit(1);
});
