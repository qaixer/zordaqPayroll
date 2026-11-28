import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(url && key)

// Payroll keeps its own login session, separate from the workshop app.
// Sessions are stored per origin already; the distinct storage key also keeps
// them apart when both apps run on localhost during development.
export const supabase = isSupabaseConfigured
  ? createClient(url, key, { auth: { storageKey: 'zordaq-payroll-auth', persistSession: true, autoRefreshToken: true } })
  : null

/**
 * Returns the signed-in user's profile only when they are an active admin.
 * Anyone else is signed out immediately. Database RLS enforces the same rule.
 */
export async function loadAdminProfile(userId) {
  const { data, error } = await supabase.from('profiles').select('id, email, full_name, nickname, role, is_active').eq('id', userId).maybeSingle()
  if (error) return { error: error.message }
  if (!data || data.role !== 'admin' || data.is_active === false) {
    await supabase.auth.signOut()
    return { error: 'Payroll is for admin accounts only.' }
  }
  return { profile: data }
}
