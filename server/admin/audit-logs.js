import { FieldValue } from "firebase-admin/firestore";
import { checkRateLimit } from "../time-capsule/utils.js";
import { verifyAdminCommsCaller } from "./team-comms.js";

const SENSITIVE_KEY_PATTERN =
  /password|passwd|secret|token|apikey|api_key|privatekey|private_key|authorization|cookie|credential/i;

/**
 * Recursively redacts sensitive fields and truncates oversized strings/arrays
 * so secrets are never persisted in audit logs.
 */
export function sanitizeAuditPayload(value, depth = 0) {
  if (value === null || value === undefined) return null;
  if (depth > 4) return "[Truncated]";

  if (typeof value === "string") {
    return value.length > 1500 ? `${value.slice(0, 1500)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value.toDate === "function") {
    try {
      return value.toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeAuditPayload(item, depth + 1));
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else if (v !== undefined) {
        out[k] = sanitizeAuditPayload(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Server-side API for Admin Activity & Audit Logs (/api/admin/audit-logs).
 * - GET: Paginated & filtered audit logs (verified admins only).
 * - POST: Append-only audit log creation (acting admin derived from server token).
 */
export default async function handler(req, res) {
  const ip =
    req.headers["x-forwarded-for"] ||
    req.headers["x-real-ip"] ||
    req.socket?.remoteAddress ||
    "unknown";

  if (!checkRateLimit(`audit_logs_${ip}`, 180, 60000)) {
    return res.status(429).json({
      success: false,
      error: "Too many audit log requests. Please slow down.",
    });
  }

  const authResult = await verifyAdminCommsCaller(req);
  if (!authResult.authorized) {
    return res.status(authResult.status || 401).json({
      success: false,
      error: authResult.error || "Unauthorized.",
    });
  }

  const { db, caller } = authResult;
  const method = (req.method || "GET").toUpperCase();

  // ── GET: Fetch paginated / filtered audit logs ──
  if (method === "GET") {
    try {
      const q = req.query || {};
      const limitCount = Math.min(Math.max(Number(q.limit) || 25, 1), 100);
      const cursorMs = Number(q.cursorMs) || 0;
      const filterAdminUid = String(q.adminUid || "").trim();
      const filterModule = String(q.module || "").trim();
      const filterAction = String(q.action || "").trim();
      const startMs = q.startDate ? Date.parse(`${q.startDate}T00:00:00`) : 0;
      const endMs = q.endDate ? Date.parse(`${q.endDate}T23:59:59.999`) : 0;
      const search = String(q.search || "").trim().toLowerCase();

      let ref = db.collection("audit_logs").orderBy("createdAtMs", "desc");
      if (filterAdminUid) ref = ref.where("adminUid", "==", filterAdminUid);
      if (filterModule) ref = ref.where("module", "==", filterModule);
      if (filterAction) ref = ref.where("action", "==", filterAction);
      if (cursorMs > 0) ref = ref.where("createdAtMs", "<", cursorMs);

      const snap = await ref.limit(200).get();
      const filtered = [];

      for (const docSnap of snap.docs) {
        const d = docSnap.data() || {};
        const tsMs =
          typeof d.createdAtMs === "number"
            ? d.createdAtMs
            : d.timestamp?.toMillis?.() || 0;

        if (startMs && tsMs < startMs) continue;
        if (endMs && tsMs > endMs) continue;

        if (search) {
          const hay = [
            d.adminName,
            d.adminEmail,
            d.module,
            d.action,
            d.recordId,
            d.recordTitle,
            d.description,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!hay.includes(search)) continue;
        }

        filtered.push({
          id: docSnap.id,
          ...d,
          createdAtMs: tsMs,
        });
        if (filtered.length >= limitCount) break;
      }

      const nextCursorMs =
        filtered.length === limitCount
          ? filtered[filtered.length - 1].createdAtMs
          : null;

      return res.status(200).json({
        success: true,
        logs: filtered,
        nextCursorMs,
      });
    } catch (err) {
      console.error("[admin/audit-logs] GET error:", err);
      return res.status(500).json({
        success: false,
        error: "Failed to load audit logs.",
      });
    }
  }

  // ── POST: Append-only audit log entry ──
  if (method === "POST") {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const action = String(body.action || "").trim().toUpperCase().slice(0, 60);
    const moduleName = String(body.module || "general").trim().toLowerCase().slice(0, 60);

    if (!action) {
      return res.status(400).json({
        success: false,
        error: "Audit action is required.",
      });
    }

    try {
      const now = Date.now();
      const entry = {
        // Acting admin derived strictly from verified server-side session
        adminUid: caller.uid,
        adminName: caller.name,
        adminEmail: caller.email || "",
        adminRole: caller.role,
        adminPhoto: caller.photoURL || null,
        action,
        module: moduleName,
        recordId: body.recordId ? String(body.recordId).slice(0, 160) : null,
        recordTitle: body.recordTitle ? String(body.recordTitle).slice(0, 240) : null,
        description: String(body.description || `${action} in ${moduleName}`).slice(0, 600),
        previousValue: sanitizeAuditPayload(body.previousValue),
        newValue: sanitizeAuditPayload(body.newValue),
        status: body.status === "failed" ? "failed" : "success",
        errorMessage: body.errorMessage ? String(body.errorMessage).slice(0, 400) : null,
        createdAtMs: now,
        timestamp: FieldValue.serverTimestamp(),
      };

      const docRef = await db.collection("audit_logs").add(entry);
      return res.status(201).json({
        success: true,
        id: docRef.id,
        createdAtMs: now,
      });
    } catch (err) {
      console.error("[admin/audit-logs] POST error:", err);
      return res.status(500).json({
        success: false,
        error: "Failed to record audit log.",
      });
    }
  }

  return res.status(405).json({
    success: false,
    error: "Method not allowed. Audit logs are strictly append-only.",
  });
}
