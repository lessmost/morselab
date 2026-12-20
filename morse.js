// LCWO Koch sequence: https://lcwo.net/forum/2983 — lesson one starts with KM.
const course = 'KMURESNAPTLWI.JZ=FOY,VG5/Q92H38B?47C1D60X';
const codes = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....',
  I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.',
  Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
  Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-',
  5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', '/': '-..-.', '=': '-...-'
};

function makeGroups(lesson, count, length) {
  const pool = course.slice(0, lesson + 1);
  const letters = Array.from({ length: count * length }, () => pool[Math.floor(Math.random() * pool.length)]);
  // A single-character drill must not always reveal the newest letter.
  if (letters.length > 1 && lesson > 1 && !letters.includes(pool[lesson])) {
    letters[Math.floor(Math.random() * letters.length)] = pool[lesson];
  }
  return Array.from({ length: count }, (_, i) => letters.slice(i * length, (i + 1) * length).join(''));
}

const player = (() => {
  let context, active;

  function createContext() {
    // iOS Safari can mute Web Audio with the ringer unless it is media playback.
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch { /* Session selection is optional; still try Web Audio. */ }
    return new (window.AudioContext || window.webkitAudioContext)();
  }

  function complete(job) {
    if (active !== job) return;
    active = null;
    job.done = true;
    if (job.frame != null) cancelAnimationFrame(job.frame);
    job.tone.onended = null;
    job.gain.disconnect();
    job.finish();
  }
  function stop() {
    if (!active) return;
    active.tone.stop();
    complete(active);
  }

  // After iOS locks, even a running context can be silent. Reopen it on the next tap.
  function resetAudio() {
    stop();
    const old = context;
    context = null;
    if (old && old.state !== 'closed') old.close().catch(() => {});
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') resetAudio();
  });
  window.addEventListener('pagehide', resetAudio);

  // Skip missed frames after an interruption; only the audio clock advances the cursor.
  function followAudio(job, starts, text, end, highlight) {
    let index = -1;
    function update() {
      if (active !== job || context.currentTime >= end) return;
      const previous = index;
      while (index + 1 < starts.length && context.currentTime >= starts[index + 1]) index++;
      if (index !== previous) highlight(text[index]);
      if (index + 1 < starts.length) job.frame = requestAnimationFrame(update);
    }
    update();
  }

  // Schedule dots and dashes on the audio clock, not with JS timers.
  async function play(text, options, finish, highlight, onError) {
    if (context?.state === 'interrupted' || context?.state === 'closed') resetAudio();
    else stop();
    const job = { finish };
    try {
      context ??= createContext();
      const tone = job.tone = context.createOscillator();
      const gain = job.gain = context.createGain();
      active = job;
      tone.frequency.value = options.pitch;
      tone.connect(gain).connect(context.destination);
      gain.gain.value = 0;
      tone.start();
      await context.resume();
      if (active !== job) return;

      const unit = 1.2 / options.speed;
      // PARIS has 31 fixed units and 19 units of spacing (Farnsworth timing).
      const spacing = (60 / options.effective - 31 * unit) / 19;
      const gap = (highlight ? 7 : 3) * spacing;
      const starts = [];
      let t = context.currentTime + .065;
      for (const char of text) {
        if (highlight) starts.push(t);
        for (const symbol of codes[char]) {
          const duration = symbol === '.' ? unit : 3 * unit;
          gain.gain.setValueAtTime(0, t);
          gain.gain.linearRampToValueAtTime(options.volume / 300, t + .005);
          gain.gain.setValueAtTime(options.volume / 300, t + duration - .005);
          gain.gain.linearRampToValueAtTime(0, t + duration);
          t += duration + unit;
        }
        t += gap - unit;
      }
      const end = t - gap + .03;
      tone.onended = () => complete(job);
      tone.stop(end);
      if (highlight) followAudio(job, starts, text, end, highlight);
    } catch {
      if (job.done) return; // Closing an old context can reject its pending resume().
      if (active === job) stop();
      else finish();
      onError();
    }
  }
  return { play, stop };
})();
