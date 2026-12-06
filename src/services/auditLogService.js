import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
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
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = "[REDACTED]";
      } else if (item !== undefined) {
        out[key] = sanitizeAuditValue(item, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function extractChangedFields(beforeObj, afterObj) {
  if (!beforeObj || !afterObj || typeof beforeObj !== "object" || typeof afterObj !== "object") {
    return {
      previousValue: sanitizeAuditValue(beforeObj),
      newValue: sanitizeAuditValue(afterObj),
    };
  }

  const previous = {};
  const next = {};
  const keys = new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]);

  for (const key of keys) {
    if (key === "updatedAt" || key === "createdAt") continue;
    const before = sanitizeAuditValue(beforeObj[key]);
    const after = sanitizeAuditValue(afterObj[key]);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      previous[key] = before;
      next[key] = after;
    }
  }

  return {
    previousValue: Object.keys(previous).length > 0 ? previous : null,
    newValue: Object.keys(next).length > 0 ? next : null,
  };
}

export async function recordAuditLog({ action, module }) {
  console.warn(
    `[auditLogService] Ignored client-supplied ${String(action || "unknown")} audit event for ${String(module || "unknown")}; audit entries must originate from a trusted server operation.`
  );
  return null;
}

export function subscribeAuditLogs({ limitCount = 50, onUpdate, onError } = {}) {
  const auditQuery = query(
    collection(db, "audit_logs"),
    orderBy("createdAtMs", "desc"),
    limit(limitCount)
  );
  return onSnapshot(
    auditQuery,
    (snapshot) => {
      const items = snapshot.docs.map((document) => {
        const data = document.data() || {};
        return {
          id: document.id,
          ...data,
          createdAtMs:
            typeof data.createdAtMs === "number"
              ? data.createdAtMs
              : data.timestamp?.toMillis?.() || 0,
        };
      });
      onUpdate?.(items);
    },
    (error) => onError?.(error)
  );
}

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

  const response = await fetch(`/api/admin/audit-logs?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) {
    throw new Error(result.error || `Failed to load audit logs (${response.status}).`);
  }
  return result;
}

export function canAccessAuditLogs(role) {
  return isCoreAdminRole(role);
}
