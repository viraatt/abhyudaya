import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  onSnapshot,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";
import { auth, db } from "./firebase.js";

const POLLS_COLLECTION = "polls";
const pollsRef = collection(db, POLLS_COLLECTION);

/**
 * Computes the real-time computed status of a poll based on timestamps
 * @param {object} poll
 * @returns {"draft"|"scheduled"|"active"|"closed"|"archived"}
 */
export function computePollStatus(poll) {
  if (!poll) return "closed";
  if (poll.archived || poll.status === "archived") return "archived";
  if (poll.status === "draft") return "draft";
  if (poll.status === "closed") return "closed";

  const now = Date.now();
  const startMs = toMillis(poll.startAt);
  const endMs = toMillis(poll.endAt);

  if (startMs && now < startMs) {
    return "scheduled";
  }
  if (endMs && now > endMs) {
    return "closed";
  }
  return "active";
}

/**
 * Normalizes Firestore timestamp, ISO string, or Date into milliseconds
 */
export function toMillis(val) {
  if (!val) return 0;
  if (typeof val.toMillis === "function") return val.toMillis();
  if (val.seconds) return val.seconds * 1000;
  if (typeof val === "number") return val;
  const d = new Date(val);
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

/**
 * Formats date-time nicely
 */
export function formatPollDateTime(val) {
  const ms = toMillis(val);
  if (!ms) return "—";
  return new Date(ms).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Creates a new poll
 *
 * ── DIAGNOSTIC LOGGING ─────────────────────────────────────────────────────
 * Temporary structured logs to trace the exact Firestore operation that fails.
 * Search browser console for "[pollService][createPoll]" to find them.
 * Remove this block once the root cause is confirmed and fixed.
 * ────────────────────────────────────────────────────────────────────────────
 */
export async function createPoll(pollData, user) {
  const newDocRef = doc(pollsRef);

  // ── DIAG: Log auth state before any Firestore call ──────────────────────
  console.group("[pollService][createPoll] ── Diagnostic trace ──");
  console.log("  Operation     :", "setDoc(polls/{newId})");
  console.log("  Target path   :", `polls/${newDocRef.id}`);
  console.log("  Auth UID      :", user?.uid ?? "⚠️  null (not authenticated!)");
  console.log("  Auth email    :", user?.email ?? "—");
  console.log("  Client role   :", user?.role ?? "⚠️  null (no role in context)");
  console.log("  Poll status   :", pollData.status ?? "(default: active)");
  console.log("  Option count  :", (pollData.options || []).length);
  if (!user?.uid)  console.warn("  ⚠️  user.uid is missing — isAdmin() in rules will return false");
  if (!user?.role) console.warn("  ⚠️  user.role is null — the /users document may be missing or role field is blank");
  // ────────────────────────────────────────────────────────────────────────

  // Generate unique IDs for options if missing
  const sanitizedOptions = (pollData.options || []).map((opt, idx) => ({
    id: opt.id || `opt_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 7)}`,
    text: (opt.text || "").trim(),
    imageUrl: opt.imageUrl ? opt.imageUrl.trim() : "",
    voteCount: 0,
  }));

  if (sanitizedOptions.length < 2) {
    console.groupEnd();
    throw new Error("A poll must have at least 2 voting options.");
  }

  const startAt = pollData.startAt ? new Date(pollData.startAt) : new Date();
  const endAt = pollData.endAt ? new Date(pollData.endAt) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const payload = {
    title: (pollData.title || "").trim(),
    description: (pollData.description || "").trim(),
    bannerImage: (pollData.bannerImage || "").trim(),
    category: (pollData.category || "General").trim(),
    options: sanitizedOptions,
    status: pollData.status || "active", // draft | active | scheduled | closed
    allowMultiple: Boolean(pollData.allowMultiple),
    showLiveResults: pollData.showLiveResults !== false,
    requireAuth: true,
    createdBy: user?.displayName || user?.email || "Abhyudaya Admin",
    createdByUid: user?.uid || null,
    totalVotes: 0,
    totalParticipants: 0,
    startAt: Timestamp.fromDate(startAt),
    endAt: Timestamp.fromDate(endAt),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    archived: false,
  };

  // ── DIAG: Log the exact write attempt ───────────────────────────────────
  console.log("  Payload keys  :", Object.keys(payload).join(", "));
  console.log("  → Calling setDoc() now…");
  // ────────────────────────────────────────────────────────────────────────

  try {
    await setDoc(newDocRef, payload);
    // ── DIAG: Success ──────────────────────────────────────────────────────
    console.log("  ✅ setDoc() succeeded. New poll ID:", newDocRef.id);
    console.groupEnd();
    // ────────────────────────────────────────────────────────────────────────
    return { id: newDocRef.id, ...payload };
  } catch (err) {
    // ── DIAG: Capture the exact Firebase error ─────────────────────────────
    console.error("  ❌ setDoc() FAILED");
    console.error("  Error code    :", err?.code ?? "no code");
    console.error("  Error message :", err?.message ?? "no message");
    console.error("  Full error    :", err);
    console.log("\n  ── Diagnosis hints ──");
    if (err?.code === "permission-denied") {
      console.error("  → Firestore rules denied the write to polls/" + newDocRef.id);
      console.error("  → Check: does /users/" + (user?.uid ?? "?") + " exist in Firestore?");
      console.error("  → Check: what value is stored in the 'role' field of that document?");
      console.error("  → The rule requires role == 'super_admin' OR 'event_admin' (exact strings or known aliases)");
      console.error("  → Open Firebase Console → Firestore → users → " + (user?.uid ?? "?"));
    }
    console.groupEnd();
    throw err; // re-throw so the UI still shows the error
  }
}

/**
 * Updates an existing poll
 */
export async function updatePoll(pollId, updates) {
  if (!pollId) throw new Error("Poll ID is required.");
  const pollRef = doc(db, POLLS_COLLECTION, pollId);

  const payload = { ...updates, updatedAt: serverTimestamp() };

  if (updates.startAt && !(updates.startAt instanceof Timestamp)) {
    payload.startAt = Timestamp.fromDate(new Date(updates.startAt));
  }
  if (updates.endAt && !(updates.endAt instanceof Timestamp)) {
    payload.endAt = Timestamp.fromDate(new Date(updates.endAt));
  }

  await updateDoc(pollRef, payload);
  return { id: pollId, ...payload };
}

/**
 * Fetches single poll by ID
 */
export async function getPoll(pollId) {
  if (!pollId) return null;
  const pollRef = doc(db, POLLS_COLLECTION, pollId);
  const snap = await getDoc(pollRef);
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    id: snap.id,
    ...data,
    computedStatus: computePollStatus(data),
  };
}

/**
 * Fetches all polls (sorted by creation date descending)
 */
export async function getAllPolls() {
  const q = query(pollsRef, orderBy("createdAt", "desc"));
  const snapshot = await getDocs(q);
  return snapshot.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      ...data,
      computedStatus: computePollStatus(data),
    };
  });
}

