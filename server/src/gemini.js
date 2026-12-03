'use strict';

/**
 * gemini.js — Gemini librarian (plain fetch, no SDK).
 *
 * Model comes from GEMINI_MODEL (default "gemini-3.5-flash-lite"); the key
 * comes ONLY from GEMINI_API_KEY. If the key is missing, the librarian
 * endpoint must answer 503 with a clear JSON message — never crash, and
 * never log the key (it is only ever sent to the Gemini REST endpoint as
 * a request parameter, never written to logs or responses).
 *
 * Grounding: the model only ever sees the local catalog from
 * data/books.json (plus admin overrides). Every tool below operates ONLY
 * on that local data — the model cannot invent books. Tool calls are
 * executed locally, their results are fed back to the model, and the
 * final answer is returned together with the cited book ids.
 *
 * Rate limiting: in-memory per-IP limit, 20 librarian requests per
 * 15 minutes. Over the limit the middleware answers 429 with Retry-After.
 */
const db = require('./db');

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const LIBRARIAN_LIMIT = 20;
const LIBRARIAN_WINDOW_MS = 15 * 60 * 1000;

// ---------------------------------------------------------------------------
// Local catalog tools (the ONLY data sources the librarian may use).
// ---------------------------------------------------------------------------

function publicCatalog() {
  return db.toPublicBooks(db.getBooks());
}

function search_books({ query }) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  return publicCatalog().filter((b) =>
    [b.title, b.author, b.category].filter(Boolean).some((v) =>
      String(v).toLowerCase().includes(q),
    ),
  );
}

function get_book_details({ id }) {
  return db.toPublicBook(db.getBookById(id)) || null;
}

function find_similar_books({ id }) {
  const book = db.getBookById(id);
  if (!book) return [];
  const sameCategory = publicCatalog().filter(
    (b) => b.id !== book.id && b.category && book.category && b.category === book.category,
  );
  const sameAuthor = publicCatalog().filter(
    (b) => b.id !== book.id && b.author && book.author && b.author === book.author,
  );
  const seen = new Set();
  return [...sameAuthor, ...sameCategory].filter((b) => {
    if (seen.has(b.id)) return false;
    seen.add(b.id);
    return true;
  });
}

function get_categories() {
  const counts = {};
  for (const b of db.getBooks()) {
    if (b.category) counts[b.category] = (counts[b.category] || 0) + 1;
  }
  return Object.entries(counts).map(([name, count]) => ({ name, count }));
}

function get_latest_books({ n }) {
  const count = Math.max(1, Math.min(20, Number(n) || 5));
  const books = [...db.getBooks()];
  // Newest first by driveModifiedTime when present, otherwise catalog order.
  books.sort((a, b) => String(b.driveModifiedTime || b.modifiedTime || '').localeCompare(String(a.driveModifiedTime || a.modifiedTime || '')));
  return db.toPublicBooks(books.slice(0, count));
}

function get_author_books({ author }) {
  const q = String(author || '').trim().toLowerCase();
  if (!q) return [];
  return publicCatalog().filter(
    (b) => b.author && String(b.author).toLowerCase().includes(q),
  );
}

/**
 * Relative frontend URL for a book page. This is a link inside our own
 * site only — never a Drive link. The frontend resolves `?book=<id>`.
 */
function get_book_page_url({ id }) {
  const book = db.getBookById(id);
  if (!book) return null;
  return `/index.html?book=${encodeURIComponent(book.id)}`;
}

const TOOLS = {
  search_books,
  get_book_details,
  find_similar_books,
  get_categories,
  get_latest_books,
  get_author_books,
  get_book_page_url,
};

const FUNCTION_DECLARATIONS = [
  {
    name: 'search_books',
    description: 'Search the library catalog by title, author, or category keywords.',
    parameters: {
      type: 'OBJECT',
      properties: { query: { type: 'STRING', description: 'Search keywords in Arabic or English.' } },
      required: ['query'],
    },
  },
  {
    name: 'get_book_details',
    description: 'Get full details of one book by its internal id (e.g. b1).',
    parameters: {
      type: 'OBJECT',
      properties: { id: { type: 'STRING', description: 'Internal book id.' } },
      required: ['id'],
    },
  },
  {
    name: 'find_similar_books',
    description: 'Find books similar to a given book (same author first, then same category).',
    parameters: {
      type: 'OBJECT',
      properties: { id: { type: 'STRING', description: 'Internal book id.' } },
      required: ['id'],
    },
  },
  {
    name: 'get_categories',
    description: 'List all categories in the library with book counts.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_latest_books',
    description: 'Get the most recently added/updated books.',
    parameters: {
      type: 'OBJECT',
      properties: { n: { type: 'NUMBER', description: 'How many books to return (default 5, max 20).' } },
    },
  },
  {
    name: 'get_author_books',
    description: 'List all books by a given author.',
    parameters: {
      type: 'OBJECT',
      properties: { author: { type: 'STRING', description: 'Author name (full or partial).' } },
      required: ['author'],
    },
  },
  {
    name: 'get_book_page_url',
    description: 'Get the relative frontend page URL for a book.',
    parameters: {
      type: 'OBJECT',
      properties: { id: { type: 'STRING', description: 'Internal book id.' } },
      required: ['id'],
    },
  },
];

