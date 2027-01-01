import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { computeTotpCode } from '@socialguard/security';
import {
  apiRequest,
  app,
  registerUserAndOrg,
  resetDatabaseAndLimits,
} from '../helpers';

describe('BYOK AI Provider, TOTP MFA, SIEM SSRF Webhooks & Audit Export Security Suite', () => {
  beforeEach(async () => {
    await resetDatabaseAndLimits();
  });

  it('enforces BYOK RBAC, AES-256-GCM encryption (zero key leak), and strict tenant isolation', async () => {
    const ownerA = await registerUserAndOrg({
      name: 'Alice Owner',
      email: 'alice@orga.test',
      organizationName: 'Org A',
    });
    const ownerB = await registerUserAndOrg({
      name: 'Eve Owner',
      email: 'eve@orgb.test',
      organizationName: 'Org B',
    });

    const secretKey = 'AIzaSyTestByokSecretKey_998877665544';

    // Org A Owner configures BYOK Gemini key
    const putRes = await request(app)
      .put('/api/v1/ai/provider')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', ownerA.cookieHeader)
      .set('X-CSRF-Token', ownerA.csrfToken)
      .send({ provider: 'gemini', apiKey: secretKey, model: 'gemini-2.5-flash' });

    expect(putRes.status).toBe(200);
    expect(putRes.body.configured).toBe(true);
    expect(putRes.body.config.keyLastFour).toBe('5544');
    // Plaintext key must NEVER be returned in any response
    expect(JSON.stringify(putRes.body)).not.toContain(secretKey);

    // Org A GET returns masked metadata + quota only
    const getA = await apiRequest('get', '/api/v1/ai/provider', { session: ownerA });
    expect(getA.status).toBe(200);
    expect(getA.body.configured).toBe(true);
    expect(getA.body.quota.dailyLimit).toBeGreaterThan(0);
    expect(JSON.stringify(getA.body)).not.toContain(secretKey);

    // Org B cannot see Org A's BYOK key
    const getB = await apiRequest('get', '/api/v1/ai/provider', { session: ownerB });
    expect(getB.status).toBe(200);
    expect(getB.body.configured).toBe(false);
    expect(getB.body.config).toBeNull();
  });

  it('completes RFC 6238 TOTP MFA setup, verification, recovery code generation, and disable', async () => {
    const owner = await registerUserAndOrg({
      name: 'MFA User',
      email: 'mfa@orga.test',
      organizationName: 'MFA Org',
    });

    const setupRes = await apiRequest('post', '/api/auth/mfa/setup', { session: owner });
    expect(setupRes.status).toBe(200);
    expect(setupRes.body.secret).toBeTruthy();
    expect(setupRes.body.otpauthUri).toContain('otpauth://totp/');

    // Reject invalid code
    const badEnable = await apiRequest('post', '/api/auth/mfa/enable', {
      session: owner,
      body: { code: '000000' },
    });
    expect(badEnable.status).toBe(401);

    // Accept valid RFC 6238 TOTP code
    const validCode = computeTotpCode(setupRes.body.secret);
    const enableRes = await apiRequest('post', '/api/auth/mfa/enable', {
      session: owner,
      body: { code: validCode },
    });
    expect(enableRes.status).toBe(200);
    expect(enableRes.body.mfaEnabled).toBe(true);
    expect(enableRes.body.recoveryCodes).toHaveLength(8);

    // Disable with valid code
    const disableRes = await apiRequest('post', '/api/auth/mfa/disable', {
      session: owner,
      body: { code: computeTotpCode(setupRes.body.secret) },
    });
    expect(disableRes.status).toBe(200);
    expect(disableRes.body.mfaEnabled).toBe(false);
  });

  it('blocks SSRF webhook targets (loopback, metadata, private CIDR) and allows HTTPS endpoints', async () => {
    const owner = await registerUserAndOrg({
      name: 'SOC Owner',
      email: 'soc@orga.test',
      organizationName: 'SOC Org',
    });

    const blockedUrls = [
      'http://127.0.0.1:4000/hook',
      'https://127.0.0.1/hook',
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.1/internal',
      'https://localhost/admin',
    ];

    for (const url of blockedUrls) {
      const res = await apiRequest('post', '/api/v1/security/webhooks', {
        session: owner,
        body: { name: 'Bad Hook', url, events: ['CRITICAL'] },
      });
      expect(res.status).toBe(400);
    }

    const okRes = await apiRequest('post', '/api/v1/security/webhooks', {
      session: owner,
      body: { name: 'SIEM Sink', url: 'https://siem.example.com/hooks/sg', events: ['CRITICAL'] },
    });
    expect(okRes.status).toBe(201);
    expect(okRes.body.signingSecret).toMatch(/^whsec_/);

    // Tamper-evident audit export (JSON + CSV)
    const jsonExport = await apiRequest('get', '/api/v1/security/audit-logs?limit=20&format=json', {
      session: owner,
    });
    expect(jsonExport.status).toBe(200);
    const parsed = JSON.parse(jsonExport.text);
    expect(parsed.integrity.valid).toBe(true);
    expect(Array.isArray(parsed.logs)).toBe(true);

    const csvExport = await apiRequest('get', '/api/v1/security/audit-logs?limit=20&format=csv', {
      session: owner,
    });
    expect(csvExport.status).toBe(200);
    expect(csvExport.text).toContain('sequence,createdAt,action');
  });
});
