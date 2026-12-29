// node dev/test-backend.mjs   runs Code.gs itself against an in-memory Sheet
import assert from 'node:assert/strict';
import { backend } from './server.mjs';

const A = 'client-aaaaaaaaaaaaaaaa', B = 'client-bbbbbbbbbbbbbbbb', C = 'client-cccccccccccccccc';
let api, n = 0;
const send = (action, o = {}, client = A) => { api.cache.clear(); return JSON.parse(api.post(JSON.stringify({ action, client, ...o }))); };
const feed = (client = A) => JSON.parse(api.get({ action: 'feed', client }));
const t = (name, fn) => { api = backend(); fn(); n++; console.log('ok  ' + name); };
const mk = (text = 'My grandmother sang while she cooked.') => send('post', { topic: 'memories', name: 'Ravi', text });

t('a post appears with its replies', () => {
  const p = mk(); assert.ok(p.ok && !p.held);
  assert.ok(send('post', { parent: p.id, name: '', text: 'Mine too.' }, B).ok);
  const f = feed(); assert.equal(f.threads.length, 1);
  assert.equal(f.threads[0].replies[0].name, 'Anonymous');
});
t('the feed never carries keys, client ids, reports or emails', () => {
  mk(); send('message', { name: 'Ana', email: 'ana@school.edu', message: 'Can we show this at school?' });
  const s = JSON.stringify(feed()); assert.ok(!/ana@|Key|client-|ReportedBy|HeartedBy/.test(s));
});
t('links, emails, phone numbers and blocked words are held', () => {
  for (const x of ['buy at spam.com now', 'mail me a@b.co', 'call 512 555 0199 11', 'what the fuck']) assert.ok(mk(x).held, x);
  assert.equal(feed().threads.length, 0);
  assert.ok(!mk('Nana was 82. We moved in 2019.').held);
});
t('formulas are stored as text', () => {
  mk('=IMPORTXML("http")'); mk('=1+1 is what he taught me');
  assert.ok(api.tabs.Posts.d.slice(1).every(r => r[6].startsWith('=')));
});
t('heart toggles and counts once per person', () => {
  const { id } = mk(); send('heart', { id }); send('heart', { id }, B);
  assert.equal(feed().threads[0].hearts, 2); assert.ok(feed().threads[0].hearted); assert.ok(!feed(C).threads[0].hearted);
  send('heart', { id }); assert.equal(feed().threads[0].hearts, 1);
});
t('three different people hide a post, one person cannot', () => {
  const { id } = mk(); for (let i = 0; i < 5; i++) send('report', { id });
  assert.equal(feed().threads.length, 1);
  send('report', { id }, B); send('report', { id }, C); assert.equal(feed().threads.length, 0);
});
t('only the author can delete', () => {
  const p = mk(); assert.ok(!send('remove', { id: p.id, key: 'guess' }, B).ok);
  assert.ok(send('remove', { id: p.id, key: p.key }).ok); assert.equal(feed().threads.length, 0);
  assert.equal(api.tabs.Posts.d[1][6], '');
});
t('a hidden thread takes its replies with it, and refuses new ones', () => {
  const p = mk(); send('post', { parent: p.id, text: 'hello there' }); api.tabs.Posts.d[1][3] = 'HIDDEN';
  assert.equal(feed().threads.length, 0); assert.ok(!send('post', { parent: p.id, text: 'late' }).ok);
});
t('forms validate and save', () => {
  assert.ok(!send('message', { name: 'A', email: 'nope', message: 'long enough text' }).ok);
  assert.ok(!send('feedback', { rating: 9 }).ok); assert.ok(send('feedback', { rating: 4, stayed: 'The hug', change: 'yes' }).ok);
  assert.ok(!send('pledge', { habit: 'x' }).ok); assert.ok(send('pledge', { habit: 'sleep' }).ok);
  assert.equal(feed().pledges.sleep, 1);
});
t('bots, repeats, bad input and floods are refused', () => {
  assert.ok(send('post', { topic: 'film', text: 'hi there', website: 'x' }).ok); assert.equal(feed().threads.length, 0);
  mk('same'); assert.ok(!mk('same').ok); assert.ok(!send('post', { topic: 'nope', text: 'hi there' }).ok);
  assert.ok(!JSON.parse(api.post('not json')).ok);
  api.cache.clear(); let last; for (let i = 0; i < 7; i++) last = JSON.parse(api.post(JSON.stringify({ action: 'pledge', client: A, habit: 'food' })));
  assert.ok(!last.ok);
});
console.log(n + ' passed');
