// GoBe Photobooth — screen app. Every screen change goes through go().
// ATTRACT -> STARTING -> PREVIEW -> COUNTDOWN -> CHOOSE -> UPLOADING -> SHARE -> ATTRACT.
// Upload failed -> ERROR -> UPLOADING or ATTRACT. Camera lost -> PAUSED -> ATTRACT.
// With one frame CHOOSE is a review screen, so no photo is sent before the guest has seen it.
// Over the 200-line cap on purpose: the whole guest flow reads top to bottom in one file.
// Must run on Chromium 91: no array.at, Object.hasOwn, structuredClone, the dialog element (see CLAUDE.md §6).
import { loadSetup } from './js/setup.js';
import { startCamera, stopStream, captureFrame } from './js/camera.js';
import { composePhoto, NO_FRAME, FOCUS } from './js/compose.js';
import { drawChoices, centreOn, chosenFrame, clearChoices } from './js/choose.js';
import { uploadPhoto } from './js/upload.js';
import { drawQr } from './js/qr.js';

const ONE_SECOND_MS = 1000;

// Which <section> each state shows. STARTING and COUNTDOWN are variants of the preview.
const SECTIONS = {
  attract: 'screen-attract',
  starting: 'screen-preview',
  preview: 'screen-preview',
  countdown: 'screen-preview',
  choose: 'screen-choose',
  uploading: 'screen-uploading',
  error: 'screen-error',
  share: 'screen-share',
  paused: 'screen-paused'
};

const state = {
  screen: 'attract',
  step: 0,             // goes up on every screen change, so slow async work can tell it is out of date
  timer: null,         // idle timeout, or the camera retry while PAUSED
  config: null,
  frames: [],          // usable frames for this event, never empty after start()
  defaultFrame: null,  // shown on the preview and first on CHOOSE
  stream: null,
  raw: null,           // full-resolution capture, kept until the guest is done
  photo: null          // the finished JPEG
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
  const seconds = state.screen === 'share' ? state.config.shareScreenSeconds : state.config.idleTimeoutSeconds;
  state.timer = setTimeout(function () {
    console.info('[idle] no touch on ' + state.screen + ' — back to attract');
    go('attract');
  }, seconds * ONE_SECOND_MS);
}

function stopCamera() {
  stopStream(state.stream);
  state.stream = null;
  el('preview-video').srcObject = null;
}

// Nothing of the guest stays in memory once they leave (CLAUDE.md §10).
function clearPhoto() {
  state.photo = null;
  el('qr').width = 0;
  el('share-url').textContent = '';
  clearChoices();
  if (state.raw) state.raw.width = 0;
  state.raw = null;
}

async function startSession() {
  if (state.screen !== 'attract' && state.screen !== 'choose') return;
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
    stopCamera(); // heat, and the guest isn't filmed while choosing
    if (state.raw.width === 0) throw new Error('camera gave an empty frame');
    showChoices();
  } catch (err) {
    console.error('[capture] failed', err);
    go('attract');
  }
}

function showChoices() {
  const started = performance.now();
  drawChoices(state.raw, state.frames);
  go('choose');
  centreOn(state.defaultFrame);
  console.info('[choose] ' + state.frames.length + ' frames in ' + Math.round(performance.now() - started) + ' ms');
}

async function useChoice() {
  if (state.screen !== 'choose') return;
  const frame = chosenFrame();
  go('uploading');
  const step = state.step;
  const started = performance.now();
  try {
    const photo = await composePhoto(state.raw, frame);
    if (step !== state.step) return;
    console.info('[compose] ' + state.raw.width + 'x' + state.raw.height + ' -> JPEG ' +
      Math.round(photo.size / 1024) + ' KB in ' + Math.round(performance.now() - started) + ' ms');
    state.photo = photo;
  } catch (err) {
    console.error('[compose] failed', err);
    if (step === state.step) go('attract');
    return;
  }
  sendPhoto();
}

// Also what "Try again" does: the finished photo is still in memory.
async function sendPhoto() {
  go('uploading');
  const step = state.step;
  const started = performance.now();
  try {
    const url = await uploadPhoto(state.config, state.photo, function () { return step === state.step; });
    if (step !== state.step) return;
    drawQr(el('qr'), url);
    el('share-url').textContent = url.replace('https://', '');
    console.info('[upload] link ready in ' + Math.round(performance.now() - started) + ' ms');
    go('share');
  } catch (err) {
    console.error('[upload] gave up', err);
    if (step === state.step) go('error');
  }
}

// Places the live preview exactly where the photo will sit in the frame, frame on top.
function layoutPreview(frame) {
  const video = el('preview-video');
  video.style.left = frame.window.x + 'px';
  video.style.top = frame.window.y + 'px';
  video.style.width = frame.window.w + 'px';
  video.style.height = frame.window.h + 'px';
  video.style.objectPosition = (FOCUS.x * 100) + '% ' + (FOCUS.y * 100) + '%';
  if (frame.image) el('preview-frame').src = frame.image.src;
}

async function start() {
  try {
    const setup = await loadSetup();
    state.config = setup.config;
    el('event-title').textContent = setup.event.title;
    el('privacy').textContent = 'Photos are kept for ' + setup.config.retentionHours +
      ' hours so you can download them, then deleted.';
    state.frames = setup.frames.length ? setup.frames : [NO_FRAME];
    state.defaultFrame = state.frames.find(function (f) { return f.id === setup.event.defaultFrame; }) ||
      state.frames[0];
    layoutPreview(state.defaultFrame);
    if (state.frames.length === 1) el('choose-hint').textContent = 'Happy with your photo?';
    el('screen-attract').addEventListener('click', startSession);
    el('btn-take').addEventListener('click', takePhoto);
    el('btn-choose-retake').addEventListener('click', startSession);
    el('btn-use').addEventListener('click', useChoice);
    el('btn-again').addEventListener('click', function () { if (state.screen === 'error') sendPhoto(); });
    el('btn-over').addEventListener('click', function () { go('attract'); });
    el('btn-done').addEventListener('click', function () { go('attract'); });
    document.addEventListener('pointerdown', function () {
      if (state.screen !== 'paused') restartTimer(); // a tap must not delay the camera retry
    });
  } catch (err) {
    // Never show a raw error to guests; log it for us.
    console.error('[setup]', err);
    el('event-title').textContent = 'Photobooth';
    el('attract-message').textContent = 'Starting up…';
    window.retryLoad(); // in index.html
  }
}

start();
