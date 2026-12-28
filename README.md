# Workout Log

A static website built with plain HTML, CSS and JavaScript. It has no build step.

## Structure

```
index.html        Main page
css/styles.css    Styles
js/main.js        Logging, records, progress and backup
js/sync.js        Google sign-in and syncing with Firestore
sw.js             Lets the page open offline
js/history.js     Optional past workouts. Personal, so not in the repository
assets/fonts/     Archivo typeface and its licence
assets/images/    Images and other static files
```

## Data

Every device keeps a full copy of the log in the browser's local storage. While
you are signed in, sync.js keeps it in step with Firestore, under
`users/{uid}/exercises` and `users/{uid}/lifts`. The Firestore rules decide who
can read it. Back up and Restore save or add lifts from a file.

## Running locally

Open `index.html` in a browser, or start a local server:

```
npm run dev
```

Then visit http://localhost:3000.
