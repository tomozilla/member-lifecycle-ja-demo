// 会員管理コンソール（事務局用）
// 変更はすべて Edge Function「member-admin」経由。ブラウザには publishable key と本人のログイン情報だけ。
const { url, publishableKey } = window.APP_CONFIG;
const sb = supabase.createClient(url, publishableKey);
const $ = (id) => document.getElementById(id);
let members = [];
let pending = null; // { action, member }

const T = {
  suspend: '停止', resume: '再開', change_email: 'メール変更',
  not_signed_in: 'ログインが切れています。もう一度ログインしてください。',
  office_only: 'この画面は事務局だけが使えます。',
  reason_required: '理由を2文字以上入れてください。',
  cannot_suspend_self: '自分自身は停止できません。',
  already_suspended: 'すでに停止されています（別の画面で操作されたかもしれません）。再読み込みします。',
  not_suspended: 'この人は停止されていません（別の画面で再開されたかもしれません）。再読み込みします。',
  bad_email: 'メールアドレスの形が正しくありません。',
  same_email: '今と同じメールアドレスです。',
  email_taken: 'このアドレスは別のアカウントがもう使っています。先にそちらのアドレスを変えてください。',
  auth_refused: 'ログイン基盤に断られました',
  changed_but_not_logged: '変更はされましたが、履歴に書けませんでした。管理者に連絡してください',
  network: '通信できませんでした。接続を確かめて、もう一度試してください。',
};
const msg = (el, text, kind = '') => { el.textContent = text; el.className = 'msg ' + kind; };
const fmt = (s) => s ? new Date(s).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const banned = (m) => m.banned_until && new Date(m.banned_until) > new Date();
// 「約100年」の停止は日付でなく「解除するまで」と出す（2126年…と出ても伝わらないので）
const until = (s) => new Date(s).getFullYear() - new Date().getFullYear() > 50 ? '解除するまで' : `${fmt(s)} まで`;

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
const explain = (j) => (T[j.code] || j.code || 'エラー') + (j.message ? `（${j.message}）` : '');

async function load() {
  msg($('listMsg'), '読み込み中…');
  const res = await call({ action: 'list' });
  if (res.status === 401 || res.status === 403) {
    // ログイン画面に戻すときは、理由をログイン画面のほうに出す（一覧の欄は見えなくなるので）
    await sb.auth.signOut({ scope: 'local' });
    showLogin(); msg($('loginMsg'), explain(res.json), 'err'); return;
  }
  if (res.status !== 200) { msg($('listMsg'), explain(res.json), 'err'); return; }
  members = res.json.members;
  // レポート件数は RLS 越しに自分の権限で数える（停止中の人の分も残っていることを見せる）
  const { data: reps } = await sb.from('lc_reports').select('author_id');
  const count = {}; (reps || []).forEach((r) => { count[r.author_id] = (count[r.author_id] || 0) + 1; });
  const tb = $('members').querySelector('tbody'); tb.innerHTML = '';
  for (const m of members) {
    const tr = document.createElement('tr');
    const state = banned(m) ? `<span class="badge stop">停止中</span><div class="muted">${until(m.banned_until)}</div>` : '<span class="badge ok">利用中</span>';
    tr.innerHTML = `<td></td><td>${m.role === 'office' ? '事務局' : '講師'}</td><td></td><td>${state}</td><td>${count[m.user_id] || 0}件</td><td>${fmt(m.last_sign_in_at)}</td><td></td>`;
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
    const what = h.action === 'change_email' ? `メール変更 ${h.detail?.before?.email} → ${h.detail?.after?.email}` : T[h.action];
    li.textContent = `${fmt(h.at)}　${h.actor?.display_name} が ${h.target?.display_name} を${what}（理由：${h.reason}）`;
    ol.append(li);
  }
  if (!res.json.history.length) ol.innerHTML = '<li class="muted">まだありません</li>';
  msg($('listMsg'), `${members.length}人`);
}

function openAct(action, m) {
  pending = { action, member: m };
  $('actTitle').textContent = `${m.display_name} を${T[action]}`;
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
  if (res.status === 200) { $('act').hidden = true; pending = null; await load(); msg($('listMsg'), '反映しました', 'good'); return; }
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
  e.preventDefault(); msg($('loginMsg'), 'ログイン中…');
  const { error } = await sb.auth.signInWithPassword({ email: $('email').value, password: $('password').value });
  if (error) return msg($('loginMsg'), error.code === 'user_banned' ? 'このアカウントは停止されています。' : 'ログインできませんでした：' + error.message, 'err');
  msg($('loginMsg'), ''); showConsole();
};
$('logout').onclick = async () => { await sb.auth.signOut({ scope: 'local' }); showLogin(); };
$('reload').onclick = load;
showConsole();
