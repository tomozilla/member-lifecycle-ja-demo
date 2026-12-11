// member-admin：会員の停止・再開・メール変更。変更のたびに履歴を1行残す。
// Verify JWT は ON でデプロイする。呼ぶ人は自分のセッションのトークンを送る。使えるのは、停止されていない
// 事務局の人だけ。secret key は基盤が用意する環境変数 SUPABASE_SECRET_KEYS から読み、この関数の外には出さない。
import { createClient } from 'npm:@supabase/supabase-js@2'

const URL_ = Deno.env.get('SUPABASE_URL')!
const SECRET = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')!)['default']
const admin = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } })

const LONG_BAN = '876000h' // 約100年：「誰かが解除するまで」の意味
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })
const isBanned = (u: { banned_until?: string | null }) => !!u.banned_until && new Date(u.banned_until) > new Date()

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return reply(200, { ok: true })
  if (req.method !== 'POST') return reply(405, { code: 'method_not_allowed' })

  // 1) 呼んでいるのは誰？（トークンは Verify JWT で確認済み。その裏のユーザーを読む）
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: me, error: meErr } = await admin.auth.getUser(jwt)
  if (meErr || !me?.user) return reply(401, { code: 'not_signed_in' })
  const { data: myRow } = await admin.from('lc_members').select('role').eq('user_id', me.user.id).maybeSingle()
  if (myRow?.role !== 'office' || isBanned(me.user)) return reply(403, { code: 'office_only' })

  let body: Record<string, string>
  try { body = await req.json() } catch { return reply(400, { code: 'bad_json' }) }
  const { action, user_id, reason = '', new_email = '' } = body

  // 2) list：会員の一覧に、ログインの状態をつけて返す
  if (action === 'list') {
    const { data: rows, error } = await admin.from('lc_members').select('user_id, display_name, role, joined_on').order('joined_on')
    if (error) return reply(500, { code: 'db_error', message: error.message })
    const members = []
    for (const r of rows ?? []) {
      const { data } = await admin.auth.admin.getUserById(r.user_id)
      const u = data?.user
      members.push({ ...r, email: u?.email ?? null, banned_until: u?.banned_until ?? null, last_sign_in_at: u?.last_sign_in_at ?? null })
    }
    const { data: history } = await admin.from('lc_history').select('at, action, reason, detail, actor:actor_id(display_name), target:target_id(display_name)').order('at', { ascending: false }).limit(30)
    return reply(200, { members, history })
  }

  // 3) 変更：suspend（停止）/ resume（再開）/ change_email（メール変更）
  if (!['suspend', 'resume', 'change_email'].includes(action)) return reply(400, { code: 'unknown_action' })
  if (!user_id) return reply(400, { code: 'user_required' })
  if (reason.trim().length < 2) return reply(400, { code: 'reason_required' })
  if (user_id === me.user.id && action === 'suspend') return reply(400, { code: 'cannot_suspend_self' })
  const { data: target } = await admin.auth.admin.getUserById(user_id)
  if (!target?.user) return reply(404, { code: 'no_such_user' })
  const before = { email: target.user.email, banned_until: target.user.banned_until ?? null }

  let attrs: Record<string, unknown>
  if (action === 'suspend') {
    if (isBanned(target.user)) return reply(409, { code: 'already_suspended' })
    attrs = { ban_duration: LONG_BAN }
  } else if (action === 'resume') {
    if (!isBanned(target.user)) return reply(409, { code: 'not_suspended' })
    attrs = { ban_duration: 'none' }
  } else {
    const e = new_email.trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return reply(400, { code: 'bad_email' })
    if (e === target.user.email) return reply(409, { code: 'same_email' })
    // 別のアカウントが使っているアドレスだと、Auth は中身のない 500（"Error updating user"）を返す。だから先に聞く
    const { data: inUse, error: qErr } = await admin.rpc('lc_email_in_use', { e })
    if (qErr) return reply(500, { code: 'db_error', message: qErr.message })
    if (inUse) return reply(409, { code: 'email_taken' })
    attrs = { email: e, email_confirm: true } // 確認メールは送らない：新しいアドレスは事務局が責任を持つ
  }
  const { data: changed, error: upErr } = await admin.auth.admin.updateUserById(user_id, attrs)
  if (upErr) return reply(400, { code: 'auth_refused', message: upErr.message })
  const after = { email: changed.user.email, banned_until: changed.user.banned_until ?? null }

  // ban は今あるセッションを終わらせない。そのままだと「再開」したときにまた使えてしまう。区切りの時刻を残して、
  // データのポリシーがこの停止より後に始まったセッションだけを受け付けるようにする（本人はログインし直す）。
  if (action === 'suspend') {
    const { error: cErr } = await admin.from('lc_members').update({ sessions_valid_after: new Date().toISOString() }).eq('user_id', user_id)
    if (cErr) return reply(500, { code: 'banned_but_sessions_open', message: cErr.message, after })
  }

  const { error: hErr } = await admin.from('lc_history').insert({ actor_id: me.user.id, target_id: user_id, action, reason: reason.trim(), detail: { before, after } })
  if (hErr) return reply(500, { code: 'changed_but_not_logged', message: hErr.message, after })
  return reply(200, { ok: true, after })
})
