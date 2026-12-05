import { test, expect } from '@playwright/test';

const freeze = `*, *::before, *::after {
    animation-duration: 0s !important;
    transition-duration: 0s !important;
}`;

test.beforeEach(async ({ page }) => {
    await page.route('https://documentcloud.adobe.com/**', route => route.fulfill({ body: '' }));
    await page.goto('/');
    await expect(page.locator('.portal__grid')).toHaveClass(/is-workspace/);
    await page.addStyleTag({ content: freeze });
    await page.evaluate(() => document.fonts.ready);
});

test('default desktop workspace', async ({ page }) => {
    await expect(page).toHaveScreenshot('default-view.png');
});

test('supabase settings expanded', async ({ page }) => {
    await expect(page.locator('[data-workspace-panel="supabase-storage"]')).toHaveScreenshot('supabase-settings.png');
});

test('storage meter visible', async ({ page }) => {
    await expect(page.locator('[data-storage-meter]').first()).toHaveScreenshot('storage-meter.png');
});

test('document upload panel', async ({ page }) => {
    await expect(page.locator('[data-workspace-panel="upload-workflow"]')).toHaveScreenshot('upload-form.png');
});

for (const [name, width, height] of [['tablet', 768, 1024], ['mobile', 375, 667]]) {
    test(`responsive ${name}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await expect(page.locator('.portal__grid')).not.toHaveClass(/is-workspace/);
        await expect(page).toHaveScreenshot(`responsive-${name}.png`);
    });
}
