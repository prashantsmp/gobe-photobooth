// Loads config.json -> the active event file -> only that event's usable frames.
// JSON is fetched with no-store so an edited config takes effect on the next page load.
import { CANVAS } from './compose.js';

const MAX_FRAMES = 6; // more is a worse experience, not a better one (CLAUDE.md §4.4)

async function fetchJson(path) {
  const response = await fetch(path, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error('Could not load ' + path + ' (HTTP ' + response.status + ')');
  }
  return response.json();
}

// Why a frame can't be used, or null when it is fine.
export function frameProblem(frame, image) {
  if (image.naturalWidth !== CANVAS.w || image.naturalHeight !== CANVAS.h) {
    return 'image is ' + image.naturalWidth + 'x' + image.naturalHeight +
      ', must be ' + CANVAS.w + 'x' + CANVAS.h;
  }
  const win = frame.window;
  if (!win || ![win.x, win.y, win.w, win.h].every(Number.isFinite)) return 'window needs numbers x, y, w, h';
  if (win.w <= 0 || win.h <= 0 || win.x < 0 || win.y < 0 ||
      win.x + win.w > CANVAS.w || win.y + win.h > CANVAS.h) {
    return 'window is outside the canvas';
  }
  return null;
}

// Returns the frame with its loaded image, or null (logged) when it can't be used.
async function checkFrame(id, allFrames) {
  try {
    const frame = allFrames.find(function (f) { return f.id === id; });
    if (!frame) throw new Error('not in frames.json');
    const image = await loadImage('frames/' + frame.file);
    const problem = frameProblem(frame, image);
    if (problem) throw new Error(problem);
    return Object.assign({}, frame, { image: image });
  } catch (err) {
    console.warn('[frames] "' + id + '" skipped: ' + err.message);
    return null;
  }
}

async function loadFrames(ids) {
  try {
    const allFrames = await fetchJson('frames/frames.json');
    const checked = await Promise.all(ids.map(function (id) { return checkFrame(id, allFrames); }));
    const usable = checked.filter(Boolean);
    if (usable.length === 0) console.warn('[frames] none usable — using a plain photo');
    if (usable.length > MAX_FRAMES) {
      console.warn('[frames] ' + usable.length + ' active, showing the first ' + MAX_FRAMES);
    }
    return usable.slice(0, MAX_FRAMES);
  } catch (err) {
    console.warn('[frames] could not read the frame list — using a plain photo', err);
    return [];
  }
}

export async function loadSetup() {
  const config = await fetchJson('config.json');
  const event = await fetchJson('events/' + config.activeEvent + '.json');
  return { config: config, event: event, frames: await loadFrames(event.frames) };
}

function loadImage(src) {
  return new Promise(function (resolve, reject) {
    const image = new Image();
    image.onload = function () { resolve(image); };
    image.onerror = function () { reject(new Error('Could not load image ' + src)); };
    image.src = src;
  });
}
