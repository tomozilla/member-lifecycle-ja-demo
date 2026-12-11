// member-admin: suspend / resume / change the email of a member, with a history row for each change.
// Deploy with Verify JWT ON. The caller sends their own session token; only office staff who are
// not banned may use it. The secret key comes from the platform-provided SUPABASE_SECRET_KEYS
// environment variable and never leaves this function.
import { createClient } from 'npm:@supabase/supabase-js@2'

const URL_ = Deno.env.get('SUPABASE_URL')!
const SECRET = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')!)['default']
const admin = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } })

const LONG_BAN = '876000h' // about 100 years: "until someone lifts it"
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

  // 1) who is calling? (the token was already checked by Verify JWT; read the user behind it)
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: me, error: meErr } = await admin.auth.getUser(jwt)
  if (meErr || !me?.user) return reply(401, { code: 'not_signed_in' })
  const { data: myRow } = await admin.from('lc_members').select('role').eq('user_id', me.user.id).maybeSingle()
  if (myRow?.role !== 'office' || isBanned(me.user)) return reply(403, { code: 'office_only' })

  let body: Record<string, string>
  try { body = await req.json() } catch { return reply(400, { code: 'bad_json' }) }
  const { action, user_id, reason = '', new_email = '' } = body

  // 2) list: members joined with their login state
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

  // 3) changes: suspend / resume / change_email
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
    // Auth answers an address that another account uses with a bare 500 ("Error updating user"), so ask first
    const { data: inUse, error: qErr } = await admin.rpc('lc_email_in_use', { e })
    if (qErr) return reply(500, { code: 'db_error', message: qErr.message })
    if (inUse) return reply(409, { code: 'email_taken' })
    attrs = { email: e, email_confirm: true } // no confirmation mail: the office vouches for the new address
  }
  const { data: changed, error: upErr } = await admin.auth.admin.updateUserById(user_id, attrs)
  if (upErr) return reply(400, { code: 'auth_refused', message: upErr.message })
  const after = { email: changed.user.email, banned_until: changed.user.banned_until ?? null }

  // A ban does not end existing sessions: after "resume" they would work again. Record a cutoff so the
  // data policies only accept sessions that started after this suspension (the person signs in again).
  if (action === 'suspend') {
    const { error: cErr } = await admin.from('lc_members').update({ sessions_valid_after: new Date().toISOString() }).eq('user_id', user_id)
    if (cErr) return reply(500, { code: 'banned_but_sessions_open', message: cErr.message, after })
  }

  const { error: hErr } = await admin.from('lc_history').insert({ actor_id: me.user.id, target_id: user_id, action, reason: reason.trim(), detail: { before, after } })
  if (hErr) return reply(500, { code: 'changed_but_not_logged', message: hErr.message, after })
  return reply(200, { ok: true, after })
})
