// Member console (for the office)
// Every change goes through the member-admin Edge Function. The browser only holds the publishable key and the person's own session.
const { url, publishableKey } = window.APP_CONFIG;
const sb = supabase.createClient(url, publishableKey);
const $ = (id) => document.getElementById(id);
let members = [];
let pending = null; // { action, member }

const T = {
  suspend: 'Suspend', resume: 'Resume', change_email: 'Change email',
  not_signed_in: 'Your session has ended. Please sign in again.',
  office_only: 'Only the office can use this screen.',
  reason_required: 'Enter a reason of 2 characters or more.',
  cannot_suspend_self: 'You cannot suspend yourself.',
  already_suspended: 'Already suspended (maybe from another tab). Reloading.',
  not_suspended: 'This person is not suspended (maybe resumed from another tab). Reloading.',
  bad_email: 'This email address does not look right.',
  same_email: 'This is the same email address as now.',
  email_taken: "Another account already uses this address. Change that account's address first.",
  auth_refused: 'The sign-in service refused the change',
  changed_but_not_logged: 'The change was made, but it could not be written to the history. Please tell the administrator',
  network: 'Could not reach the server. Check your connection and try again.',
};
const msg = (el, text, kind = '') => { el.textContent = text; el.className = 'msg ' + kind; };
const fmt = (s) => s ? new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const banned = (m) => m.banned_until && new Date(m.banned_until) > new Date();
// A ban of "about 100 years" shows "until resumed" instead of a date (a date in 2126 tells nobody anything)
const until = (s) => new Date(s).getFullYear() - new Date().getFullYear() > 50 ? 'until resumed' : `until ${fmt(s)}`;

async function call(body) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return { status: 401, json: { code: 'not_signed_in' } };
  try {
    const r = await fetch(`${url}/functions/v1/member-admin`, {
      method: 'POST',
      headers: { apikey: publishableKey, authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  } catch { return { status: 0, json: { code: 'network' } }; }
}
const explain = (j) => (T[j.code] || j.code || 'Error') + (j.message ? ` (${j.message})` : '');
const VERB = { suspend: 'suspended', resume: 'resumed' };

async function load() {
  msg($('listMsg'), 'Loading…');
  const res = await call({ action: 'list' });
  if (res.status === 401 || res.status === 403) {
    // When we send the person back to the sign-in form, show the reason there (the list area is hidden then)
    await sb.auth.signOut({ scope: 'local' });
    showLogin(); msg($('loginMsg'), explain(res.json), 'err'); return;
  }
  if (res.status !== 200) { msg($('listMsg'), explain(res.json), 'err'); return; }
  members = res.json.members;
  // Count the reports through RLS, with the signed-in person's own rights (shows that a suspended person's reports are still there)
  const { data: reps } = await sb.from('lc_reports').select('author_id');
  const count = {}; (reps || []).forEach((r) => { count[r.author_id] = (count[r.author_id] || 0) + 1; });
  const tb = $('members').querySelector('tbody'); tb.innerHTML = '';
  for (const m of members) {
    const tr = document.createElement('tr');
    const state = banned(m) ? `<span class="badge stop">Suspended</span><div class="muted">${until(m.banned_until)}</div>` : '<span class="badge ok">Active</span>';
    tr.innerHTML = `<td></td><td>${m.role === 'office' ? 'Office' : 'Tutor'}</td><td></td><td>${state}</td><td>${count[m.user_id] || 0}</td><td>${fmt(m.last_sign_in_at)}</td><td></td>`;
    tr.children[0].textContent = m.display_name;
    tr.children[2].textContent = m.email ?? '—';
    const cell = tr.children[6];
    const add = (action) => { const b = document.createElement('button'); b.className = 'small ghost'; b.textContent = T[action]; b.onclick = () => openAct(action, m); cell.append(b, ' '); };
    add(banned(m) ? 'resume' : 'suspend'); add('change_email');
    tb.append(tr);
  }
  const ol = $('history'); ol.innerHTML = '';
  for (const h of res.json.history) {
    const li = document.createElement('li');
    const what = h.action === 'change_email' ? `changed the email of ${h.target?.display_name} (${h.detail?.before?.email} → ${h.detail?.after?.email})` : `${VERB[h.action]} ${h.target?.display_name}`;
    li.textContent = `${fmt(h.at)}  ${h.actor?.display_name} ${what} (reason: ${h.reason})`;
    ol.append(li);
  }
  if (!res.json.history.length) ol.innerHTML = '<li class="muted">Nothing yet</li>';
  msg($('listMsg'), `${members.length} members`);
}

function openAct(action, m) {
  pending = { action, member: m };
  $('actTitle').textContent = `${T[action]}: ${m.display_name}`;
  $('emailRow').hidden = action !== 'change_email';
  $('newEmail').required = action === 'change_email';
  $('newEmail').value = ''; $('reason').value = ''; msg($('actMsg'), '');
  $('act').hidden = false; $('reason').focus();
}
$('actCancel').onclick = () => { $('act').hidden = true; pending = null; };
$('act').onsubmit = async (e) => {
  e.preventDefault();
  if (!pending) return;
  $('actGo').disabled = true;
  const res = await call({ action: pending.action, user_id: pending.member.user_id, reason: $('reason').value, new_email: $('newEmail').value });
  $('actGo').disabled = false;
  if (res.status === 200) { $('act').hidden = true; pending = null; await load(); msg($('listMsg'), 'Done', 'good'); return; }
  msg($('actMsg'), explain(res.json), 'err');
  if (res.status === 409) setTimeout(load, 800);
};

function showLogin() { $('login').hidden = false; $('console').hidden = true; $('who').hidden = true; }
async function showConsole() {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return showLogin();
  $('me').textContent = user.email; $('who').hidden = false;
  $('login').hidden = true; $('console').hidden = false; load();
}
$('login').onsubmit = async (e) => {
  e.preventDefault(); msg($('loginMsg'), 'Signing in…');
  const { error } = await sb.auth.signInWithPassword({ email: $('email').value, password: $('password').value });
  if (error) return msg($('loginMsg'), error.code === 'user_banned' ? 'This account is suspended.' : 'Could not sign in: ' + error.message, 'err');
  msg($('loginMsg'), ''); showConsole();
};
$('logout').onclick = async () => { await sb.auth.signOut({ scope: 'local' }); showLogin(); };
$('reload').onclick = load;
showConsole();
