import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const createUniqueEmail = () => `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

const strongPassword = 'StrongP@ssw0rd';

const fixturePath = path.resolve(__dirname, '../fixtures/test-image.png');

test('user can register, login, and upload a photo', async ({ page }) => {
  const email = createUniqueEmail();

  await page.goto('/');

  // Open the register tab on the landing page
  await page.getByRole('button', { name: 'Register' }).first().click();

  const registerForm = page.locator('form').filter({ hasText: 'Confirm Password' });
  await registerForm.getByLabel('Email').fill(email);
  await registerForm.getByLabel('Password', { exact: true }).fill(strongPassword);
  await registerForm.getByLabel('Confirm Password').fill(strongPassword);
  await registerForm.getByRole('button', { name: 'Register' }).click();

  await expect(page.getByText('Account created successfully! You can now log in.')).toBeVisible();

  // Login with the freshly created credentials
  const loginForm = page.locator('form').filter({ hasNotText: 'Confirm Password' }).first();
  await loginForm.getByLabel('Email').fill(email);
  await loginForm.getByLabel('Password').fill(strongPassword);
  await loginForm.getByRole('button', { name: 'Login' }).click();

  await expect(page.getByRole('heading', { name: 'Gallery' })).toBeVisible();

  // Open the upload modal from the gallery header
  await page.getByRole('button', { name: 'Upload Photos' }).first().click();

  await page.locator('input[type="file"]').setInputFiles(fixturePath);
  await page.getByRole('button', { name: 'Start Upload' }).click();

  await expect(page.getByText('Upload complete! ✨')).toBeVisible();

  // Ensure the uploaded image appears in the gallery list
  await expect(page.getByText('test-image.png').first()).toBeVisible();
});
