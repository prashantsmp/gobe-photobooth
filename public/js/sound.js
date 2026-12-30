// Countdown beep and shutter sound, generated in the browser so there are no audio files to load.
// Sound is a nicety: nothing here may ever stop a photo being taken.

let audio = null;

// Browsers only allow sound after a tap, so call this from the guest's first one.
export function startSound() {
  try {
    if (!audio) audio = new AudioContext();
    audio.resume().catch(function (err) { console.warn('[sound] blocked', err); });
  } catch (err) {
    console.warn('[sound] not available', err);
  }
}

// Lets go of the speaker while no guest is here, for example during a call.
export function stopSound() {
  if (audio) audio.suspend().catch(function (err) { console.warn('[sound] could not stop', err); });
}

// Plays one source that fades out over `seconds`.
function play(source, volume, seconds, delay) {
  const at = audio.currentTime + delay;
  const gain = audio.createGain();
  gain.gain.setValueAtTime(volume, at);
  gain.gain.linearRampToValueAtTime(0, at + seconds);
  source.connect(gain);
  gain.connect(audio.destination);
  source.start(at);
  source.stop(at + seconds);
}

export function beep(volume) {
  if (!audio || !(volume > 0)) return;
  const tone = audio.createOscillator();
  tone.frequency.value = 880;
  play(tone, Math.min(volume, 1), 0.15, 0);
}

// Two short bursts of noise, like a shutter opening and closing.
export function shutter(volume) {
  if (!audio || !(volume > 0)) return;
  [0, 0.09].forEach(function (delay) {
    const noise = audio.createBuffer(1, audio.sampleRate * 0.06, audio.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const source = audio.createBufferSource();
    source.buffer = noise;
    play(source, Math.min(volume, 1), 0.06, delay);
  });
}
