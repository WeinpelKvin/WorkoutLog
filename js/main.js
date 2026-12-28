const STORAGE_KEY = "workout-log";
const KG_PER_LB = 0.45359237;
const RECENT_COUNT = 10;
const MAX_WEIGHT = 1500;

const BLUE = ["#1f4fa3", "#ffffff"];
const YELLOW = ["#f2b705", "#17222e"];
const GREEN = ["#1b7a43", "#ffffff"];
const WHITE = ["#f7f8f8", "#17222e"];
const STEEL = ["#a9b4bd", "#17222e"];

// All weights are in pounds. Plate height and width are drawing units.
const GEAR = {
  bar: 45,
  step: 5,
  slab: 10,
  plates: [
    { weight: 45, height: 190, width: 32, color: BLUE },
    { weight: 35, height: 166, width: 28, color: YELLOW },
    { weight: 25, height: 142, width: 25, color: GREEN },
    { weight: 10, height: 110, width: 21, color: WHITE },
    { weight: 5, height: 86, width: 17, color: BLUE },
    { weight: 2.5, height: 66, width: 14, color: STEEL },
  ],
};

const DAYS = { legs: "Legs", chest: "Chest", back: "Back" };

const DEFAULT_DATA = {
  version: 2,
  day: "legs",
  selected: {}, // the exercise last used on each day
  exercises: [
    { id: "squat", day: "legs", name: "Squats", kind: "barbell" },
    { id: "leg-extension", day: "legs", name: "Leg extension", kind: "machine" },
    { id: "leg-curl", day: "legs", name: "Leg curl", kind: "machine" },
    { id: "dumbbell-squat", day: "legs", name: "Dumbbell squats", kind: "dumbbell" },
    { id: "leg-press", day: "legs", name: "Leg press", kind: "machine" },
    { id: "leg-in", day: "legs", name: "Leg in", kind: "machine" },
    { id: "leg-out", day: "legs", name: "Leg out", kind: "machine" },
    { id: "chest-press", day: "chest", name: "Chest press", kind: "machine" },
    { id: "chest-fly", day: "chest", name: "Chest fly", kind: "machine" },
    { id: "bench-press", day: "chest", name: "Bench", kind: "barbell" },
    { id: "decline-bench", day: "chest", name: "Decline chest bench", kind: "barbell" },
    { id: "tricep-extension", day: "chest", name: "Tricep extension", kind: "machine" },
    { id: "overhead-tricep", day: "chest", name: "Overhead tricep", kind: "dumbbell" },
    { id: "lat-pulldown", day: "back", name: "Lat pulldown", kind: "machine" },
    { id: "seated-row", day: "back", name: "Seated row", kind: "machine" },
    { id: "pull-up", day: "back", name: "Pull up", kind: "bodyweight" },
    { id: "dumbbell-curl", day: "back", name: "Bicep curl", kind: "dumbbell" },
    { id: "barbell-row", day: "back", name: "Bent over row", kind: "barbell" },
    { id: "hammer-curl", day: "back", name: "Hammer curl", kind: "dumbbell" },
    { id: "lat-pulldown-tension", day: "back", name: "Lat pull down tension", kind: "machine" },
    { id: "shoulder-press", day: "back", name: "Shoulder press", kind: "dumbbell" },
    { id: "mts-row", day: "back", name: "MTS row", kind: "machine" },
    { id: "mts-high-row", day: "back", name: "MTS high row", kind: "machine" },
  ],
  lifts: [], // { id, exercise, weight, at, dateOnly? }
};

// The starter exercises in version 1, used to upgrade logs saved with them.
const VERSION_1 = {
  "squat": ["Squat", "legs"],
  "leg-press": ["Leg press", "legs"],
  "leg-curl": ["Leg curl", "legs"],
  "bench-press": ["Bench press", "chest"],
  "incline-dumbbell-press": ["Incline dumbbell press", "chest"],
  "overhead-press": ["Overhead press", "chest"],
  "deadlift": ["Deadlift", "back"],
  "barbell-row": ["Barbell row", "back"],
  "lat-pulldown": ["Lat pulldown", "back"],
  "dumbbell-curl": ["Dumbbell curl", "back"],
};

const $ = (id) => document.getElementById(id);

let data = load();
let syncBase = data.sync ?? null; // What sync.js last agreed on with the server.
delete data.sync; // Kept apart from the log, but stored with it.
let afterStore = () => {}; // sync.js replaces this to hear about changes.
let startSignIn = () => showMessage(location.protocol === "file:" // sync.js replaces this once it has loaded.
  ? "Open this page at its web address to sign in and sync."
  : "Sign-in hasn't loaded yet. Check your connection and any content blocker, then reload the page.");
