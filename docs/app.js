'use strict';
{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const API = window.SITE.api || (local ? '/api' : '');
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: keep working */ } },
};
let client = store.get('mtm-client');
if (!client) { client = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); store.set('mtm-client', client); }
const keys = store.get('mtm-keys', {});   // lets people delete what they wrote from this browser

async function call(body) {
  if (!API) return { ok: false, error: 'This form is not connected yet. Please come back soon.' };
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 25000);
  try {
    const r = await fetch(body ? API : `${API}?action=feed&client=${client}`, {
      signal: stop.signal,
      // text/plain keeps this a simple request, which Apps Script needs
      ...(body && { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, client }) }),
    });
    return await r.json();
  } catch { return { ok: false, error: 'No connection. What you wrote is still here, so try again.' }; }
  finally { clearTimeout(timer); }
}

/* ---------- forms ---------- */
const say = (form, text, bad) => { const s = $('.say', form); s.textContent = text; s.classList.toggle('bad', !!bad); };
function wire(form, action, check, done) {
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('[type=submit]', form);
    if (btn.disabled) return;
    $$('[aria-invalid]', form).forEach(n => n.removeAttribute('aria-invalid'));
    const data = Object.fromEntries(new FormData(form));
    const bad = check(data);
    if (bad) {
      say(form, bad[1], true);
      const f = form.elements[bad[0]], n = f instanceof RadioNodeList ? f[0] : f;
      if (n.type !== 'radio') n.setAttribute('aria-invalid', 'true');
      n.focus(); return;
    }
    btn.disabled = true; say(form, 'Sending');
    const r = await call({ action, ...data });
    btn.disabled = false;
    if (!r.ok) return say(form, r.error, true);
    say(form, done(r, data) || '');
  });
}
const mail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

wire($('#feedback'), 'feedback', d => !d.rating && ['rating', 'Pick a number from 1 to 5 first.'], () => { $('#feedback').reset(); return 'Thank you. We read every one.'; });
wire($('#message'), 'message', d =>
  !d.name.trim() ? ['name', 'Add your name.'] : !mail.test(d.email.trim()) ? ['email', 'Check the email address.'] :
  d.message.trim().length < 10 && ['message', 'Write a little more so we know how to help.'],
  () => { $('#message').reset(); return 'Sent. We will reply by email.'; });
wire($('#pledge'), 'pledge', d => !d.habit && ['habit', 'Pick a habit first.'], (r, d) => {
  pledges[d.habit] = (pledges[d.habit] || 0) + 1; showPledges(); $('#pledge').reset();
  return 'Your week starts today. Come back and tell the forum how it went.';
});
let pledges = {};
function showPledges() {
  $$('[data-count]').forEach(n => { const c = pledges[n.dataset.count] || 0; n.textContent = c ? `${c} ${c === 1 ? 'person has' : 'people have'} picked this` : ''; });
}

/* ---------- forum ---------- */
const TOPIC = { memories: 'Memory', questions: 'Question', habits: 'Habits', film: 'The film' };
const HINT = {
  memories: 'Who would you never want to forget?', questions: 'What do you want to know about Alzheimer\'s or brain health?',
  habits: 'What is one habit you kept, or one you keep breaking?', film: 'Ask how a shot was done, or tell us what you noticed.',
};
const PAGE = 12;
const view = { topic: '', q: '', sort: 'new', n: PAGE };
let threads = [], loaded = false, fresh = '';
// each note takes as many rows as it is tall, so the wall has no holes and reads left to right
const grow = new ResizeObserver(es => es.forEach(({ target: li }) => { li.style.gridRowEnd = `span ${Math.ceil((li.offsetHeight + 40) / 6)}`; }));
const compose = $('#compose'), box = $('#threads'), state = $('#state');

function ago(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
  for (const [n, u] of [[86400 * 7, 0], [86400, 'day'], [3600, 'hour'], [60, 'minute']])
    if (s >= n) return u ? `${Math.floor(s / n)} ${u}${s < n * 2 ? '' : 's'} ago` : new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  return 'Just now';
}

