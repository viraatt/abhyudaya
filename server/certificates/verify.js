import { getFirebaseAdmin, checkRateLimit } from "../time-capsule/utils.js";

function normalizeText(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function toPublicCertificate(id, data = {}) {
  if (id.startsWith("_counter_") || data.isCounter) return null;

  return {
    id,
    certificateId: data.certificateId || id,
    eventId: data.eventId || "",
    rollNo: data.rollNo || "",
    name: data.name || "",
    eventName: data.eventName || "",
    eventDate: data.eventDate || "",
    certificateType: data.certificateType || "Participation",
    certificateUrl: data.certificateUrl || "",
    createdAt: data.createdAt?.toDate
      ? data.createdAt.toDate().toISOString()
      : data.createdAt || null,
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed. Use POST.",
    });
  }

  const ip =
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    "anonymous";
  if (!checkRateLimit(`certificate_lookup_${ip}`, 30, 60000).allowed) {
    return res.status(429).json({
      success: false,
      error: "Too many certificate lookups. Please try again later.",
    });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ success: false, error: "Malformed JSON body." });
    }
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({ success: false, error: "A certificate lookup is required." });
  }

  const certificateId = String(body.certificateId || "").trim();
  const rollNo = normalizeText(body.rollNo);
  const name = normalizeText(body.name);
  if (
    certificateId.length > 128 ||
    certificateId.includes("/") ||
    rollNo.length > 128 ||
    name.length > 128 ||
    (!certificateId && (!rollNo || !name))
  ) {
    return res.status(400).json({ success: false, error: "Invalid certificate lookup details." });
  }

  try {
    const { db } = getFirebaseAdmin();
    const certificates = db.collection("certificates");
    let certificate = null;

    if (certificateId) {
      let snapshot = await certificates.doc(certificateId).get();
      if (!snapshot.exists) {
        const matches = await certificates
          .where("certificateId", "==", certificateId)
          .limit(1)
          .get();
        snapshot = matches.docs[0] || null;
      }
      if (snapshot?.exists) {
        certificate = toPublicCertificate(snapshot.id, snapshot.data());
      }
    } else {
      const snapshot = await certificates
        .where("rollNoClean", "==", rollNo)
        .limit(100)
        .get();
      const match = snapshot.docs.find((doc) => {
        const data = doc.data();
        return normalizeText(data.nameLower || data.name) === name;
      });
      if (match) {
        certificate = toPublicCertificate(match.id, match.data());
      }
    }

    return res.status(200).json({ success: true, certificate });
  } catch (error) {
    console.error("[certificates/verify] Lookup failed:", error);
    return res.status(500).json({
      success: false,
      error: "Unable to verify this certificate right now.",
    });
  }
}
