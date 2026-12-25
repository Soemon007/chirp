import type { ActivityContext } from '../shared/types';

const MASK = '[redacted]';

const SAFE_ENV = /^\.env\.(example|sample|template|dist)$/;
const SENSITIVE_NAME = [
  /^\.env/,
  /\.env$/,
  /\.(pem|key|pfx|p12|jks|keystore|ppk|kdbx|tfvars|tfstate)$/,
  /^id_(rsa|dsa|ecdsa|ed25519)/,
  /^credentials?([._-]|$)/,
  /^credentials/,
  /^secrets?([._-]|$)/,
  /^secrets/,
  /^\.(npmrc|netrc|pypirc|pgpass|htpasswd|git-credentials)$/,
  /service[-_]?account.*\.json$/,
  /firebase-adminsdk.*\.json$/,
  /^client_secret.*\.json$/,
];
const SENSITIVE_DIR = /^(\.ssh|\.aws|\.gnupg|\.secrets?|secrets)$/;

export function isSensitivePath(path: string): boolean {
  const parts = path.trim().replace(/^"|"$/g, '').toLowerCase().split(/[\\/]+/).filter(Boolean);
  const name = parts.pop() ?? '';
  if (parts.some((p) => SENSITIVE_DIR.test(p))) return true;
  return !SAFE_ENV.test(name) && SENSITIVE_NAME.some((re) => re.test(name));
}

const TOKENS = new RegExp(
  [
    String.raw`\b[sr]k[-_](?=[\w-]*\d)[\w-]{16,}`, // Sarvam, OpenAI, Anthropic, Stripe
    String.raw`\bgh[pousr]_[A-Za-z0-9]{20,}`,
    String.raw`\bgithub_pat_\w{20,}`,
    String.raw`\bglpat-[\w-]{16,}`,
    String.raw`\bnpm_[A-Za-z0-9]{30,}`,
    String.raw`\bhf_[A-Za-z0-9]{20,}`,
    String.raw`\b(?:AKIA|ASIA)[A-Z0-9]{16}\b`,
    String.raw`\bxox[a-z]-[\w-]{10,}`,
    String.raw`\bAIza[\w-]{30,}`,
    String.raw`\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*`, // JWT
  ].join('|'),
  'g',
);

// Runs to the END line, or to the first character that cannot be in a key when the block was cut short.
const PEM = /-----BEGIN [A-Z0-9 ]+-----[A-Za-z0-9+\/=\s\\:,-]*?(?:-----END [A-Z0-9 ]+-----|(?=[^A-Za-z0-9+\/=\s\\:,-])|$)/g;

