const $ = id => document.getElementById(id);
const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const modal = $('modal');
const content = $('content');
let test = null;
let toastTimer;

function notify(message) {
  if (modal.open) $('notice').textContent = message;
  else {
    $('toast').textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').textContent = '', 3500);
  }
}
function save(key, data) {
  try {
    localStorage.setItem(`morselab:${key}`, JSON.stringify(data));
    return true;
  } catch {
    notify('浏览器无法保存数据，本次更改仅在当前页面生效。');
    return false;
  }
}
function load(key) {
  try { return JSON.parse(localStorage.getItem(`morselab:${key}`)); }
  catch { return null; }
}
$('theme').onclick = () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(theme);
  save('theme', theme);
};
const settings = { lesson: 1, count: 10, length: 5, speed: 20, effective: 12, pitch: 600, volume: 60 };
const saved = load('settings');
const ranges = { lesson: [1, 40], count: [1, 100], length: [1, 10], speed: [5, 45], effective: [5, 45], pitch: [300, 1000], volume: [1, 100] };
for (const [key, [min, max]] of Object.entries(ranges)) {
  const value = saved?.[key];
  if (Number.isInteger(value) && value >= min && value <= max) settings[key] = value;
}
settings.effective = Math.min(settings.speed, settings.effective);
const pool = () => course.slice(0, settings.lesson + 1);
const minimumChars = 20;
const passRule = `随机测试至少 ${minimumChars} 个字符，正确率达到 90% 即可达标。`;
function eligible(r) { return !r.retry && r.count * r.length >= minimumChars; }
function passedTest(r) { return eligible(r) && r.correct * 10 >= r.count * r.length * 9; }
function percentage(r) {
  return `${Math.floor(r.correct * 1000 / (r.count * r.length)) / 10}%`;
}

// Independent keys avoid read-modify-write races, even for simultaneous finishes.
const attempts = new Map();
const passed = new Set();
function validRecord(r) {
  return r && ['lesson', 'date', 'count', 'length', 'correct', 'speed'].every(key => Number.isInteger(r[key])) &&
    r.lesson >= 1 && r.lesson <= 40 && r.count > 0 && r.length > 0 && r.correct >= 0 && r.correct <= r.count * r.length;
}
function recentAttempts() {
  return [...attempts].sort(([a, x], [b, y]) => y.date - x.date || b.localeCompare(a));
}
function trimAttempts() {
  if (attempts.size <= 200) return;
  for (const [key] of recentAttempts().slice(200)) {
    attempts.delete(key);
    try { localStorage.removeItem(`morselab:${key}`); } catch { /* Session only. */ }
  }
}
function recordAttempt(key, record, legacy = false) {
  attempts.set(key, record);
  const stored = save(key, record);
  // Preserve achievements earned under the original rules during migration.
  if (passedTest(record) || (legacy && record.correct * 10 >= record.count * record.length * 9)) {
    passed.add(record.lesson);
    return save(`passed:${record.lesson}`, true) && stored;
  }
  return stored;
}
function syncProgress(key) {
  const value = load(key);
  if (key.startsWith('attempt:')) {
    if (validRecord(value)) attempts.set(key, value);
    else attempts.delete(key);
  } else if (key.startsWith('passed:')) {
    const lesson = Number(key.slice(7));
    if (value === true) passed.add(lesson);
    else passed.delete(lesson);
  }
}
function restoreProgress() {
  let keys;
  try { keys = Object.keys(localStorage); } catch { return; }
  for (const key of keys) {
    if (key.startsWith('morselab:')) syncProgress(key.slice('morselab:'.length));
  }
  const legacy = load('records');
  if (Array.isArray(legacy)) {
    let migrated = true;
    legacy.forEach((r, i) => {
      if (validRecord(r) && !recordAttempt(`attempt:legacy-${r.date}-${i}`, r, true)) migrated = false;
    });
    // Deterministic keys make migration safe to repeat if a write failed.
    if (migrated) {
      try { localStorage.removeItem('morselab:records'); } catch { /* Retry next visit. */ }
    }
  }
  trimAttempts();
}
window.addEventListener('storage', event => {
  if (event.key === null || event.key === 'morselab:theme') applyTheme(load('theme'));
  if (event.key === null) {
    attempts.clear();
    passed.clear();
  } else if (/^morselab:(attempt|passed):/.test(event.key)) {
    syncProgress(event.key.slice('morselab:'.length));
    trimAttempts();
  } else return;
  if (modal.open && $('history-list')) $('history-list').innerHTML = historyRows();
  if (modal.open && content.querySelector('.lessons')) {
    for (const button of content.querySelectorAll('[data-num]')) {
      button.querySelector('.badge').hidden = !passed.has(Number(button.dataset.num));
    }
  }
});
restoreProgress();

