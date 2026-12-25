-- WaveChat Supabase Schema (reference setup script)
-- Run in Supabase Dashboard -> SQL Editor

create extension if not exists "pgcrypto";

-- Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  status_text text,
  phone_number text,
  public_key text,
  is_online boolean default false,
  last_seen timestamptz default now(),
  notifications_enabled boolean default true,
  privacy_last_seen text default 'everyone',
  privacy_profile_photo text default 'everyone',
  allow_voice_recording boolean default false,
  allow_video_recording boolean default false,
  updated_at timestamptz default now()
);

-- Conversations
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  name text,
  is_group boolean default false,
  group_avatar_url text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz default now()
);

-- Conversation Members
create table if not exists public.conversation_members (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text default 'member',
  pinned boolean default false,
  last_read_at timestamptz,
  cleared_at timestamptz,
  joined_at timestamptz default now(),
  unique (conversation_id, user_id)
);

-- Conversation E2EE Keys (wrapped per member)
create table if not exists public.conversation_keys (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  wrapped_by uuid references public.profiles(id) on delete set null,
  encrypted_key text not null,
  nonce text not null,
  created_at timestamptz default now(),
  unique (conversation_id, user_id)
);

-- Messages
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  content text,
  nonce text,
  message_type text default 'text',
  storage_path text,
  file_nonce text,
  file_size bigint,
  mime_type text,
  thumbnail_ciphertext text,
  thumbnail_nonce text,
  reply_to_id uuid references public.messages(id) on delete set null,
  starred_by uuid[] default '{}',
  deleted_at timestamptz,
  created_at timestamptz default now()
);

-- Message Reactions
create table if not exists public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null,
  created_at timestamptz default now(),
  unique (message_id, user_id, emoji)
);

-- Calls
create table if not exists public.calls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.conversations(id) on delete set null,
  caller_id uuid references public.profiles(id) on delete set null,
  receiver_id uuid references public.profiles(id) on delete set null,
  call_type text not null default 'audio',
  status text not null default 'missed',
  duration_seconds integer default 0,
  created_at timestamptz default now()
);

-- Blocked Users
create table if not exists public.blocked_users (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz default now(),
  unique (blocker_id, blocked_id)
);

-- Contact Nicknames
create table if not exists public.contact_nicknames (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  contact_id uuid not null references public.profiles(id) on delete cascade,
  first_name text,
  last_name text,
  unique (owner_id, contact_id)
);

-- Linked Devices
create table if not exists public.linked_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  device_id text not null,
  device_name text,
  public_key text,
  linked_at timestamptz default now(),
  last_active timestamptz default now(),
  unique (user_id, device_id)
);

-- Encrypted Key Backups (passphrase wrapped)
create table if not exists public.encrypted_key_backups (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  encrypted_private_key text not null,
  salt text not null,
  iv text not null,
  updated_at timestamptz default now()
);

-- Indexes
create index if not exists idx_messages_conv_created on public.messages(conversation_id, created_at desc);
create index if not exists idx_conv_members_user on public.conversation_members(user_id);
create index if not exists idx_conv_members_conv on public.conversation_members(conversation_id);
create index if not exists idx_conv_keys_user on public.conversation_keys(user_id, conversation_id);
create index if not exists idx_calls_users on public.calls(caller_id, receiver_id, created_at desc);

-- Row Level Security
alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.conversation_keys enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.calls enable row level security;
alter table public.blocked_users enable row level security;
alter table public.contact_nicknames enable row level security;
alter table public.linked_devices enable row level security;
alter table public.encrypted_key_backups enable row level security;

-- Basic RLS Policies (tighten further as needed for production)
create policy "profiles_read_auth" on public.profiles for select to authenticated using (true);
create policy "profiles_write_own" on public.profiles for all to authenticated using (auth.uid() = id) with check (auth.uid() = id);

create policy "blocked_own" on public.blocked_users for all to authenticated using (auth.uid() = blocker_id) with check (auth.uid() = blocker_id);
create policy "blocked_read_target" on public.blocked_users for select to authenticated using (auth.uid() = blocked_id);

create policy "nicknames_own" on public.contact_nicknames for all to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "devices_own" on public.linked_devices for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "key_backups_own" on public.encrypted_key_backups for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "calls_participant" on public.calls for all to authenticated
  using (auth.uid() = caller_id or auth.uid() = receiver_id)
  with check (auth.uid() = caller_id or auth.uid() = receiver_id);

create policy "conv_members_read" on public.conversation_members for select to authenticated using (
  exists (select 1 from public.conversation_members cm where cm.conversation_id = conversation_members.conversation_id and cm.user_id = auth.uid())
);
create policy "conv_members_insert" on public.conversation_members for insert to authenticated with check (auth.uid() = user_id or exists (select 1 from public.conversation_members cm where cm.conversation_id = conversation_members.conversation_id and cm.user_id = auth.uid()));
create policy "conv_members_update_own" on public.conversation_members for update to authenticated using (auth.uid() = user_id);
create policy "conv_members_delete_own" on public.conversation_members for delete to authenticated using (auth.uid() = user_id);

create policy "conversations_member" on public.conversations for select to authenticated using (
  exists (select 1 from public.conversation_members cm where cm.conversation_id = conversations.id and cm.user_id = auth.uid())
);
create policy "conversations_insert_auth" on public.conversations for insert to authenticated with check (auth.uid() = created_by);

create or replace function public.is_conversation_member(conv_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.conversation_members
    where conversation_id = conv_id and user_id = auth.uid()
  );
$$;

drop policy if exists "conv_keys_member" on public.conversation_keys;
drop policy if exists "conv_keys_upsert_member" on public.conversation_keys;
drop policy if exists "conv_keys_select" on public.conversation_keys;
drop policy if exists "conv_keys_insert" on public.conversation_keys;
drop policy if exists "conv_keys_update" on public.conversation_keys;
drop policy if exists "conv_keys_delete" on public.conversation_keys;

create policy "conv_keys_select" on public.conversation_keys
  for select to authenticated
  using (public.is_conversation_member(conversation_id));

create policy "conv_keys_insert" on public.conversation_keys
  for insert to authenticated
  with check (public.is_conversation_member(conversation_id) and wrapped_by = auth.uid());

create policy "conv_keys_update" on public.conversation_keys
  for update to authenticated
  using (public.is_conversation_member(conversation_id))
  with check (public.is_conversation_member(conversation_id) and wrapped_by = auth.uid());

create policy "conv_keys_delete" on public.conversation_keys
  for delete to authenticated
  using (public.is_conversation_member(conversation_id));

create policy "messages_member" on public.messages for all to authenticated using (
  exists (select 1 from public.conversation_members cm where cm.conversation_id = messages.conversation_id and cm.user_id = auth.uid())
);

create policy "reactions_member" on public.message_reactions for all to authenticated using (
  exists (
    select 1 from public.messages m
    join public.conversation_members cm on cm.conversation_id = m.conversation_id
    where m.id = message_reactions.message_id and cm.user_id = auth.uid()
  )
);

-- Storage buckets required:
--   1. avatars (public read, authenticated write)
--   2. chat-media (private, authenticated member read/write)
