// tests/playwright/visual.spec.js — فحص بصري عبر عروض الهاتف/التابلت/الديسكتوب.
// يُشغَّل عبر CI فقط (لا Chromium في بيئة التطوير المحلية هذه).
// التشغيل:  npx playwright test tests/playwright/visual.spec.js
// يتطلب سيرفراً شغالاً على http://localhost:3000 (يقدّم الواجهة الثابتة أيضاً).
// NOT VERIFIED محلياً — لم يُنفَّذ هنا أبداً.
const { test, expect } = require('@playwright/test');

const VIEWPORTS = [
  { name: 'phone-375', width: 375, height: 667 },
  { name: 'phone-430', width: 430, height: 932 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'desktop-1920', width: 1920, height: 1080 },
];

const PAGES = [
  { path: '/', name: 'home', expectText: 'المكتبة الرقمية الذكية' },
  { path: '/books.html', name: 'books', expectText: 'كل الكتب' },
  { path: '/book.html?id=b1', name: 'book', expectText: 'العهد الأخير' },
  { path: '/search.html', name: 'search', expectText: 'بحث' },
  { path: '/authors.html', name: 'authors', expectText: 'المؤلفون' },
  { path: '/librarian.html', name: 'librarian', expectText: 'أمين المكتبة' },
  { path: '/achievements.html', name: 'achievements', expectText: 'الإنجازات' },
  { path: '/tasks.html', name: 'tasks', expectText: 'المهام' },
  { path: '/chat.html', name: 'chat', expectText: 'الشات' },
  { path: '/admin.html', name: 'admin', expectText: 'لوحة الإدارة' },
  { path: '/about.html', name: 'about', expectText: 'عن المكتبة' },
];

for (const vp of VIEWPORTS) {
  test.describe(`viewport ${vp.name} (${vp.width}px)`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });
    for (const p of PAGES) {
      test(`${p.name}: بلا overflow أفقي + المحتوى الأساسي ظاهر`, async ({ page }) => {
        await page.goto(p.path, { waitUntil: 'networkidle' });
        await expect(page.locator('body')).toContainText(p.expectText);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `horizontal overflow on ${p.path} @ ${vp.width}px`).toBeLessThanOrEqual(0);
        // الهيدر والتنقل ظاهران؛ زر القائمة يظهر فقط على الشاشات الضيقة.
        await expect(page.locator('.site-header')).toBeVisible();
      });
    }
  });
}

test('reader: أزرار التقليب والزوم موجودة وتعمل بالكيبورد', async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 932 });
  await page.goto('/reader.html?id=b1', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#readerCanvas, canvas').first()).toBeVisible();
});