let weight = 0;
let drawnPlates = [];
let undoAction = null;
let messageTimer = 0;
let editingId = null;
let chart = null; // { points, x, y } for the chart on screen

/* Data */

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved?.exercises?.length && Array.isArray(saved.lifts)) {
      return saved.version === DEFAULT_DATA.version ? saved : upgrade(saved);
    }
  } catch {
    // Unreadable or blocked storage: start with the defaults.
  }
  return structuredClone(DEFAULT_DATA);
}

// Moves an older log onto the current exercise list without losing any lifts.
function upgrade(saved) {
  // The oldest logs could hold kilograms.
  const lifts = saved.lifts.map(({ unit, ...lift }) =>
    unit === "kg" ? { ...lift, weight: Math.round((lift.weight / KG_PER_LB) * 10) / 10 } : lift);

  const untouched = (e) => VERSION_1[e.id]?.[0] === e.name;
  const remaining = saved.exercises.map((e) => ({ ...e, day: e.day ?? VERSION_1[e.id]?.[1] ?? "legs" }));
  const exercises = DEFAULT_DATA.exercises.map((exercise) => {
    const index = remaining.findIndex((e) => e.id === exercise.id || e.name.toLowerCase() === exercise.name.toLowerCase());
    if (index < 0) return { ...exercise };
    const [match] = remaining.splice(index, 1);
    return untouched(match) ? { ...exercise } : match;
  });

  // Keep the user's own exercises, and old starters only if they have lifts.
  exercises.push(...remaining.filter((e) => !untouched(e) || lifts.some((lift) => lift.exercise === e.id)));

  const selected = typeof saved.selected === "string" ? {} : saved.selected;
  return { version: DEFAULT_DATA.version, day: saved.day ?? "legs", selected, exercises, lifts };
}

// Adds the past workouts once, so any the user later deletes stay deleted.
function addHistory() {
  if (data.hasHistory || typeof HISTORY === "undefined") return 0;
  const past = [];
  for (const [id, entries] of Object.entries(HISTORY)) {
    const starter = DEFAULT_DATA.exercises.find((e) => e.id === id);
    let exercise = data.exercises.find((e) => e.id === id)
      ?? data.exercises.find((e) => e.name.toLowerCase() === starter.name.toLowerCase());
    if (!exercise) {
      exercise = { ...starter };
      data.exercises.push(exercise);
    }
    for (const [date, pounds] of entries) {
      // Midday local time keeps the date right; the real time is unknown.
      past.push({ id: `past-${id}-${date}`, exercise: exercise.id, weight: pounds, at: new Date(`${date}T12:00`).toISOString(), dateOnly: true });
    }
  }
  data.lifts = [...past, ...data.lifts].sort((a, b) => a.at.localeCompare(b.at));
  data.hasHistory = true;
  return past.length;
}

function store() {
  let isStored = true;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...data, sync: syncBase }));
  } catch {
    isStored = false;
  }
  afterStore();
  return isStored;
}

const byDate = (a, b) => Date.parse(a.at) - Date.parse(b.at);
const isId = (value) => typeof value === "string" && /^[\w-]+$/.test(value);

function isExercise(e) {
  return isId(e.id) && typeof e.name === "string" && e.name !== "" && Object.hasOwn(DAYS, e.day)
    && ["barbell", "dumbbell", "machine", "bodyweight"].includes(e.kind);
}

function isLift(l) {
  return isId(l.id) && isId(l.exercise) && typeof l.weight === "number" && l.weight >= 0 && l.weight <= MAX_WEIGHT
    && typeof l.at === "string" && !Number.isNaN(Date.parse(l.at));
}

const round = (value) => Math.round(value * 100) / 100;
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const withUnit = (value) => `${round(value)} lb`;
const dayExercises = (day = data.day) => data.exercises.filter((e) => e.day === day);

function currentExercise() {
  const exercises = dayExercises();
  return exercises.find((e) => e.id === data.selected[data.day]) ?? exercises[0];
}

function liftsFor(id) {
  return data.lifts.filter((lift) => lift.exercise === id);
}

// The heaviest lift. On a tie, the first one set the record.
function recordFor(id) {
  return liftsFor(id).reduce((best, lift) => (!best || lift.weight > best.weight ? lift : best), null);
}

function startingWeight() {
  const last = liftsFor(currentExercise().id).at(-1);
  if (last) return last.weight;
  return { barbell: GEAR.bar, bodyweight: 0 }[currentExercise().kind] ?? GEAR.slab * 2;
}

/* Drawings */

function platesPerSide(total) {
  let left = round((total - GEAR.bar) / 2);
  const loaded = [];
  for (const plate of GEAR.plates) {
    while (left >= plate.weight) {
      loaded.push(plate);
      left = round(left - plate.weight);
    }
  }
  return { loaded, left };
}

