// ローカルの実験環境だけで使う：Chrome の仮想認証器でパスキーを登録してログインする
// （指紋リーダーはいらない）。そのあとユーザーを停止（ban）して、もう一度試す。
// 必要なもの：`npm i playwright` と Google Chrome。ja/local/passkey/ のページを config.js つきで
// http://localhost:8732/passkey/ に出しておく（例：ja/local/ で `python3 -m http.server 8732`）。
// env: API_URL, PUBLISHABLE_KEY, MAILPIT_URL, DB_URL（どれも `supabase status -o env` から）。
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';

const { API_URL, PUBLISHABLE_KEY: K, MAILPIT_URL, DB_URL } = process.env;
const who = 'demo-student@example.com';
const psql = (sql) => execFileSync('psql', [DB_URL, '-Atc', sql]).toString().trim();

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
try {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto('http://localhost:8732/passkey/');
  await page.waitForFunction(() => window.sb);

  // まずメールのワンタイムコードでログイン（パスキーの登録には、ログイン済みで確認済みのユーザーが必要）
  await fetch(`${API_URL}/auth/v1/otp`, { method: 'POST', headers: { apikey: K, 'content-type': 'application/json' }, body: JSON.stringify({ email: who, create_user: true }) });
  await new Promise((r) => setTimeout(r, 1500));
  const list = await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent('to:' + who)}`)).json();
  const full = await (await fetch(`${MAILPIT_URL}/api/v1/message/${list.messages[0].ID}`)).json();
  const code = full.Text.match(/\b(\d{6,10})\b/)[1];

  const steps = await page.evaluate(async ({ who, code }) => {
    const out = {};
    let x = await sb.auth.verifyOtp({ email: who, token: code, type: 'email' });
    out.otp = x.error ? x.error.message : 'ok'; log('1. メールのコードでログイン: ' + out.otp, !x.error);
    x = await sb.auth.registerPasskey();
    out.register = x.error ? (x.error.code || x.error.message) : 'ok'; log('2. パスキーを登録: ' + out.register, !x.error);
    await sb.auth.signOut({ scope: 'local' }); log('3. いったんログアウト');
    x = await sb.auth.signInWithPasskey();
    out.signin = x.error ? (x.error.code || x.error.message) : x.data.user.email; log('4. パスキーでログイン（メールもパスワードも入れずに）: ' + out.signin, !x.error);
    await sb.auth.signOut({ scope: 'local' });
    return out;
  }, { who, code });
  console.log('passkey:', JSON.stringify(steps));

  psql(`update auth.users set banned_until = now() + interval '100 years' where email = '${who}'`); // ローカルの実験環境だけ
  const banned = await page.evaluate(async () => {
    const x = await sb.auth.signInWithPasskey();
    log('5. 停止（ban）したあとにパスキーでログイン: ' + (x.error ? 'ことわられた（' + (x.error.code || x.error.message) + '）' : 'OK'), !!x.error);
    return x.error ? { code: x.error.code, status: x.error.status } : 'signed in';
  });
  console.log('after ban:', JSON.stringify(banned));
  psql(`update auth.users set banned_until = null where email = '${who}'`);
} finally {
  await browser.close();
}
