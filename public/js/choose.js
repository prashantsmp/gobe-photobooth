// The swipe strip on the CHOOSE screen: the guest's photo drawn once in each frame.
// Swiping is the browser's own touch scrolling with scroll snap (see .choices in style.css).
import { drawPhoto } from './compose.js';

// Same size as .choice in style.css.
const SLIDE = { w: 648, h: 1152 };

let slides = []; // [{ frame, canvas }]

function strip() { return document.getElementById('choices'); }

// Scroll position that puts this slide in the middle of the strip.
function centredAt(canvas) {
  return canvas.offsetLeft - (strip().clientWidth - canvas.offsetWidth) / 2;
}

export function drawChoices(raw, frames) {
  slides = frames.map(function (frame) {
    const canvas = document.createElement('canvas');
    canvas.className = 'choice';
    canvas.width = SLIDE.w;
    canvas.height = SLIDE.h;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', frame.name || frame.id);
    drawPhoto(canvas, raw, frame);
    canvas.addEventListener('click', function () {
      strip().scrollTo({ left: centredAt(canvas), behavior: 'smooth' });
    });
    strip().appendChild(canvas);
    return { frame: frame, canvas: canvas };
  });
}

// Only works while the strip is on screen: hidden elements have no positions.
export function centreOn(frame) {
  strip().scrollLeft = centredAt(slides.find(function (s) { return s.frame === frame; }).canvas);
}

// The frame nearest the middle, so a tap during a swipe still picks what the guest sees.
export function chosenFrame() {
  const distance = function (s) { return Math.abs(centredAt(s.canvas) - strip().scrollLeft); };
  return slides.reduce(function (best, s) { return distance(s) < distance(best) ? s : best; }).frame;
}

export function clearChoices() {
  slides.forEach(function (s) {
    s.canvas.width = 0; // release the pixels straight away
    s.canvas.remove();
  });
  slides = [];
}
