import { getAuth } from "firebase-admin/auth";
import { FieldValue } from "firebase-admin/firestore";
import { getFirebaseAdmin, checkRateLimit } from "../time-capsule/utils.js";

export const ADMIN_COMMS_ROLES = ["super_admin", "event_admin", "blog_admin"];
export const PRESENCE_TTL_MS = 65_000;
export const TEAM_GROUP_ID = "team_general";
const MAX_MESSAGE_LENGTH = 4000;
const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024; // 10 MB

/**
 * Normalizes stored Firestore role variations into canonical admin role identifiers.
 * Strictly returns null for non-admin roles (including 'alumni' and regular members).
 */
export function normalizeAdminCommsRole(rawRole) {
  if (!rawRole || typeof rawRole !== "string") return null;
  const clean = rawRole.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (clean === "superadmin" || clean === "super_admin" || clean === "admin") {
    return "super_admin";
  }
  if (clean === "blogadmin" || clean === "blog_admin") {
    return "blog_admin";
  }
  if (clean === "eventadmin" || clean === "event_admin") {
    return "event_admin";
  }
  return null;
}

/**
 * Verifies the Firebase ID token and ensures the caller is an authorized admin
 * in Firestore `users/{uid}` (never trusting client role claims).
 */
export async function verifyAdminCommsCaller(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    return {
      authorized: false,
      status: 401,
      error: "Unauthorized: Missing Bearer authentication token.",
    };
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return {
      authorized: false,
      status: 401,
      error: "Unauthorized: Empty authentication token.",
    };
  }

  const { admin, db } = getFirebaseAdmin();
  const auth = getAuth(admin);

  let decoded;
  try {
    decoded = await auth.verifyIdToken(idToken, true);
  } catch (err) {
    return {
      authorized: false,
      status: 401,
      error: `Unauthorized: Invalid or expired token (${err?.message || "verify failed"}).`,
    };
  }

  const userDoc = await db.collection("users").doc(decoded.uid).get();
  if (!userDoc.exists) {
    return {
      authorized: false,
      status: 403,
      error: "Forbidden: Admin profile not found.",
    };
  }

  const userData = userDoc.data() || {};
  const role = normalizeAdminCommsRole(userData.role);
  if (!role || !ADMIN_COMMS_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: "Forbidden: Admin Team communication is restricted to authorized administrators.",
    };
  }

  const displayName =
    userData.name ||
    userData.displayName ||
    decoded.name ||
    (decoded.email ? decoded.email.split("@")[0] : "Abhyudaya Admin");

  return {
    authorized: true,
    admin,
    db,
    auth,
    caller: {
      uid: decoded.uid,
      email: decoded.email || userData.email || "",
      name: String(displayName).trim(),
      role,
      photoURL: userData.profilePhoto || userData.photoURL || decoded.picture || null,
    },
  };
}

/**
 * Fetches verified admin accounts from Firestore `users` + Firebase Auth.
 * Excludes 'alumni', regular students, and unlinked placeholder docs without a real Auth UID.
 */
export async function loadVerifiedAdminDirectory(db, auth) {
  const usersSnap = await db.collection("users").get();
  const candidateDocs = [];

  for (const docSnap of usersSnap.docs) {
    const data = docSnap.data() || {};
    const role = normalizeAdminCommsRole(data.role);
    if (!role) continue;
    candidateDocs.push({
      uid: docSnap.id,
      data,
      role,
    });
  }

  // Cross-check with Firebase Auth so only real Auth-backed accounts appear
  const authRecords = new Map();
  for (let offset = 0; offset < candidateDocs.length; offset += 100) {
    const identifiers = candidateDocs
      .slice(offset, offset + 100)
      .map((candidate) => ({ uid: candidate.uid }));
    const result = await auth.getUsers(identifiers);
    for (const user of result.users || []) {
      authRecords.set(user.uid, user);
    }
  }

  const admins = [];
  for (const item of candidateDocs) {
    const authUser = authRecords.get(item.uid);
    if (!authUser || authUser.disabled) continue;

    const email = authUser?.email || item.data.email || "";
    const name =
      item.data.name ||
      item.data.displayName ||
      authUser?.displayName ||
      (email ? email.split("@")[0] : "Administrator");
    const photoURL =
      item.data.profilePhoto ||
      item.data.photoURL ||
      authUser?.photoURL ||
      null;

    admins.push({
      uid: item.uid,
      name: String(name).trim(),
      email: String(email).trim(),
      role: item.role,
      photoURL,
    });
  }

  // Stable sort: Super Admins first, then alphabetical by name
  const rank = { super_admin: 0, event_admin: 1, blog_admin: 2 };
  admins.sort((a, b) => {
    const rDiff = (rank[a.role] ?? 9) - (rank[b.role] ?? 9);
    if (rDiff !== 0) return rDiff;
    return a.name.localeCompare(b.name);
  });

  return admins;
}

