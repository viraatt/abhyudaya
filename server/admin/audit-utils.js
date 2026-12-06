const SENSITIVE_KEY_PATTERN =
  /password|passwd|secret|token|apikey|api_key|privatekey|private_key|authorization|cookie|credential/i;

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
    return value.toDate().toISOString();
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeAuditPayload(item, depth + 1));
  }
  if (typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = "[REDACTED]";
      } else if (item !== undefined) {
        out[key] = sanitizeAuditPayload(item, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export async function appendAuditEntry(db, entry) {
  try {
    return await db.collection("audit_logs").add(entry);
  } catch (error) {
    console.error("[audit_logs] Failed to write audit log:", error);
    const auditError = new Error("The audit log write failed.", { cause: error });
    auditError.code = "AUDIT_WRITE_FAILED";
    throw auditError;
  }
}