function show(title, html) {
  player.stop();
  $('modal-title').textContent = title;
  $('notice').textContent = '';
  content.innerHTML = html;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function closeModal() {
  player.stop();
  modal.close();
  test = null;
}
function requestClose() {
  if (test && !test.finished && !window.confirm('退出本次测试？未完成的测试不会计入练习记录。')) return;
  closeModal();
}
$('dismiss').onclick = requestClose;
modal.oncancel = event => { event.preventDefault(); requestClose(); };
modal.onclick = event => {
  if (event.target !== modal) return;
  const rect = modal.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) requestClose();
};
function audioError() { notify('音频无法播放，请检查浏览器音频权限或更换浏览器。'); }

// Lesson navigation and examples
const samples = $('characters');
function selectLesson(number) {
  player.stop();
  settings.lesson = number;
  $('lesson').textContent = number;
  $('prev').disabled = number === 1;
  $('next').disabled = number === 40;
  samples.classList.toggle('many', number > 1);
  $('sample-count').textContent = number > 2 ? `(${number + 1})` : '';
  const letters = number === 1 ? [...pool()] : [...pool()].reverse();
  samples.innerHTML = letters.map((char, i) => {
    const marks = [...codes[char]].map(c => `<i class="${c === '-' ? 'dash' : 'dot'}"></i>`).join('');
    return `<button data-letter="${char}" class="sample${number > 1 && !i ? ' new' : ''}" aria-label="试听 ${char} ${codes[char]}">
      <span class="letter">${char}</span><span class="marks">${marks}</span><span class="sample-play">${icon('play')}</span></button>`;
  }).join('');
  samples.scrollTop = 0;
}
function changeLesson(number) {
  selectLesson(number);
  save('settings', settings);
}
$('prev').onclick = () => changeLesson(settings.lesson - 1);
$('next').onclick = () => changeLesson(settings.lesson + 1);
$('catalog').onclick = () => {
  const lessons = Array.from({ length: 40 }, (_, i) => {
    const num = i + 1;
    return `<button data-num="${num}" ${num === settings.lesson ? 'aria-current="step"' : ''}>
      <small>第${num}课</small>${num === 1 ? 'KM' : course[i + 1]}<span class="badge" ${passed.has(num) ? '' : 'hidden'} aria-label="已达标">${icon('check')}</span></button>`;
  });
  show('课程目录', `<p class="desc">✓ 表示本课已达标。${passRule}短练习和错组重练只记成绩。</p><div class="lessons">${lessons.join('')}</div>`);
  content.querySelector('[aria-current]').scrollIntoView({ block: 'nearest' });
  content.querySelector('.lessons').onclick = e => {
    const button = e.target.closest('button');
    if (!button) return;
    closeModal();
    changeLesson(Number(button.dataset.num));
  };
};
function highlight(char) {
  for (const row of samples.children) {
    const playing = row.dataset.letter === char;
    row.classList.toggle('playing', playing);
    row.lastElementChild.innerHTML = icon(playing ? 'stop' : 'play');
    if (playing && samples.scrollHeight > samples.clientHeight) row.scrollIntoView({ block: 'nearest' });
  }
}
samples.onclick = event => {
  const row = event.target.closest('button');
  if (!row) return;
  const playing = row.classList.contains('playing');
  player.stop();
  if (!playing) {
    const char = row.dataset.letter;
    highlight(char);
    player.play(char, settings, () => highlight(null), null, audioError);
  }
};
$('play-all').onclick = () => {
  const all = $('play-all');
  const playing = all.dataset.state === 'playing';
  player.stop();
  if (playing) return;
  all.dataset.state = 'playing';
  all.innerHTML = `${icon('stop')}停止播放`;
  const letters = Array.from(samples.children, row => row.dataset.letter).join('');
  player.play(letters, settings, () => {
    all.dataset.state = '';
    all.innerHTML = `${icon('playlist')}全部播放`;
    highlight(null);
  }, highlight, audioError);
};