function postNode(p, top) {
  const box = el('div'), acts = el('div', { className: 'acts' });
  const meta = el('p', { className: 'meta' }, el('b', { textContent: p.name }));
  if (top) meta.append(el('span', { textContent: TOPIC[p.topic] || '' }));
  meta.append(el('time', { dateTime: p.at, textContent: ago(p.at) }));
  box.append(meta, el('p', { className: 'words', textContent: p.text }), acts);

  const heart = el('button', { type: 'button' });
  const paint = () => { heart.textContent = p.hearts ? `Heart (${p.hearts})` : 'Heart'; heart.setAttribute('aria-pressed', p.hearted); };
  paint();
  heart.onclick = async () => {
    heart.disabled = true;
    const r = await call({ action: 'heart', id: p.id });
    heart.disabled = false;
    if (r.ok) { p.hearts = r.hearts; p.hearted = r.hearted; paint(); } else note(acts, r.error);
  };
  acts.append(heart);
  if (top) acts.append(el('button', { type: 'button', textContent: p.replies.length ? `Reply (${p.replies.length})` : 'Reply', onclick: e => openReply(p, e.target) }));
  if (keys[p.id]) acts.append(twice('Delete', 'Tap again to delete', async b => {
    const r = await call({ action: 'remove', id: p.id, key: keys[p.id] });
    if (!r.ok) return note(acts, r.error);
    delete keys[p.id]; store.set('mtm-keys', keys);
    threads = threads.filter(t => t.id !== p.id); threads.forEach(t => { t.replies = t.replies.filter(x => x.id !== p.id); });
    draw();
  }));
  else acts.append(twice('Report', 'Tap again to report', async b => {
    const r = await call({ action: 'report', id: p.id });
    if (r.ok) { b.textContent = 'Reported, thank you'; b.disabled = true; } else note(acts, r.error);
  }));
  return box;
}
function twice(label, ask, go) {
  let t = 0;
  const b = el('button', { type: 'button', textContent: label });
  b.onclick = async () => {
    if (!t) { b.textContent = ask; t = setTimeout(() => { t = 0; b.textContent = label; }, 4000); return; }
    clearTimeout(t); t = 0; b.textContent = label; b.disabled = true; await go(b); if (b.textContent === label) b.disabled = false;
  };
  return b;
}
function note(at, text) { $('.oops', at)?.remove(); at.append(el('span', { className: 'oops', role: 'alert', textContent: text })); }

function openReply(p, btn) {
  const li = btn.closest('.post');
  if ($('.answer', li)) { $('.answer textarea', li).focus(); return; }
  const id = 'r-' + p.id;
  const f = el('form', { className: 'answer', noValidate: true });
  f.append(
    el('label', { htmlFor: id, textContent: `Reply to ${p.name}` }), el('textarea', { id, name: 'text', rows: 3, maxLength: 1200 }),
    el('div', { className: 'row' },
      el('input', { name: 'name', maxLength: 40, autocomplete: 'off', placeholder: 'First name (optional)', ariaLabel: 'First name, optional', value: store.get('mtm-name', '') }),
      el('button', { className: 'btn', type: 'submit', textContent: 'Reply' }),
      el('button', { className: 'btn quiet', type: 'button', textContent: 'Cancel', onclick: () => { f.remove(); draw(); } })),
    el('p', { className: 'say', role: 'status' }));
  wire(f, 'post', d => d.text.trim().length < 2 && ['text', 'Write something first.'], (r, d) => {
    remember(r, d.name);
    if (r.held) { $('textarea', f).value = ''; return HELD; }
    p.replies.push({ id: r.id, at: r.at, name: r.name, text: r.text, hearts: 0, hearted: false });
    f.remove(); draw();
  });
  f.addEventListener('formdata', e => e.formData.set('parent', p.id));
  li.append(f); $('textarea', f).focus();
}

const HELD = 'Saved. The team will check it before it shows up here.';
function remember(r, name) {
  if (r.key) { keys[r.id] = r.key; store.set('mtm-keys', keys); }
  store.set('mtm-name', name || '');
}

function draw() {
  // never redraw under someone who is typing a reply
  if ($$('.answer textarea', box).some(t => t.value.trim())) return;
  const q = view.q.toLowerCase();
  const hit = t => !q || (t.name + ' ' + t.text + ' ' + t.replies.map(r => r.name + ' ' + r.text).join(' ')).toLowerCase().includes(q);
  const list = threads.filter(t => (!view.topic || t.topic === view.topic) && hit(t));
  list.sort((a, b) => (view.sort === 'hearts' && b.hearts - a.hearts) || (view.sort === 'talk' && b.replies.length - a.replies.length) || (a.at < b.at ? 1 : -1));
  grow.disconnect();
  box.replaceChildren(...list.slice(0, view.n).map(t => {
    const li = el('li', { className: 'post' + (t.id === fresh ? ' fresh' : '') }, postNode(t, true));
    // short posts are written big, long ones small, like people do on paper
    li.dataset.size = t.text.length < 60 ? 'l' : t.text.length < 180 ? 'm' : 's';
    li.style.setProperty('--tilt', `${([...String(t.id)].reduce((n, c) => n + c.charCodeAt(0), 0) % 7 - 3) * .45}deg`);
    grow.observe(li);
    li.append(el('div', { className: 'replies' }, ...t.replies.map(r => postNode(r, false))));
    return li;
  }));
  fresh = '';
  $('#more').hidden = list.length <= view.n;
  state.hidden = list.length > 0;
  if (!list.length && loaded) state.textContent = q ? `Nothing matches "${view.q}".` : view.topic ? 'Nobody has posted about this yet. You could be first.' : 'The wall is empty. Put up the first memory.';
}

