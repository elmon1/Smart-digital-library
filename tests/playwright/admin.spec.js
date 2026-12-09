// tests/playwright/admin.spec.js — فحص لوحة الأدمن بعد إصلاح فجوة المطابقة.
// يُشغَّل عبر CI فقط (لا Chromium في بيئة التطوير المحلية هذه).
// التشغيل:  npx playwright test tests/playwright/admin.spec.js
// يتطلب سيرفراً شغالاً على http://localhost:3000 مع مخزن اختبار محلي
// (يُنشأ أول أدمن بالتسجيل، ثم تُفحص الأقسام — لا فحص تسجيل حي أبداً).
// NOT VERIFIED محلياً — لم يُنفَّذ هنا أبداً.
const { test, expect } = require('@playwright/test');

test.describe('لوحة الأدمن — الأقسام الثلاثة المُصلَحة', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/admin.html', { waitUntil: 'networkidle' });
  });

  test('قسم «صلاحيات المساعدين» موجود (أو مخفي لغير الأدمن الرئيسي)', async ({ page }) => {
    const section = page.locator('#assistantsPerms');
    // إما ظاهر بمحتوى، أو القسم كله مخفي (hidden) لأن الزائر ليس الأدمن الرئيسي.
    const visible = await section.isVisible().catch(() => false);
    if (visible) {
      await expect(section).toContainText(/لا يوجد أدمن مساعد|صلاحيات|إنشاء الدعوات/);
    } else {
      await expect(page.locator('#permsSection, section:has(#assistantsPerms)')).toBeHidden();
    }
  });

  test('قسم «أوفررايدز الخادم» موجود ويعرض الحالة', async ({ page }) => {
    await expect(page.locator('#srvOverrides')).toBeVisible();
    await expect(page.locator('#srvOverrides')).toContainText(/لا توجد أوفررايدز|مسح الأوفررايد/);
    await expect(page.locator('#edSaveServer')).toBeVisible();
  });

  test('حالة آخر مزامنة تُعرض عند فتح اللوحة (بلا ضغطة مزامنة)', async ({ page }) => {
    await expect(page.locator('#syncStatus')).toBeVisible();
    await expect(page.locator('#syncStatus')).toContainText(/مزامنة/);
  });

  test('حالة النسخة الاحتياطية تُعرض', async ({ page }) => {
    await expect(page.locator('#backupStatus')).toBeVisible();
    await expect(page.locator('#backupStatus')).toContainText(/نسخة احتياطية|Drive/);
  });

  test('بلا overflow أفقي على 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/admin.html', { waitUntil: 'networkidle' });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
