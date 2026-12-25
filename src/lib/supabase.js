import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  /^https?:\/\//.test(supabaseUrl)
)

const notConfiguredError = {
  message: 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.',
}

function createUnconfiguredClient() {
  const emptyResult = { data: null, error: notConfiguredError }
  const noopQuery = () => {
    const chain = {
      select: () => chain,
      insert: () => chain,
      upsert: () => chain,
      update: () => chain,
      delete: () => chain,
      eq: () => chain,
      neq: () => chain,
      not: () => chain,
      in: () => chain,
      contains: () => chain,
      is: () => chain,
      gt: () => chain,
      lt: () => chain,
      ilike: () => chain,
      or: () => chain,
      order: () => chain,
      limit: () => chain,
      single: async () => emptyResult,
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve, reject) => Promise.resolve({ data: [], error: notConfiguredError }).then(resolve, reject),
    }
    return chain
  }

  return {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      refreshSession: async () => ({ data: { session: null }, error: notConfiguredError }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithPassword: async () => emptyResult,
      signInWithOtp: async () => emptyResult,
      signUp: async () => emptyResult,
      verifyOtp: async () => emptyResult,
      resend: async () => emptyResult,
      resetPasswordForEmail: async () => emptyResult,
      updateUser: async () => emptyResult,
      setSession: async () => emptyResult,
      signOut: async () => ({ error: null }),
    },
    from: noopQuery,
    rpc: async () => emptyResult,
    storage: {
      from: () => ({
        upload: async () => emptyResult,
        download: async () => emptyResult,
        getPublicUrl: () => ({ data: { publicUrl: '' } }),
        createSignedUrl: async () => emptyResult,
        remove: async () => emptyResult,
      }),
    },
    getChannels: () => [],
    channel: () => {
      const ch = {
        on: () => ch,
        subscribe: (cb) => {
          if (typeof cb === 'function') cb('CLOSED')
          return ch
        },
        send: async () => 'error',
        track: async () => 'error',
        untrack: async () => 'ok',
        presenceState: () => ({}),
        unsubscribe: () => {},
      }
      return ch
    },
    removeChannel: () => {},
  }
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : createUnconfiguredClient()