async function load() {
  if (!API) { state.textContent = 'The forum opens soon.'; return; }
  const r = await call();
  if (!r.ok) {
    if (!loaded) state.replaceChildren('Posts could not load. ', el('button', { className: 'btn card', type: 'button', textContent: 'Try again', onclick: () => { state.textContent = 'Loading posts'; load(); } }));
    return;
  }
  const was = JSON.stringify(threads);
  threads = r.threads; pledges = r.pledges; showPledges();
  if (!loaded || was !== JSON.stringify(threads)) { loaded = true; if (!box.contains(document.activeElement)) draw(); }
}

wire(compose, 'post', d => d.text.trim().length < 2 && ['text', 'Write something first.'], (r, d) => {
  remember(r, d.name); $('#c-text').value = '';
  if (r.held || !r.id) return HELD;
  threads.unshift({ id: r.id, at: r.at, name: r.name, text: r.text, topic: d.topic, hearts: 0, hearted: false, replies: [] });
  view.q = $('#q').value = ''; view.sort = $('#sort').value = 'new';
  fresh = r.id; setTopic(view.topic && d.topic);
  return 'Posted. You can delete it from this browser at any time.';
});
$('#c-name').value = store.get('mtm-name', '');
const hint = () => { $('#c-hint').textContent = HINT[compose.elements.topic.value]; };
compose.addEventListener('change', hint);
function setTopic(t) { view.topic = t; view.n = PAGE; $$('.filters button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === t)); draw(); }
$$('.filters button').forEach(b => { b.onclick = () => setTopic(b.dataset.f); });
$('#q').oninput = e => { view.q = e.target.value.trim(); view.n = PAGE; draw(); };
$('#sort').onchange = e => { view.sort = e.target.value; draw(); };
$('#more').onclick = () => { view.n += PAGE; draw(); };
$('[data-topic]').onclick = e => { compose.elements.topic.value = e.target.dataset.topic; hint(); setTimeout(() => $('#c-text').focus({ preventScroll: true }), 700); };
load();
setInterval(() => { if (!document.hidden && loaded) load(); }, 45000);

/* ---------- film, timeline, making of ---------- */
const still = matchMedia('(prefers-reduced-motion: reduce)');

const life = $('#life-age');
life.oninput = () => {
  const a = +life.value;
  $('.life').style.setProperty('--cols', `${a - 35}fr 20fr ${100 - a}fr`);
  $('#life-out').textContent = a; $('#life-start').textContent = a - 20;
  $('#life-say').textContent = `Memory problems at ${a}: changes could have started around age ${a - 20}.`;
};
life.oninput();

$('.ba input').oninput = e => $('.ba').style.setProperty('--x', e.target.value + '%');

const reel = $('.reel'), quick = () => (still.matches ? 'auto' : 'smooth');
const step = d => reel.scrollBy({ left: d * (reel.children[1].offsetLeft - reel.children[0].offsetLeft), behavior: quick() });
$$('[data-go]').forEach(b => { b.onclick = () => step(+b.dataset.go); });
reel.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); step(d); } };

if (window.SITE.crew.length) { $('#crew ul').append(...window.SITE.crew.map(c => el('li', { textContent: c }))); $('#crew').hidden = false; }