/**
 * Ensures every verified admin has an `admin_presence/{uid}` doc and that
 * `admin_conversations/team_general` stays synced with the verified admin UIDs.
 */
export async function syncAdminPresenceAndGroup(db, admins) {
  const now = Date.now();
  const presenceSnap = await db.collection("admin_presence").get();
  const existingPresence = new Map();
  presenceSnap.docs.forEach((d) => existingPresence.set(d.id, d.data() || {}));

  const batch = db.batch();
  const verifiedUidSet = new Set(admins.map((a) => a.uid));

  for (const admin of admins) {
    const ref = db.collection("admin_presence").doc(admin.uid);
    const prev = existingPresence.get(admin.uid);
    const prevSessions = prev?.sessions && typeof prev.sessions === "object" ? prev.sessions : {};

    // Prune expired sessions (> PRESENCE_TTL_MS)
    const activeSessions = {};
    for (const [sid, sVal] of Object.entries(prevSessions)) {
      if (sVal && typeof sVal.lastPingAt === "number" && now - sVal.lastPingAt <= PRESENCE_TTL_MS) {
        activeSessions[sid] = sVal;
      }
    }

    if (!prev) {
      batch.set(ref, {
        uid: admin.uid,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        photoURL: admin.photoURL || null,
        sessions: {},
        lastSeenAt: prev?.lastSeenAt || null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      batch.set(
        ref,
        {
          uid: admin.uid,
          name: admin.name,
          email: admin.email,
          role: admin.role,
          photoURL: admin.photoURL || null,
          sessions: activeSessions,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
  }

  // Remove stale presence docs for accounts no longer holding admin privileges
  for (const docSnap of presenceSnap.docs) {
    if (!verifiedUidSet.has(docSnap.id)) {
      batch.delete(docSnap.ref);
    }
  }

  // Ensure common Admin Team group chat exists and has exact verified admin UIDs
  const adminUids = admins.map((a) => a.uid);
  const groupRef = db.collection("admin_conversations").doc(TEAM_GROUP_ID);
  const groupSnap = await groupRef.get();

  if (!groupSnap.exists) {
    batch.set(groupRef, {
      id: TEAM_GROUP_ID,
      type: "group",
      title: "Admin Team Hub",
      description: "Internal channel for Abhyudaya Club administrators",
      participantIds: adminUids,
      lastMessage: null,
      lastMessageAt: now,
      unreadCounts: {},
      lastReadAt: {},
      typing: {},
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  } else {
    batch.set(
      groupRef,
      {
        participantIds: adminUids,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  await batch.commit();
}

function buildDirectConversationId(uidA, uidB) {
  const sorted = [String(uidA), String(uidB)].sort();
  return `dm_${sorted[0]}_${sorted[1]}`;
}

function sanitizeSessionId(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
}

function sanitizeAttachment(raw) {
  if (!raw || typeof raw !== "object") return null;
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  if (!url || url.length > 2000) return null;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;

  // Restrict attachments to trusted project hosts (Firebase Storage or Cloudinary)
  const allowedHost =
    parsed.hostname === "firebasestorage.googleapis.com" ||
    parsed.hostname.endsWith(".firebasestorage.app") ||
    parsed.hostname === "res.cloudinary.com";
  if (!allowedHost) return null;

  const size = typeof raw.size === "number" && raw.size >= 0 && raw.size <= MAX_ATTACHMENT_SIZE
    ? raw.size
    : 0;

  return {
    url: parsed.href,
    name: String(raw.name || "attachment").trim().slice(0, 180),
    mimeType: String(raw.mimeType || "application/octet-stream").trim().slice(0, 120),
    size,
    kind: raw.kind === "image" ? "image" : "file",
  };
}

export default async function handler(req, res) {
  const ip =
    req.headers["x-forwarded-for"] ||
    req.headers["x-real-ip"] ||
    req.socket?.remoteAddress ||
    "unknown";

  if (!checkRateLimit(`admin_comms_${ip}`, 180, 60000).allowed) {
    return res.status(429).json({
      success: false,
      error: "Too many requests. Please slow down.",
    });
  }

  let authResult;
  try {
    authResult = await verifyAdminCommsCaller(req);
  } catch (err) {
    // Initialization and profile lookup errors occur before the handler's
    // action-level try/catch. Log their details server-side without exposing
    // credentials or internal exception text to the browser.
    console.error("[admin/team-comms] authentication service error:", err);
    return res.status(503).json({
      success: false,
      error: "Admin Team authentication service is unavailable. Check Firebase Admin configuration and connectivity.",
    });
  }
  if (!authResult.authorized) {
    return res.status(authResult.status || 401).json({
      success: false,
      error: authResult.error,
    });
  }

  const { db, auth, caller } = authResult;
  const method = (req.method || "GET").toUpperCase();

  // ── GET: Bootstrap verified admin directory & group conversation ──
  if (method === "GET") {
    try {
      const admins = await loadVerifiedAdminDirectory(db, auth);
      await syncAdminPresenceAndGroup(db, admins);

      const presenceSnap = await db.collection("admin_presence").get();
      const now = Date.now();
      const directory = presenceSnap.docs
        .map((d) => {
          const data = d.data() || {};
          const sessions = data.sessions || {};
          const activeCount = Object.values(sessions).filter(
            (s) => s && typeof s.lastPingAt === "number" && now - s.lastPingAt <= PRESENCE_TTL_MS
          ).length;
          return {
            uid: data.uid || d.id,
            name: data.name || "Administrator",
            email: data.email || "",
            role: data.role || "admin",
            photoURL: data.photoURL || null,
            online: activeCount > 0,
            activeSessionCount: activeCount,
            lastSeenAt: data.lastSeenAt || null,
          };
        })
        .filter((a) => ADMIN_COMMS_ROLES.includes(normalizeAdminCommsRole(a.role)));

      return res.status(200).json({
        success: true,
        currentUser: caller,
        admins: directory,
        teamGroupId: TEAM_GROUP_ID,
      });
    } catch (err) {
      console.error("[admin/team-comms] GET bootstrap error:", err);
      return res.status(500).json({
        success: false,
        error: "Admin Team sync failed while loading the verified directory or updating presence. Retry, and contact support if it continues.",
      });
    }
  }

  if (method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed.",
    });
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const action = String(body.action || "").trim();

  // ── POST action=heartbeat ──
  if (action === "heartbeat") {
    const sessionId = sanitizeSessionId(body.sessionId);
    if (!sessionId) {
      return res.status(400).json({ success: false, error: "Valid sessionId is required." });
    }

    try {
      const now = Date.now();
      const ref = db.collection("admin_presence").doc(caller.uid);
      const snap = await ref.get();
      const prevSessions = snap.exists && snap.data()?.sessions ? snap.data().sessions : {};

      const nextSessions = {};
      for (const [sid, sVal] of Object.entries(prevSessions)) {
        if (sVal && typeof sVal.lastPingAt === "number" && now - sVal.lastPingAt <= PRESENCE_TTL_MS) {
          nextSessions[sid] = sVal;
        }
      }
      nextSessions[sessionId] = {
        lastPingAt: now,
        deviceLabel: String(body.deviceLabel || "Web").slice(0, 60),
      };

      await ref.set(
        {
          uid: caller.uid,
          name: caller.name,
          email: caller.email,
          role: caller.role,
          photoURL: caller.photoURL || null,
          sessions: nextSessions,
          lastSeenAt: now,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return res.status(200).json({ success: true, now, sessionId });
    } catch (err) {
      console.error("[admin/team-comms] heartbeat error:", err);
      return res.status(500).json({ success: false, error: "Heartbeat failed." });
    }
  }

  // ── POST action=offline ──
  if (action === "offline") {
    const sessionId = sanitizeSessionId(body.sessionId);
    if (!sessionId) {
      return res.status(400).json({ success: false, error: "Valid sessionId is required." });
    }

    try {
      const now = Date.now();
      const ref = db.collection("admin_presence").doc(caller.uid);
      const snap = await ref.get();
      if (snap.exists) {
        await ref.update({
          [`sessions.${sessionId}`]: FieldValue.delete(),
          lastSeenAt: now,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      return res.status(200).json({ success: true });
    } catch (err) {
      console.error("[admin/team-comms] offline error:", err);
      return res.status(500).json({ success: false, error: "Offline update failed." });
    }
  }

  // ── POST action=open_dm ──
  if (action === "open_dm") {
    const targetUid = String(body.targetUid || "").trim();
    if (!targetUid || targetUid === caller.uid) {
      return res.status(400).json({
        success: false,
        error: "A valid target admin UID (different from yours) is required.",
      });
    }

    try {
      const targetUserDoc = await db.collection("users").doc(targetUid).get();
      if (!targetUserDoc.exists) {
        return res.status(404).json({ success: false, error: "Target admin account not found." });
      }
      const targetRole = normalizeAdminCommsRole(targetUserDoc.data()?.role);
      if (!targetRole) {
        return res.status(403).json({
          success: false,
          error: "Forbidden: Private admin chats are restricted strictly to verified administrators.",
        });
      }

      const conversationId = buildDirectConversationId(caller.uid, targetUid);
      const convRef = db.collection("admin_conversations").doc(conversationId);
      const convSnap = await convRef.get();
      const participantIds = [caller.uid, targetUid].sort();

      if (!convSnap.exists) {
        await convRef.set({
          id: conversationId,
          type: "direct",
          title: null,
          participantIds,
          lastMessage: null,
          lastMessageAt: Date.now(),
          unreadCounts: { [caller.uid]: 0, [targetUid]: 0 },
          lastReadAt: { [caller.uid]: Date.now() },
          typing: {},
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      return res.status(200).json({
        success: true,
        conversationId,
      });
    } catch (err) {
      console.error("[admin/team-comms] open_dm error:", err);
      return res.status(500).json({ success: false, error: "Failed to open conversation." });
    }
  }

  // ── POST action=send_message ──
  if (action === "send_message") {
    const conversationId = String(body.conversationId || "").trim();
    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    const attachment = sanitizeAttachment(body.attachment);

    if (!conversationId) {
      return res.status(400).json({ success: false, error: "conversationId is required." });
    }
    if (!rawText && !attachment) {
      return res.status(400).json({ success: false, error: "Message text or attachment is required." });
    }
    if (rawText.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({
        success: false,
        error: `Message exceeds ${MAX_MESSAGE_LENGTH} character limit.`,
      });
    }

    try {
      const convRef = db.collection("admin_conversations").doc(conversationId);
      const convSnap = await convRef.get();
      if (!convSnap.exists) {
        return res.status(404).json({ success: false, error: "Conversation not found." });
      }

      const convData = convSnap.data() || {};
      const participantIds = Array.isArray(convData.participantIds) ? convData.participantIds : [];
      if (!participantIds.includes(caller.uid)) {
        return res.status(403).json({
          success: false,
          error: "Forbidden: You are not a participant of this conversation.",
        });
      }

      const now = Date.now();
      const msgRef = convRef.collection("messages").doc();
      const messagePayload = {
        id: msgRef.id,
        conversationId,
        senderUid: caller.uid,
        senderName: caller.name,
        senderRole: caller.role,
        senderPhoto: caller.photoURL || null,
        text: rawText,
        attachment,
        createdAt: FieldValue.serverTimestamp(),
        createdAtMs: now,
        readBy: {
          [caller.uid]: now,
        },
      };

      const prevUnread = convData.unreadCounts && typeof convData.unreadCounts === "object"
        ? convData.unreadCounts
        : {};
      const nextUnread = { ...prevUnread, [caller.uid]: 0 };
      for (const pid of participantIds) {
        if (pid !== caller.uid) {
          nextUnread[pid] = (Number(nextUnread[pid]) || 0) + 1;
        }
      }

      const batch = db.batch();
      batch.set(msgRef, messagePayload);
      batch.update(convRef, {
        lastMessage: {
          text: rawText || (attachment?.kind === "image" ? "Sent an image" : `Sent ${attachment?.name || "a file"}`),
          senderUid: caller.uid,
          senderName: caller.name,
          attachmentKind: attachment?.kind || null,
          createdAtMs: now,
        },
        lastMessageAt: now,
        unreadCounts: nextUnread,
        [`lastReadAt.${caller.uid}`]: now,
        [`typing.${caller.uid}`]: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      await batch.commit();

      return res.status(200).json({
        success: true,
        message: { ...messagePayload, createdAt: new Date(now).toISOString() },
      });
    } catch (err) {
      console.error("[admin/team-comms] send_message error:", err);
      return res.status(500).json({ success: false, error: "Failed to send message." });
    }
  }

  // ── POST action=mark_read ──
  if (action === "mark_read") {
    const conversationId = String(body.conversationId || "").trim();
    if (!conversationId) {
      return res.status(400).json({ success: false, error: "conversationId is required." });
    }

    try {
      const convRef = db.collection("admin_conversations").doc(conversationId);
      const convSnap = await convRef.get();
      if (!convSnap.exists) {
        return res.status(404).json({ success: false, error: "Conversation not found." });
      }
      const participantIds = Array.isArray(convSnap.data()?.participantIds)
        ? convSnap.data().participantIds
        : [];
      if (!participantIds.includes(caller.uid)) {
        return res.status(403).json({ success: false, error: "Forbidden." });
      }

      const now = Date.now();
      const recentMsgsSnap = await convRef
        .collection("messages")
        .orderBy("createdAtMs", "desc")
        .limit(40)
        .get();

      const batch = db.batch();
      batch.update(convRef, {
        [`unreadCounts.${caller.uid}`]: 0,
        [`lastReadAt.${caller.uid}`]: now,
        updatedAt: FieldValue.serverTimestamp(),
      });

      for (const msgDoc of recentMsgsSnap.docs) {
        const msgData = msgDoc.data() || {};
        if (msgData.senderUid !== caller.uid && !msgData.readBy?.[caller.uid]) {
          batch.update(msgDoc.ref, {
            [`readBy.${caller.uid}`]: now,
          });
        }
      }

      await batch.commit();
      return res.status(200).json({ success: true, readAt: now });
    } catch (err) {
      console.error("[admin/team-comms] mark_read error:", err);
      return res.status(500).json({ success: false, error: "Failed to mark conversation read." });
    }
  }

  // ── POST action=typing ──
  if (action === "typing") {
    const conversationId = String(body.conversationId || "").trim();
    const isTyping = Boolean(body.isTyping);
    if (!conversationId) {
      return res.status(400).json({ success: false, error: "conversationId is required." });
    }

    try {
      const convRef = db.collection("admin_conversations").doc(conversationId);
      const convSnap = await convRef.get();
      if (!convSnap.exists) {
        return res.status(404).json({ success: false, error: "Conversation not found." });
      }
      const participantIds = Array.isArray(convSnap.data()?.participantIds)
        ? convSnap.data().participantIds
        : [];
      if (!participantIds.includes(caller.uid)) {
        return res.status(403).json({ success: false, error: "Forbidden." });
      }

      await convRef.update({
        [`typing.${caller.uid}`]: isTyping
          ? { name: caller.name, untilMs: Date.now() + 4500 }
          : FieldValue.delete(),
      });
      return res.status(200).json({ success: true });
    } catch (err) {
      console.error("[admin/team-comms] typing error:", err);
      return res.status(500).json({ success: false, error: "Typing update failed." });
    }
  }

  return res.status(400).json({
    success: false,
    error: `Unsupported action '${action}'.`,
  });
}
