'use strict';
/* the news: the newest story is a full sheet, older ones are clippings that open */
{
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const day = d => new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const title = (tag, [a, b, c]) => el(tag, {}, a + ' ', el('b', { textContent: b }), c ? ' ' + c : '');
  const body = s => [
    ...s.text.map(t => el('p', { textContent: t })),
    el('p', { className: 'limits' }, el('strong', { textContent: 'Keep in mind. ' }), s.limits),
    el('p', { className: 'from' }, 'Source: ', el('a', { href: s.source[1], textContent: s.source[0] })),
  ];
  const when = s => { const t = el('time', { textContent: day(s.date) }); t.dateTime = s.date; return t; };
  const [first, ...rest] = window.NEWS;
  document.getElementById('stories').append(
    el('article', { className: 'lead-story sheet hang', id: first.id }, el('div', {}, when(first), title('h2', first.title)), el('div', {}, ...body(first))),
    el('div', { className: 'clips' }, ...rest.map(s => el('article', { className: 'clip sheet hang', id: s.id }, when(s), title('h2', s.title), ...body(s)))),
  );
  // links straight to a story, made after the browser looked for it
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();

  const links = [...document.querySelectorAll('.nav a[href^="#"]')];
  const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.hash === '#' + e.target.id ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')); }), { rootMargin: '-40% 0px -55%' });
  document.querySelectorAll('main section').forEach(s => seen.observe(s));
}
