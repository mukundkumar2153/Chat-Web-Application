import { createClient } from '@supabase/supabase-js';

// Vercel serverless function runs in plain Node, not Vite — so we read
// process.env directly. Same VITE_ prefixed vars work fine here as long
// as they're set in Vercel Project Settings > Environment Variables.
const supabase = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.VITE_SUPABASE_ANON_KEY
);

export default async function handler(req, res) {
  try {
    const { data, error } = await supabase
      .from('messages') // apni koi bhi real table ka naam daalo (e.g. messages, users, chats)
      .select('id')
      .limit(1);

    if (error) throw error;

    res.status(200).json({ status: 'ok', message: 'Supabase pinged successfully' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
}