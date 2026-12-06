import {
  collection,
  query,
  where,
  orderBy,
  limitToLast,
  onSnapshot,
} from "firebase/firestore";
import {
  ref,
  uploadBytesResumable,
  getDownloadURL,
} from "firebase/storage";
import { auth, db, storage } from "../Firebase/firebase";
import { normalizeRole, ROLES } from "../Admin/config/roles";
import { uploadToCloudinary } from "../utils/cloudinary";

export const PRESENCE_TTL_MS = 65_000;
export const HEARTBEAT_INTERVAL_MS = 25_000;
export const TEAM_GROUP_ID = "team_general";
export const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

export function isCancellationError(err) {
  return (
    err?.name === "AbortError" ||
    err?.code === "cancelled" ||
    /\babort(?:ed)?\b/i.test(String(err?.message || ""))
  );
}

export const ADMIN_COMMS_ROLES = [
  ROLES.SUPER_ADMIN,
  ROLES.EVENT_ADMIN,
  ROLES.BLOG_ADMIN,
];

const TAB_SESSION_STORAGE_KEY = "abhyudaya_admin_tab_session_id";

export function isCoreAdminRole(role) {
  const normalized = normalizeRole(role);
  return ADMIN_COMMS_ROLES.includes(normalized);
}

export function getRoleDisplayName(role) {
  const normalized = normalizeRole(role);
  if (normalized === ROLES.SUPER_ADMIN) return "Super Admin";
  if (normalized === ROLES.EVENT_ADMIN) return "Event Admin";
  if (normalized === ROLES.BLOG_ADMIN) return "Blog Admin";
  return "Administrator";
}

export function getTabSessionId() {
  if (typeof window === "undefined") return "ssr";
  try {
    let existing = window.sessionStorage.getItem(TAB_SESSION_STORAGE_KEY);
    if (!existing) {
      const rand =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      existing = `tab_${rand.replace(/[^a-zA-Z0-9_-]/g, "")}`;
      window.sessionStorage.setItem(TAB_SESSION_STORAGE_KEY, existing);
    }
    return existing;
  } catch {
    return `tab_${Date.now()}`;
  }
}

export function getDeviceLabel() {
  if (typeof navigator === "undefined") return "Web";
  const ua = navigator.userAgent || "";
  if (/Mobi|Android|iPhone|iPad/i.test(ua)) return "Mobile Web";
  return "Desktop Web";
}

export function toMillisSafe(val) {
  if (!val) return 0;
  if (typeof val === "number") return val;
  if (typeof val.toMillis === "function") return val.toMillis();
  if (typeof val.seconds === "number") return val.seconds * 1000;
  const parsed = Date.parse(val);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Evaluates whether an admin has at least one active (non-expired) session.
 * Prevents multi-tab double counting and handles abrupt disconnects via TTL.
 */
export function evaluatePresenceStatus(presenceDoc, nowMs = Date.now()) {
  const sessions =
    presenceDoc?.sessions && typeof presenceDoc.sessions === "object"
      ? presenceDoc.sessions
      : {};
  let activeSessions = 0;
  let latestPingAt = 0;

  for (const session of Object.values(sessions)) {
    if (!session || typeof session.lastPingAt !== "number") continue;
    if (session.lastPingAt > latestPingAt) {
      latestPingAt = session.lastPingAt;
    }
    if (nowMs - session.lastPingAt <= PRESENCE_TTL_MS) {
      activeSessions += 1;
    }
  }

  const lastSeenMs = Math.max(toMillisSafe(presenceDoc?.lastSeenAt), latestPingAt);
  return {
    online: activeSessions > 0,
    activeSessions,
    lastSeenMs,
  };
}

export function formatLastSeen(lastSeenMs, nowMs = Date.now()) {
  if (!lastSeenMs) return "No recent activity";
  const diffMs = Math.max(0, nowMs - lastSeenMs);
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const date = new Date(lastSeenMs);
  const nowDate = new Date(nowMs);
  const yesterday = new Date(nowDate);
  yesterday.setDate(nowDate.getDate() - 1);

  const timeStr = date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  if (
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()
  ) {
    return `Yesterday, ${timeStr}`;
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatMessageTime(ms) {
  if (!ms) return "";
  const date = new Date(ms);
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDaySeparator(ms, nowMs = Date.now()) {
  if (!ms) return "";
  const date = new Date(ms);
  const nowDate = new Date(nowMs);
  const yesterday = new Date(nowDate);
  yesterday.setDate(nowDate.getDate() - 1);

  const isSameDay = (a, b) =>
    a.getDate() === b.getDate() &&
    a.getMonth() === b.getMonth() &&
    a.getFullYear() === b.getFullYear();

  if (isSameDay(date, nowDate)) return "Today";
  if (isSameDay(date, yesterday)) return "Yesterday";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

async function getBearerHeaders(includeJson = true) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("Not authenticated.");
  }
  const token = await user.getIdToken();
  const headers = {
    Authorization: `Bearer ${token}`,
  };
  if (includeJson) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}

async function apiRequest(method, payload = null) {
  const headers = await getBearerHeaders(method !== "GET");
  const options = { method, headers };
  if (payload && method !== "GET") {
    options.body = JSON.stringify(payload);
  }
  const url = method === "GET" ? "/api/admin/team-comms?action=bootstrap" : "/api/admin/team-comms";
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data;
}

export function bootstrapAdminComms() {
  return apiRequest("GET");
}

export function sendPresenceHeartbeat(sessionId, deviceLabel = getDeviceLabel()) {
  return apiRequest("POST", {
    action: "heartbeat",
    sessionId,
    deviceLabel,
  });
}

export async function sendPresenceOfflineKeepalive(sessionId) {
  const user = auth.currentUser;
  if (!user || !sessionId) return;
  try {
    const token = await user.getIdToken();
    fetch("/api/admin/team-comms", {
      method: "POST",
      keepalive: true,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "offline",
        sessionId,
      }),
    }).catch(() => {});
  } catch {
    // ignore unload race
  }
}

export function openDirectConversation(targetUid) {
  return apiRequest("POST", {
    action: "open_dm",
    targetUid,
  });
}

export function sendAdminMessage(conversationId, { text = "", attachment = null }) {
  return apiRequest("POST", {
    action: "send_message",
    conversationId,
    text,
    attachment,
  });
}

export function markConversationRead(conversationId) {
  return apiRequest("POST", {
    action: "mark_read",
    conversationId,
  });
}

export function setTypingIndicator(conversationId, isTyping) {
  return apiRequest("POST", {
    action: "typing",
    conversationId,
    isTyping: Boolean(isTyping),
  });
}

/**
 * Real-time listener for all verified administrators' presence documents.
 */
export function subscribeAdminPresence(onUpdate, onError) {
  const q = collection(db, "admin_presence");
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          uid: d.id,
          ...d.data(),
        }))
        .filter((item) => isCoreAdminRole(item.role));
      onUpdate(items);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Real-time listener for conversations belonging to the current admin.
 */