// Audio settings
function audioSummary() {
  $('audio-summary').textContent = `${settings.speed} WPM  ·  ${settings.pitch} Hz`;
}
$('audio').onclick = () => {
  const draft = { ...settings };
  const fields = [ ['speed', '字符速度', 'WPM'], ['effective', '有效速度', 'WPM'], ['pitch', '音调', 'Hz'], ['volume', '音量', '%'] ];
  const sliders = fields.map(([key, label, unit]) => `<label for="${key}" class="stepper-row">${label}<span><output id="${key}-out">${draft[key]}</output> ${unit}</span></label>
    <input type="range" id="${key}" min="${ranges[key][0]}" max="${ranges[key][1]}" value="${draft[key]}" step="${key === 'pitch' ? 10 : 1}">`).join('');
  show('音频设置', `${sliders}<p class="desc">降低有效速度可拉长字符间隔，不改变每个字符的节奏。</p>
    <div class="actions"><button class="secondary" id="preview">${icon('play')}试听</button><button class="primary" id="apply">保存设置</button></div>`);
  $('effective').max = draft.speed;
  for (const [key] of fields) {
    $(key).oninput = () => {
      draft[key] = $(key).valueAsNumber;
      $(key + '-out').textContent = draft[key];
      if (key === 'speed') {
        $('effective').max = draft.speed;
        draft.effective = $('effective').valueAsNumber;
        $('effective-out').textContent = draft.effective;
      }
    };
  }
  $('preview').onclick = () => {
    const preview = $('preview');
    const playing = preview.dataset.active;
    player.stop();
    if (playing) return;
    preview.dataset.active = '1';
    preview.innerHTML = `${icon('stop')}停止`;
    player.play(pool().slice(-2), draft, () => {
      preview.dataset.active = '';
      preview.innerHTML = `${icon('play')}试听`;
    }, null, audioError);
  };
  $('apply').onclick = () => {
    Object.assign(settings, draft);
    closeModal();
    save('settings', settings);
    audioSummary();
  };
};

// Test size
function showSize() {
  const total = settings.count * settings.length;
  const short = total < minimumChars;
  $('practice-hint').textContent = short ? `本次共 ${total} 个字符，只记成绩。${passRule}` : passRule;
  $('start-label').textContent = short ? '开始短练习' : '开始测试';
  $('length').textContent = settings.length;
  $('less').disabled = settings.length <= 1;
  $('more').disabled = settings.length >= 10;
  let custom = true;
  for (const button of document.querySelectorAll('[data-count]')) {
    const active = settings.count === Number(button.dataset.count);
    button.setAttribute('aria-pressed', String(active));
    if (active) custom = false;
  }
  $('custom').setAttribute('aria-pressed', String(custom));
  $('custom').textContent = custom ? `${settings.count} 组` : '自定义';
}
function updateSize(count, length) {
  Object.assign(settings, { count, length });
  showSize();
  save('settings', settings);
}
$('less').onclick = () => updateSize(settings.count, settings.length - 1);
$('more').onclick = () => updateSize(settings.count, settings.length + 1);
for (const button of document.querySelectorAll('[data-count]')) {
  button.onclick = () => updateSize(Number(button.dataset.count), settings.length);
}
$('custom').onclick = () => {
  show('自定义词组数量', `<form id="quantity"><label for="count" class="desc">输入 1 到 100 之间的整数</label>
    <input id="count" type="number" inputmode="numeric" min="1" max="100" step="1" value="${settings.count}" required>
    <div class="actions"><button class="primary">确认</button></div></form>`);
  $('count').focus();
  $('count').select();
  $('quantity').onsubmit = event => {
    event.preventDefault();
    const count = $('count').valueAsNumber;
    closeModal();
    updateSize(count, settings.length);
  };
};

