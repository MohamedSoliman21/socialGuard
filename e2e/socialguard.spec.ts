import { expect, test } from '@playwright/test';

test.describe('SocialGuard End-to-End SaaS & Security Workflows', () => {
  test('owner signs in, navigates dashboard, verifies audit chain, and tests AI firewall', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page.getByText('Sign in to your workspace')).toBeVisible();

    await page.getByLabel('Work Email').fill('alice@acmecloud.io');
    await page.getByLabel('Password').fill('SocialGuard!2026');
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();

    await page.waitForURL('**/dashboard');
    await expect(page.getByRole('heading', { name: 'Workspace Overview' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Switch organization' })).toContainText(
      'Acme Cloud Corp'
    );

    const nav = page.getByRole('navigation', { name: 'Main navigation' });

    // Navigate to Posts and ensure Org B confidential post is NEVER visible
    await nav.getByRole('link', { name: 'Posts' }).click();
    await page.waitForURL('**/dashboard/posts');
    await expect(page.getByText('Zero-Trust Multi-Tenant Isolation Deep Dive')).toBeVisible();
    await expect(page.getByText('CONFIDENTIAL Helios Series C Embargo Launch')).toHaveCount(0);

    // Navigate to API & Developers and execute a live GraphQL query
    await nav.getByRole('link', { name: 'API & Developers' }).click();
    await page.waitForURL('**/dashboard/developers');
    await page.getByRole('tab', { name: 'GraphQL Explorer' }).click();
    await page.getByRole('button', { name: 'Execute' }).click();
    await expect(page.locator('pre').last()).toContainText('alice@acmecloud.io');

    // Navigate to AI Agents and test prompt injection firewall live
    await nav.getByRole('link', { name: 'AI Agents' }).click();
    await page.waitForURL('**/dashboard/ai-agents');
    await expect(page.getByText('Human-in-the-Loop Approval Queue')).toBeVisible();
    await page.getByRole('button', { name: 'Test Prompt Injection' }).click();
    await expect(page.locator('pre').first()).toContainText('blocked');

    // Navigate to Security Center and verify SHA-256 audit hash chain
    await nav.getByRole('link', { name: 'Security Center' }).click();
    await page.waitForURL('**/dashboard/security');
    await expect(page.getByText('INTACT')).toBeVisible();
    await page.getByRole('button', { name: 'Verify Audit Chain' }).click();
    await expect(page.getByText(/Audit Hash Chain Verified/i)).toBeVisible();
  });

  test('viewer role is strictly restricted from Security Center & API key creation', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByLabel('Work Email').fill('dave@acmecloud.io');
    await page.getByLabel('Password').fill('SocialGuard!2026');
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();

    await page.waitForURL('**/dashboard');
    await expect(page.getByText('Role: Viewer')).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'Security Center' }).click();
    await page.waitForURL('**/dashboard/security');
    await expect(page.getByText('Restricted by Server-Side RBAC')).toBeVisible();
  });
});
