// Local preview: serves docs/ and runs the REAL backend/Code.gs against an in-memory Sheet.
//   node dev/server.mjs            http://localhost:8274   (posts reset when it stops)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export function backend() {
  const tabs = {}, cache = new Map(), props = new Map(), forms = {};
  const cell = v => {   // like the real Sheet: a leading ' means text, anything else that looks like a number or a date is converted
    if (typeof v !== 'string') return v;
    if (v[0] === "'") return v.slice(1);
    if (v[0] === '=') return '#FORMULA!';
    if (/^\s*[+-]?\d+(\.\d+)?(e[+-]?\d+)?\s*$/i.test(v)) return Number(v);
    return /^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(v) ? new Date(v) : v;
  };
  const mk = () => {
    const d = [];
    return {
      d, getMaxRows: () => 1000, setFrozenRows() {},
      appendRow: r => d.push(r.map(cell)),
      getDataRange: () => ({ getValues: () => d.map(r => [...r]) }),
      getRange: (r, c) => ({ setNumberFormat() {}, setValues: v => v.forEach((line, i) => { d[r - 1 + i] = line.map(cell); }) }),
    };
  };
  const ss = { getSheetByName: n => tabs[n] || null, insertSheet: n => (tabs[n] = mk()) };
  const ctx = vm.createContext({
    console,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v) }) },
    // as strict as the real one: wrong kind of question or a missing required answer throws
    FormApp: {
      create: title => {
        const id = 'form' + Object.keys(forms).length, items = [], f = forms[id] = { title, items, responses: [], down: false };
        const item = kind => {
          const it = { kind, setTitle: t => (it.title = t, it), setRequired: r => (it.required = r, it), setChoiceValues: c => (it.choices = c, it), setBounds: (a, b) => (it.bounds = [a, b], it), setLabels: () => it };
          for (const k of ['MultipleChoice', 'Scale', 'ParagraphText', 'Text']) it[`as${k}Item`] = () => { if (k !== kind) throw new Error('Wrong item type'); return it; };
          it.createResponse = v => { if (it.choices && !it.choices.includes(v)) throw new Error('Not a choice'); if (it.bounds && typeof v !== 'number') throw new Error('Not a number'); return [it.title, v]; };
          items.push(it); return it;
        };
        return Object.assign(f, {
          addMultipleChoiceItem: () => item('MultipleChoice'), addScaleItem: () => item('Scale'), addParagraphTextItem: () => item('ParagraphText'), addTextItem: () => item('Text'),
          setPublished() {}, getId: () => id, getEditUrl: () => `https://forms/${id}/edit`, getPublishedUrl: () => `https://forms/${id}`, getItems: () => items,
          createResponse: () => { const a = []; const r = { withItemResponse: x => (a.push(x), r), submit: () => { for (const i of items) if (i.required && !a.some(x => x[0] === i.title)) throw new Error('Missing ' + i.title); f.responses.push(Object.fromEntries(a)); } }; return r; },
        });
      },
      openById: id => { if (!forms[id] || forms[id].down) throw new Error('No such form'); return forms[id]; },
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: k => { const h = cache.get(k); return h && h[1] > Date.now() ? h[0] : null; }, put: (k, v, s) => cache.set(k, [v, Date.now() + s * 1000]) }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 1 },
      computeDigest: (_, s) => crypto.createHash('sha256').update(s).digest(),
      base64EncodeWebSafe: b => Buffer.from(b).toString('base64url'),
    },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ s, setMimeType() { return this; } }) },
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'backend/Code.gs'), 'utf8'), ctx);
  ctx.setup();
  return {
    tabs, cache, forms, setup: ctx.setup,
    get: q => ctx.doGet({ parameter: q }).s,
    post: body => ctx.doPost({ postData: { contents: body } }).s,
  };
}

const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', jpg: 'image/jpeg', mp4: 'video/mp4', woff2: 'font/woff2', svg: 'image/svg+xml' };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const api = backend(), port = Number(process.env.PORT) || 8274;
  http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api') {
      const send = s => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(s); };
      if (req.method === 'GET') return send(api.get(Object.fromEntries(u.searchParams)));
      let b = ''; req.on('data', d => { b += d; }); req.on('end', () => send(api.post(b)));
      return;
    }
    const docs = path.join(root, 'docs');
    const f = path.join(docs, decodeURIComponent(u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname));
    if (!f.startsWith(docs + path.sep) || !fs.existsSync(f)) { res.writeHead(404); return res.end('Not found'); }
    const size = fs.statSync(f).size, h = { 'content-type': types[path.extname(f).slice(1)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (m) {
      const a = +m[1], z = m[2] ? Math.min(+m[2], size - 1) : size - 1;
      if (a > z) { res.writeHead(416); return res.end(); }
      res.writeHead(206, { ...h, 'content-range': `bytes ${a}-${z}/${size}`, 'content-length': z - a + 1 });
      return fs.createReadStream(f, { start: a, end: z }).pipe(res);
    }
    res.writeHead(200, { ...h, 'content-length': size });
    fs.createReadStream(f).pipe(res);
  }).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
}
