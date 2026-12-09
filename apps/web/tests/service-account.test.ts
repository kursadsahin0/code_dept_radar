import { describe, expect, it } from 'vitest';

import { parseServiceAccount } from '@/server/auth/service-account';

const key = {
  type: 'service_account',
  project_id: 'code-debt-radar',
  private_key: '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n',
  client_email: 'firebase-adminsdk@code-debt-radar.iam.gserviceaccount.com',
};

describe('parseServiceAccount', () => {
  it('accepts raw JSON', () => {
    expect(parseServiceAccount(JSON.stringify(key)).project_id).toBe('code-debt-radar');
  });

  it('accepts base64-encoded JSON as stored by secret managers', () => {
    expect(parseServiceAccount(Buffer.from(JSON.stringify(key)).toString('base64')).client_email).toBe(key.client_email);
  });

  it('rejects anything that is not a service account key without echoing its contents', () => {
    expect(() => parseServiceAccount('{"type":"authorized_user","refresh_token":"secret-value"}')).toThrow(/not a Firebase service account key/);
    expect(() => parseServiceAccount('not json')).toThrow(/not valid JSON/);
    try {
      parseServiceAccount('{"type":"authorized_user","refresh_token":"secret-value"}');
    } catch (error) {
      expect(String(error)).not.toContain('secret-value');
    }
  });
});
