import { test, expect } from '@playwright/test';

test.describe('Retired contact-admin form', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the old page sends people to /contact', async ({ page }) => {
    await page.goto('/contact-admin');
    await expect(page).toHaveURL(/\/contact$/);
    await expect(
      page.getByRole('link', { name: 'info@softsyncos.com' })
    ).toBeVisible();
  });

  test('the old API stores nothing and points to email', async ({
    request,
  }) => {
    const res = await request.post('/api/contact-admin', {
      data: { name: 'Test', email: 'test@example.com', message: 'Hello' },
    });
    expect(res.status()).toBe(410);
    const body = await res.json();
    expect(body.contact).toBe('info@softsyncos.com');
  });
});
