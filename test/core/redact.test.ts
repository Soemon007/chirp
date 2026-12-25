import { describe, expect, it } from 'vitest';
import { isSensitivePath, redactContext, redactSecrets } from '../../src/core/redact';
import { commit, context } from './helpers';

describe('isSensitivePath', () => {
  it.each(['.env', '.env.local', 'a/b/.ENV', 'C:\\proj\\.env.production', 'prod.env', 'cert.pem', 'x\\server.KEY', '.ssh/id_rsa', 'id_ed25519',
    'credentials.json', 'config/Credentials', 'secrets.yaml', 'secrets/a.txt', 'app.pfx', '.npmrc', 'my-service-account.json', 'serviceAccountKey.json'])('%s is sensitive', (p) => {
    expect(isSensitivePath(p)).toBe(true);
  });
  it.each(['.env.example', 'src/env.ts', 'src/keyboard.ts', 'monkey.ts', 'README.md', 'src\\main.ts', 'tokenizer.py', 'environment.ts'])('%s is fine', (p) => {
    expect(isSensitivePath(p)).toBe(false);
  });
});

// Assembled at run time so that secret scanners leave this file alone.
const R = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
describe('redactSecrets', () => {
  it.each([
    `sk_${R}`, `sk-proj-${R}`, `ghp_${R}`, `github_pat_${R}`, `AKIA${'ABCDEFGH12345678'}`, `xoxb-${R}`, `AIza${R}`, `eyJhbGciOiJI.eyJzdWIiOiIx.${R}`,
  ])('hides the token %s', (secret) => {
    const out = redactSecrets(`before ${secret} after`);
    expect(out).toBe('before [redacted] after');
  });

  it.each([
    ['+SARVAM_API_KEY=hunter2', 'hunter2'], ['DB_PASSWORD = hunter2', 'hunter2'], ['password: hunter2', 'hunter2'], ['-export TOKEN=abc.def', 'abc.def'],
    ['const apiKey = "hunter2";', 'hunter2'], ['{"client_secret": "a b\\"c"}', 'b'], ["authToken: 'hunter2',", 'hunter2'], ['db_password=correcthorse', 'correcthorse'],
    ['postgres://bob:hunter2@host/db', 'hunter2'], ['Authorization: Bearer abcdefgh12345678', 'abcdefgh'], ['mysql --password hunter2', 'hunter2'],
    ['AWS_SECRET_ACCESS_KEY=ab/cd+ef', 'cd'], ['PASSWORD=hunter2;', 'hunter2'], ['SECRET_KEY=a&b', 'a&b'], ['KEY=hunter2', 'hunter2'],
  ])('hides the value in %s', (text, secret) => {
    const out = redactSecrets(text);
    expect(out).toContain('[redacted]');
    expect(out.replace(/\[redacted\]/g, '')).not.toContain(secret);
  });

  it('hides PEM blocks, in diffs and when cut short', () => {
    const b = '-----BEGIN RSA PRIVATE KEY-----';
    expect(redactSecrets(`x\n+${b}\n+MIIabc/+=\n+-----END RSA PRIVATE KEY-----\ny`)).toBe('x\n+[redacted]\ny');
    expect(redactSecrets(`${b}\nMIIabcdef`)).toBe('[redacted]');
  });

  it('leaves ordinary code alone', () => {
    const code = [
      'const token = getToken();', 'function f(apiKey: string, password?: string) {}', 'max_tokens: 4096,', 'if (e.key === "Enter") go();',
      'const key = event.key;', 'token = process.env.TOKEN ?? null', '{ token: token, id }', 'primaryKey: "id"', 'if (token === null) return;',
      'readonly secret = config.secret;', 'https://example.com/a:b?c=d@e', 'this.apiKey = apiKey;', 'sk_learn_and_other_names', 'token => token.length',
      'Fix the password reset flow', 'key: "name"', '<Login password={value} />', 'if token==other: pass', 'a 32k-token limit', 'saveKey(api_key):\n  return x',
    ].join('\n');
    expect(redactSecrets(code)).toBe(code);
  });

  it('is stable when applied twice and fast on long lines', () => {
    const once = redactSecrets('API_KEY="abc"\nPASSWORD=abc\nBearer abcdefgh12345678');
    expect(redactSecrets(once)).toBe(once);
    const start = Date.now();
    redactSecrets('a_-.'.repeat(20_000) + 'x'.repeat(50_000) + ' token'.repeat(5_000));
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

describe('redactContext', () => {
  it('drops sensitive files and cleans every field', () => {
    const secret = 'PASSWORD=hunter2';
    const out = redactContext(context({
      projectName: secret, branch: secret, readmeExcerpt: secret,
      commits: [commit({ subject: secret, body: secret })],
      changedFiles: ['.env', 'src\\a.ts', 'conf/secrets.json'],
      uncommittedStat: ' .env     | 2 +-\n src/a.ts | 1 +\n old => .env.local | 0\n 3 files changed',
      diffExcerpt: [
        'diff --git a/.env b/.env', '--- a/.env', '+++ b/.env', '@@ -1 +1 @@', '+PLAIN=visible-in-env',
        'diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1 +1 @@', '+keep me',
        'diff --git a/x.pem b/x.pem', 'deleted file mode 100644', '--- a/x.pem', '+++ /dev/null', '@@ -1 +0 @@', '-gone',
      ].join('\n'),
    }));
    const all = JSON.stringify(out);
    expect(all).not.toMatch(/hunter2|visible-in-env|gone|\.env|x\.pem/);
    expect(out.changedFiles).toEqual(['src\\a.ts']);
    expect(out.uncommittedStat).toBe(' src/a.ts | 1 +\n 3 files changed');
    expect(out.diffExcerpt).toContain('+keep me');
  });
});