function drawBarbell() {
  const { loaded } = platesPerSide(weight);
  let same = 0;
  while (same < loaded.length && loaded[same] === drawnPlates[same]) same++;
  drawnPlates = loaded;

  const total = loaded.reduce((sum, p) => sum + p.width + 2, 0);
  const squeeze = Math.min(1, 225 / total);
  let x = 112;
  const plates = loaded.map((plate, i) => {
    const width = plate.width * squeeze;
    const [fill, ink] = plate.color;
    const label = width >= 13
      ? `<text transform="translate(${x + width / 2} 100) rotate(-90)" fill="${ink}" font-size="${Math.min(15, width * 0.62)}">${plate.weight}</text>`
      : "";
    const shape = `<g class="${i >= same ? "is-new" : ""}"><rect x="${x}" y="${100 - plate.height / 2}" width="${width}" height="${plate.height}" rx="4" fill="${fill}" stroke="var(--outline)" stroke-width="2"/>${label}</g>`;
    x += width + 2 * squeeze;
    return shape;
  });

  // The shaft starts far to the left so it always runs off the edge of the screen.
  return `
    <rect x="-1000" y="95" width="1100" height="10" fill="var(--bar)"/>
    <rect x="100" y="90" width="252" height="20" rx="3" fill="var(--bar)"/>
    <rect x="98" y="78" width="12" height="44" rx="3" fill="var(--bar)" stroke="var(--outline)" stroke-width="2"/>
    ${plates.join("")}`;
}

function drawDumbbell() {
  const kg = weight * KG_PER_LB;
  const half = 30 + Math.min(kg, 60) * 0.95;
  const depth = 34 + Math.min(kg, 60) * 0.6;
  const cut = half * 0.35;
  const head = (x) => `<path d="M${x + 6} ${100 - half}h${depth - 12}l6 ${cut}v${2 * (half - cut)}l-6 ${cut}h${12 - depth}l-6 ${-cut}v${-2 * (half - cut)}z" fill="#46525d" stroke="var(--outline)" stroke-width="2"/>
    <text x="${x + depth / 2}" y="100" fill="#ffffff" font-size="17">${round(weight)}</text>`;
  return `
    <rect x="${200 - 55}" y="91" width="110" height="18" fill="var(--bar)"/>
    ${head(200 - 50 - depth)}${head(250)}`;
}

function drawStack() {
  const slabs = 16;
  const lifted = Math.min(slabs, Math.ceil(weight / GEAR.slab));
  let shapes = `<rect x="196" y="0" width="8" height="12" fill="var(--bar)"/>`;
  for (let i = 0; i < slabs; i++) {
    const y = 12 + i * 11.5;
    const inUse = i < lifted;
    shapes += `<rect x="130" y="${y}" width="140" height="9.5" rx="1.5" fill="${inUse ? "#46525d" : "none"}" stroke="${inUse ? "var(--outline)" : "var(--bar)"}" stroke-width="1.5"/>`;
  }
  if (lifted) {
    const y = 12 + (lifted - 1) * 11.5 + 4.75;
    shapes += `<path d="M200 ${y}H292" stroke="#f2b705" stroke-width="4"/><circle cx="296" cy="${y}" r="8" fill="#f2b705" stroke="var(--outline)" stroke-width="2"/>`;
  }
  return shapes;
}

// A pull-up bar, with any added weight hanging from it.
function drawBodyweight() {
  let shapes = `
    <rect x="-1000" y="14" width="1352" height="12" rx="3" fill="var(--bar)"/>
    <rect x="96" y="10" width="52" height="20" rx="4" fill="#46525d" stroke="var(--outline)" stroke-width="2"/>
    <rect x="252" y="10" width="52" height="20" rx="4" fill="#46525d" stroke="var(--outline)" stroke-width="2"/>`;
  if (weight > 0) {
    const radius = 26 + Math.min(weight, 100) * 0.3;
    shapes += `
      <path d="M200 26V${128 - radius}" stroke="var(--outline)" stroke-width="4" stroke-dasharray="7 3"/>
      <circle cx="200" cy="128" r="${radius}" fill="#46525d" stroke="var(--outline)" stroke-width="2"/>
      <text x="200" y="128" fill="#ffffff" font-size="18">${round(weight)}</text>`;
  }
  return shapes;
}

/* Rendering */

function renderDrawing() {
  const { kind } = currentExercise();
  const draw = { barbell: drawBarbell, dumbbell: drawDumbbell, machine: drawStack, bodyweight: drawBodyweight }[kind];
  if (kind !== "barbell") drawnPlates = [];
  const align = kind === "barbell" ? "xMinYMid" : "xMidYMid";
  $("drawing").innerHTML = `<svg viewBox="0 0 400 200" preserveAspectRatio="${align} meet">${draw()}</svg>`;
}

