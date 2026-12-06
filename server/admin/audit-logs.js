import { checkRateLimit } from "../time-capsule/utils.js";
import { verifyAdminCommsCaller } from "./team-comms.js";
import { sanitizeAuditPayload } from "./audit-utils.js";

export { sanitizeAuditPayload };

/**
 * Server-side API for Admin Activity & Audit Logs (/api/admin/audit-logs).
 * - GET: Paginated & filtered audit logs (verified admins only).
 * - POST: Disabled. Audit entries are written only by trusted server operations.
 */
export default async function handler(req, res) {
  const ip =
    req.headers["x-forwarded-for"] ||
    req.headers["x-real-ip"] ||
    req.socket?.remoteAddress ||
    "unknown";

  if (!checkRateLimit(`audit_logs_${ip}`, 180, 60000).allowed) {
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

  const { db } = authResult;
  const method = (req.method || "GET").toUpperCase();

  if (method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Audit entries can only be created by trusted server operations.",
    });
  }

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
