// Smart Digital Library — عنوان الخادم الخلفي.
// التطوير المحلي: يُترك فارغاً (نفس المصدر، مثل http://localhost:3000).
// عند النشر (GitHub Pages): يُملأ برابط الخادم المنشور، مثال:
//   window.SDL_API_BASE = "https://smart-digital-library.onrender.com";
// يُسلَّم الملف بقيمة فارغة عمداً؛ خطوة النشر تملؤه.
// ممنوع وضع أي مفاتيح أو توكنات في هذا الملف أبداً.
window.SDL_API_BASE = "https://smart-digital-library-bssl.onrender.com";
window.apiUrl = function (p) {
  var base = String(window.SDL_API_BASE || "").replace(/\/$/, "");
  return base + p;
};
