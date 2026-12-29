/**
 * "For the memories that matter" backend. Google Apps Script web app on one Google Sheet.
 *
 * Tabs it creates: Posts (forum threads and replies), Pledges, Feedback, Messages, Blocked words.
 * To hide a forum post: change its Status cell from LIVE to HIDDEN.
 * To approve a held post: change REVIEW to LIVE.
 * Setup steps: backend/SETUP.md
 */

var VERSION = '1.0.0';
var APPROVE_FIRST = false;   // true = every forum post waits for you to set it LIVE
var REPORTS_TO_HIDE = 3;     // this many different people reporting a post sends it to REVIEW
var FEED_THREADS = 200;

var TABS = {
  Posts: ['Id', 'Parent', 'At', 'Status', 'Topic', 'Name', 'Text', 'Hearts', 'Reports', 'Why held', 'HeartedBy', 'ReportedBy', 'Key'],
  Pledges: ['At', 'Habit', 'Name', 'Plan'],
  Feedback: ['At', 'Rating', 'Stayed with me', 'Will change something'],
  Messages: ['At', 'Reason', 'Name', 'Email', 'Message'],
  'Blocked words': ['Word']
};
var TOPICS = ['memories', 'questions', 'habits', 'film'];
var HABITS = ['sleep', 'food', 'movement', 'mind', 'mood'];
var STARTER_BLOCKED = ['fuck', 'shit', 'bitch', 'asshole', 'cunt', 'dick', 'porn', 'kys', 'kill yourself'];

/** Run once from the editor. Safe to run again. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABS).forEach(function (name) {
    if (ss.getSheetByName(name)) return;
    var sh = ss.insertSheet(name);
    sh.getRange(1, 1, sh.getMaxRows(), TABS[name].length).setNumberFormat('@');
    sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]);
    sh.setFrozenRows(1);
    if (name === 'Blocked words') STARTER_BLOCKED.forEach(function (w) { sh.appendRow([w]); });
  });
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || 'feed';
    if (action === 'ping') return out({ ok: true, version: VERSION });
    if (action === 'feed') return out(feed(String((e.parameter && e.parameter.client) || '')));
    return out(no('Unknown request.'));
  } catch (err) {
    console.error(err);
    return out(no('The forum could not be read. Try again in a minute.'));
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var b = JSON.parse(e.postData.contents);
    var handler = { post: post, heart: heart, report: report, remove: remove, pledge: pledge, feedback: feedback, message: message }[b.action];
    if (!handler) return out(no('Unknown request.'));
    if (b.website) return out({ ok: true, held: true });   // hidden field: only bots fill it in
    b.client = String(b.client || '').slice(0, 64);
    if (!/^[\w-]{16,64}$/.test(b.client)) return out(no('Reload the page and try again.'));
    lock.waitLock(15000);
    var wait = tooFast(b);
    if (wait) return out(no(wait));
    return out(handler(b));
  } catch (err) {
    console.error(err);
    return out(no('That did not save. Try again in a minute.'));
  } finally {
    lock.releaseLock();
  }
}

/* ---------- forum ---------- */

function feed(client) {
  var me = client ? hash(client) : '';
  var threads = [], byId = {}, replies = [];
  rows('Posts').forEach(function (r) {
    if (r.Status !== 'LIVE') return;
    var p = {
      id: r.Id, at: r.At, name: r.Name, text: r.Text, hearts: Number(r.Hearts) || 0,
      hearted: !!me && has(r.HeartedBy, me)
    };
    if (r.Parent) { p.parent = r.Parent; replies.push(p); return; }
    p.topic = r.Topic; p.replies = [];
    byId[p.id] = p; threads.push(p);
  });
  replies.forEach(function (p) {
    if (byId[p.parent]) byId[p.parent].replies.push(p);
    delete p.parent;
  });
  var pledges = {};
  HABITS.forEach(function (h) { pledges[h] = 0; });
  rows('Pledges').forEach(function (r) { if (r.Habit in pledges) pledges[r.Habit]++; });
  return { ok: true, total: threads.length, threads: threads.reverse().slice(0, FEED_THREADS), pledges: pledges };
}

function post(b) {
  var text = clean(b.text, 1200, true), name = clean(b.name, 40) || 'Anonymous';
  if (text.length < 2) return no('Write something first.');
  var parent = String(b.parent || ''), all = rows('Posts');
  if (parent) {
    var top = all.filter(function (r) { return r.Id === parent && !r.Parent && r.Status === 'LIVE'; })[0];
    if (!top) return no('That post is no longer here, so the reply was not saved.');
  } else if (TOPICS.indexOf(b.topic) < 0) return no('Pick a topic.');
  if (all.slice(-30).some(function (r) { return r.Text === text && r.Parent === parent; })) return no('That has already been posted.');

  var why = APPROVE_FIRST ? 'Approve first is on' : reasonToHold(name + ' ' + text);
  var id = Utilities.getUuid().slice(0, 8), key = Utilities.getUuid(), at = new Date().toISOString();
  add('Posts', [id, parent, at, why ? 'REVIEW' : 'LIVE', parent ? '' : b.topic, name, text, 0, 0, why, '', '', hash(key)]);
  return { ok: true, id: id, key: key, at: at, name: name, text: text, held: !!why };
}

