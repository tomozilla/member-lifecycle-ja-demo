// What still works after a ban? Sign in once, keep the tokens, then test them again later.
// usage:
//   PASSWORD_FILE=./pw.txt node token-check.mjs login   demo-tutor03@example.com
//   node token-check.mjs read    demo-tutor03@example.com   # REST read with the saved access token
//   node token-check.mjs refresh demo-tutor03@example.com   # trade the saved refresh token for new ones
//   node token-check.mjs whoami  demo-tutor03@example.com   # ask Auth who the access token belongs to
// env: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY. Tokens are kept in ./.tokens/ (git-ignored), never printed.
import fs from 'node:fs';

const URL_ = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const [cmd, email] = process.argv.slice(2);
if (!URL_ || !KEY || !cmd || !email) { console.error('set SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY; usage: node token-check.mjs <login|read|refresh|whoami> <email>'); process.exit(1); }
fs.mkdirSync('.tokens', { recursive: true });
const tf = `.tokens/${email.replace(/[^a-z0-9]/gi, '_')}.json`;
const H = { apikey: KEY, 'content-type': 'application/json' };
const save = (j) => fs.writeFileSync(tf, JSON.stringify({ access_token: j.access_token, refresh_token: j.refresh_token, at: new Date().toISOString() }), { mode: 0o600 });
const load = () => JSON.parse(fs.readFileSync(tf, 'utf8'));
const t0 = Date.now();
const out = (o) => console.log(new Date().toISOString().slice(11, 19), cmd, JSON.stringify(o), `${Date.now() - t0}ms`);

if (cmd === 'login') {
  const password = fs.readFileSync(process.env.PASSWORD_FILE, 'utf8').trim();
  const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, { method: 'POST', headers: H, body: JSON.stringify({ email, password }) });
  const j = await r.json();
  if (r.ok) { save(j); out({ status: r.status, expires_in: j.expires_in }); } else out({ status: r.status, code: j.error_code, msg: j.msg });
} else if (cmd === 'refresh') {
  const r = await fetch(`${URL_}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: H, body: JSON.stringify({ refresh_token: load().refresh_token }) });
  const j = await r.json();
  if (r.ok) { save(j); out({ status: r.status }); } else out({ status: r.status, code: j.error_code, msg: j.msg });
} else if (cmd === 'read') {
  const t = load();
  const r = await fetch(`${URL_}/rest/v1/lc_reports?select=student,body`, { headers: { ...H, authorization: `Bearer ${t.access_token}` } });
  const j = await r.json();
  out({ status: r.status, rows: Array.isArray(j) ? j.length : j, tokenFrom: t.at.slice(11, 19) });
} else if (cmd === 'whoami') {
  const r = await fetch(`${URL_}/auth/v1/user`, { headers: { ...H, authorization: `Bearer ${load().access_token}` } });
  const j = await r.json();
  out({ status: r.status, email: j.email, code: j.error_code, msg: j.msg });
}
