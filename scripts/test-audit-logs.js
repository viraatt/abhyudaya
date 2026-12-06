/* global process */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp as initializeClientApp } from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  setDoc,
} from "firebase/firestore";
import { initializeApp as initializeAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getFirestore as getAdminFirestore } from "firebase-admin/firestore";
import auditHandler, {
  sanitizeAuditPayload,
} from "../server/admin/audit-logs.js";
import { appendAuditEntry } from "../server/admin/audit-utils.js";
import { logAdminAction } from "../server/time-capsule/admin-auth.js";
import publicBlogsHandler from "../server/blogs/public.js";
import publicReviewsHandler from "../server/reviews/public.js";
import publicTeamHandler from "../server/team/public.js";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error("Run this suite with the Auth and Firestore emulators only.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-abhyudaya";
const suffix = randomUUID();
const clientApp = initializeClientApp(
  { apiKey: "emulator-test", projectId },
  `audit-client-${suffix}`
);
const auth = getAuth(clientApp);
const clientDb = getFirestore(clientApp);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
connectFirestoreEmulator(clientDb, "127.0.0.1", 8080);

const adminApp = initializeAdminApp({ projectId }, `audit-admin-${suffix}`);
const adminAuth = getAdminAuth(adminApp);
const adminDb = getAdminFirestore(adminApp);
const prefix = `audit-security-${suffix}`;
const records = [];
const accountUids = [];

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
}

async function createAccount(role) {
  const email = `${prefix}-${role}@example.test`;
  const credential = await createUserWithEmailAndPassword(auth, email, "Test-password-123!");
  accountUids.push(credential.user.uid);
  await adminDb.collection("users").doc(credential.user.uid).set({ role, name: role });
  return { uid: credential.user.uid, email, token: await credential.user.getIdToken() };
}

async function expectPermissionDenied(operation, label) {
  await assert.rejects(operation, (error) => {
    assert.equal(error.code, "permission-denied", `${label}: unexpected error`);
    return true;
  });
}

