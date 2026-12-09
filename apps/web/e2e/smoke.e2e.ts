import { expect, test } from '@playwright/test';

test.describe('signed-out smoke', () => {
  test('sign-in page renders Google sign-in and no password form', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' && /Content Security Policy|Refused to/.test(message.text())) errors.push(message.text());
    });

    await page.goto('/sign-in');
    await expect(page.getByRole('button', { name: 'Google ile devam et' })).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('old email/password routes redirect to sign-in', async ({ page }) => {
    for (const path of ['/sign-up', '/forgot-password', '/reset-password', '/verify-email']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/sign-in/);
    }
  });

  test('protected pages send signed-out visitors to sign-in', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard/);
  });

  test('public legal pages load without the removed password wording', async ({ page }) => {
    for (const path of ['/privacy', '/terms']) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.locator('body')).not.toContainText(/scrypt|Better Auth/i);
    }
  });
});

test.describe('security headers and API guards', () => {
  test('pages send the hardening headers', async ({ request }) => {
    const response = await request.get('/sign-in');
    const headers = response.headers();
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['content-security-policy']).toContain("object-src 'none'");
  });

  test('sign-in endpoint refuses foreign origins and malformed bodies', async ({ request }) => {
    const foreign = await request.post('/api/auth/firebase/session', {
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      data: { idToken: 'x' },
    });
    expect(foreign.status()).toBe(403);

    const malformed = await request.post('/api/auth/firebase/session', {
      headers: { origin: process.env.APP_URL ?? 'http://localhost:3100', 'content-type': 'application/json' },
      data: {},
    });
    expect(malformed.status()).toBe(400);
  });
});
