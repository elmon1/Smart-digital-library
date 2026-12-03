'use strict';

/**
 * progress.js — daily tasks, achievements, bookmarks, and reading progress.
 *
 *   GET  /api/tasks/daily        — today's tasks for the logged-in user
 *                                  (with completed flags + points total).
 *   POST /api/tasks/:id/complete — mark one of today's tasks complete
 *                                  (validated minimally per task type, once
 *                                  per day, awards points).
 *   GET  /api/achievements      — the 50-achievement catalog + the user's
 *                                  earned ids + progress counters.
 *   POST /api/me/progress       — { type, amount } increments a counter
 *                                  (pages_read, favorites, ...) and returns
 *                                  newly earned achievements.
 *   POST /api/me/read           — { bookId, page, pagesRead } records
 *                                  reading: increments pages_read, night_reads
 *                                  (22:00–05:00 server time), books_finished
 *                                  when the last page is reached, and today's
 *                                  page progress for the daily task.
 *   POST   /api/bookmarks       — { bookId, page, style: '3d'|'paper', note? }
 *   GET    /api/bookmarks       — the user's own bookmarks (with book titles).
 *   DELETE /api/bookmarks/:id   — delete one of the user's bookmarks.
 *
 * Awarding is automatic: whenever a counter changes, achievements whose
 * condition is met are added to the user's earned list.
 */
const express = require('express');
const { readAppData, writeAppData, nextId, todayStr } = require('./appdata');
const { ACHIEVEMENTS, COUNTER_TYPES, emptyCounters } = require('./achievements');
const db = require('./db');
const { requireApprovedUser, requireUser } = require('./accounts');

const router = express.Router();

const DAILY_TASKS = [
  { id: 'login', title: 'تسجيل الدخول اليومي', description: 'سجّل دخولك اليوم وابدأ سلسلتك.', points: 10, type: 'login' },
  { id: 'read10', title: 'اقرأ ١٠ صفحات', description: 'اقرأ ١٠ صفحات من أي كتاب اليوم.', points: 20, type: 'pages_read', target: 10 },
  { id: 'chapter', title: 'أنهِ فصلاً', description: 'أنهِ فصلاً كاملاً من كتاب تقرؤه.', points: 30, type: 'chapter' },
  { id: 'rate', title: 'قيّم كتاباً', description: 'قيّم كتاباً قرأته من نجمة إلى خمس.', points: 15, type: 'rate' },
  { id: 'chat', title: 'شارك في الشات', description: 'أرسل رسالة في شات المكتبة.', points: 15, type: 'chat' },
  { id: 'bookmark', title: 'أضف إشارة مرجعية', description: 'احفظ مكانك بإشارة مرجعية جديدة.', points: 10, type: 'bookmark' },
];

function getCounters(data, userId) {
  // Return the stored object itself (never a copy): callers mutate it and
  // the response must reflect those mutations.
  if (!data.counters[userId] || typeof data.counters[userId] !== 'object') {
    data.counters[userId] = emptyCounters();
  }
  const c = data.counters[userId];
  for (const t of COUNTER_TYPES) if (typeof c[t] !== 'number') c[t] = 0;
  return c;
}

function getTodayTasks(data, userId) {
  const today = todayStr();
  data.tasks[userId] = data.tasks[userId] || {};
  data.tasks[userId][today] = data.tasks[userId][today] || { progress: {} };
  return data.tasks[userId][today];
}

/** Award every achievement whose condition the counters now meet. */
function checkAchievements(data, userId) {
  const counters = getCounters(data, userId);
  // Keep the streak counter in sync with the user's login streak.
  const user = data.users.find((u) => u.id === userId);
  if (user) counters.streak_days = user.streak || 0;
  const earned = new Set(data.achievements[userId] || []);
  const newly = [];
  for (const ach of ACHIEVEMENTS) {
    if (earned.has(ach.id)) continue;
    if ((counters[ach.condition.type] || 0) >= ach.condition.threshold) {
      earned.add(ach.id);
      newly.push(ach);
    }
  }
  data.achievements[userId] = [...earned];
  return newly;
}

function addPoints(data, userId, points) {
  const user = data.users.find((u) => u.id === userId);
  if (user) user.points = (user.points || 0) + points;
}

function publicTask(def, state) {
  const done = state && state[def.id] && state[def.id].completed;
  return { ...def, completed: Boolean(done), completedAt: done ? state[def.id].at : null };
}