/**
 * Subscribes to real-time updates for a single poll
 */
export function subscribePoll(pollId, onUpdate, onError) {
  if (!pollId) return () => {};
  const pollRef = doc(db, POLLS_COLLECTION, pollId);
  return onSnapshot(
    pollRef,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data();
      onUpdate({
        id: snap.id,
        ...data,
        computedStatus: computePollStatus(data),
      });
    },
    (err) => {
      console.error(`[pollService] Error listening to poll ${pollId}:`, err);
      if (onError) onError(err);
    }
  );
}

/**
 * Subscribes to real-time updates for all polls
 */
export function subscribeAllPolls(onUpdate, onError) {
  const q = query(pollsRef, orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snapshot) => {
      const polls = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ...data,
          computedStatus: computePollStatus(data),
        };
      });
      onUpdate(polls);
    },
    (err) => {
      console.error("[pollService] Error listening to all polls:", err);
      if (onError) onError(err);
    }
  );
}

/**
 * Closes a poll manually
 */
export async function closePoll(pollId) {
  if (!pollId) throw new Error("Poll ID is required.");
  const pollRef = doc(db, POLLS_COLLECTION, pollId);
  await updateDoc(pollRef, {
    status: "closed",
    closedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Archives a poll
 */
export async function archivePoll(pollId, archive = true) {
  if (!pollId) throw new Error("Poll ID is required.");
  const pollRef = doc(db, POLLS_COLLECTION, pollId);
  await updateDoc(pollRef, {
    archived: Boolean(archive),
    status: archive ? "archived" : "closed",
    updatedAt: serverTimestamp(),
  });
}

/**
 * Deletes a poll document
 */
export async function deletePoll(pollId) {
  if (!pollId) throw new Error("Poll ID is required.");
  const pollRef = doc(db, POLLS_COLLECTION, pollId);
  await deleteDoc(pollRef);
}

/**
 * Duplicates an existing poll as a Draft with reset vote counts
 */
export async function duplicatePoll(pollId, user) {
  const original = await getPoll(pollId);
  if (!original) throw new Error("Original poll not found.");

  const resetOptions = (original.options || []).map((opt, idx) => ({
    id: `opt_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 7)}`,
    text: opt.text,
    imageUrl: opt.imageUrl || "",
    voteCount: 0,
  }));

  const newDocRef = doc(pollsRef);
  const now = new Date();
  const weekLater = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const payload = {
    title: `${original.title} (Copy)`,
    description: original.description || "",
    bannerImage: original.bannerImage || "",
    category: original.category || "General",
    options: resetOptions,
    status: "draft",
    allowMultiple: Boolean(original.allowMultiple),
    showLiveResults: original.showLiveResults !== false,
    requireAuth: true,
    createdBy: user?.displayName || user?.email || "Abhyudaya Admin",
    createdByUid: user?.uid || null,
    totalVotes: 0,
    totalParticipants: 0,
    startAt: Timestamp.fromDate(now),
    endAt: Timestamp.fromDate(weekLater),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    archived: false,
  };

  await setDoc(newDocRef, payload);
  return { id: newDocRef.id, ...payload };
}

/**
 * Checks if a user has already cast a vote in a poll
 * @param {string} pollId
 * @param {string} userId
 * @returns {Promise<{voted: boolean, vote: object|null}>}
 */
export async function getUserVote(pollId, userId) {
  if (!pollId || !userId) return { voted: false, vote: null };
  try {
    const voteRef = doc(db, POLLS_COLLECTION, pollId, "votes", userId);
    const voteSnap = await getDoc(voteRef);
    if (voteSnap.exists()) {
      return { voted: true, vote: voteSnap.data() };
    }
    return { voted: false, vote: null };
  } catch (err) {
    console.error("[pollService] getUserVote error:", err);
    return { voted: false, vote: null };
  }
}

/**
 * Submits a vote through the server-authoritative API.
 * Guarantees duplicate vote prevention, timing validation, and accurate aggregate counts.
 *
 * @param {string} pollId
 * @param {string[]} selectedOptions Array of selected option IDs
 * @param {object} user Firebase User object
 * @returns {Promise<{success: boolean, message: string}>}
 */
export async function submitVote(pollId, selectedOptions, user) {
  if (!user || !user.uid) {
    throw new Error("You must be signed in to vote.");
  }
  if (!pollId) {
    throw new Error("Invalid poll ID.");
  }
  if (!Array.isArray(selectedOptions) || selectedOptions.length === 0) {
    throw new Error("Please select at least one voting option.");
  }
  if (new Set(selectedOptions).size !== selectedOptions.length) {
    throw new Error("The same voting option cannot be selected more than once.");
  }

  // The server transaction is the only permitted vote-write path.
  const firebaseUser = auth.currentUser;
  if (!firebaseUser || firebaseUser.uid !== user.uid) {
    throw new Error("Your authentication session is no longer available. Please sign in again.");
  }
  const idToken = await firebaseUser.getIdToken();
  if (idToken) {
      const response = await fetch("/api/polls/vote", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          pollId,
          selectedOptions,
        }),
      });

      if (response.ok) {
        const resData = await response.json();
        return resData;
      }

      // If response is a client/validation error (e.g. 400, 403, 409), throw server's message directly
      if (response.status >= 400 && response.status < 500) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || errJson.message || "Vote could not be processed.");
      }
    }
  throw new Error("Vote could not be processed.");
}