function loadNote() {
  const { kind } = currentExercise();
  if (kind === "dumbbell") return "Weight of one dumbbell.";
  if (kind === "machine") return "Weight set on the machine.";
  if (kind === "bodyweight") return weight ? "Weight added to your body." : "Bodyweight only, nothing added.";
  const { bar } = GEAR;
  if (weight < bar) return `Lighter than a ${withUnit(bar)} bar.`;
  const { loaded, left } = platesPerSide(weight);
  if (!loaded.length && !left) return `Just the ${withUnit(bar)} bar.`;
  if (left) return `Standard plates get as close as ${withUnit(weight - left * 2)}.`;
  return `${withUnit(bar)} bar, each side ${loaded.map((p) => p.weight).join(" + ")}.`;
}

function renderWeight({ keepInput = false } = {}) {
  const best = recordFor(currentExercise().id);
  let note = "Your first lift sets the record.";
  let isRecord = false;
  if (best) {
    const difference = round(weight - best.weight);
    isRecord = difference > 0;
    note = `Record ${withUnit(best.weight)}. `;
    if (isRecord) note += `This beats it by ${withUnit(difference)}.`;
    else if (difference === 0) note += "This matches it.";
    else note += `${withUnit(-difference)} to go.`;
  }

  const input = $("weight");
  if (!keepInput) input.value = round(weight);
  $("weight-sizer").textContent = input.value;
  $("weight-sizer").parentElement.style.setProperty("--chars", Math.max(3, input.value.length));
  $("record-note").textContent = note;
  $("load-note").textContent = loadNote();
  $("lift-form").classList.toggle("is-record", isRecord);
  $("save").textContent = `Save ${withUnit(weight)}`;
  renderDrawing();
}

const isToday = (at) => new Date(at).toDateString() === new Date().toDateString();

function renderExerciseRow() {
  const row = $("exercises");
  const exercises = dayExercises();
  const key = exercises.map((e) => `${e.id}:${e.name}`).join("|");
  const isNewRow = row.dataset.key !== key;

  // Rebuild only when the list changes, so focus and scroll position survive a tap.
  if (isNewRow) {
    row.dataset.key = key;
    row.replaceChildren(
      ...exercises.map((exercise) => {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "radio";
        input.name = "exercise";
        input.value = exercise.id;
        input.addEventListener("change", () => selectExercise(exercise.id));
        label.append(input, element("span", "", exercise.name));
        return label;
      }),
    );
  }

  for (const input of row.querySelectorAll("input")) {
    const name = input.nextElementSibling;
    const isDone = liftsFor(input.value).some((lift) => isToday(lift.at));
    input.checked = input.value === currentExercise().id;
    name.querySelector("svg")?.remove();
    if (isDone) {
      name.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 14 14" role="img" aria-label="Logged today:"><path d="M1.5 7.5 5.5 11.5 12.5 3" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>');
    }
    if (input.checked) {
      const label = input.parentElement;
      const isCalm = isNewRow || matchMedia("(prefers-reduced-motion: reduce)").matches;
      row.scrollTo({ left: label.offsetLeft - (row.clientWidth - label.offsetWidth) / 2, behavior: isCalm ? "auto" : "smooth" });
    }
  }
}

function renderExercise() {
  renderExerciseRow();

  const { step, plates } = GEAR;
  $("step-down").textContent = `\u2212 ${step}`;
  $("step-down").setAttribute("aria-label", `Remove ${withUnit(step)}`);
  $("step-up").textContent = `+ ${step}`;
  $("step-up").setAttribute("aria-label", `Add ${withUnit(step)}`);

  $("plates").hidden = currentExercise().kind !== "barbell";
  $("plates").replaceChildren(
    ...plates.map((plate) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "plate";
      button.textContent = plate.weight;
      button.setAttribute("aria-label", `Add ${withUnit(plate.weight)} to each side`);
      button.style.setProperty("--plate", plate.color[0]);
      button.style.setProperty("--plate-ink", plate.color[1]);
      button.addEventListener("click", () => setWeight(Math.max(weight, GEAR.bar) + plate.weight * 2));
      return button;
    }),
  );
}

function formatDay(at) {
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  const options = { day: "numeric", month: "short" };
  if (date.getFullYear() !== today.getFullYear()) options.year = "numeric";
  return date.toLocaleDateString(undefined, options);
}