// ---------------------------------------------------------------------------
// Gemini REST call + tool loop.
// ---------------------------------------------------------------------------

function getModel() {
  return process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
}

function getApiKey() {
  return process.env.GEMINI_API_KEY || '';
}

function isGeminiConfigured() {
  return Boolean(getApiKey());
}

function catalogSummaryForPrompt() {
  return JSON.stringify(publicCatalog(), null, 2);
}

function collectCitedIds(toolResults) {
  const ids = new Set();
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') {
      if (typeof value.id === 'string' && /^b\d+$/.test(value.id)) ids.add(value.id);
      Object.values(value).forEach(walk);
    }
  };
  toolResults.forEach(walk);
  return [...ids];
}

async function callGemini(contents, tools) {
  const model = getModel();
  // API key sent only to the Gemini endpoint, as a query parameter.
  const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(getApiKey())}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents, tools }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Gemini API error (${res.status}): ${text.slice(0, 300) || res.statusText}`);
  }
  return res.json();
}

function extractFunctionCalls(data) {
  const calls = [];
  const parts = data?.candidates?.[0]?.content?.parts || [];
  for (const part of parts) {
    if (part.functionCall) calls.push(part.functionCall);
  }
  return calls;
}

function extractText(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parts.filter((p) => typeof p.text === 'string').map((p) => p.text).join('').trim();
}

/**
 * Ask the librarian. Throws an Error with `status` 503 when Gemini is not
 * configured. Returns { answer, citedBookIds }.
 */
async function askLibrarian(message) {
  if (!isGeminiConfigured()) {
    const err = new Error(
      'The AI librarian is not configured on this server (GEMINI_API_KEY is missing).',
    );
    err.status = 503;
    throw err;
  }
  const userMessage = String(message || '').trim();
  if (!userMessage) {
    const err = new Error('Message is required.');
    err.status = 400;
    throw err;
  }

  const systemInstruction = {
    parts: [
      {
        text:
          'You are the librarian of the Smart Digital Library. Answer in the same language the user writes in (Arabic by default). ' +
          'You may ONLY recommend or describe books from the catalog JSON below — never invent books, authors, or details that are not in it. ' +
          'Use the provided tools to search the catalog instead of guessing. If a book is not in the catalog, say so honestly. ' +
          'Keep answers short and helpful, and mention book titles with their ids when you recommend them.\n\n' +
          'CATALOG:\n' + catalogSummaryForPrompt(),
      },
    ],
  };

  const tools = [{ functionDeclarations: FUNCTION_DECLARATIONS }];
  let contents = [{ role: 'user', parts: [{ text: userMessage }] }];
  const allToolResults = [];

  // Up to 5 tool rounds: call model -> run tools locally -> feed back.
  for (let round = 0; round < 5; round += 1) {
    const data = await callGemini(contents, tools);
    const calls = extractFunctionCalls(data);
    if (calls.length === 0) {
      return { answer: extractText(data) || 'لا توجد إجابة متاحة حالياً.', citedBookIds: collectCitedIds(allToolResults) };
    }

    const functionResponseParts = [];
    for (const call of calls) {
      const fn = TOOLS[call.name];
      let result;
      if (!fn) {
        result = { error: `Unknown tool: ${call.name}` };
      } else {
        try {
          result = fn(call.args || {});
        } catch (err) {
          result = { error: err.message };
        }
      }
      allToolResults.push(result);
      functionResponseParts.push({
        functionResponse: { name: call.name, response: { result } },
      });
    }

    // Append the model's function-call turn and our tool results, then loop.
    const modelParts = data?.candidates?.[0]?.content?.parts || [];
    contents = [
      ...contents,
      { role: 'model', parts: modelParts },
      { role: 'user', parts: functionResponseParts },
    ];
  }

  // Tool rounds exhausted — ask for a plain final answer.
  const data = await callGemini(
    [...contents, { role: 'user', parts: [{ text: 'Please give your final answer now, based on the tool results above, without calling more tools.' }] }],
    tools,
  );
  return { answer: extractText(data) || 'لا توجد إجابة متاحة حالياً.', citedBookIds: collectCitedIds(allToolResults) };
}

// ---------------------------------------------------------------------------
// Rate limiting: 20 librarian requests per IP per 15 minutes (in-memory).
// ---------------------------------------------------------------------------

const rateLimitStore = new Map(); // ip -> { count, resetAt }

function librarianRateLimit(req, res, next) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  let entry = rateLimitStore.get(ip);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + LIBRARIAN_WINDOW_MS };
    rateLimitStore.set(ip, entry);
  }
  entry.count += 1;
  if (entry.count > LIBRARIAN_LIMIT) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({
      error: `Too many librarian requests. Try again in ${retryAfter} seconds.`,
      retryAfterSeconds: retryAfter,
    });
  }
  return next();
}

module.exports = {
  askLibrarian,
  isGeminiConfigured,
  librarianRateLimit,
  // Exported for tests / local use only:
  tools: TOOLS,
};
