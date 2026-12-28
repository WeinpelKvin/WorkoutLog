# Workout Log

A static website built with plain HTML, CSS and JavaScript. It has no build step.

## Structure

```
index.html        Main page
css/styles.css    Styles
js/main.js        Scripts
js/history.js     Optional past workouts. Personal, so not in the repository
assets/fonts/     Archivo typeface and its licence
assets/images/    Images and other static files
```

## Data

Lifts are saved in the browser's local storage, so they stay on one device and
are lost if you clear the browser's site data. Use Back up and Restore at the
bottom of the page to keep a copy or move your log to another device.

## Running locally

Open `index.html` in a browser, or start a local server:

```
npm run dev
```

Then visit http://localhost:3000.