// Short enough to fit under a day's name on a phone.
function timeSince(at) {
  const midnight = (date) => new Date(date).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(Date.now()) - midnight(at)) / 864e5);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} wk ago`;
  if (days < 730) return `${Math.floor(days / 30.44)} mo ago`;
  return `${Math.floor(days / 365.25)} yr ago`;
}

function renderDays() {
  document.querySelector(`input[name="day"][value="${data.day}"]`).checked = true;
  for (const day of Object.keys(DAYS)) {
    const ids = dayExercises(day).map((e) => e.id);
    const dates = data.lifts.filter((lift) => ids.includes(lift.exercise)).map((lift) => lift.at);
    $(`last-${day}`).textContent = dates.length ? timeSince(dates.sort().at(-1)) : "Not yet";
  }
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderHistory() {
  $("records-title").textContent = `${DAYS[data.day]} records`;
  $("records").replaceChildren(
    ...dayExercises().map((exercise) => {
      const best = recordFor(exercise.id);
      const button = element("button", "record");
      button.type = "button";
      button.setAttribute("aria-pressed", exercise.id === currentExercise().id);

      const name = element("span", "record-name", exercise.name);
      if (best) name.append(element("span", "record-date", formatDay(best.at)));

      const value = element("span", best ? "record-weight" : "record-none", best ? `${round(best.weight)} ` : "No lifts yet");
      if (best) {
        const unit = document.createElement("small");
        unit.textContent = "lb";
        value.append(unit);
      }

      button.append(name, value);
      button.addEventListener("click", () => {
        selectExercise(exercise.id);
        $("lift-form").scrollIntoView({ block: "start" });
        document.querySelector('input[name="exercise"]:checked').focus({ preventScroll: true });
      });

      const item = document.createElement("li");
      item.append(button);
      return item;
    }),
  );

  const ids = dayExercises().map((e) => e.id);
  const recent = data.lifts.filter((lift) => ids.includes(lift.exercise)).slice(-RECENT_COUNT).reverse();
  $("recent-empty").hidden = recent.length > 0;
  $("recent").replaceChildren(
    ...recent.map((lift) => {
      const exercise = data.exercises.find((e) => e.id === lift.exercise);
      const time = new Date(lift.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
      const name = element("span", "recent-name", exercise.name);
      name.append(element("span", "recent-time", lift.dateOnly ? formatDay(lift.at) : `${formatDay(lift.at)}, ${time}`));

      const remove = element("button", "text-button", "Delete");
      remove.type = "button";
      remove.setAttribute("aria-label", `Delete ${exercise.name}, ${withUnit(lift.weight)}`);
      remove.addEventListener("click", () => deleteLift(lift));

      const item = document.createElement("li");
      item.append(name, element("span", "recent-weight", withUnit(lift.weight)), remove);
      return item;
    }),
  );
}

function renderAll(options) {
  renderDays();
  renderExercise();
  renderWeight(options);
  renderProgress();
  renderHistory();
  noteStart();
}

/* Progress */

// The heaviest lift of each day, oldest first. The first day is a start, not a new record.
function progressFor(id) {
  const days = new Map();
  for (const lift of liftsFor(id)) {
    const day = new Date(lift.at).setHours(0, 0, 0, 0);
    days.set(day, Math.max(days.get(day) ?? 0, lift.weight));
  }
  let best = Infinity;
  return [...days].sort((a, b) => a[0] - b[0]).map(([day, value], i) => {
    const isBest = i > 0 && value > best;
    best = i === 0 ? value : Math.max(best, value);
    return { day, weight: value, isBest };
  });
}

function renderProgress() {
  const exercise = currentExercise();
  const points = progressFor(exercise.id);
  const hasChart = points.length > 1;
  $("progress-title").textContent = `${exercise.name} progress`;
  $("chart").hidden = !hasChart;
  $("chart-table").hidden = !hasChart;
  $("chart-key").hidden = !points.some((p) => p.isBest);
  chart = null;

  if (!hasChart) {
    $("progress-summary").textContent = points.length
      ? "You have one day logged. Save a lift on another day to see your progress."
      : "Save a lift on two different days to see your progress.";
    return;
  }

  const first = points[0];
  const change = round(points.at(-1).weight - first.weight);
  const direction = change > 0 ? `Up ${withUnit(change)} since` : change < 0 ? `Down ${withUnit(-change)} since` : "Same weight as";
  $("progress-summary").textContent = `${direction} ${formatDay(first.day)}.`;

  $("chart-rows").replaceChildren(
    ...points.slice().reverse().map((point) => {
      const row = document.createElement("tr");
      row.append(element("td", "", formatDay(point.day)), element("td", "", withUnit(point.weight) + (point.isBest ? ", new record" : "")));
      return row;
    }),
  );
  drawChart(points);
}

function weightTicks(points) {
  const weights = points.map((p) => p.weight);
  const low = Math.min(...weights);
  const high = Math.max(...weights);
  const step = [1, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((s) => (high - low) / s <= 3) ?? 500;
  const start = Math.max(0, Math.floor(low / step) * step);
  const end = Math.max(Math.ceil(high / step) * step, start + step);
  return Array.from({ length: Math.round((end - start) / step) + 1 }, (_, i) => start + i * step);
}

function drawChart(points) {
  const width = $("chart").clientWidth;
  const height = width < 600 ? 220 : 280;
  const area = { left: 44, right: width - 28, top: 32, bottom: height - 30 };
  const ticks = weightTicks(points);
  const from = points[0].day;
  const span = points.at(-1).day - from;
  const x = (day) => area.left + 8 + ((day - from) / span) * (area.right - area.left - 8);
  const y = (value) => area.bottom - ((value - ticks[0]) / (ticks.at(-1) - ticks[0])) * (area.bottom - area.top);

  const grid = ticks.map((tick) => `
    <line class="chart-grid" x1="${area.left}" x2="${width}" y1="${y(tick)}" y2="${y(tick)}"/>
    <text x="${area.left - 10}" y="${y(tick)}" text-anchor="end" dominant-baseline="central">${tick}</text>`).join("");

  // When days are packed tightly, only records and the latest day keep a dot.
  const isRoomy = (area.right - area.left) / points.length > 14;
  const dots = points.map((p, i) => (isRoomy || p.isBest || i === points.length - 1
    ? `<circle class="chart-dot${p.isBest ? " is-best" : ""}" cx="${x(p.day)}" cy="${y(p.weight)}" r="${p.isBest ? 6.5 : 5}"/>`
    : "")).join("");

  const last = points.at(-1);
  $("chart-drawing").innerHTML = `<svg width="${width}" height="${height}">
    ${grid}
    <text x="${area.left}" y="${height - 6}">${formatDay(from)}</text>
    <text x="${width}" y="${height - 6}" text-anchor="end">${formatDay(last.day)}</text>
    <line class="chart-cursor" id="chart-cursor" y1="${area.top}" y2="${area.bottom}" visibility="hidden"/>
    <polyline class="chart-line" points="${points.map((p) => `${x(p.day)},${y(p.weight)}`).join(" ")}"/>
    ${dots}
    <text class="chart-last" id="chart-last" x="${width}" y="${y(last.weight) - 16}" text-anchor="end">${withUnit(last.weight)}</text>
  </svg>`;
  $("chart-tip").replaceChildren();
  chart = { points, x, y, active: -1 };
}

function showPoint(index) {
  if (!chart) return;
  chart.active = index;
  const tip = $("chart-tip");
  const point = chart.points[index];
  $("chart-cursor").setAttribute("visibility", point ? "visible" : "hidden");
  $("chart-last").setAttribute("visibility", point ? "hidden" : "visible");
  if (!point) {
    tip.replaceChildren();
    return;
  }
  const x = chart.x(point.day);
  const y = chart.y(point.weight);
  $("chart-cursor").setAttribute("x1", x);
  $("chart-cursor").setAttribute("x2", x);
  tip.replaceChildren(element("strong", "", withUnit(point.weight)), formatDay(point.day) + (point.isBest ? ", new record" : ""));
  const left = Math.min(Math.max(0, x - tip.offsetWidth / 2), $("chart").clientWidth - tip.offsetWidth);
  const above = y - tip.offsetHeight - 14;
  tip.style.transform = `translate(${left}px, ${above < -12 ? y + 14 : above}px)`;
}

function pointAt(event) {
  if (!chart) return;
  const x = event.clientX - $("chart").getBoundingClientRect().left;
  const distances = chart.points.map((p) => Math.abs(chart.x(p.day) - x));
  showPoint(distances.indexOf(Math.min(...distances)));
}

// Shows lifts that arrived from another device without disturbing a weight being entered.
let shownStart = null; // The exercise and weight the panel opened with.

function noteStart() {
  shownStart = { id: currentExercise().id, weight: startingWeight() };
}

function refreshFromSync() {
  const isUntouched = shownStart?.id !== currentExercise().id || weight === shownStart.weight;
  const isTyping = document.activeElement === $("weight");
  if (isUntouched && !isTyping) weight = startingWeight();
  renderAll({ keepInput: isTyping });
}

/* Actions */

function showMessage(text, undo = null, stay = false) {
  $("message-text").textContent = text;
  $("message").classList.add("is-open");
  undoAction = undo;
  $("undo").hidden = !undo;
  clearTimeout(messageTimer);
  if (!stay) messageTimer = setTimeout(hideMessage, 8000);
}

function hideMessage() {
  // Wait while someone is on the Undo button.
  if ($("message").matches(":hover, :focus-within")) {
    messageTimer = setTimeout(hideMessage, 2000);
    return;
  }
  $("message").classList.remove("is-open");
  $("message-text").textContent = "";
  undoAction = null;
}

// Saves, redraws, and says so if the browser refused to keep the data.
function commit(text, undo, stay = false) {
  const stored = store();
  renderAll();
  showMessage(stored ? text : "This browser is blocking storage, so lifts will be lost when you close the page. Allow site data to keep them.", undo, stay || !stored);
}

function setWeight(value, options) {
  weight = round(Math.min(MAX_WEIGHT, Math.max(0, value)));
  renderWeight(options);
}

function selectExercise(id) {
  data.selected[data.day] = id;
  store();
  weight = startingWeight();
  renderAll();
}

function parseWeight(text) {
  const cleaned = text.trim().replace(",", ".");
  return /^(\d+\.?\d*|\.\d+)$/.test(cleaned) ? Number(cleaned) : NaN;
}

function saveLift() {
  const typed = parseWeight($("weight").value);
  const isEnough = typed > 0 || (typed === 0 && currentExercise().kind === "bodyweight");
  if (!isEnough || typed > MAX_WEIGHT) {
    showMessage(`Enter a weight up to ${MAX_WEIGHT} lb, such as 42.5.`);
    $("weight").focus();
    return;
  }
  weight = round(typed);

  const exercise = currentExercise();
  const best = recordFor(exercise.id);
  const lift = { id: newId(), exercise: exercise.id, weight, at: new Date().toISOString() };
  const isRecord = best && lift.weight > best.weight;
  data.lifts.push(lift);
  commit(
    isRecord ? `Saved. ${withUnit(weight)} is your new ${exercise.name} record.` : `Saved ${withUnit(weight)} for ${exercise.name}.`,
    () => {
      data.lifts = data.lifts.filter((l) => l.id !== lift.id);
      commit(`Removed ${withUnit(lift.weight)} for ${exercise.name}.`);
    },
  );
}

function deleteLift(lift) {
  const index = data.lifts.indexOf(lift);
  data.lifts.splice(index, 1);
  commit("Deleted the lift.", () => {
    data.lifts.splice(index, 0, lift);
    commit("Restored the lift.");
  });
  $("undo").focus();
}

function openDialog(exercise) {
  editingId = exercise?.id ?? null;
  $("dialog-title").textContent = exercise ? "Edit exercise" : "Add exercise";
  $("dialog-save").textContent = exercise ? "Save changes" : "Add exercise";
  $("dialog-delete").hidden = !exercise || dayExercises(exercise.day).length === 1;
  $("exercise-name").value = exercise?.name ?? "";
  $("name-error").textContent = "";
  $("day-error").textContent = "";
  document.querySelector(`input[name="exercise-day"][value="${exercise?.day ?? data.day}"]`).checked = true;
  document.querySelector(`input[name="kind"][value="${exercise?.kind ?? "barbell"}"]`).checked = true;
  $("exercise-dialog").showModal();
}

function saveExercise() {
  const name = $("exercise-name").value.trim();
  const kind = document.querySelector('input[name="kind"]:checked').value;
  const day = document.querySelector('input[name="exercise-day"]:checked').value;
  $("name-error").textContent = "";
  $("day-error").textContent = "";
  const taken = data.exercises.some((e) => e.id !== editingId && e.name.toLowerCase() === name.toLowerCase());
  if (!name || taken) {
    $("name-error").textContent = name ? `${name} is already in your list. Use a different name.` : "Enter a name for the exercise.";
    $("exercise-name").focus();
    return;
  }

  const existing = data.exercises.find((e) => e.id === editingId);
  if (existing && existing.day !== day && dayExercises(existing.day).length === 1) {
    $("day-error").textContent = `${name} is the only ${existing.day} exercise. Add another one before moving it.`;
    return;
  }

  if (existing) {
    const moved = existing.day !== day;
    Object.assign(existing, { name, kind, day });
    if (moved) {
      data.day = day;
      data.selected[day] = existing.id;
    }
  } else {
    const exercise = { id: newId(), day, name, kind };
    data.exercises.push(exercise);
    data.day = day;
    data.selected[day] = exercise.id;
    weight = startingWeight();
  }
  $("exercise-dialog").close();
  commit(existing ? `Saved changes to ${name}.` : `Added ${name}.`);
}

function deleteExercise() {
  const index = data.exercises.findIndex((e) => e.id === editingId);
  const [exercise] = data.exercises.splice(index, 1);
  const lifts = liftsFor(exercise.id);
  data.lifts = data.lifts.filter((lift) => lift.exercise !== exercise.id);
  weight = startingWeight();
  $("exercise-dialog").close();
  commit(`Deleted ${exercise.name} and its lifts.`, () => {
    data.exercises.splice(index, 0, exercise);
    data.lifts = [...data.lifts, ...lifts].sort(byDate);
    data.day = exercise.day;
    data.selected[exercise.day] = exercise.id;
    weight = startingWeight();
    commit(`Restored ${exercise.name}.`);
  }, true); // Stays open: this can remove a lot of history.
}

/* Backup */

function backUp() {
  const now = new Date();
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  link.download = `workout-log-${date}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  showMessage(`Backed up ${data.lifts.length} lifts to ${link.download}.`);
}

