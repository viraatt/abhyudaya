import { getFirebaseAdmin, checkRateLimit } from "../time-capsule/utils.js";

function toPublicReview(id, data) {
  const createdAt = data.createdAt?.toDate
    ? data.createdAt.toDate().toISOString()
    : null;

  return {
    id,
    eventId: data.eventId || "",
    name: data.name || "",
    college: data.college || "",
    branch: data.branch || "",
    rating: data.rating,
    title: data.title || "",
    message: data.message || "",
    featured: data.featured === true,
    verifiedAttendee: data.verifiedAttendee === true,
    createdAt,
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed. Use GET.",
    });
  }

  const ip =
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    "anonymous";
  if (!checkRateLimit(`public_reviews_${ip}`, 60, 60000).allowed) {
    return res.status(429).json({
      success: false,
      error: "Too many review requests. Please try again later.",
    });
  }

  const query = req.query || {};
  const eventId = String(query.eventId || "").trim();
  const cursor = String(query.cursor || "").trim();
  const requestedLimit = Number(query.limit) || 5;
  const pageSize = Math.min(Math.max(Math.floor(requestedLimit), 1), 20);
  if (
    eventId.length > 128 ||
    cursor.length > 150 ||
    cursor.includes("/") ||
    !Number.isFinite(requestedLimit)
  ) {
    return res.status(400).json({ success: false, error: "Invalid review query." });
  }

  try {
    const { db } = getFirebaseAdmin();
    const reviews = db.collection("event_reviews");
    let ref = reviews.where("status", "==", "approved");
    if (eventId) ref = ref.where("eventId", "==", eventId);
    ref = ref.orderBy("createdAt", "desc");

    if (cursor) {
      const cursorDoc = await reviews.doc(cursor).get();
      if (
        !cursorDoc.exists ||
        cursorDoc.data().status !== "approved" ||
        (eventId && cursorDoc.data().eventId !== eventId)
      ) {
        return res.status(400).json({ success: false, error: "Invalid review cursor." });
      }
      ref = ref.startAfter(cursorDoc);
    }

    const snapshot = await ref.limit(pageSize + 1).get();
    const page = snapshot.docs.slice(0, pageSize);
    const hasMore = snapshot.docs.length > pageSize;

    return res.status(200).json({
      success: true,
      reviews: page.map((doc) => toPublicReview(doc.id, doc.data())),
      nextCursor: hasMore ? page[page.length - 1].id : null,
      hasMore,
    });
  } catch (error) {
    console.error("[reviews/public] Review lookup failed:", error);
    return res.status(500).json({
      success: false,
      error: "Unable to load reviews right now.",
    });
  }
}
