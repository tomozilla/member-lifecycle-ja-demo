// LOCAL lab only (supabase start): email one-time code, end to end, reading the mail from the
// local mail catcher. env: API_URL, PUBLISHABLE_KEY, MAILPIT_URL (all from `supabase status -o env`).
const { API_URL, PUBLISHABLE_KEY: K, MAILPIT_URL } = process.env;
const H = { apikey: K, 'content-type': 'application/json' };
const t = () => new Date().toISOString().slice(11, 19);
const post = async (path, body) => { const r = await fetch(API_URL + path, { method: 'POST', headers: H, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); return { status: r.status, code: j.error_code ?? j.code, msg: j.msg ?? j.message, hasSession: !!j.access_token }; };
const latest = async (to) => {
  const list = await (await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent('to:' + to)}`)).json();
  const m = list.messages?.[0]; if (!m) return null;
  const full = await (await fetch(`${MAILPIT_URL}/api/v1/message/${m.ID}`)).json();
  return { subject: full.Subject, code: (full.Text.match(/\b(\d{6,10})\b/) || [])[1], count: list.messages.length };
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const who = 'demo-student@example.com';
console.log(t(), '1 unknown address, create_user:false ->', JSON.stringify(await post('/auth/v1/otp', { email: 'nobody@example.com', create_user: false })));
console.log(t(), '2 first time, create_user:true ->', JSON.stringify(await post('/auth/v1/otp', { email: who, create_user: true })));
await wait(1500);
const m = await latest(who); console.log(t(), '  mail:', JSON.stringify({ subject: m?.subject, codeLength: m?.code?.length }));
console.log(t(), '3 wrong code ->', JSON.stringify(await post('/auth/v1/verify', { type: 'email', email: who, token: m.code === '000000' ? '111111' : '000000' })));
console.log(t(), '4 right code ->', JSON.stringify(await post('/auth/v1/verify', { type: 'email', email: who, token: m.code })));
console.log(t(), '5 same code again ->', JSON.stringify(await post('/auth/v1/verify', { type: 'email', email: who, token: m.code })));
console.log(t(), '6 new code, create_user:false ->', JSON.stringify(await post('/auth/v1/otp', { email: who, create_user: false })));
console.log(t(), '7 again at once ->', JSON.stringify(await post('/auth/v1/otp', { email: who, create_user: false })));
await wait(1500);
const m2 = await latest(who);
console.log(t(), '8 the used code after a new one ->', JSON.stringify(await post('/auth/v1/verify', { type: 'email', email: who, token: m.code })));
console.log(t(), '9 newest code ->', JSON.stringify(await post('/auth/v1/verify', { type: 'email', email: who, token: m2.code })));