// Reads a backup, or returns null if any part of it is not a workout log.
function parseBackup(text) {
  try {
    const parsed = JSON.parse(text);
    const backup = parsed.version === DEFAULT_DATA.version ? parsed : upgrade(parsed);
    const ids = new Set(backup.exercises.map((e) => e.id));
    const isValid = backup.exercises.every(isExercise) && backup.lifts.every((l) => isLift(l) && ids.has(l.exercise));
    return isValid ? backup : null;
  } catch {
    return null;
  }
}

// Adds what the backup has and this log lacks. Nothing already here is changed or removed.
function restoreBackup(text) {
  const backup = parseBackup(text);
  if (!backup) {
    showMessage("That file isn't a workout log backup. Choose a file saved with Back up.");
    return;
  }

  const added = new Set();
  const matches = new Map();
  for (const exercise of backup.exercises) {
    let match = data.exercises.find((e) => e.id === exercise.id)
      ?? data.exercises.find((e) => e.name.toLowerCase() === exercise.name.toLowerCase());
    if (!match) {
      match = exercise;
      added.add(exercise.id);
      data.exercises.push(exercise);
    }
    matches.set(exercise.id, match.id);
  }
  const known = new Set(data.lifts.map((lift) => lift.id));
  const missing = backup.lifts.filter((lift) => !known.has(lift.id));
  data.lifts.push(...missing.map((lift) => ({ ...lift, exercise: matches.get(lift.exercise) })));
  data.lifts.sort(byDate);
  data.hasHistory ||= Boolean(backup.hasHistory);
  weight = startingWeight();

  commit(missing.length ? `Restored ${missing.length} lifts.` : "Every lift in that backup is already here.", missing.length ? () => {
    const restored = new Set(missing.map((lift) => lift.id));
    data.lifts = data.lifts.filter((lift) => !restored.has(lift.id));
    data.exercises = data.exercises.filter((e) => !added.has(e.id) || liftsFor(e.id).length);
    weight = startingWeight();
    commit("Removed the restored lifts.");
  } : null);
}