function heart(b) {
  return change(b.id, function (r) {
    var me = hash(b.client), on = has(r.HeartedBy, me);
    r.HeartedBy = on ? without(r.HeartedBy, me) : plus(r.HeartedBy, me);
    r.Hearts = list(r.HeartedBy).length;
    return { ok: true, hearts: r.Hearts, hearted: !on };
  });
}

function report(b) {
  return change(b.id, function (r) {
    var me = hash(b.client);
    if (!has(r.ReportedBy, me)) r.ReportedBy = plus(r.ReportedBy, me);
    r.Reports = list(r.ReportedBy).length;
    if (r.Reports >= REPORTS_TO_HIDE) { r.Status = 'REVIEW'; r['Why held'] = 'Reported by ' + r.Reports + ' people'; }
    return { ok: true };
  });
}

/** The author can take a post down with the key their browser was given when they posted. */
function remove(b) {
  return change(b.id, function (r) {
    if (!b.key || r.Key !== hash(String(b.key))) return no('Only the person who wrote this can delete it.');
    r.Status = 'DELETED'; r.Text = ''; r.Name = '';
    return { ok: true };
  });
}

/* ---------- forms ---------- */

function pledge(b) {
  if (HABITS.indexOf(b.habit) < 0) return no('Pick a habit first.');
  add('Pledges', [new Date().toISOString(), b.habit, clean(b.name, 40), clean(b.plan, 200)]);
  return { ok: true };
}

function feedback(b) {
  var rating = Number(b.rating);
  if (!(rating >= 1 && rating <= 5 && rating % 1 === 0)) return no('Pick a number from 1 to 5.');
  add('Feedback', [new Date().toISOString(), rating, clean(b.stayed, 1000, true), b.change === 'yes' ? 'yes' : b.change === 'no' ? 'no' : '']);
  return { ok: true };
}

function message(b) {
  var name = clean(b.name, 80), email = clean(b.email, 120), text = clean(b.message, 2000, true);
  if (!name) return no('Add your name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return no('Check the email address.');
  if (text.length < 10) return no('Write a little more so we know how to help.');
  add('Messages', [new Date().toISOString(), clean(b.reason, 40), name, email, text]);
  return { ok: true };
}

/* ---------- safety ---------- */

function reasonToHold(s) {
  if (/https?:|www\.|\b[\w-]+\.(com|net|org|io|ru|xyz|info|co|gg|me)\b/i.test(s)) return 'Has a link';
  if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(s)) return 'Has an email address';
  if (/(\+?\d[\s().-]*){10,}/.test(s)) return 'Has a phone number';
  var low = ' ' + s.toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
  var bad = rows('Blocked words').some(function (r) {
    var w = String(r.Word).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return w && low.indexOf(' ' + w) >= 0;
  });
  return bad ? 'Blocked word' : '';
}

function tooFast(b) {
  var c = CacheService.getScriptCache(), light = b.action === 'heart' || b.action === 'report' || b.action === 'remove';
  var mine = 'c' + (light ? 'l' : 'h') + hash(b.client), all = 'all' + Math.floor(Date.now() / 60000);
  var n = Number(c.get(mine)) || 0, m = Number(c.get(all)) || 0;
  if (n >= (light ? 40 : 6)) return 'That is a lot at once. Wait a minute, then try again.';
  if (m >= 120) return 'The site is very busy. Try again in a minute.';
  c.put(mine, String(n + 1), 60); c.put(all, String(m + 1), 90);
  return '';
}

/* ---------- sheet helpers ---------- */

function sheet(name) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error('Missing tab ' + name + '. Run setup().');
  return sh;
}
function rows(name) {
  var v = sheet(name).getDataRange().getValues(), head = v.shift();
  return v.map(function (line, i) {
    var o = { _row: i + 2 };
    head.forEach(function (h, j) { o[h] = line[j] instanceof Date ? line[j].toISOString() : typeof line[j] === 'number' ? line[j] : String(line[j]); });
    return o;
  });
}
function add(name, values) { sheet(name).appendRow(values.map(safe)); }
function change(id, fn) {
  var r = rows('Posts').filter(function (x) { return x.Id === String(id) && x.Status === 'LIVE'; })[0];
  if (!r) return no('That post is no longer here.');
  var res = fn(r);
  if (res.ok) sheet('Posts').getRange(r._row, 1, 1, TABS.Posts.length).setValues([TABS.Posts.map(function (h) { return safe(r[h]); })]);
  return res;
}
/** Text that starts like a formula is stored as text, so a post can never run in the Sheet. */
function safe(v) { return typeof v === 'string' && /^[=+\-@']/.test(v) ? "'" + v : v; }
function clean(s, max, lines) {
  s = String(s == null ? '' : s).replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  s = lines ? s.replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  return s.trim().slice(0, max);
}
function hash(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'mtm:' + s)).slice(0, 12);
}
function list(s) { return String(s || '').split(' ').filter(String); }
function has(s, x) { return list(s).indexOf(x) >= 0; }
function plus(s, x) { return list(s).concat(x).slice(-3000).join(' '); }
function without(s, x) { return list(s).filter(function (y) { return y !== x; }).join(' '); }
function no(msg) { return { ok: false, error: msg }; }
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
