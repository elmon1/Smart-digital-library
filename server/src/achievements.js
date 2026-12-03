'use strict';

/**
 * achievements.js — the achievement catalog: exactly 50 achievements in
 * two tracks of 25 each.
 *
 * Tracks:
 *   "قارئ مسيطر" — the driven reader: streaks, pages, finished books,
 *     completed tasks, chat activity.
 *   "قارئ هادئ" — the calm reader: night reading, favorites, bookmarks,
 *     slow steady reading, calm streaks.
 *
 * Each achievement: { id, track, title, description, condition: { type, threshold } }
 * Condition types (shared counter names, see progress.js):
 *   streak_days, pages_read, books_finished, tasks_done, chat_messages,
 *   bookmarks, favorites, night_reads.
 */
const ACHIEVEMENTS = [
  // ---- قارئ مسيطر (25) ----
  // Streaks (5)
  { id: 'm01', track: 'قارئ مسيطر', title: 'أول يوم', description: 'سجّل دخولك يوماً واحداً.', condition: { type: 'streak_days', threshold: 1 } },
  { id: 'm02', track: 'قارئ مسيطر', title: 'ثلاثة أيام متتالية', description: 'سلسلة دخول ٣ أيام.', condition: { type: 'streak_days', threshold: 3 } },
  { id: 'm03', track: 'قارئ مسيطر', title: 'أسبوع كامل', description: 'سلسلة دخول ٧ أيام.', condition: { type: 'streak_days', threshold: 7 } },
  { id: 'm04', track: 'قارئ مسيطر', title: 'أسبوعان من الالتزام', description: 'سلسلة دخول ١٤ يوماً.', condition: { type: 'streak_days', threshold: 14 } },
  { id: 'm05', track: 'قارئ مسيطر', title: 'شهر من الحديد', description: 'سلسلة دخول ٣٠ يوماً.', condition: { type: 'streak_days', threshold: 30 } },
  // Pages read (7)
  { id: 'm06', track: 'قارئ مسيطر', title: 'أول ١٠ صفحات', description: 'اقرأ ١٠ صفحات.', condition: { type: 'pages_read', threshold: 10 } },
  { id: 'm07', track: 'قارئ مسيطر', title: '٥٠ صفحة', description: 'اقرأ ٥٠ صفحة إجمالاً.', condition: { type: 'pages_read', threshold: 50 } },
  { id: 'm08', track: 'قارئ مسيطر', title: 'مئة صفحة', description: 'اقرأ ١٠٠ صفحة إجمالاً.', condition: { type: 'pages_read', threshold: 100 } },
  { id: 'm09', track: 'قارئ مسيطر', title: '٢٥٠ صفحة', description: 'اقرأ ٢٥٠ صفحة إجمالاً.', condition: { type: 'pages_read', threshold: 250 } },
  { id: 'm10', track: 'قارئ مسيطر', title: '٥٠٠ صفحة', description: 'اقرأ ٥٠٠ صفحة إجمالاً.', condition: { type: 'pages_read', threshold: 500 } },
  { id: 'm11', track: 'قارئ مسيطر', title: 'ألف صفحة', description: 'اقرأ ١٠٠٠ صفحة إجمالاً.', condition: { type: 'pages_read', threshold: 1000 } },
  { id: 'm12', track: 'قارئ مسيطر', title: 'ألفا صفحة', description: 'اقرأ ٢٠٠٠ صفحة إجمالاً.', condition: { type: 'pages_read', threshold: 2000 } },
  // Books finished (4)
  { id: 'm13', track: 'قارئ مسيطر', title: 'أول كتاب', description: 'أنهِ كتاباً كاملاً.', condition: { type: 'books_finished', threshold: 1 } },
  { id: 'm14', track: 'قارئ مسيطر', title: 'ثلاثة كتب', description: 'أنهِ ٣ كتب.', condition: { type: 'books_finished', threshold: 3 } },
  { id: 'm15', track: 'قارئ مسيطر', title: 'خمسة كتب', description: 'أنهِ ٥ كتب.', condition: { type: 'books_finished', threshold: 5 } },
  { id: 'm16', track: 'قارئ مسيطر', title: 'عشرة كتب', description: 'أنهِ ١٠ كتب.', condition: { type: 'books_finished', threshold: 10 } },
  // Tasks done (5)
  { id: 'm17', track: 'قارئ مسيطر', title: 'أول مهمة', description: 'أكمل ٥ مهام يومية.', condition: { type: 'tasks_done', threshold: 5 } },
  { id: 'm18', track: 'قارئ مسيطر', title: 'منجز المهام', description: 'أكمل ١٠ مهام يومية.', condition: { type: 'tasks_done', threshold: 10 } },
  { id: 'm19', track: 'قارئ مسيطر', title: '٢٥ مهمة', description: 'أكمل ٢٥ مهمة يومية.', condition: { type: 'tasks_done', threshold: 25 } },
  { id: 'm20', track: 'قارئ مسيطر', title: '٥٠ مهمة', description: 'أكمل ٥٠ مهمة يومية.', condition: { type: 'tasks_done', threshold: 50 } },
  { id: 'm21', track: 'قارئ مسيطر', title: 'مئة مهمة', description: 'أكمل ١٠٠ مهمة يومية.', condition: { type: 'tasks_done', threshold: 100 } },
  // Chat messages (4)
  { id: 'm22', track: 'قارئ مسيطر', title: 'أول رسالة', description: 'أرسل أول رسالة في الشات.', condition: { type: 'chat_messages', threshold: 1 } },
  { id: 'm23', track: 'قارئ مسيطر', title: 'عشرة أحاديث', description: 'أرسل ١٠ رسائل في الشات.', condition: { type: 'chat_messages', threshold: 10 } },
  { id: 'm24', track: 'قارئ مسيطر', title: '٢٥ رسالة', description: 'أرسل ٢٥ رسالة في الشات.', condition: { type: 'chat_messages', threshold: 25 } },
  { id: 'm25', track: 'قارئ مسيطر', title: '٥٠ رسالة', description: 'أرسل ٥٠ رسالة في الشات.', condition: { type: 'chat_messages', threshold: 50 } },

  // ---- قارئ هادئ (25) ----
  // Night reads (5)
  { id: 'h01', track: 'قارئ هادئ', title: 'سهرة أولى', description: 'اقرأ ليلاً مرة واحدة (بعد ١٠ مساءً).', condition: { type: 'night_reads', threshold: 1 } },
  { id: 'h02', track: 'قارئ هادئ', title: 'ثلاث سهرات', description: 'اقرأ ليلاً ٣ مرات.', condition: { type: 'night_reads', threshold: 3 } },
  { id: 'h03', track: 'قارئ هادئ', title: 'أسبوع من السهر', description: 'اقرأ ليلاً ٧ مرات.', condition: { type: 'night_reads', threshold: 7 } },
  { id: 'h04', track: 'قارئ هادئ', title: '١٤ ليلة', description: 'اقرأ ليلاً ١٤ مرة.', condition: { type: 'night_reads', threshold: 14 } },
  { id: 'h05', track: 'قارئ هادئ', title: 'شهر من الليالي', description: 'اقرأ ليلاً ٣٠ مرة.', condition: { type: 'night_reads', threshold: 30 } },
  // Bookmarks (5)
  { id: 'h06', track: 'قارئ هادئ', title: 'أول إشارة', description: 'احفظ أول إشارة مرجعية.', condition: { type: 'bookmarks', threshold: 1 } },
  { id: 'h07', track: 'قارئ هادئ', title: 'ثلاث إشارات', description: 'احفظ ٣ إشارات مرجعية.', condition: { type: 'bookmarks', threshold: 3 } },
  { id: 'h08', track: 'قارئ هادئ', title: 'خمس إشارات', description: 'احفظ ٥ إشارات مرجعية.', condition: { type: 'bookmarks', threshold: 5 } },
  { id: 'h09', track: 'قارئ هادئ', title: 'عشر إشارات', description: 'احفظ ١٠ إشارات مرجعية.', condition: { type: 'bookmarks', threshold: 10 } },
  { id: 'h10', track: 'قارئ هادئ', title: 'عشرون إشارة', description: 'احفظ ٢٠ إشارة مرجعية.', condition: { type: 'bookmarks', threshold: 20 } },
  // Favorites (4)
  { id: 'h11', track: 'قارئ هادئ', title: 'أول مفضلة', description: 'أضف كتاباً واحداً للمفضلة.', condition: { type: 'favorites', threshold: 1 } },
  { id: 'h12', track: 'قارئ هادئ', title: 'ثلاث مفضلات', description: 'أضف ٣ كتب للمفضلة.', condition: { type: 'favorites', threshold: 3 } },
  { id: 'h13', track: 'قارئ هادئ', title: 'خمس مفضلات', description: 'أضف ٥ كتب للمفضلة.', condition: { type: 'favorites', threshold: 5 } },
  { id: 'h14', track: 'قارئ هادئ', title: 'عشر مفضلات', description: 'أضف ١٠ كتب للمفضلة.', condition: { type: 'favorites', threshold: 10 } },
  // Slow steady reading — pages (4)
  { id: 'h15', track: 'قارئ هادئ', title: 'على مهل', description: 'اقرأ ٥ صفحات بهدوء.', condition: { type: 'pages_read', threshold: 5 } },
  { id: 'h16', track: 'قارئ هادئ', title: '٢٥ صفحة هادئة', description: 'اقرأ ٢٥ صفحة إجمالاً.', condition: { type: 'pages_read', threshold: 25 } },
  { id: 'h17', track: 'قارئ هادئ', title: '٧٥ صفحة', description: 'اقرأ ٧٥ صفحة إجمالاً.', condition: { type: 'pages_read', threshold: 75 } },
  { id: 'h18', track: 'قارئ هادئ', title: '١٥٠ صفحة', description: 'اقرأ ١٥٠ صفحة إجمالاً.', condition: { type: 'pages_read', threshold: 150 } },
  // Calm tasks (3)
  { id: 'h19', track: 'قارئ هادئ', title: 'مهام هادئة', description: 'أكمل ٣ مهام يومية.', condition: { type: 'tasks_done', threshold: 3 } },
  { id: 'h20', track: 'قارئ هادئ', title: '١٥ مهمة', description: 'أكمل ١٥ مهمة يومية.', condition: { type: 'tasks_done', threshold: 15 } },
  { id: 'h21', track: 'قارئ هادئ', title: '٤٠ مهمة', description: 'أكمل ٤٠ مهمة يومية.', condition: { type: 'tasks_done', threshold: 40 } },
  // Calm books (2)
  { id: 'h22', track: 'قارئ هادئ', title: 'كتابان بهدوء', description: 'أنهِ كتابين.', condition: { type: 'books_finished', threshold: 2 } },
  { id: 'h23', track: 'قارئ هادئ', title: 'سبعة كتب', description: 'أنهِ ٧ كتب.', condition: { type: 'books_finished', threshold: 7 } },
  // Calm chat (2)
  { id: 'h24', track: 'قارئ هادئ', title: 'همسات', description: 'أرسل ٥ رسائل في الشات.', condition: { type: 'chat_messages', threshold: 5 } },
  { id: 'h25', track: 'قارئ هادئ', title: 'عشرون همسة', description: 'أرسل ٢٠ رسالة في الشات.', condition: { type: 'chat_messages', threshold: 20 } },
];

const COUNTER_TYPES = [
  'streak_days',
  'pages_read',
  'books_finished',
  'tasks_done',
  'chat_messages',
  'bookmarks',
  'favorites',
  'night_reads',
];

function emptyCounters() {
  const out = {};
  for (const t of COUNTER_TYPES) out[t] = 0;
  return out;
}

module.exports = { ACHIEVEMENTS, COUNTER_TYPES, emptyCounters };
