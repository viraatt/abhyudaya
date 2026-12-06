import { getFirebaseAdmin, checkRateLimit } from "../time-capsule/utils.js";

function toPublicMember(id, data) {
  const memberYear = String(
    data.year ?? data.batch ?? data.session ?? data.academicYear ?? data.teamYear ?? "2026"
  ).trim();
  return {
    id,
    name: typeof data.name === "string" ? data.name : "",
    role: typeof data.role === "string" ? data.role : "",
    level: typeof data.level === "string" ? data.level : "",
    department: typeof data.department === "string" ? data.department : "",
    category: typeof data.category === "string" ? data.category : "",
    year: memberYear,
    batch: memberYear,
    image: typeof data.image === "string" ? data.image : "",
    linkedin: typeof data.linkedin === "string" ? data.linkedin : "",
    github: typeof data.github === "string" ? data.github : "",
    instagram: typeof data.instagram === "string" ? data.instagram : "",
    website: typeof data.website === "string" ? data.website : "",
    bio: typeof data.bio === "string" ? data.bio : "",
    quote: typeof data.quote === "string" ? data.quote : "",
    featured: data.featured === true,
    order: Number.isFinite(Number(data.order)) ? Number(data.order) : 99,
    active: data.active !== false,
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Method not allowed. Use GET." });
  }

  const ip =
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    "anonymous";
  if (!checkRateLimit(`public_team_${ip}`, 60, 60000).allowed) {
    return res.status(429).json({
      success: false,
      error: "Too many team requests. Please try again later.",
    });
  }

  try {
    const { db } = getFirebaseAdmin();
    const snapshot = await db.collection("team").get();
    const teamDocuments = snapshot.docs.map((document) => ({
      id: document.id,
      data: document.data(),
    }));
    const members = teamDocuments
      .filter((document) => document.data.active !== false)
      .map((document) => toPublicMember(document.id, document.data))
      .sort((first, second) => first.order - second.order);
    const years = new Set();
    teamDocuments.forEach(({ data }) => {
      const year = data.year ?? data.batch ?? data.session ?? data.academicYear ?? data.teamYear;
      if (year && String(year).trim()) years.add(String(year).trim());
    });
    const yearsDocument = await db.collection("team_meta").doc("years").get();
    const configuredYears = yearsDocument.data()?.years;
    if (Array.isArray(configuredYears)) {
      configuredYears.forEach((year) => {
        if (year && String(year).trim()) years.add(String(year).trim());
      });
    }
    return res.status(200).json({
      success: true,
      members,
      years: Array.from(years),
    });
  } catch (error) {
    console.error("[team/public] Team lookup failed:", error);
    return res.status(500).json({
      success: false,
      error: "Unable to load team members right now.",
    });
  }
}
