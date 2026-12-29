'use strict';
/* shared by every page: load it after the page's own script */
{
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const still = matchMedia('(prefers-reduced-motion: reduce)');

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
}
