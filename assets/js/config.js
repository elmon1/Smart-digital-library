// Smart Digital Library — backend base URL.
// Local dev: leave empty (same origin, e.g. http://localhost:3000).
// Production (GitHub Pages): set to the deployed backend URL, e.g.
//   window.SDL_API_BASE = "https://smart-digital-library.onrender.com";
// The file is committed with an empty value on purpose; the deploy step
// fills it in. Never put API keys or tokens in this file.
window.SDL_API_BASE = "https://smart-digital-library-bssl.onrender.com";
window.apiUrl = function (p) {
  var base = String(window.SDL_API_BASE || "").replace(/\/$/, "");
  return base + p;
};