// Each key commits one character. Keep errors visible until the learner advances.
function startTest() {
  begin(makeGroups(settings.lesson, settings.count, settings.length));
}
$('start').onclick = startTest;
function begin(groups, retry = false) {
  test = { groups, retry, index: 0, answers: [''], correct: 0, finished: false };
  const keys = [...pool()].sort();
  const columns = keys.length <= 5 ? keys.length : keys.length <= 25 ? 5 : 7;
  const mode = retry ? '错组重练' : eligible(settings) ? '听写测试' : '短练习';
  show(`第 ${settings.lesson} 课 · ${mode}`, `<div id="training">
    <div class="response"><div class="test-info"><span id="counter" tabindex="-1"></span><span id="score"></span></div>
    <div class="slots" id="slots"></div><p class="verdict" id="verdict" aria-live="polite"></p></div>
    <div class="keypad ${keys.length > 20 ? 'compact' : ''}" id="keys" style="--columns:${columns}">${keys.map(key => `<button>${key}</button>`).join('')}</div>
    <div class="actions"><button class="secondary" id="replay">${icon('repeat')}重播</button><button class="primary" id="advance"></button></div></div>`);
  $('keys').onclick = e => { if (e.target.matches('button')) answer(e.target.textContent); };
  $('replay').onclick = playGroup;
  $('advance').onclick = advance;
  startGroup();
}
function playGroup() {
  const replay = $('replay');
  player.stop();
  replay.innerHTML = `${icon('wave')}播放中`;
  player.play(test.groups[test.index], settings, () => replay.innerHTML = `${icon('repeat')}重播`, null, audioError);
}
function startGroup() {
  $('counter').textContent = `第 ${test.index + 1} / ${test.groups.length} 组`;
  modal.scrollTop = 0;
  $('keys').scrollTop = 0;
  $('counter').focus({ preventScroll: true });
  $('score').textContent = `答对 ${test.correct} 个`;
  $('slots').innerHTML = Array.from({ length: settings.length }, (_, i) => `<span class="slot${i ? '' : ' current'}"></span>`).join('');
  $('verdict').className = 'verdict desc';
  $('verdict').textContent = `按顺序输入听到的 ${settings.length} 个字符`;
  $('advance').textContent = test.index === test.groups.length - 1 ? '查看结果' : '下一组';
  $('advance').disabled = true;
  for (const key of $('keys').children) key.disabled = false;
  playGroup();
}
function answer(char) {
  const { index, groups, answers } = test;
  const offset = answers[index].length;
  const expected = groups[index][offset];
  if (!expected) return;
  answers[index] += char;
  const correct = expected === char;
  if (correct) test.correct++;
  const slot = $('slots').children[offset];
  slot.className = correct ? 'slot good' : 'slot bad';
  slot.innerHTML = correct ? `${char}${icon('check')}` : `<s>${char}</s><small>${expected}</small>`;
  $('verdict').className = correct ? 'verdict good' : 'verdict bad';
  $('verdict').textContent = correct ? `第 ${offset + 1} 位 · ${char} 正确` : `第 ${offset + 1} 位 · 你输入了 ${char}，正确是 ${expected}`;
  $('score').textContent = `答对 ${test.correct} 个`;
  if (slot.nextElementSibling) slot.nextElementSibling.classList.add('current');
  else {
    for (const key of $('keys').children) key.disabled = true;
    $('advance').disabled = false;
    if (answers[index] === groups[index]) $('verdict').textContent = '本组全部正确！';
  }
}
function advance() {
  if ($('advance').disabled) return;
  if (test.index + 1 === test.groups.length) finishTest();
  else {
    test.index++;
    test.answers.push('');
    startGroup();
  }
}
document.addEventListener('keydown', event => {
  if (!test || test.finished || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
  const key = event.key.toUpperCase();
  if (key.length === 1 && pool().includes(key)) {
    event.preventDefault();
    if (!event.repeat) answer(key);
  } else if ((key === ' ' || key === 'ENTER') && !event.target.closest('button:focus-visible')) {
    event.preventDefault();
    if (!event.repeat) key === ' ' ? playGroup() : advance();
  }
});
function finishTest() {
  test.finished = true;
  const { groups, answers, correct, retry } = test;
  const { lesson, speed, effective, length } = settings;
  const result = { lesson, speed, effective, length, correct, retry, count: groups.length, date: Date.now() };
  const wrong = groups.filter((group, i) => group !== answers[i]);
  const canAdvance = passedTest(result) && lesson < 40;
  const outcome = eligible(result) ? (passedTest(result) ? '本次测试已达标。' : '本次未达到 90%，可以再试一次。')
    : `${retry ? '错组重练' : '短练习'}只记成绩。${passRule}`;
  const review = groups.map((group, i) => {
    if (group === answers[i]) return '';
    const input = [...answers[i]].map((char, j) => char === group[j] ? char : `<s class="bad">${char}</s>`).join('');
    return `<div class="result-line"><small>第 ${i + 1} 组</small><code>${input}</code><code>${group}</code></div>`;
  }).join('');
  show(`第 ${lesson} 课 · ${retry ? '重练' : eligible(result) ? '测试' : '练习'}完成`, `<p>正确率 <strong>${percentage(result)}</strong>，共答对 ${correct} / ${groups.length * length} 个字符。</p>
    <p class="desc outcome">${outcome}</p>
    <div class="actions"><button class="secondary" id="again">${retry ? `重测 ${settings.count} 组` : '再测一次'}</button>
    ${wrong.length ? '<button class="primary" id="retry">重练错组</button>' : ''}
    ${canAdvance ? '<button class="primary" id="continue">下一课</button>' : ''}</div>
    ${review ? `<div class="result-line"><small>错组回顾</small><small>你的输入</small><small>正确答案</small></div>${review}` : ''}`);
  const id = crypto.randomUUID?.() ?? `${result.date}-${Math.random()}`;
  recordAttempt(`attempt:${id}`, result);
  trimAttempts();
  $('again').onclick = startTest;
  if (wrong.length) $('retry').onclick = () => begin(wrong, true);
  if (canAdvance) $('continue').onclick = () => { closeModal(); changeLesson(lesson + 1); };
}
function historyRows() {
  if (!attempts.size) return '<p class="desc">还没有练习记录。完成一次听写测试后，成绩会显示在这里。</p>';
  const rows = recentAttempts().map(([, r]) => {
    const date = new Date(r.date).toLocaleString('zh-CN', { hour12: false, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const effective = Number.isInteger(r.effective) ? ` · 有效 ${r.effective}` : '';
    const kind = r.retry ? '重练' : eligible(r) ? '测试' : '短练习';
    return `<div class="record"><div><b>第 ${r.lesson} 课</b><small>${date}</small></div>
      <div><b class="${passedTest(r) ? 'good' : ''}">${percentage(r)}</b>
      <small>${kind} · ${r.count} 组 × ${r.length} 字符<br>字符 ${r.speed}${effective} WPM</small></div></div>`;
  });
  return `<p class="desc">本机保留最近 200 次成绩，达标标记单独保存。</p>${rows.join('')}`;
}
$('records').onclick = () => show('练习记录', `<div id="history-list">${historyRows()}</div>`);
selectLesson(settings.lesson);
showSize();
audioSummary();
