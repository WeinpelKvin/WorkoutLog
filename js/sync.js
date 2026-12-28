// Keeps the log in step with Firestore while signed in. main.js works without this file.
// The browser's own copy is always complete, so nothing here is needed to log a lift.
// From main.js it uses: data, syncBase, afterStore, store, refreshFromSync, showMessage,
// isExercise, isLift, byDate, DAYS, DEFAULT_DATA and $.

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { collection, doc, getFirestore, onSnapshot, writeBatch } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

// These values identify the project and are public. The Firestore rules protect the data.
const app = initializeApp({
  apiKey: "AIzaSyAlhnb58ni0881VQi4KZ3G1H_-WgkvzAps",
  authDomain: "workoutlog-5def6.firebaseapp.com",
  projectId: "workoutlog-5def6",
  storageBucket: "workoutlog-5def6.firebasestorage.app",
  messagingSenderId: "765578417017",
  appId: "1:765578417017:web:24ea622647a9cc8f1fd5a8",
});
const auth = getAuth(app);
const db = getFirestore(app);

const BATCH_SIZE = 400;
const TYPES = {
  exercises: { fields: ["id", "day", "name", "kind"], isValid: isExercise },
  lifts: { fields: ["id", "exercise", "weight", "at", "dateOnly"], isValid: isLift },
};

let user = null;
let remote = {}; // what the server holds: type -> Map of id -> JSON, or null if deleted
let inFlight = new Map(); // "type/id" -> JSON sent but not confirmed, or null for a delete
let stopListening = [];
let hasFailed = false;

const isReady = () => Boolean(remote.exercises && remote.lifts);

// The same item always gives the same text, so items can be compared.
function toJson(type, item) {
  const kept = TYPES[type].fields.filter((field) => item[field] !== undefined).map((field) => [field, item[field]]);
  return JSON.stringify(Object.fromEntries(kept));
}

const localItems = (type) => new Map(data[type].map((item) => [item.id, toJson(type, item)]));

/* Receiving */

// syncBase is what this device and the server last agreed on: JSON, or null for deleted.
// Comparing against it shows which side changed: if only the server did, take its version;
// if this device did, send ours. A deletion always leaves a marker on the server, so an
// item that is simply missing there gets sent again and never removes anything here.
function pull() {
  let hasChanged = false;
  for (const type of Object.keys(TYPES)) {
    const local = localItems(type);
    const agreed = syncBase[type];
    for (const id of new Set([...local.keys(), ...remote[type].keys(), ...Object.keys(agreed)])) {
      if (inFlight.has(`${type}/${id}`)) continue;
      if (!remote[type].has(id)) {
        delete agreed[id];
        continue;
      }
      const ours = local.get(id) ?? null;
      const theirs = remote[type].get(id);
      const isOursUnchanged = agreed[id] === undefined || ours === agreed[id];
      if (ours === theirs) {
        agreed[id] = theirs;
      } else if (isOursUnchanged && !(type === "exercises" && theirs === null && hasUnsentLifts(id))) {
        agreed[id] = theirs;
        applyRemote(type, id, theirs);
        hasChanged = true;
      } else {
        agreed[id] = theirs; // Now differs from ours, so push() will send ours.
      }
    }
  }
  if (hasChanged) {
    data.lifts.sort(byDate);
    fillEmptyDays();
  }
  return hasChanged;
}

// Keeps an exercise that was deleted elsewhere if this device has new lifts for it.
function hasUnsentLifts(id) {
  return data.lifts.some((lift) => lift.exercise === id && !syncBase.lifts[lift.id]);
}

function applyRemote(type, id, json) {
  const index = data[type].findIndex((item) => item.id === id);
  if (json === null) data[type].splice(index, 1);
  else if (index < 0) data[type].push(JSON.parse(json));
  else data[type][index] = JSON.parse(json);
}

// Two devices could each delete a different exercise and leave a day with none.
function fillEmptyDays() {
  for (const day of Object.keys(DAYS)) {
    if (!data.exercises.some((e) => e.day === day)) {
      data.exercises.push({ ...DEFAULT_DATA.exercises.find((e) => e.day === day && !data.exercises.some((other) => other.id === e.id)) });
    }
  }
}

/* Sending */

