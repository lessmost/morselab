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
  // Even short tests should include the new character.
  if (lesson > 1 && !letters.includes(pool[lesson])) letters[Math.floor(Math.random() * letters.length)] = pool[lesson];
  return Array.from({ length: count }, (_, i) => letters.slice(i * length, (i + 1) * length).join(''));
}

const player = (() => {
  let context, active;

  function stop() {
    if (!active) return;
    const { tone, gain, timers, finish } = active;
    active = null;
    timers.forEach(clearTimeout);
    tone.onended = null;
    tone.stop();
    gain.disconnect();
    finish();
  }

  // Schedule dots and dashes on the audio clock, not with JS timers.
  async function play(text, options, finish, highlight, onError) {
    stop();
    const job = { finish, timers: [] };
    try {
      context ??= new (window.AudioContext || window.webkitAudioContext)();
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
      let t = context.currentTime + .065;
      for (const char of text) {
        if (highlight) job.timers.push(setTimeout(() => highlight(char), (t - context.currentTime) * 1000));
        for (const symbol of codes[char]) {
          const duration = symbol === '.' ? unit : 3 * unit;
          gain.gain.setValueAtTime(0, t);
          gain.gain.linearRampToValueAtTime(options.volume / 300, t + .005);
          gain.gain.setValueAtTime(options.volume / 300, t + duration - .005);
          gain.gain.linearRampToValueAtTime(0, t + duration);
          t += duration + unit;
        }
        t += (highlight ? 7 : 3) * spacing - unit;
      }
      tone.onended = () => {
        if (active !== job) return;
        active = null;
        gain.disconnect();
        finish();
      };
      tone.stop(t - (highlight ? 7 : 3) * spacing + .03);
    } catch {
      if (active === job) stop();
      else if (!job.tone) finish();
      onError();
    }
  }
  return { play, stop };
})();
