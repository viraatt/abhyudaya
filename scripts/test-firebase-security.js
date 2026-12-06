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
  addDoc,
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getFirestore,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { initializeApp as initializeAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getFirestore as getAdminFirestore } from "firebase-admin/firestore";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error("Run this suite with the Auth and Firestore emulators only.");
}

const projectId = process.env.GCLOUD_PROJECT || "demo-abhyudaya";
const suffix = randomUUID();
const password = "Test-password-123!";
const clientApp = initializeClientApp(
  { apiKey: "emulator-test", projectId },
  `rules-client-${suffix}`
);
const auth = getAuth(clientApp);
const db = getFirestore(clientApp);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
connectFirestoreEmulator(db, "127.0.0.1", 8080);

const adminApp = initializeAdminApp({ projectId }, `rules-admin-${suffix}`);
const adminAuth = getAdminAuth(adminApp);
const adminDb = getAdminFirestore(adminApp);
const prefix = `rules-security-${suffix}`;
const accountUids = [];
const cleanupRefs = [];

async function createAccount(role) {
  const email = `${prefix}-${role}@example.test`;
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  accountUids.push(credential.user.uid);
  const userRef = adminDb.collection("users").doc(credential.user.uid);
  cleanupRefs.push(userRef);
  await userRef.set({ role, name: role });
  return { uid: credential.user.uid, email };
}

async function signInAs(account) {
  await signOut(auth);
  await signInWithEmailAndPassword(auth, account.email, password);
}

async function expectDenied(operation, label) {
  await assert.rejects(operation, (error) => {
    assert.equal(error.code, "permission-denied", `${label}: unexpected error`);
    return true;
  });
  console.log(`PASS denied: ${label}`);
}

async function expectAllowed(operation, label) {
  await operation;
  console.log(`PASS allowed: ${label}`);
}

async function seed(collectionName, id, data) {
  const ref = adminDb.collection(collectionName).doc(id);
  cleanupRefs.push(ref);
  await ref.set(data);
  return ref;
}

async function seedPath(path, data) {
  const ref = adminDb.doc(path);
  cleanupRefs.push(ref);
  await ref.set(data);
  return ref;
}