// Names that end in a secret word: DB_PASSWORD, apiKey, access-token, SIGNING_KEY. Not maxTokens, primaryKey or a bare "key".
const SECRET_NAME = String.raw`(?<![\w-])[\w.-]{0,60}?(?:password|passwd|passphrase|pwd|secret|token|credentials?|(?:api|access|secret|private|auth|client|encryption|signing|account)[-_]?key|[-_]key)`;
const QUOTED = new RegExp(String.raw`(${SECRET_NAME}["']?[ \t]*(?::=|=>|[:=])[ \t]*)(["'\x60])(?!\2)(?:\\.|(?!\2)[^\\\n])+(\2|$)`, 'gim');
const UNQUOTED = new RegExp(String.raw`(${SECRET_NAME}["']?)([ \t]*[:=][ \t]*)([^\s"'\x60]+)(?=([^\n]*))`, 'gim');
const BARE_KEY = /\b(KEY\s*=\s*["']?)(?!\[redacted\])[^\s"'();]{6,}/g; // upper case only: `key = ...` is everyday code
const FLAG = /((?<=^|\s)--?(?:password|passwd|token|secret|api-?key)[ =])(?!\[redacted\])[^\s"'-][^\s"']*/gim;

/** Does an unquoted right-hand side read as code or a type rather than a literal? */
function looksLikeCode(value: string, rest: string): boolean {
  if (/^[=>:]/.test(value) || /[()<>{}[\]$|&]/.test(value)) return true;
  if (/^(string|number|boolean|null|undefined|true|false|any|unknown|never|none|str|bytes|int|bool|await|new|typeof|this|self)\b/i.test(value)) return true;
  if (/^[A-Za-z_]\w*(\??\.[A-Za-z_]\w*)+[;,]?$/.test(value)) return true; // config.apiKey
  if (/^[A-Za-z_]\w*[;,]$/.test(value) && !/\d/.test(value)) return true; // { token: value, ... }
  return /^\s*(\?\?|\|\||&&|[?+(])/.test(rest);
}

export function redactSecrets(text: string): string {
  return text
    .replace(PEM, MASK)
    .replace(/(:\/\/)[^\s\/@:"'`]*:[^\s\/@"'`]+@/g, `$1${MASK}@`)
    .replace(/\b(Bearer\s+|Authorization["']?\s*[:=]\s*["']?Basic\s+)[A-Za-z0-9._~+\/-]{12,}=*/gi, `$1${MASK}`)
    .replace(TOKENS, MASK)
    .replace(QUOTED, (_m, lhs: string, q: string, end: string) => `${lhs}${q}${MASK}${end}`)
    .replace(UNQUOTED, (m, name: string, sep: string, value: string, rest: string) => {
      if (value.startsWith(MASK)) return m;
      // NAME=value with no spaces is an env file or a shell line, where bare words are literals.
      const envStyle = sep === '=' && !/^[=>]|[(){}$]/.test(value) && !/^[\w.]+\.env\b/.test(value);
      return !envStyle && looksLikeCode(value, rest) ? m : `${name}${sep}${MASK}`;
    })
    .replace(BARE_KEY, `$1${MASK}`)
    .replace(FLAG, `$1${MASK}`);
}

/** Drop whole file sections of a unified diff when the file is sensitive. */
function dropSensitiveSections(diff: string): string {
  return diff
    .split(/^(?=diff --|--- [^\n]*\n\+\+\+ )/m)
    .filter((section) => {
      const header = section.split(/^@@/m, 1)[0]!;
      const paths: string[] = [];
      for (const line of header.split(/\r?\n/)) {
        const git = /^diff --git "?a\/(.*?)"? "?b\/(.*?)"?$/.exec(line);
        const other = /^(?:diff --(?:cc|combined) |(?:---|\+\+\+) (?:"?[abciow]\/)?|(?:rename|copy) (?:from|to) )(.+?)"?\t?$/.exec(line);
        if (git) paths.push(git[1]!, git[2]!);
        else if (other) paths.push(other[1]!);
      }
      return !paths.some(isSensitivePath);
    })
    .join('');
}

/** Drop `git diff --stat` (or `git status --short`) lines that name a sensitive file. */
function dropSensitiveLines(stat: string): string {
  return stat
    .split('\n')
    .filter((line) => !line.split('|')[0]!.split(/[\s{}]+|=>/).some((t) => t && isSensitivePath(t)))
    .join('\n');
}

export function redactContext(ctx: ActivityContext): ActivityContext {
  return {
    ...ctx,
    projectName: redactSecrets(ctx.projectName),
    branch: ctx.branch === null ? null : redactSecrets(ctx.branch),
    commits: ctx.commits.map((c) => ({ ...c, subject: redactSecrets(c.subject), body: redactSecrets(c.body) })),
    uncommittedStat: redactSecrets(dropSensitiveLines(ctx.uncommittedStat)),
    changedFiles: ctx.changedFiles.filter((f) => !isSensitivePath(f)).map(redactSecrets),
    diffExcerpt: redactSecrets(dropSensitiveSections(ctx.diffExcerpt)),
    readmeExcerpt: redactSecrets(ctx.readmeExcerpt),
  };
}
