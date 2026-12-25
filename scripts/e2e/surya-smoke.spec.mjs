/* global document, fetch */
// Phase 4 & Stage 5 Playwright E2E smoke test covering authentication, read-only navigation,
// filter/preset URL persistence, mutating draft/work-report flows, and ControlPlane health.
//
// Usage (read-only + ControlPlane health):
//   SURYA_E2E_URL=https://staging.example.org \
//   SURYA_E2E_EMAIL=user@example.org \
//   SURYA_E2E_PASSWORD=... \
//   npx playwright test scripts/e2e/surya-smoke.spec.mjs
//
// Usage (with isolated mutating flows enabled + optional role accounts & REST cleanup):
//   SURYA_E2E_URL=https://staging.example.org \
//   SURYA_E2E_EMAIL=scientist@example.org \
//   SURYA_E2E_PASSWORD=... \
//   SURYA_E2E_ALLOW_MUTATIONS=1 \
//   SURYA_E2E_PS_EMAIL=projectstaff@example.org \
//   SURYA_E2E_PS_PASSWORD=... \
//   SURYA_E2E_ADMIN_EMAIL=admin@example.org \
//   SURYA_E2E_ADMIN_PASSWORD=... \
//   SURYA_E2E_CLEANUP_SUPABASE_URL=https://staging.example.org \
//   SURYA_E2E_CLEANUP_SERVICE_KEY=... \
//   npx playwright test scripts/e2e/surya-smoke.spec.mjs
import { test, expect } from '@playwright/test';

const BASE_URL = (process.env.SURYA_E2E_URL || '').replace(/\/+$/, '');
const EMAIL = process.env.SURYA_E2E_EMAIL || '';
const PASSWORD = process.env.SURYA_E2E_PASSWORD || '';
const ALLOW_MUTATIONS = process.env.SURYA_E2E_ALLOW_MUTATIONS === '1';

const PS_EMAIL = process.env.SURYA_E2E_PS_EMAIL || EMAIL;
const PS_PASSWORD = process.env.SURYA_E2E_PS_PASSWORD || PASSWORD;
const ADMIN_EMAIL = process.env.SURYA_E2E_ADMIN_EMAIL || EMAIL;
const ADMIN_PASSWORD = process.env.SURYA_E2E_ADMIN_PASSWORD || PASSWORD;

const CLEANUP_URL = (process.env.SURYA_E2E_CLEANUP_SUPABASE_URL || '').replace(/\/+$/, '');
const CLEANUP_KEY = process.env.SURYA_E2E_CLEANUP_SERVICE_KEY || '';

const E2E_PROPOSAL_TITLE = '[E2E-SMOKE] Staging Draft';

test.use({ viewport: { width: 1440, height: 900 } });

// src/App.tsx uses <HashRouter>, so every app route lives under /#<path>.
function hashUrl(path) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${BASE_URL}/#${normalized}`;
}

async function signIn(page, email, password) {
  await page.goto(hashUrl('/login'));
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole('button', { name: /sign in|log in/i }).click();
  await page.waitForURL(
    (url) => !url.hash.includes('/login') && !url.pathname.endsWith('/login'),
    { timeout: 15000 },
  );
  await page.waitForLoadState('networkidle');
}

async function cleanupStagingRows(table, queryString) {
  if (!CLEANUP_URL || !CLEANUP_KEY) return;
  const res = await fetch(`${CLEANUP_URL}/rest/v1/${table}?${queryString}`, {
    method: 'DELETE',
    headers: {
      apikey: CLEANUP_KEY,
      Authorization: `Bearer ${CLEANUP_KEY}`,
      Prefer: 'return=minimal',
    },
  });
  if (!res.ok) {
    console.warn(`[e2e cleanup] DELETE ${table}?${queryString} returned ${res.status}`);
  }
}