export function subscribeAdminConversations(uid, onUpdate, onError) {
  if (!uid) return () => {};
  const q = query(
    collection(db, "admin_conversations"),
    where("participantIds", "array-contains", uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
      list.sort(
        (a, b) => toMillisSafe(b.lastMessageAt) - toMillisSafe(a.lastMessageAt)
      );
      onUpdate(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Real-time listener for messages inside a single conversation.
 */
export function subscribeConversationMessages(conversationId, onUpdate, onError) {
  if (!conversationId) return () => {};
  const q = query(
    collection(db, "admin_conversations", conversationId, "messages"),
    orderBy("createdAtMs", "asc"),
    limitToLast(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const msgs = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
      onUpdate(msgs);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

const ALLOWED_ATTACHMENT_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/x-zip-compressed",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

/**
 * Uploads an image or file attachment for an admin conversation.
 * Uses Firebase Storage (private rule-protected path) with Cloudinary fallback for images.
 */
export async function uploadChatAttachment(conversationId, file, onProgress) {
  if (!file) throw new Error("No file selected.");
  if (!conversationId) throw new Error("Conversation ID is required.");
  if (file.size > MAX_CHAT_ATTACHMENT_BYTES) {
    throw new Error("Attachment exceeds the 10 MB size limit.");
  }

  const isImage = file.type.startsWith("image/");
  if (!isImage && file.type && !ALLOWED_ATTACHMENT_TYPES.has(file.type)) {
    throw new Error(
      "Unsupported file type. Allowed: Images, PDF, DOC/DOCX, XLS/XLSX, CSV, TXT, ZIP."
    );
  }

  const cleanName = (file.name || "attachment").replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = `admin_chat_attachments/${conversationId}/${Date.now()}_${cleanName}`;
  const storageRef = ref(storage, storagePath);

  try {
    const url = await new Promise((resolve, reject) => {
      const task = uploadBytesResumable(storageRef, file, {
        contentType: file.type || "application/octet-stream",
      });
      task.on(
        "state_changed",
        (snap) => {
          if (onProgress && snap.totalBytes > 0) {
            onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
          }
        },
        (err) => reject(err),
        async () => {
          try {
            const downloadUrl = await getDownloadURL(task.snapshot.ref);
            resolve(downloadUrl);
          } catch (e) {
            reject(e);
          }
        }
      );
    });

    return {
      url,
      name: file.name || cleanName,
      mimeType: file.type || "application/octet-stream",
      size: file.size || 0,
      kind: isImage ? "image" : "file",
    };
  } catch (storageErr) {
    if (isImage) {
      const cloudRes = await uploadToCloudinary(file, onProgress);
      return {
        url: cloudRes.secure_url,
        name: file.name || cleanName,
        mimeType: file.type || "image/png",
        size: file.size || 0,
        kind: "image",
      };
    }
    throw new Error(
      storageErr?.message || "Failed to upload file attachment. Please try again."
    );
  }
}
