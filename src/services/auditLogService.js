import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from "firebase/firestore";
import { auth, db } from "../Firebase/firebase";
import { isCoreAdminRole } from "./adminCommsService";

const SENSITIVE_KEY_PATTERN =
  /password|passwd|secret|token|apikey|api_key|privatekey|private_key|authorization|cookie|credential/i;

export const AUDIT_MODULES = [
  { id: "auth", label: "Authentication" },
  { id: "events", label: "Events" },
  { id: "blogs", label: "Blogs" },
  { id: "announcements", label: "Announcements" },
  { id: "polls", label: "Polls" },
  { id: "users", label: "Users & Roles" },
  { id: "team", label: "Team & Content" },
  { id: "gallery", label: "Gallery & Media" },
  { id: "certificates", label: "Certificates" },
  { id: "notifications", label: "Notifications" },
  { id: "time_capsules", label: "Time Capsules" },
];

export const AUDIT_ACTIONS = [
  "CREATE",
  "UPDATE",
  "DELETE",
  "PUBLISH",
  "CLOSE",
  "ARCHIVE",
  "ROLE_CHANGE",
  "LOGIN",
  "LOGOUT",
  "BULK_GENERATE",
  "BROADCAST",
];

export function sanitizeAuditValue(value, depth = 0) {
  if (value === null || value === undefined) return null;
  if (depth > 4) return "[Truncated]";
  if (typeof value === "string") {
    return value.length > 1200 ? `${value.slice(0, 1200)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value.toDate === "function") {
    try {
      return value.toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeAuditValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else if (v !== undefined) {
        out[k] = sanitizeAuditValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Extracts only the fields that actually changed between `beforeObj` and `afterObj`
 * for clean, readable before/after comparisons.
 */
export function extractChangedFields(beforeObj, afterObj) {
  if (!beforeObj || !afterObj || typeof beforeObj !== "object" || typeof afterObj !== "object") {
    return {
      previousValue: sanitizeAuditValue(beforeObj),
      newValue: sanitizeAuditValue(afterObj),
    };
  }

  const prev = {};
  const next = {};
  const keys = new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]);

  for (const key of keys) {
    if (key === "updatedAt" || key === "createdAt") continue;
    const a = sanitizeAuditValue(beforeObj[key]);
    const b = sanitizeAuditValue(afterObj[key]);
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      prev[key] = a;
      next[key] = b;
    }
  }

  return {
    previousValue: Object.keys(prev).length > 0 ? prev : null,
    newValue: Object.keys(next).length > 0 ? next : null,
  };
}

/**
 * Records an append-only admin audit log via the server-verified endpoint
 * `/api/admin/audit-logs`, with an authenticated Firestore fallback.
 */
export async function recordAuditLog({
  action,
  module,
  recordId = null,
  recordTitle = null,
  description = "",
  previousValue = null,
  newValue = null,
  status = "success",
  errorMessage = null,
  keepalive = false,
}) {
  const user = auth.currentUser;
  if (!user || !action || !module) return null;

  const cleanPrev = sanitizeAuditValue(previousValue);
  const cleanNext = sanitizeAuditValue(newValue);

  try {
    const token = await user.getIdToken();
    const res = await fetch("/api/admin/audit-logs", {
      method: "POST",
      keepalive: Boolean(keepalive),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action,
        module,
        recordId,
        recordTitle,
        description,
        previousValue: cleanPrev,
        newValue: cleanNext,
        status,
        errorMessage,
      }),
    });

    if (res.ok) {
      return await res.json().catch(() => ({ success: true }));
    }
    // If 403 (e.g. non-admin alumni), do not attempt fallback
    if (res.status === 403 || res.status === 401) {
      return null;
    }
    throw new Error(`Audit API returned ${res.status}`);
  } catch (apiErr) {
    if (keepalive) return null;
    try {
      const now = Date.now();
      const ref = await addDoc(collection(db, "audit_logs"), {
        adminUid: user.uid,
        adminName: user.displayName || (user.email ? user.email.split("@")[0] : "Admin"),
        adminEmail: user.email || "",
        adminRole: "admin",
        adminPhoto: user.photoURL || null,
        action: String(action).toUpperCase(),
        module: String(module).toLowerCase(),
        recordId: recordId ? String(recordId) : null,
        recordTitle: recordTitle ? String(recordTitle) : null,
        description: description || `${action} in ${module}`,
        previousValue: cleanPrev,
        newValue: cleanNext,
        status: status === "failed" ? "failed" : "success",
        errorMessage: errorMessage ? String(errorMessage) : null,
        createdAtMs: now,
        timestamp: serverTimestamp(),
      });
      return { success: true, id: ref.id, createdAtMs: now };
    } catch (fsErr) {
      console.error("[auditLogService] Failed to record audit log:", apiErr?.message, fsErr?.message);
      return null;
    }
  }
}

/**
 * Real-time subscription to the latest audit logs (newest first).
 */
export function subscribeAuditLogs({ limitCount = 50, onUpdate, onError } = {}) {
  const q = query(
    collection(db, "audit_logs"),
    orderBy("createdAtMs", "desc"),
    limit(limitCount)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          ...data,
          createdAtMs:
            typeof data.createdAtMs === "number"
              ? data.createdAtMs
              : data.timestamp?.toMillis?.() || 0,
        };
      });
      onUpdate?.(items);
    },
    (err) => {
      onError?.(err);
    }
  );
}

/**
 * Fetches paginated & filtered audit logs from the server API.
 */
export async function fetchAuditLogsPage({
  adminUid = "",
  module = "",
  action = "",
  startDate = "",
  endDate = "",
  search = "",
  cursorMs = 0,
  limitCount = 25,
} = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not authenticated.");

  const token = await user.getIdToken();
  const params = new URLSearchParams();
  if (adminUid) params.set("adminUid", adminUid);
  if (module) params.set("module", module);
  if (action) params.set("action", action);
  if (startDate) params.set("startDate", startDate);
  if (endDate) params.set("endDate", endDate);
  if (search) params.set("search", search);
  if (cursorMs) params.set("cursorMs", String(cursorMs));
  params.set("limit", String(limitCount));

  const res = await fetch(`/api/admin/audit-logs?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || `Failed to load audit logs (${res.status})`);
  }
  return data;
}

export function canAccessAuditLogs(role) {
  return isCoreAdminRole(role);
}