/* Events */

$("lift-form").addEventListener("submit", (event) => {
  event.preventDefault();
  saveLift();
});
$("step-down").addEventListener("click", () => setWeight(weight - GEAR.step));
$("step-up").addEventListener("click", () => setWeight(weight + GEAR.step));
$("weight").addEventListener("focus", (event) => event.target.select());
$("weight").addEventListener("input", (event) => {
  setWeight(parseWeight(event.target.value) || 0, { keepInput: true });
});
$("undo").addEventListener("click", () => undoAction?.());

document.querySelectorAll('input[name="day"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    data.day = radio.value;
    store();
    weight = startingWeight();
    renderAll();
  });
});

$("sign-in").addEventListener("click", () => startSignIn());
$("header-sign-in").addEventListener("click", () => startSignIn());
$("back-up").addEventListener("click", backUp);
$("restore").addEventListener("click", () => $("restore-file").click());
$("restore-file").addEventListener("change", async (event) => {
  const [file] = event.target.files;
  if (file) restoreBackup(await file.text());
  event.target.value = ""; // Lets the same file be chosen again.
});

$("add-exercise").addEventListener("click", () => openDialog(null));
$("edit-exercise").addEventListener("click", () => openDialog(currentExercise()));
$("dialog-cancel").addEventListener("click", () => $("exercise-dialog").close());
$("dialog-delete").addEventListener("click", deleteExercise);
$("exercise-form").addEventListener("submit", (event) => {
  event.preventDefault();
  saveExercise();
});

$("chart").addEventListener("pointermove", pointAt);
$("chart").addEventListener("pointerdown", pointAt);
$("chart").addEventListener("pointerleave", () => showPoint(-1));
$("chart").addEventListener("blur", () => showPoint(-1));
$("chart").addEventListener("keydown", (event) => {
  const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!move || !chart) return;
  event.preventDefault();
  const last = chart.points.length - 1;
  showPoint(chart.active < 0 ? last : Math.min(last, Math.max(0, chart.active + move)));
});
window.addEventListener("resize", () => chart && drawChart(chart.points));

const added = addHistory();
weight = startingWeight();
if (added) commit(`Added ${added} past lifts to your log.`);
else renderAll();
document.fonts.ready.then(renderExerciseRow); // Centre again once the typeface has set the widths.

if (location.protocol === "file:") {
  $("sync-status").textContent = "Open this page at its web address to sign in and sync.";
} else if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {}); // Only needed for opening offline.
}