function push() {
  if (!user || !isReady() || hasFailed) return;
  const changes = [];
  for (const type of Object.keys(TYPES)) {
    const local = localItems(type);
    for (const id of new Set([...local.keys(), ...Object.keys(syncBase[type])])) {
      const key = `${type}/${id}`;
      const json = local.get(id) ?? null;
      const isSent = inFlight.has(key) && inFlight.get(key) === json;
      if (!isSent && (json !== syncBase[type][id] || inFlight.has(key))) changes.push({ key, type, id, json });
    }
  }
  for (let i = 0; i < changes.length; i += BATCH_SIZE) send(changes.slice(i, i + BATCH_SIZE));
  renderStatus();
}

async function send(changes) {
  const sender = user;
  const batch = writeBatch(db);
  for (const { key, type, id, json } of changes) {
    const place = doc(db, "users", user.uid, type, id);
    batch.set(place, json === null ? { id, deleted: true } : JSON.parse(json));
    inFlight.set(key, json);
  }
  try {
    await batch.commit(); // Waits for the server, however long the phone is offline.
  } catch (error) {
    if (user === sender) fail(error);
    return;
  }
  if (user !== sender) return;
  for (const { key, type, id, json } of changes) {
    syncBase[type][id] = json;
    if (inFlight.get(key) === json) inFlight.delete(key);
  }
  store();
  renderStatus();
}

/* Listening */

function listen() {
  for (const type of Object.keys(TYPES)) {
    stopListening.push(onSnapshot(collection(db, "users", user.uid, type), { includeMetadataChanges: true }, (snapshot) => {
      if (snapshot.metadata.fromCache || hasFailed) return; // Only trust what the server says.
      const items = snapshot.docs.map((d) => d.data()).filter((item) => item.deleted || TYPES[type].isValid(item));
      remote[type] = new Map(items.map((item) => [item.id, item.deleted ? null : toJson(type, item)]));
      if (!isReady()) return;
      const hasChanged = pull();
      store(); // Also sends anything this device still has to share.
      if (hasChanged) refreshFromSync();
      renderStatus();
    }, fail));
  }
}

function stop() {
  stopListening.forEach((stopOne) => stopOne());
  stopListening = [];
  remote = {};
  inFlight = new Map();
}

function fail(error) {
  if (hasFailed) return;
  console.error("Sync stopped:", error);
  hasFailed = true;
  stop();
  renderStatus(error.code === "permission-denied"
    ? `The database refused ${user.email}. Check that the Firestore rules name this address, then reload the page. Your lifts are still saved in this browser.`
    : "Syncing stopped. Reload the page to try again. Your lifts are still saved in this browser.");
}

/* Account */

function renderStatus(problem) {
  $("sign-in").hidden = Boolean(user);
  $("header-sign-in").hidden = Boolean(user);
  $("sign-out").hidden = !user;
  if (problem) $("sync-status").textContent = problem;
  if (hasFailed) return;

  let text = "Sign in to see the same lifts on your phone and computer. Until then, they're saved in this browser only.";
  if (user && !navigator.onLine) text = "You're offline. Lifts are saved here and will sync when you're back online.";
  else if (user && (!isReady() || inFlight.size)) text = "Syncing your lifts.";
  else if (user) text = `Signed in as ${user.email}. Your lifts are synced.`;
  $("sync-status").textContent = text;
}

async function signIn() {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (error) {
    if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(error.code)) return;
    console.error("Sign-in failed:", error);
    showMessage({
      "auth/popup-blocked": "Your browser blocked the sign-in window. Allow pop-ups for this site, then try again.",
      "auth/network-request-failed": "You need an internet connection to sign in.",
      "auth/unauthorized-domain": "This web address isn't allowed to sign in. Add it to the authorized domains in Firebase.",
    }[error.code] ?? "Sign-in didn't work. Try again.");
  }
}

onAuthStateChanged(auth, (account) => {
  stop();
  user = account;
  hasFailed = false;
  if (user) {
    if (syncBase?.uid !== user.uid) syncBase = { uid: user.uid, exercises: {}, lifts: {} };
    listen();
  }
  renderStatus();
});

afterStore = push;
$("sign-in").addEventListener("click", signIn);
$("header-sign-in").addEventListener("click", signIn);
$("sign-out").addEventListener("click", () => signOut(auth));
window.addEventListener("online", () => renderStatus());
window.addEventListener("offline", () => renderStatus());