/* ---------- the wall at the top: every habit costs photos, then they go back up ---------- */
const photos = $('#photos'), shots = $$('.shots .print'), steps = $$('.step');
{
  const kind = 'lllpllpplslplllspslpp', order = [0, 4, 7, 13, 9, 1, 19, 5, 3, 10, 14, 20, 8, 16, 11, 17, 18, 12, 6, 15];
  let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;   // same wall on every visit
  // where photos hang, in % of the stage. The left stays free for words.
  const spots = [];
  if (matchMedia('(max-width: 48rem), (max-aspect-ratio: 1)').matches) {
    for (let y = 12; y < 50; y += 10) for (let x = 8; x < 100; x += 17) spots.push([x, y]);
  } else {
    for (let y = 13; y < 92; y += 15) for (let x = 56; x < 104; x += 8.2) spots.push([x, y]);
    for (let x = 4; x < 53; x += 8.4) spots.push([x, 15]);
  }
  spots.forEach(([x, y], i) => {
    const k = order[i % order.length], n = el('i', { className: 'photo ' + kind[k] });
    n.dataset.goes = rnd() < .22 ? 9 : 1 + Math.floor(rnd() * 3);
    const px = x + (rnd() - .5) * 4, py = y + (rnd() - .5) * 6, land = 97 + rnd() * 5;
    n.style.cssText = `left:${px}%;top:${py}%;--c:${k % 7};--r:${Math.floor(k / 7)};--t:${((rnd() - .5) * 13).toFixed(1)}deg;--fall:${(land - py).toFixed(1)}svh;--dx:${((rnd() - .5) * 16).toFixed(1)}vw;--ft:${((rnd() - .5) * 150).toFixed(0)}deg;--late:${(rnd() * .5).toFixed(2)}s`;
    photos.append(n);
  });
}
let at = 0;
function go(to) {
  if (to === at) return;
  const from = at, d = to > from ? 1 : -1; at = to;
  steps.forEach((n, i) => { n.classList.toggle('on', i === to); n.inert = i !== to; });
  const down = to < 4 ? to : to === 4 ? 2 : 0;
  $$('.photo', photos).forEach(n => n.classList.toggle('down', +n.dataset.goes <= down));
  shots.forEach((n, i) => { n.classList.toggle('on', i === to); n.classList.toggle('off', i === from); n.getAnimations().forEach(a => a.cancel()); });
  if (still.matches) return;
  // the old print swings past close to your eyes, the new one arrives and settles on its tape
  const near = (x, r) => ({ transform: `translate3d(${x}vw, 6vh, 0) rotate(${r}deg) scale(1.75)`, filter: 'blur(14px)', visibility: 'visible' });
  const rest = r => ({ transform: `rotate(${r}deg)`, filter: 'blur(0)', visibility: 'visible' });
  shots[from].animate([rest(0), near(-125 * d, -16 * d)], { duration: 640, easing: 'cubic-bezier(.5,0,.75,.6)' });
  shots[to].animate([{ ...near(105 * d, 18 * d), easing: 'cubic-bezier(.2,.7,.3,1)' }, { ...rest(-5 * d), offset: .5 }, { ...rest(2.6 * d), offset: .7 }, { ...rest(-1.1 * d), offset: .86 }, rest(0)], { duration: 1350, delay: 60, easing: 'ease-in-out', fill: 'backwards' });
}
steps.forEach((n, i) => { n.inert = i > 0; });
const marks = $$('.marks i'), onStep = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) go(marks.indexOf(e.target)); else if ($('.story').getBoundingClientRect().bottom < innerHeight / 2) go(5); }), { rootMargin: '-50% 0px -49.9%' });
marks.forEach(m => onStep.observe(m));

/* the last word of the film goes letter by letter */
{
  const g = $('#gone'), turn = [2, 7, 4, 0, 8, 3, 6, 1, 5, 9];
  g.replaceChildren(...[...g.textContent].map((c, i) => { const n = el('span', { textContent: c }); n.style.setProperty('--i', turn[i]); return n; }));
}

/* everything that hangs from tape sways when the page moves, and comes to rest */
if (!still.matches) {
  const hung = new Map();
  let on = false, y = scrollY, a = 0, v = 0, then = 0;
  const tick = now => {
    const dt = Math.max(.004, Math.min(.032, (now - then) / 1000)); then = now;
    const pace = (scrollY - y) / dt; y = scrollY;
    v += (-70 * a - 6.5 * v + Math.max(-90, Math.min(90, pace * .03))) * dt; a += v * dt;
    hung.forEach((side, n) => { n.style.rotate = Math.abs(a) < .004 ? '' : `${(a * side).toFixed(3)}deg`; });
    if (hung.size && !document.hidden) requestAnimationFrame(tick); else on = false;
  };
  const wake = () => { if (!on && hung.size) { on = true; y = scrollY; then = performance.now(); requestAnimationFrame(tick); } };
  const hangs = $$('.hang');
  const io = new IntersectionObserver(es => {
    es.forEach(e => { if (e.isIntersecting) hung.set(e.target, hangs.indexOf(e.target) % 2 ? -1 : 1); else { hung.delete(e.target); e.target.style.rotate = ''; } });
    wake();
  });
  hangs.forEach(n => io.observe(n));
  document.addEventListener('visibilitychange', wake);
}

/* the menu stands on the same wall as whatever is behind it */
const room = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) $('.nav').dataset.on = e.target.dataset.room; }), { rootMargin: '-32px 0px -95%' });
$$('[data-room]').forEach(n => room.observe(n));

const links = $$('.nav nav a'), seen = new IntersectionObserver(es => es.forEach(e => {
  const a = links.find(l => l.hash === '#' + e.target.id);
  if (a) e.isIntersecting ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current');
}), { rootMargin: '-45% 0px -50%' });
links.forEach(l => seen.observe($(l.hash)));
}