async function main() {
  const admin = await createAccount("super_admin");
  const member = await createAccount("student");
  const auditRef = adminDb.collection("audit_logs").doc(`${prefix}-existing`);
  const reviewRef = adminDb.collection("event_reviews").doc(`${prefix}-review`);
  const blogRef = adminDb.collection("blogs").doc(`${prefix}-blog`);
  const teamRef = adminDb.collection("team").doc(`${prefix}-team`);
  records.push(
    adminDb.collection("users").doc(admin.uid),
    adminDb.collection("users").doc(member.uid),
    auditRef,
    reviewRef,
    blogRef,
    teamRef
  );

  await auditRef.set({
    adminUid: admin.uid,
    adminName: "Test Admin",
    action: "UPDATE_UNLOCK_DATE",
    module: "time_capsules",
    createdAtMs: Date.now(),
    timestamp: new Date(),
  });
  const secondAuditRef = adminDb.collection("audit_logs").doc(`${prefix}-tamper`);
  records.push(secondAuditRef);
  await secondAuditRef.set({
    adminUid: admin.uid,
    action: "UPDATE_UNLOCK_DATE",
    module: "time_capsules",
    createdAtMs: Date.now(),
    timestamp: new Date(),
  });
  await reviewRef.set({
    eventId: `${prefix}-event`,
    status: "approved",
    name: "Public Name",
    email: "private@example.test",
    profilePhoto: "https://private.example.test/photo.png",
    college: "Public College",
    branch: "Public Branch",
    rating: 5,
    title: "Test review",
    message: "A public review body.",
    featured: false,
    verifiedAttendee: false,
    createdAt: new Date(),
  });
  await blogRef.set({
    status: "Published",
    slug: `${prefix}-article`,
    title: "Test article",
    author: { name: "Public Author", email: "private@example.test" },
    authorEmail: "private@example.test",
    authorUid: "private-user-id",
    submissionId: "private-submission-id",
    alumniAuthor: {
      name: "Public Author",
      email: "private@example.test",
      uid: "private-user-id",
      profilePhoto: "https://example.test/public-photo.png",
    },
    createdAt: new Date(),
  });
  await teamRef.set({
    order: 0,
    name: "Public Team Member",
    email: "private@example.test",
    role: "Developer",
    bio: "Public bio",
  });

  const unauthenticatedGet = createResponse();
  await auditHandler({ method: "GET", headers: {}, socket: {} }, unauthenticatedGet);
  assert.equal(unauthenticatedGet.statusCode, 401);
  console.log("PASS audit GET rejects unauthenticated callers");

  const memberGet = createResponse();
  await auditHandler(
    { method: "GET", headers: { authorization: `Bearer ${member.token}` }, socket: {} },
    memberGet
  );
  assert.equal(memberGet.statusCode, 403);
  console.log("PASS audit GET rejects non-admin callers");

  const adminGet = createResponse();
  await auditHandler(
    { method: "GET", headers: { authorization: `Bearer ${admin.token}` }, query: {}, socket: {} },
    adminGet
  );
  assert.equal(adminGet.statusCode, 200);
  assert.equal(adminGet.body.success, true);
  assert.equal((await getDoc(doc(clientDb, "audit_logs", `${prefix}-existing`))).exists(), true);
  console.log("PASS audit GET permits a verified admin");

  const unauthenticatedPost = createResponse();
  await auditHandler(
    { method: "POST", headers: {}, body: { action: "FORGED_ROLE_CHANGE" }, socket: {} },
    unauthenticatedPost
  );
  assert.equal(unauthenticatedPost.statusCode, 401);
  console.log("PASS audit POST rejects unauthenticated callers");

  const forgedPost = createResponse();
  await auditHandler(
    {
      method: "POST",
      headers: { authorization: `Bearer ${admin.token}` },
      body: {
        adminUid: "victim",
        adminRole: "super_admin",
        action: "FORGED_ROLE_CHANGE",
        module: "users",
        status: "success",
      },
      socket: {},
    },
    forgedPost
  );
  assert.equal(forgedPost.statusCode, 405);
  assert.equal(
    (await adminDb.collection("audit_logs").where("action", "==", "FORGED_ROLE_CHANGE").get()).empty,
    true
  );
  console.log("PASS authenticated clients cannot forge audit records through the API");

  await signOut(auth);
  await expectPermissionDenied(
    setDoc(doc(clientDb, "audit_logs", `${prefix}-forged`), {
      adminUid: admin.uid,
      adminRole: "super_admin",
      action: "FORGED_ROLE_CHANGE",
      module: "users",
    }),
    "direct audit creation"
  );
  console.log("PASS Firestore rules deny direct audit creation");

  await signInWithEmailAndPassword(auth, admin.email, "Test-password-123!");
  await expectPermissionDenied(
    deleteDoc(doc(clientDb, "audit_logs", `${prefix}-existing`)),
    "audit deletion"
  );
  await expectPermissionDenied(
    setDoc(doc(clientDb, "audit_logs", `${prefix}-existing`), { action: "TAMPERED" }),
    "audit update"
  );
  console.log("PASS Firestore rules deny client deletion of audit records");
  console.log("PASS Firestore rules deny client updates to audit records");

  const sanitized = sanitizeAuditPayload({
    role: "super_admin",
    nested: { password: "secret", idToken: "token" },
  });
  assert.equal(sanitized.role, "super_admin");
  assert.equal(sanitized.nested.password, "[REDACTED]");
  assert.equal(sanitized.nested.idToken, "[REDACTED]");
  console.log("PASS server-side audit sanitization redacts credential fields");

  await logAdminAction({
    adminUser: { uid: admin.uid, email: admin.email, role: "super_admin", name: "Test Admin" },
    action: "UPDATE_UNLOCK_DATE",
    capsuleId: `${prefix}-capsule`,
    capsuleCode: `${prefix}-code`,
    details: { password: "must-not-persist", unlockDate: "2030-01-01T00:00:00.000Z" },
  });
  const serverEntry = await adminDb
    .collection("audit_logs")
    .where("recordId", "==", `${prefix}-capsule`)
    .get();
  assert.equal(serverEntry.size, 1);
  assert.equal(serverEntry.docs[0].data().adminUid, admin.uid);
  assert.equal(serverEntry.docs[0].data().newValue.password, "[REDACTED]");
  records.push(serverEntry.docs[0].ref);
  console.log("PASS trusted server operation writes an actor-attributed, sanitized audit entry");

  await assert.rejects(
    appendAuditEntry(
      { collection: () => ({ add: async () => { throw new Error("synthetic emulator write failure"); } }) },
      {}
    ),
    (error) => error.code === "AUDIT_WRITE_FAILED"
  );
  console.log("PASS audit persistence failures are logged and propagated");

  const publicReviewResponse = createResponse();
  await publicReviewsHandler(
    { method: "GET", headers: {}, query: { eventId: `${prefix}-event`, limit: "5" }, socket: {} },
    publicReviewResponse
  );
  assert.equal(publicReviewResponse.statusCode, 200);
  assert.equal(publicReviewResponse.body.reviews.length, 1);
  const publicReview = publicReviewResponse.body.reviews[0];
  assert.equal(publicReview.name, "Public Name");
  assert.equal("email" in publicReview, false);
  assert.equal("profilePhoto" in publicReview, false);
  console.log("PASS public review API omits email and profile-photo fields");

  const publicBlogResponse = createResponse();
  await publicBlogsHandler(
    { method: "GET", headers: {}, query: { identifier: `${prefix}-article` }, socket: {} },
    publicBlogResponse
  );
  assert.equal(publicBlogResponse.statusCode, 200);
  const publicBlog = publicBlogResponse.body.blog;
  assert.equal(publicBlog.author, "Public Author");
  assert.equal("authorEmail" in publicBlog, false);
  assert.equal("authorUid" in publicBlog, false);
  assert.equal("submissionId" in publicBlog, false);
  assert.equal("email" in publicBlog.alumniAuthor, false);
  assert.equal("uid" in publicBlog.alumniAuthor, false);
  console.log("PASS public blog API returns an allowlisted document projection");

  const publicTeamResponse = createResponse();
  await publicTeamHandler(
    { method: "GET", headers: {}, query: {}, socket: {} },
    publicTeamResponse
  );
  assert.equal(publicTeamResponse.statusCode, 200);
  const publicTeamMember = publicTeamResponse.body.members.find((member) => member.id === teamRef.id);
  assert.equal(publicTeamMember.name, "Public Team Member");
  assert.equal("email" in publicTeamMember, false);
  console.log("PASS public team API omits private email fields");

  await signOut(auth);
  await expectPermissionDenied(
    getDoc(doc(clientDb, "event_reviews", `${prefix}-review`)),
    "public direct review read"
  );
  console.log("PASS Firestore rules deny direct public review-document reads");
}

try {
  await main();
} finally {
  for (const ref of records) {
    await ref.delete().catch(() => {});
  }
  await Promise.all(accountUids.map((uid) => adminAuth.deleteUser(uid).catch(() => {})));
  await signOut(auth).catch(() => {});
  await deleteApp(clientApp);
  await deleteApp(adminApp);
}
