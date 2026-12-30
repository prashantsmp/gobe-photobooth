// Draws a link as a QR code: pure black on white with the full quiet margin, because phones scan that best.
import { qrcode } from '../vendor/qrcode.js';

const TARGET_PX = 720;
const QUIET_CELLS = 4; // margin the QR standard asks for

export function drawQr(canvas, text) {
  const qr = qrcode(0, 'M'); // 0 = smallest size that fits
  qr.addData(text);
  qr.make();
  const cells = qr.getModuleCount() + QUIET_CELLS * 2;
  const cell = Math.floor(TARGET_PX / cells); // whole pixels keep the edges sharp
  canvas.width = canvas.height = cells * cell;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let row = 0; row < qr.getModuleCount(); row++) {
    for (let col = 0; col < qr.getModuleCount(); col++) {
      if (qr.isDark(row, col)) ctx.fillRect((col + QUIET_CELLS) * cell, (row + QUIET_CELLS) * cell, cell, cell);
    }
  }
}
