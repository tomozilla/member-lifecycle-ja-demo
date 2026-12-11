// Call the member-admin Edge Function with a saved session (see token-check.mjs).
// usage: node call-member-admin.mjs <email|none> '<json body>'
//   node call-member-admin.mjs demo-office@example.com '{"action":"list"}'
//   node call-member-admin.mjs none '{"action":"list"}'      # publishable key only, no user
import fs from 'node:fs';
const [email, body] = process.argv.slice(2);
const H = { apikey: process.env.SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' };
if (email !== 'none') H.authorization = 'Bearer ' + JSON.parse(fs.readFileSync(`.tokens/${email.replace(/[^a-z0-9]/gi, '_')}.json`, 'utf8')).access_token;
const r = await fetch(`${process.env.SUPABASE_URL}/functions/v1/member-admin`, { method: 'POST', headers: H, body });
const text = await r.text();
let j; try { j = JSON.parse(text); } catch { j = text; }
const short = (x) => JSON.stringify(x, (k, v) => (k === 'user_id' || k === 'last_sign_in_at') ? undefined : v);
console.log(new Date().toISOString().slice(11, 19), r.status, short(j).slice(0, 900));
