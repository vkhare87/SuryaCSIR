// Phase 4 Playwright E2E smoke test covering authentication and high-priority institutional routes.
// Usage:
//   SURYA_E2E_URL=http://localhost:5173 SURYA_E2E_EMAIL=... SURYA_E2E_PASSWORD=... npx playwright test scripts/e2e/surya-smoke.spec.mjs
import { test, expect } from '@playwright/test';

const BASE_URL = (process.env.SURYA_E2E_URL || '').replace(/\/+$/, '');
const EMAIL = process.env.SURYA_E2E_EMAIL || '';
const PASSWORD = process.env.SURYA_E2E_PASSWORD || '';

test.describe('SURYA Institutional Smoke Path', () => {
  test.skip(!BASE_URL || !EMAIL || !PASSWORD, 'Set SURYA_E2E_URL, SURYA_E2E_EMAIL, and SURYA_E2E_PASSWORD to run E2E smoke tests.');

  test('signs in and traverses core operational routes without uncaught errors', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${BASE_URL}/login`);
    await page.getByLabel(/email/i).fill(EMAIL);
    await page.getByLabel(/password/i).fill(PASSWORD);
    await page.getByRole('button', { name: /sign in|log in/i }).click();

    await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 15000 });

    // Skip link & header landmark affordances
    const skipLink = page.locator('a[href="#main-content"]');
    await expect(skipLink).toHaveCount(1);

    const routes = [
      { path: '/proposals', heading: /proposals/i },
      { path: '/portfolio', heading: /project portfolio/i },
      { path: '/staff/project?preset=assigned', heading: /project staff/i },
      { path: '/pms', heading: /performance management|appraisal/i },
      { path: '/pms/awp/inbox', heading: /annual work plan inbox/i },
    ];

    for (const r of routes) {
      await page.goto(`${BASE_URL}${r.path}`);
      await expect(page.getByRole('heading', { name: r.heading }).first()).toBeVisible({ timeout: 10000 });
    }

    expect(pageErrors).toEqual([]);
  });
});
