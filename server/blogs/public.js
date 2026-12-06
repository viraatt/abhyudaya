import { getFirebaseAdmin, checkRateLimit } from "../time-capsule/utils.js";

const PUBLIC_AUTHOR_FIELDS = [
  "name",
  "graduationYear",
  "branch",
  "organization",
  "designation",
  "linkedin",
  "profilePhoto",
];

function toIso(value) {
  if (value?.toDate) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : null;
}

function toPublicBlog(id, data) {
  const author =
    typeof data.author === "string"
      ? data.author
      : data.author?.name || data.author?.displayName || "";
  const alumniAuthor =
    data.alumniAuthor && typeof data.alumniAuthor === "object"
      ? Object.fromEntries(
          PUBLIC_AUTHOR_FIELDS
            .filter((field) => typeof data.alumniAuthor[field] === "string")
            .map((field) => [field, data.alumniAuthor[field]])
        )
      : null;

  return {
    id,
    title: typeof data.title === "string" ? data.title : "",
    slug: typeof data.slug === "string" ? data.slug : "",
    category: typeof data.category === "string" ? data.category : "",
    featuredImage: typeof data.featuredImage === "string" ? data.featuredImage : "",
    tags: Array.isArray(data.tags) ? data.tags.filter((tag) => typeof tag === "string") : [],
    seo: typeof data.seo === "string" ? data.seo : "",
    publishDate: typeof data.publishDate === "string" ? data.publishDate : "",
    status: "Published",
    author,
    isAlumniContribution: data.isAlumniContribution === true,
    alumniAuthor,
    excerpt: typeof data.excerpt === "string" ? data.excerpt : "",
    content: data.content ?? "",
    createdAt: toIso(data.createdAt),
    publishedAt: toIso(data.publishedAt),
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
  if (!checkRateLimit(`public_blogs_${ip}`, 60, 60000).allowed) {
    return res.status(429).json({
      success: false,
      error: "Too many blog requests. Please try again later.",
    });
  }

  const query = req.query || {};
  const identifier = String(query.identifier || "").trim();
  const category = String(query.category || "").trim();
  const cursor = String(query.cursor || "").trim();
  const requestedLimit = Number(query.limit) || 6;
  const pageSize = Math.min(Math.max(Math.floor(requestedLimit), 1), 20);
  if (
    identifier.length > 150 ||
    identifier.includes("/") ||
    category.length > 100 ||
    cursor.length > 150 ||
    cursor.includes("/") ||
    !Number.isFinite(requestedLimit)
  ) {
    return res.status(400).json({ success: false, error: "Invalid blog query." });
  }

  try {
    const { db } = getFirebaseAdmin();
    const blogs = db.collection("blogs");

    if (identifier) {
      let snapshot = await blogs
        .where("status", "==", "Published")
        .where("slug", "==", identifier)
        .limit(1)
        .get();
      if (snapshot.empty) {
        const document = await blogs.doc(identifier).get();
        if (document.exists && document.data().status === "Published") {
          return res.status(200).json({
            success: true,
            blog: toPublicBlog(document.id, document.data()),
          });
        }
      }
      return res.status(200).json({
        success: true,
        blog: snapshot.empty
          ? null
          : toPublicBlog(snapshot.docs[0].id, snapshot.docs[0].data()),
      });
    }

    let ref = blogs.where("status", "==", "Published");
    if (category && category !== "All") ref = ref.where("category", "==", category);
    ref = ref.orderBy("createdAt", "desc");

    if (cursor) {
      const cursorDocument = await blogs.doc(cursor).get();
      const cursorData = cursorDocument.data();
      if (
        !cursorDocument.exists ||
        cursorData.status !== "Published" ||
        (category && category !== "All" && cursorData.category !== category)
      ) {
        return res.status(400).json({ success: false, error: "Invalid blog cursor." });
      }
      ref = ref.startAfter(cursorDocument);
    }

    const snapshot = await ref.limit(pageSize + 1).get();
    const page = snapshot.docs.slice(0, pageSize);
    return res.status(200).json({
      success: true,
      blogs: page.map((document) => toPublicBlog(document.id, document.data())),
      nextCursor: snapshot.docs.length > pageSize ? page[page.length - 1].id : null,
      hasMore: snapshot.docs.length > pageSize,
    });
  } catch (error) {
    console.error("[blogs/public] Blog lookup failed:", error);
    return res.status(500).json({
      success: false,
      error: "Unable to load articles right now.",
    });
  }
}