test.describe('SURYA Institutional Smoke Path', () => {
  test.skip(
    !BASE_URL || !EMAIL || !PASSWORD,
    'Set SURYA_E2E_URL, SURYA_E2E_EMAIL, and SURYA_E2E_PASSWORD to run E2E smoke tests.',
  );

  test('signs in and traverses core operational routes without uncaught errors', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await signIn(page, EMAIL, PASSWORD);

    // Skip link landmark affordance
    await expect(page.locator('a[href="#main-content"]')).toHaveCount(1);

    const routes = [
      { path: '/proposals', heading: /proposals/i },
      { path: '/portfolio', heading: /project portfolio/i },
      { path: '/staff/project?preset=assigned', heading: /project staff/i },
      { path: '/pms', heading: /performance management|appraisal/i },
      { path: '/pms/awp/inbox', heading: /annual work plan inbox/i },
    ];

    for (const r of routes) {
      await page.goto(hashUrl(r.path));
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('heading', { name: r.heading }).first()).toBeVisible({ timeout: 10000 });
      const textLen = await page.evaluate(() => document.body.innerText.trim().length);
      expect(textLen).toBeGreaterThan(50);
    }

    expect(pageErrors).toEqual([]);
  });

  test('persists portfolio and project staff filters and presets across reloads', async ({ page }) => {
    await signIn(page, EMAIL, PASSWORD);

    // Portfolio URL-synced track filter & attention toggle
    await page.goto(hashUrl('/portfolio'));
    await page.waitForLoadState('networkidle');
    const trackSelect = page.getByLabel('Track');
    const attentionBox = page.getByLabel(/Only those needing attention/i);
    await trackSelect.selectOption('HQ');
    await attentionBox.check();

    await expect.poll(() => page.url()).toContain('track=HQ');
    await expect.poll(() => page.url()).toContain('attention=1');

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByLabel('Track')).toHaveValue('HQ');
    await expect(page.getByLabel(/Only those needing attention/i)).toBeChecked();

    // Project Staff roster URL-synced preset chip
    await page.goto(hashUrl('/staff/project'));
    await page.waitForLoadState('networkidle');
    const activePreset = page.getByRole('button', { name: 'Active Project' });
    await activePreset.click();
    await expect(activePreset).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.url()).toContain('preset=assigned');

    await page.reload({ waitUntil: 'networkidle' });
    await expect.poll(() => page.url()).toContain('preset=assigned');
    await expect(page.getByRole('button', { name: 'Active Project' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('creates or edits a proposal draft and persists autosaved changes across reload', async ({ page }) => {
    test.skip(!ALLOW_MUTATIONS, 'Set SURYA_E2E_ALLOW_MUTATIONS=1 on an isolated staging account to run mutating tests.');

    await signIn(page, EMAIL, PASSWORD);
    const stamp = Date.now();
    const updatedAbstract = `E2E smoke draft edit ${stamp}`;
    let createdProposalId = null;

    try {
      await page.goto(hashUrl('/proposals?status=DRAFT&mine=1'));
      await page.waitForLoadState('networkidle');

      const existingRow = page.getByText(E2E_PROPOSAL_TITLE, { exact: true }).first();
      if (await existingRow.isVisible({ timeout: 3000 }).catch(() => false)) {
        await existingRow.click();
        await page.waitForLoadState('networkidle');
        const currentHash = new URL(page.url()).hash;
        if (!currentHash.endsWith('/edit')) {
          const match = currentHash.match(/\/proposals\/([^/?#]+)/);
          if (match) await page.goto(hashUrl(`/proposals/${match[1]}/edit`));
        }
      } else {
        await page.goto(hashUrl('/proposals/new'));
        await page.waitForLoadState('networkidle');
        await page.getByLabel('Title of the new idea').fill(E2E_PROPOSAL_TITLE);
        await page.getByRole('button', { name: /New idea/i }).click();
        await page.waitForURL((url) => /#\/proposals\/[^/]+\/edit/.test(url.hash), { timeout: 15000 });
        const match = new URL(page.url()).hash.match(/#\/proposals\/([^/]+)\/edit/);
        if (match) createdProposalId = match[1];
      }

      const abstractField = page.getByLabel('Abstract');
      await expect(abstractField).toBeVisible({ timeout: 10000 });
      await abstractField.fill(updatedAbstract);
      await expect(page.getByRole('status').filter({ hasText: /Saved/i }).first()).toBeVisible({ timeout: 15000 });

      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByLabel('Abstract')).toHaveValue(updatedAbstract, { timeout: 10000 });
    } finally {
      if (createdProposalId && CLEANUP_URL && CLEANUP_KEY) {
        await cleanupStagingRows('proposals', `id=eq.${encodeURIComponent(createdProposalId)}`);
      } else {
        const abstractField = page.getByLabel('Abstract');
        if (await abstractField.isVisible({ timeout: 2000 }).catch(() => false)) {
          await abstractField.fill('[E2E-SMOKE] Verified and reset');
          await page.getByRole('status').filter({ hasText: /Saved/i }).first().waitFor({ timeout: 10000 }).catch(() => {});
        }
      }
    }
  });

  test('saves a draft and submits a periodic work report as project staff', async ({ page }) => {
    test.skip(!ALLOW_MUTATIONS, 'Set SURYA_E2E_ALLOW_MUTATIONS=1 on an isolated staging account to run mutating tests.');

    await signIn(page, PS_EMAIL, PS_PASSWORD);
    await page.goto(hashUrl('/home'));
    await page.waitForLoadState('networkidle');

    const newReportBtn = page.getByRole('button', { name: /New work report/i });
    const hasWorkReports = await newReportBtn.isVisible({ timeout: 8000 }).catch(() => false);
    test.skip(
      !hasWorkReports,
      'Account has no active ProjectStaff engagement; set SURYA_E2E_PS_EMAIL / SURYA_E2E_PS_PASSWORD.',
    );

    const stamp = Date.now();
    const draftLabel = `E2E-DRAFT-${stamp}`;
    const submitLabel = `E2E-SUBMIT-${stamp}`;

    try {
      // Save draft
      await newReportBtn.click();
      await page.getByPlaceholder('Period (e.g. Q3 2026)').fill(draftLabel);
      await page.getByLabel('Period from').fill('2026-10-01');
      await page.getByLabel('Period to').fill('2026-12-31');
      await page.getByPlaceholder(/Work summary/i).fill('Automated E2E staging verification for work report draft flow.');
      await page.getByPlaceholder(/Key deliverables/i).fill('Draft verification deliverable');
      await page.getByRole('button', { name: /Save draft/i }).click();
      await expect(page.getByText(draftLabel).first()).toBeVisible({ timeout: 10000 });

      // Submit report
      await page.getByRole('button', { name: /New work report/i }).click();
      await page.getByPlaceholder('Period (e.g. Q3 2026)').fill(submitLabel);
      await page.getByLabel('Period from').fill('2026-10-01');
      await page.getByLabel('Period to').fill('2026-12-31');
      await page.getByPlaceholder(/Work summary/i).fill('Automated E2E staging verification for work report submit flow.');
      await page.getByPlaceholder(/Key deliverables/i).fill('Submitted verification deliverable');
      await page.getByRole('button', { name: /Submit to PI/i }).click();
      await expect(page.getByText(submitLabel).first()).toBeVisible({ timeout: 10000 });
    } finally {
      if (CLEANUP_URL && CLEANUP_KEY) {
        await cleanupStagingRows('project_staff_work_reports', `period_label=eq.${encodeURIComponent(draftLabel)}`);
        await cleanupStagingRows('project_staff_work_reports', `period_label=eq.${encodeURIComponent(submitLabel)}`);
      }
    }
  });

  test('renders ControlPlane operational health view without RLS alerts', async ({ page }) => {
    await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    await page.goto(hashUrl('/admin/platform'));
    await page.waitForLoadState('networkidle');

    const controlPlaneHeading = page.getByRole('heading', { name: /Control Plane/i });
    const hasAccess = await controlPlaneHeading.isVisible({ timeout: 8000 }).catch(() => false);
    test.skip(
      !hasAccess,
      'Admin account required for ControlPlane health; set SURYA_E2E_ADMIN_EMAIL / SURYA_E2E_ADMIN_PASSWORD.',
    );

    await page.getByRole('tab', { name: /Health/i }).click();
    await expect(page.getByRole('heading', { name: /Environment/i })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('heading', { name: /Database/i })).toBeVisible({ timeout: 10000 });

    await page.getByRole('button', { name: /Check again/i }).click();
    await page.waitForLoadState('networkidle');

    // Verify Row security tile reports all tables covered and no RLS-disabled operational alert is present.
    await expect(page.getByText(/Row security/i)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/without RLS/i)).toHaveCount(0);
    const rlsAlerts = page.getByRole('alert').filter({ hasText: /Row-Level Security disabled/i });
    await expect(rlsAlerts).toHaveCount(0);
  });
});