// --- Daily tasks ------------------------------------------------------------

router.get('/api/tasks/daily', requireApprovedUser, (req, res) => {
  const data = req.appData;
  const state = getTodayTasks(data, req.user.id);
  // The login task is done as soon as the user logged in today.
  if (req.user.lastLoginDate === todayStr() && !state.login) {
    state.login = { completed: true, at: new Date().toISOString() };
    writeAppData(data);
  }
  return res.json({
    date: todayStr(),
    streak: req.user.streak || 0,
    points: req.user.points || 0,
    tasks: DAILY_TASKS.map((t) => publicTask(t, state)),
  });
});

router.post('/api/tasks/:id/complete', requireApprovedUser, (req, res, next) => {
  try {
    const def = DAILY_TASKS.find((t) => t.id === req.params.id);
    if (!def) return res.status(404).json({ error: 'Task not found.' });
    const data = req.appData;
    const state = getTodayTasks(data, req.user.id);
    if (state[def.id] && state[def.id].completed) {
      return res.status(400).json({ error: 'This task is already completed today.' });
    }

    // Minimal validation per task type.
    if (def.id === 'login' && req.user.lastLoginDate !== todayStr()) {
      return res.status(400).json({ error: 'Log in today first.' });
    }
    if (def.id === 'read10' && (state.progress.pages || 0) < 10) {
      return res.status(400).json({ error: 'Read at least 10 pages today first.' });
    }
    if (def.id === 'chapter') {
      const { bookId } = req.body || {};
      if (!bookId || !db.getBookById(String(bookId))) {
        return res.status(400).json({ error: 'Field "bookId" (a book you finished a chapter of) is required.' });
      }
    }
    if (def.id === 'rate') {
      const { bookId, rating } = req.body || {};
      if (!bookId || !db.getBookById(String(bookId))) {
        return res.status(400).json({ error: 'Field "bookId" is required.' });
      }
      const r = Number(rating);
      if (!Number.isFinite(r) || r < 1 || r > 5) {
        return res.status(400).json({ error: 'Field "rating" must be 1–5.' });
      }
    }
    if (def.id === 'chat') {
      const today = todayStr();
      const sentToday = (data.chatMessages || []).some(
        (m) => m.userId === req.user.id && String(m.createdAt || '').slice(0, 10) === today,
      );
      if (!sentToday) return res.status(400).json({ error: 'Send a chat message first.' });
    }
    if (def.id === 'bookmark') {
      const today = todayStr();
      const addedToday = (data.bookmarks || []).some(
        (b) => b.userId === req.user.id && String(b.createdAt || '').slice(0, 10) === today,
      );
      if (!addedToday) return res.status(400).json({ error: 'Add a bookmark first.' });
    }

    state[def.id] = { completed: true, at: new Date().toISOString() };
    addPoints(data, req.user.id, def.points);
    const counters = getCounters(data, req.user.id);
    counters.tasks_done = (counters.tasks_done || 0) + 1;
    const newly = checkAchievements(data, req.user.id);
    writeAppData(data);
    return res.json({ task: publicTask(def, state), points: req.user.points, newlyEarned: newly });
  } catch (err) {
    return next(err);
  }
});

// --- Achievements -----------------------------------------------------------

router.get('/api/achievements', (req, res) => {
  // Optional auth: logged-in users see their earned ids and progress.
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  let userId = null;
  let counters = emptyCounters();
  let earned = [];
  if (token) {
    const data = readAppData();
    const crypto = require('crypto');
    const digest = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
    const session = (data.sessions || []).find((s) => s.tokenHash === digest);
    const user = session ? data.users.find((u) => u.id === session.userId) : null;
    if (user) {
      userId = user.id;
      counters = getCounters(data, userId);
      counters.streak_days = user.streak || 0;
      earned = data.achievements[userId] || [];
    }
  }
  const earnedSet = new Set(earned);
  return res.json({
    userId,
    counters,
    earned,
    achievements: ACHIEVEMENTS.map((a) => ({
      ...a,
      earned: earnedSet.has(a.id),
      progress: Math.min(1, (counters[a.condition.type] || 0) / a.condition.threshold),
    })),
  });
});

