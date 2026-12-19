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
  try { localStorage.setItem(`morselab:${key}`, JSON.stringify(data)); }
  catch { notify('浏览器未允许本地存储，本次更改仅在当前页面生效。'); }
}
function load(key) {
  try { return JSON.parse(localStorage.getItem(`morselab:${key}`)); }
  catch { return null; }
}
const settings = { lesson: 1, count: 10, length: 5, speed: 20, effective: 12, pitch: 600, volume: 60 };
const saved = load('settings');
const ranges = { lesson: [1, 40], count: [1, 100], length: [1, 10], speed: [5, 45], effective: [5, 45], pitch: [300, 1000], volume: [1, 100] };
for (const [key, [min, max]] of Object.entries(ranges)) {
  const value = saved?.[key];
  if (Number.isInteger(value) && value >= min && value <= max) settings[key] = value;
}
settings.effective = Math.min(settings.speed, settings.effective);
const savedRecords = load('records');
const records = Array.isArray(savedRecords) ? savedRecords.filter(r => r &&
  ['lesson', 'date', 'count', 'length', 'correct', 'speed'].every(key => Number.isInteger(r[key]))) : [];
const pool = () => course.slice(0, settings.lesson + 1);
function accuracy(record) {
  return record.correct / (record.count * record.length) * 100;
}
function percentage(record) {
  return `${Math.floor(accuracy(record) * 10) / 10}%`;
}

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
  const passed = new Set(records.filter(r => accuracy(r) >= 90).map(r => r.lesson));
  const lessons = Array.from({ length: 40 }, (_, i) => {
    const num = i + 1;
    return `<button data-num="${num}" ${num === settings.lesson ? 'aria-current="step"' : ''}>
      <small>第${num}课</small>${num === 1 ? 'KM' : course[i + 1]}${passed.has(num) ? icon('check') : ''}</button>`;
  });
  show('课程目录', `<p class="desc">每课加入一个新字符，测试包含已学字符。✓ 表示曾达到 90% 正确率。</p><div class="lessons">${lessons.join('')}</div>`);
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
$('start').onclick = () => begin(makeGroups(settings.lesson, settings.count, settings.length));
function begin(groups) {
  test = { groups, index: 0, answers: [''], correct: 0, finished: false };
  const keys = [...pool()].sort();
  const columns = keys.length <= 5 ? keys.length : keys.length <= 25 ? 5 : 7;
  show(`第 ${settings.lesson} 课 · 听写测试`, `<div class="test-info"><span id="counter"></span><span id="score"></span></div>
    <div class="slots" id="slots"></div><p class="verdict" id="verdict" aria-live="polite"></p>
    <div class="keypad ${keys.length > 20 ? 'compact' : ''}" id="keys" style="--columns:${columns}">${keys.map(key => `<button>${key}</button>`).join('')}</div>
    <div class="actions"><button class="secondary" id="replay">${icon('repeat')}重播</button><button class="primary" id="advance"></button></div>`);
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
  $('counter').tabIndex = -1;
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
  const { groups, answers, correct } = test;
  const { lesson, speed, length } = settings;
  const result = { lesson, speed, length, correct, count: groups.length, date: Date.now() };
  records.unshift(result);
  records.length = Math.min(200, records.length);
  const wrong = groups.filter((group, i) => group !== answers[i]);
  const canAdvance = accuracy(result) >= 90 && lesson < 40;
  const review = groups.map((group, i) => {
    if (group === answers[i]) return '';
    const input = [...answers[i]].map((char, j) => char === group[j] ? char : `<s class="bad">${char}</s>`).join('');
    return `<div class="result-line"><small>第 ${i + 1} 组</small><code>${input}</code><code>${group}</code></div>`;
  }).join('');
  show(`第 ${lesson} 课 · 测试完成`, `<p>正确率 <strong>${percentage(result)}</strong>，共答对 ${correct} / ${groups.length * length} 个字符。</p>
    <div class="actions"><button class="secondary" id="again">再测一次</button>
    ${wrong.length ? '<button class="primary" id="retry">重练错组</button>' : ''}
    ${canAdvance ? '<button class="primary" id="continue">下一课</button>' : ''}</div>
    ${review ? `<div class="result-line"><small>错组回顾</small><small>你的输入</small><small>正确答案</small></div>${review}` : ''}`);
  save('records', records);
  $('again').onclick = () => begin(makeGroups(lesson, groups.length, length));
  if (wrong.length) $('retry').onclick = () => begin(wrong);
  if (canAdvance) $('continue').onclick = () => { closeModal(); changeLesson(lesson + 1); };
}
$('records').onclick = () => {
  const rows = records.map(r => {
    const date = new Date(r.date).toLocaleString('zh-CN', { hour12: false, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return `<div class="record"><div><b>第 ${r.lesson} 课</b><small>${date}</small></div><div><b class="${accuracy(r) >= 90 ? 'good' : ''}">${percentage(r)}</b><small>${r.count} 组 × ${r.length} 字符 · ${r.speed} WPM</small></div></div>`;
  });
  show('练习记录', `<p class="desc">${rows.length ? '仅保存在当前浏览器，最多保留最近 200 次测试。' : '还没有练习记录。完成一次听写测试后，成绩会显示在这里。'}</p>${rows.join('')}`);
};
selectLesson(settings.lesson);
showSize();
audioSummary();
