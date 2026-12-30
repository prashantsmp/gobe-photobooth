// GoBe Photobooth — screen app. Every screen change goes through go().
// ATTRACT -> STARTING -> PREVIEW -> COUNTDOWN -> RESULT -> ATTRACT; camera lost -> PAUSED -> ATTRACT.
// Must run on Chromium 91: no array.at, Object.hasOwn, structuredClone, the dialog element (see CLAUDE.md §6).
import { loadSetup } from './js/setup.js';
import { startCamera, stopStream, captureFrame } from './js/camera.js';
import { composePhoto, FULL_WINDOW, FOCUS } from './js/compose.js';

const ONE_SECOND_MS = 1000;

// Which <section> each state shows. STARTING and COUNTDOWN are variants of the preview.
const SECTIONS = {
  attract: 'screen-attract',
  starting: 'screen-preview',
  preview: 'screen-preview',
  countdown: 'screen-preview',
  result: 'screen-result',
  paused: 'screen-paused'
};

const state = {
  screen: 'attract',
  step: 0,             // goes up on every screen change, so slow async work can tell it is out of date
  timer: null,         // idle timeout, or the camera retry while PAUSED
  config: null,
  window: FULL_WINDOW, // where the photo goes on the 1080 x 1920 canvas
  frameImage: null,    // null = plain photo, no frame
  stream: null,
  raw: null,           // full-resolution capture, kept until the guest is done
  photoUrl: null
};

function el(id) { return document.getElementById(id); }

function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

function go(screen) {
  state.screen = screen;
  state.step += 1;
  if (screen === 'attract' || screen === 'starting' || screen === 'paused') {
    stopCamera();
    clearPhoto();
  }
  document.querySelectorAll('.screen').forEach(function (section) {
    section.classList.toggle('is-active', section.id === SECTIONS[screen]);
  });
  el('preview').classList.toggle('is-starting', screen === 'starting');
  el('preview').classList.toggle('is-counting', screen === 'countdown');
  restartTimer();
}

// PAUSED has no idle timeout: ATTRACT would invite guests to a camera that isn't there.
function restartTimer() {
  clearTimeout(state.timer);
  if (state.screen === 'attract') return;
  if (state.screen === 'paused') {
    state.timer = setTimeout(retryCamera, state.config.cameraRetrySeconds * ONE_SECOND_MS);
    return;
  }
  state.timer = setTimeout(function () {
    console.info('[idle] no touch on ' + state.screen + ' — back to attract');
    go('attract');
  }, state.config.idleTimeoutSeconds * ONE_SECOND_MS);
}

function stopCamera() {
  stopStream(state.stream);
  state.stream = null;
  el('preview-video').srcObject = null;
}

// Nothing of the guest stays in memory once they leave (CLAUDE.md §10).
function clearPhoto() {
  if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
  state.photoUrl = null;
  el('result-photo').removeAttribute('src');
  if (state.raw) state.raw.width = 0;
  state.raw = null;
}

async function startSession() {
  if (state.screen !== 'attract' && state.screen !== 'result') return;
  go('starting');
  const step = state.step;
  try {
    const stream = await startCamera(state.config.camera);
    if (step !== state.step) { stopStream(stream); return; }
    state.stream = stream;
    // Fires when a call or an unplug takes the camera, not when we stop it ourselves.
    stream.getVideoTracks()[0].addEventListener('ended', function () {
      if (state.stream !== stream) return;
      console.warn('[camera] lost');
      go('paused');
    });
    const video = el('preview-video');
    video.srcObject = stream;
    await video.play();
    if (step !== state.step) return;
    console.info('[camera] asked for ' + state.config.camera.width + 'x' + state.config.camera.height +
      ', got ' + video.videoWidth + 'x' + video.videoHeight);
    go('preview');
  } catch (err) {
    if (step !== state.step) return;
    console.error('[camera] could not start', err);
    go('paused');
  }
}

async function retryCamera() {
  const step = state.step;
  try {
    stopStream(await startCamera(state.config.camera));
    if (step !== state.step) return;
    console.info('[camera] back');
    go('attract');
  } catch (err) {
    console.warn('[camera] still not available', err);
    if (step === state.step) restartTimer();
  }
}

async function takePhoto() {
  if (state.screen !== 'preview') return;
  go('countdown');
  const step = state.step;
  for (let n = state.config.countdownSeconds; n > 0; n--) {
    el('countdown').textContent = String(n);
    await sleep(ONE_SECOND_MS);
    if (step !== state.step) return;
  }
  try {
    state.raw = captureFrame(el('preview-video'));
    stopCamera(); // heat, and the guest isn't filmed while looking at the result
    if (state.raw.width === 0) throw new Error('camera gave an empty frame');
    await showResult(step);
  } catch (err) {
    console.error('[capture] failed', err);
    if (step === state.step) go('attract');
  }
}

async function showResult(step) {
  const started = performance.now();
  const size = state.raw.width + 'x' + state.raw.height;
  const blob = await composePhoto(state.raw, state.window, state.frameImage);
  if (step !== state.step) return;
  console.info('[compose] ' + size + ' -> JPEG ' +
    Math.round(blob.size / 1024) + ' KB in ' + Math.round(performance.now() - started) + ' ms');
  state.photoUrl = URL.createObjectURL(blob);
  el('result-photo').src = state.photoUrl;
  go('result');
}

// Places the live preview exactly where the photo will sit in the frame, frame on top.
function layoutPreview(frame) {
  const video = el('preview-video');
  video.style.left = state.window.x + 'px';
  video.style.top = state.window.y + 'px';
  video.style.width = state.window.w + 'px';
  video.style.height = state.window.h + 'px';
  video.style.objectPosition = (FOCUS.x * 100) + '% ' + (FOCUS.y * 100) + '%';
  if (frame) el('preview-frame').src = 'frames/' + frame.file;
}

// Phase 1 uses one frame: the event's default, else its first. Choosing comes in Phase 3.
// Returns the frame in use, or null for a plain photo.
function useFrame(setup) {
  const frame = setup.frames.find(function (f) { return f.id === setup.event.defaultFrame; }) ||
    setup.frames[0];
  if (!frame) {
    console.warn('[frames] no usable frames for this event — using a plain photo');
    return null;
  }
  state.frameImage = frame.image;
  state.window = frame.window;
  return frame;
}

async function start() {
  try {
    const setup = await loadSetup();
    state.config = setup.config;
    el('event-title').textContent = setup.event.title;
    el('privacy').textContent = 'Photos are kept for ' + setup.config.retentionHours +
      ' hours so you can download them, then deleted.';
    layoutPreview(useFrame(setup));
    el('screen-attract').addEventListener('click', startSession);
    el('btn-take').addEventListener('click', takePhoto);
    el('btn-retake').addEventListener('click', startSession);
    el('btn-done').addEventListener('click', function () { go('attract'); });
    document.addEventListener('pointerdown', function () {
      if (state.screen !== 'paused') restartTimer(); // a tap must not delay the camera retry
    });
  } catch (err) {
    // Never show a raw error to guests; log it for us.
    console.error('[setup]', err);
    el('event-title').textContent = 'Photobooth';
    el('attract-message').textContent = 'Starting up…';
  }
}

start();