router.post('/api/me/progress', requireApprovedUser, (req, res, next) => {
  try {
    const { type, amount } = req.body || {};
    if (!COUNTER_TYPES.includes(type)) {
      return res.status(400).json({ error: `Field "type" must be one of: ${COUNTER_TYPES.join(', ')}.` });
    }
    const n = amount === undefined ? 1 : Number(amount);
    if (!Number.isFinite(n) || n <= 0 || n > 1000) {
      return res.status(400).json({ error: 'Field "amount" must be a positive number up to 1000.' });
    }
    const data = req.appData;
    const counters = getCounters(data, req.user.id);
    counters[type] = (counters[type] || 0) + n;
    const newly = checkAchievements(data, req.user.id);
    writeAppData(data);
    return res.json({ counters, newlyEarned: newly });
  } catch (err) {
    return next(err);
  }
});

// --- Reading progress --------------------------------------------------------

router.post('/api/me/read', requireApprovedUser, (req, res, next) => {
  try {
    const { bookId, page, pagesRead } = req.body || {};
    const book = bookId ? db.getBookById(String(bookId)) : null;
    if (!book) return res.status(400).json({ error: 'Field "bookId" (an existing book) is required.' });
    const p = Number(page);
    if (!Number.isFinite(p) || p < 1) {
      return res.status(400).json({ error: 'Field "page" must be a page number >= 1.' });
    }
    const n = pagesRead === undefined ? 0 : Number(pagesRead);
    if (!Number.isFinite(n) || n < 0 || n > 1000) {
      return res.status(400).json({ error: 'Field "pagesRead" must be 0–1000.' });
    }

    const data = req.appData;
    const counters = getCounters(data, req.user.id);
    const hour = new Date().getHours();
    const isNight = hour >= 22 || hour < 5;
    if (n > 0) {
      counters.pages_read = (counters.pages_read || 0) + n;
      if (isNight) counters.night_reads = (counters.night_reads || 0) + 1;
      const state = getTodayTasks(data, req.user.id);
      state.progress.pages = (state.progress.pages || 0) + n;
    }
    if (book.pages && p >= book.pages) {
      counters.books_finished = (counters.books_finished || 0) + 1;
    }
    const newly = checkAchievements(data, req.user.id);
    writeAppData(data);
    return res.json({ counters, night: isNight, newlyEarned: newly });
  } catch (err) {
    return next(err);
  }
});

// --- Bookmarks --------------------------------------------------------------

router.post('/api/bookmarks', requireApprovedUser, (req, res, next) => {
  try {
    const { bookId, page, style, note } = req.body || {};
    const book = bookId ? db.getBookById(String(bookId)) : null;
    if (!book) return res.status(400).json({ error: 'Field "bookId" (an existing book) is required.' });
    const p = Number(page);
    if (!Number.isFinite(p) || p < 1) {
      return res.status(400).json({ error: 'Field "page" must be a page number >= 1.' });
    }
    if (style !== '3d' && style !== 'paper') {
      return res.status(400).json({ error: 'Field "style" must be "3d" or "paper".' });
    }
    const data = req.appData;
    const bm = {
      id: nextId(data, 'bookmark', 'bm'),
      userId: req.user.id,
      bookId: book.id,
      page: p,
      style,
      note: String(note || '').trim().slice(0, 200) || null,
      createdAt: new Date().toISOString(),
    };
    data.bookmarks.push(bm);
    const counters = getCounters(data, req.user.id);
    counters.bookmarks = (counters.bookmarks || 0) + 1;
    const newly = checkAchievements(data, req.user.id);
    writeAppData(data);
    return res.status(201).json({ ...bm, bookTitle: book.title, newlyEarned: newly });
  } catch (err) {
    return next(err);
  }
});

router.get('/api/bookmarks', requireApprovedUser, (req, res) => {
  const data = req.appData;
  const mine = (data.bookmarks || []).filter((b) => b.userId === req.user.id);
  return res.json(mine.map((b) => {
    const book = db.getBookById(b.bookId);
    return { ...b, bookTitle: book ? book.title : b.bookId, bookAuthor: book ? book.author : null };
  }));
});

router.delete('/api/bookmarks/:id', requireApprovedUser, (req, res) => {
  const data = req.appData;
  const before = (data.bookmarks || []).length;
  data.bookmarks = (data.bookmarks || []).filter(
    (b) => !(String(b.id) === String(req.params.id) && b.userId === req.user.id),
  );
  if (data.bookmarks.length === before) {
    return res.status(404).json({ error: 'Bookmark not found.' });
  }
  writeAppData(data);
  return res.json({ ok: true, deleted: req.params.id });
});

module.exports = router;
module.exports.DAILY_TASKS = DAILY_TASKS;