/**
 * Fetches all votes for a poll (admin only)
 */
export async function getPollVotes(pollId) {
  if (!pollId) return [];
  const votesRef = collection(db, POLLS_COLLECTION, pollId, "votes");
  const q = query(votesRef, orderBy("submittedAt", "desc"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  }));
}

/**
 * Exports poll results to CSV file download
 */
export function exportPollResultsCSV(poll, votes = []) {
  if (!poll) return;

  const totalParticipants = poll.totalParticipants || 0;
  const totalVotes = poll.totalVotes || 0;

  // Header and Poll summary
  let csv = `Abhyudaya Club - Poll Results Export\r\n`;
  csv += `Poll Title,"${(poll.title || "").replace(/"/g, '""')}"\r\n`;
  csv += `Status,"${poll.computedStatus || poll.status || ""}"\r\n`;
  csv += `Start Date,"${formatPollDateTime(poll.startAt)}"\r\n`;
  csv += `Closing Date,"${formatPollDateTime(poll.endAt)}"\r\n`;
  csv += `Voting Type,"${poll.allowMultiple ? "Multiple-choice" : "Single-choice"}"\r\n`;
  csv += `Total Participants,${totalParticipants}\r\n`;
  csv += `Total Votes Cast,${totalVotes}\r\n\r\n`;

  // Option-wise breakdown
  csv += `Option ID,Option Title,Votes Received,Percentage\r\n`;
  (poll.options || []).forEach((opt, idx) => {
    const count = opt.voteCount || 0;
    const pct = totalVotes > 0 ? ((count / totalVotes) * 100).toFixed(1) : "0.0";
    csv += `"${opt.id}","${(opt.text || `Option ${idx + 1}`).replace(/"/g, '""')}",${count},${pct}%\r\n`;
  });

  // Individual vote submission logs (anonymized safe summary)
  if (votes && votes.length > 0) {
    csv += `\r\nVote Submissions Log (${votes.length} Records)\r\n`;
    csv += `Voter UID,Selected Options,Submitted At\r\n`;
    votes.forEach((v) => {
      const optionTexts = (v.selectedOptions || [])
        .map((optId) => {
          const matching = (poll.options || []).find((o) => o.id === optId);
          return matching ? matching.text : optId;
        })
        .join("; ");
      const timeStr = formatPollDateTime(v.submittedAt);
      csv += `"${v.userId}","${optionTexts.replace(/"/g, '""')}","${timeStr}"\r\n`;
    });
  }

  // Trigger download
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const filename = `poll_${(poll.title || "export").toLowerCase().replace(/[^a-z0-9]+/g, "_")}_results.csv`;
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