async function main() {
  const superAdmin = await createAccount("super_admin");
  const eventAdmin = await createAccount("event_admin");
  const alumni = await createAccount("alumni");
  const student = await createAccount("student");

  const capsuleId = `${prefix}-capsule`;
  const certificateId = `${prefix}-certificate`;
  const publishedPollId = `${prefix}-published-poll`;
  const draftPollId = `${prefix}-draft-poll`;
  const ownSubmissionId = `${prefix}-own-submission`;
  const otherSubmissionId = `${prefix}-other-submission`;
  const publishedBlogId = `${prefix}-published-blog`;
  const draftBlogId = `${prefix}-draft-blog`;
  const presenceId = eventAdmin.uid;
  const conversationId = `${prefix}-conversation`;
  const messageId = `${prefix}-message`;
  const reviewId = `${prefix}-review`;
  const voteRef = adminDb
    .collection("polls")
    .doc(publishedPollId)
    .collection("votes")
    .doc(student.uid);

  await seed("time_capsules", capsuleId, { status: "SEALED", answer: "private" });
  await seed("certificates", certificateId, { name: "Private Student", rollNo: "R-001" });
  await seed("polls", publishedPollId, { status: "published", options: [{ id: "A" }] });
  await seed("polls", draftPollId, { status: "draft", options: [] });
  await seed("alumniSubmissions", ownSubmissionId, { authorUid: alumni.uid, status: "draft" });
  await seed("alumniSubmissions", otherSubmissionId, { authorUid: student.uid, status: "draft" });
  await seed("blogs", publishedBlogId, { status: "Published" });
  await seed("blogs", draftBlogId, { status: "Draft" });
  await seed("team", `${prefix}-team-member`, { name: "Team member", email: "private@example.test" });
  await seed("media", `${prefix}-media-item`, { name: "Private upload metadata" });
  await seedPath(`blogs/${publishedBlogId}/comments/public`, { name: "Visible", message: "Public comment" });
  await seedPath(`blogs/${draftBlogId}/comments/private`, { name: "Private", message: "Draft comment" });
  await seed("admin_presence", presenceId, { online: true });
  await seed("admin_conversations", conversationId, { participantIds: [superAdmin.uid] });
  const messageRef = adminDb
    .collection("admin_conversations")
    .doc(conversationId)
    .collection("messages")
    .doc(messageId);
  cleanupRefs.push(messageRef);
  await messageRef.set({ text: "private team message" });
  await seed("event_reviews", reviewId, { status: "approved", email: "private@example.test" });
  cleanupRefs.push(voteRef);
  await voteRef.set({ userId: student.uid, selectedOptions: ["A"] });

  await expectDenied(getDoc(doc(db, "time_capsules", capsuleId)), "sealed time-capsule read");
  await expectDenied(
    setDoc(doc(db, "time_capsules", `${prefix}-forged`), { status: "UNLOCKED" }),
    "direct time-capsule creation"
  );
  await expectDenied(getDoc(doc(db, "certificates", certificateId)), "direct certificate read");
  await signInAs(eventAdmin);
  await expectAllowed(getDoc(doc(db, "certificates", certificateId)), "event-admin certificate read");
  await expectDenied(getDoc(doc(db, "time_capsules", capsuleId)), "admin direct time-capsule read");

  await signOut(auth);
  await expectAllowed(getDoc(doc(db, "polls", publishedPollId)), "public published-poll read");
  await expectDenied(getDoc(doc(db, "polls", draftPollId)), "public draft-poll read");
  await signInAs(student);
  await expectAllowed(getDoc(doc(db, "polls", publishedPollId, "votes", student.uid)), "voter reads own vote");
  await expectDenied(
    setDoc(doc(db, "polls", publishedPollId, "votes", `${prefix}-forged`), { userId: student.uid }),
    "client poll-vote creation"
  );
  await expectDenied(
    updateDoc(doc(db, "polls", publishedPollId), { totalVotes: 999 }),
    "client poll aggregate update"
  );

  await signInAs(alumni);
  await expectAllowed(
    getDoc(doc(db, "alumniSubmissions", ownSubmissionId)),
    "alumni reads own submission"
  );
  await expectDenied(
    getDoc(doc(db, "alumniSubmissions", otherSubmissionId)),
    "alumni reads another submission"
  );
  await signOut(auth);
  await expectDenied(
    getDoc(doc(db, "alumniSubmissions", ownSubmissionId)),
    "public alumni-submission read"
  );

  await expectDenied(
    getDoc(doc(db, "blogs", draftBlogId, "comments", "private")),
    "public comment read on draft blog"
  );
  await expectDenied(
    getDoc(doc(db, "blogs", publishedBlogId)),
    "public direct read of published blog document"
  );
  await expectDenied(
    getDoc(doc(db, "team", `${prefix}-team-member`)),
    "public direct read of team profile"
  );
  await expectDenied(
    getDoc(doc(db, "media", `${prefix}-media-item`)),
    "public direct read of private media metadata"
  );
  await expectAllowed(
    getDoc(doc(db, "blogs", publishedBlogId, "comments", "public")),
    "public comment read on published blog"
  );
  await expectDenied(getDoc(doc(db, "event_reviews", reviewId)), "direct public review read");
  const pendingReview = await addDoc(collection(db, "event_reviews"), {
    eventId: `${prefix}-event`,
    name: "Test attendee",
    rating: 5,
    status: "pending",
    featured: false,
    verifiedAttendee: false,
  });
  cleanupRefs.push(adminDb.collection("event_reviews").doc(pendingReview.id));
  console.log("PASS public review creation is constrained to pending/unfeatured");
  await expectDenied(
    addDoc(collection(db, "event_reviews"), {
      eventId: `${prefix}-event`,
      name: "Forged attendee",
      rating: 5,
      status: "approved",
      featured: true,
      verifiedAttendee: true,
    }),
    "self-approved review creation"
  );

  await expectDenied(getDoc(doc(db, "admin_presence", presenceId)), "student admin-presence read");
  await signInAs(superAdmin);
  await expectAllowed(
    getDoc(doc(db, "admin_presence", presenceId)),
    "authorized admin-presence read"
  );
  await expectDenied(
    updateDoc(doc(db, "admin_presence", presenceId), { online: false }),
    "client admin-presence write"
  );
  await expectAllowed(
    getDoc(doc(db, "admin_conversations", conversationId)),
    "conversation participant read"
  );
  await expectAllowed(
    getDoc(doc(db, "admin_conversations", conversationId, "messages", messageId)),
    "conversation participant message read"
  );
  await signInAs(eventAdmin);
  await expectDenied(
    getDoc(doc(db, "admin_conversations", conversationId)),
    "nonparticipant admin conversation read"
  );
  await expectDenied(
    getDoc(doc(db, "admin_conversations", conversationId, "messages", messageId)),
    "nonparticipant admin message read"
  );
  await expectDenied(
    setDoc(doc(db, "admin_conversations", `${prefix}-forged`), { participantIds: [eventAdmin.uid] }),
    "client conversation creation"
  );
  await expectDenied(
    setDoc(doc(db, "admin_conversations", conversationId, "messages", `${prefix}-forged`), { text: "forged" }),
    "client message creation"
  );

  await signOut(auth);
}

try {
  await main();
} finally {
  await signOut(auth).catch(() => {});
  for (const ref of cleanupRefs) {
    await ref.delete().catch(() => {});
  }
  await Promise.all(accountUids.map((uid) => adminAuth.deleteUser(uid).catch(() => {})));
  await deleteApp(clientApp);
  await deleteApp(adminApp);
}
