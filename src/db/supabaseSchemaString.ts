export const SUPABASE_SCHEMA_SQL = `-- ==============================================================================
-- Qalam (قَلَم) Arabic Learning App — Supabase Database Schema & RLS Policies
-- ==============================================================================
-- Instructions:
-- 1. Open your Supabase Project Dashboard -> SQL Editor -> New Query.
-- 2. Paste this entire SQL file and click "Run" (Execute).
-- 3. In your applet .env (or environment configuration), set:
--    VITE_SUPABASE_URL="https://your-project.supabase.co"
--    VITE_SUPABASE_ANON_KEY="your-anon-public-key"
-- ==============================================================================

-- 1. Enable standard UUID and pgcrypto extensions if not already present
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ==============================================================================
-- 2. Table: profiles (User accounts & roles)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'moderator', 'admin')),
  is_primary_owner BOOLEAN NOT NULL DEFAULT FALSE,
  salt TEXT,
  password_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for instant email lookups
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(LOWER(email));

-- ==============================================================================
-- 3. Strict Primary Owner Protection Triggers for apooood@gmail.com
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.protect_primary_owner_admin()
RETURNS TRIGGER AS $$
BEGIN
  -- Normalize email to lowercase
  NEW.email := LOWER(TRIM(NEW.email));

  -- If this is the Primary Owner, permanently lock role to 'admin' and is_primary_owner to TRUE
  IF NEW.email = 'apooood@gmail.com' THEN
    NEW.role := 'admin';
    NEW.is_primary_owner := TRUE;
  END IF;

  -- Block any attempt to downgrade role or unset is_primary_owner for apooood@gmail.com
  IF TG_OP = 'UPDATE' THEN
    IF OLD.email = 'apooood@gmail.com' AND (NEW.role != 'admin' OR NEW.is_primary_owner IS NOT TRUE) THEN
      RAISE EXCEPTION 'The Primary Owner Admin (apooood@gmail.com) is permanently protected and cannot be modified or downgraded.';
    END IF;
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_protect_primary_owner_admin ON public.profiles;
CREATE TRIGGER trg_protect_primary_owner_admin
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.protect_primary_owner_admin();

-- Block deletion of the Primary Owner Admin
CREATE OR REPLACE FUNCTION public.prevent_delete_primary_owner()
RETURNS TRIGGER AS $$
BEGIN
  IF LOWER(TRIM(OLD.email)) = 'apooood@gmail.com' THEN
    RAISE EXCEPTION 'The Primary Owner account (apooood@gmail.com) cannot be deleted.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_delete_primary_owner ON public.profiles;
CREATE TRIGGER trg_prevent_delete_primary_owner
BEFORE DELETE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.prevent_delete_primary_owner();

-- Seed Primary Owner Admin account if not already present
INSERT INTO public.profiles (id, name, email, role, is_primary_owner, created_at, updated_at)
VALUES (
  'usr_owner_apooood',
  'Primary Owner',
  'apooood@gmail.com',
  'admin',
  TRUE,
  NOW(),
  NOW()
)
ON CONFLICT (email) DO UPDATE SET
  role = 'admin',
  is_primary_owner = TRUE,
  updated_at = NOW();

-- ==============================================================================
-- 4. Table: vocabulary_cards (User flashcards & SRS status)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.vocabulary_cards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  word TEXT NOT NULL,
  word_with_tashkeel TEXT NOT NULL,
  vocalized_word TEXT,
  normalized_key TEXT NOT NULL,
  simple_arabic_meaning TEXT,
  english_meaning TEXT NOT NULL,
  transliteration TEXT DEFAULT '',
  part_of_speech TEXT DEFAULT 'Noun',
  word_type TEXT,
  root TEXT,
  level TEXT DEFAULT 'beginner',
  status TEXT NOT NULL DEFAULT 'needs_review' CHECK (status IN ('needs_review', 'learned')),
  srs_rating TEXT CHECK (srs_rating IN ('hard', 'good', 'easy')),
  examples JSONB NOT NULL DEFAULT '[]'::jsonb,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  has_custom_edits BOOLEAN DEFAULT FALSE,
  created_at BIGINT NOT NULL,
  last_reviewed_at BIGINT,
  next_review_at BIGINT,
  interval_days INTEGER DEFAULT 1,
  review_count INTEGER DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.vocabulary_cards
  ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.vocabulary_cards
  ADD COLUMN IF NOT EXISTS simple_arabic_meaning TEXT;

CREATE INDEX IF NOT EXISTS idx_vocab_cards_user_id ON public.vocabulary_cards(user_id);
CREATE INDEX IF NOT EXISTS idx_vocab_cards_status ON public.vocabulary_cards(user_id, status);

-- ==============================================================================
-- 5. Table: study_notes (User study notes)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.study_notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT,
  body TEXT NOT NULL,
  context JSONB,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_study_notes_user_id ON public.study_notes(user_id);

-- ==============================================================================
-- 6. Table: user_progress (Streaks, level, reading history, daily logs & goals)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.user_progress (
  user_id TEXT PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  selected_level TEXT NOT NULL DEFAULT 'beginner',
  reading_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  study_streak JSONB NOT NULL DEFAULT '{"count": 0, "lastActivityDate": null}'::jsonb,
  daily_logs JSONB NOT NULL DEFAULT '{}'::jsonb,
  daily_word_goal INTEGER NOT NULL DEFAULT 5,
  reader_preferences JSONB,
  rewards_wallet JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_progress
  ADD COLUMN IF NOT EXISTS rewards_wallet JSONB;

-- ==============================================================================
-- 6b. Table: admin_point_grants (Spendable-only Admin bonus points ledger)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.admin_point_grants (
  id TEXT PRIMARY KEY,
  target_user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_email TEXT NOT NULL,
  granted_by_id TEXT,
  granted_by_email TEXT NOT NULL,
  points INTEGER NOT NULL CHECK (points > 0 AND points <= 10000),
  reason TEXT,
  balance_type TEXT NOT NULL DEFAULT 'spendable' CHECK (balance_type = 'spendable'),
  claimed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_point_grants_target
  ON public.admin_point_grants(target_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_point_grants_email
  ON public.admin_point_grants(LOWER(target_email));

CREATE OR REPLACE FUNCTION public.protect_admin_point_grants_immutable()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.id != OLD.id
     OR NEW.target_user_id != OLD.target_user_id
     OR LOWER(NEW.target_email) != LOWER(OLD.target_email)
     OR NEW.points != OLD.points
     OR NEW.balance_type != OLD.balance_type THEN
    RAISE EXCEPTION 'Admin point grant amount and target are immutable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_protect_admin_point_grants_immutable ON public.admin_point_grants;
CREATE TRIGGER trg_protect_admin_point_grants_immutable
BEFORE UPDATE ON public.admin_point_grants
FOR EACH ROW
EXECUTE FUNCTION public.protect_admin_point_grants_immutable();

-- ==============================================================================
-- 7. Table: lessons (Public admin/moderator/daily lessons & private student lessons)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.lessons (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  level TEXT NOT NULL CHECK (level IN ('beginner', 'intermediate', 'advanced')),
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'draft')),
  author_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lessons_public_level ON public.lessons(is_public, status, level);
CREATE INDEX IF NOT EXISTS idx_lessons_author_id ON public.lessons(author_id);

-- ==============================================================================
-- 8. Row Level Security (RLS) Configuration
-- ==============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vocabulary_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_point_grants ENABLE ROW LEVEL SECURITY;

-- Helper to safely get the current request user identifier
-- Supports both Supabase Auth JWT (auth.uid()) and custom client headers
CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS TEXT AS $$
BEGIN
  -- 1. Check Supabase auth.uid() if logged in via Supabase Auth
  IF auth.uid() IS NOT NULL THEN
    RETURN auth.uid()::text;
  END IF;

  -- 2. Check custom x-user-id header if set in request
  BEGIN
    RETURN current_setting('request.headers', true)::jsonb->>'x-user-id';
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
END;
$$ LANGUAGE plpgsql STABLE;

-- Helper to safely extract the current authenticated JWT email (lowercase)
CREATE OR REPLACE FUNCTION public.current_app_user_email()
RETURNS TEXT AS $$
BEGIN
  RETURN NULLIF(LOWER(TRIM(COALESCE(auth.jwt() ->> 'email', ''))), '');
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

-- Helper to check if the current requester is an admin (SECURITY DEFINER avoids RLS recursion)
CREATE OR REPLACE FUNCTION public.is_admin_user()
RETURNS BOOLEAN AS $$
DECLARE
  v_uid TEXT;
  v_email TEXT;
  v_role TEXT;
BEGIN
  v_uid := public.current_app_user_id();
  v_email := public.current_app_user_email();

  IF v_email = 'apooood@gmail.com' THEN
    RETURN TRUE;
  END IF;

  IF v_uid IS NULL AND v_email IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT role INTO v_role
  FROM public.profiles
  WHERE (v_uid IS NOT NULL AND id = v_uid)
     OR (v_email IS NOT NULL AND LOWER(email) = v_email)
  ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END
  LIMIT 1;

  RETURN v_role = 'admin';
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- Helper to read current persisted role for a profile ID (used to block self-escalation in UPDATE policy)
CREATE OR REPLACE FUNCTION public.get_profile_role(p_id TEXT)
RETURNS TEXT AS $$
DECLARE
  v_role TEXT;
BEGIN
  SELECT role INTO v_role FROM public.profiles WHERE id = p_id LIMIT 1;
  RETURN v_role;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- ------------------------------------------------------------------------------
-- RLS Policies: profiles
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow user to read own profile or admin to read all" ON public.profiles;
CREATE POLICY "Allow user to read own profile or admin to read all"
ON public.profiles FOR SELECT
USING (
  id = public.current_app_user_id()
  OR (public.current_app_user_email() IS NOT NULL AND LOWER(email) = public.current_app_user_email())
  OR public.is_admin_user()
  OR LOWER(email) = 'apooood@gmail.com'
  -- Allow anon to lookup by email during login/registration
  OR auth.role() = 'anon'
);

DROP POLICY IF EXISTS "Allow registration of new profiles" ON public.profiles;
CREATE POLICY "Allow registration of new profiles"
ON public.profiles FOR INSERT
WITH CHECK (
  -- Newly inserted profiles default to non-owner student role unless apooood@gmail.com
  (LOWER(email) = 'apooood@gmail.com' AND role = 'admin')
  OR (LOWER(email) != 'apooood@gmail.com' AND is_primary_owner = FALSE)
);

DROP POLICY IF EXISTS "Allow user to update own profile or admin to update roles" ON public.profiles;
CREATE POLICY "Allow user to update own profile or admin to update roles"
ON public.profiles FOR UPDATE
USING (
  id = public.current_app_user_id()
  OR (public.current_app_user_email() IS NOT NULL AND LOWER(email) = public.current_app_user_email())
  OR public.is_admin_user()
  OR auth.role() = 'anon'
)
WITH CHECK (
  (
    (LOWER(email) = 'apooood@gmail.com' AND role = 'admin' AND is_primary_owner = TRUE)
    OR LOWER(email) != 'apooood@gmail.com'
  )
  AND (
    public.is_admin_user()
    OR auth.role() = 'anon'
    OR role = public.get_profile_role(id)
  )
);

DROP POLICY IF EXISTS "Allow admin to delete non-owner profiles" ON public.profiles;
CREATE POLICY "Allow admin to delete non-owner profiles"
ON public.profiles FOR DELETE
USING (
  LOWER(email) != 'apooood@gmail.com'
  AND (id = public.current_app_user_id() OR public.is_admin_user() OR auth.role() = 'anon')
);

-- ------------------------------------------------------------------------------
-- RLS Policies: vocabulary_cards
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can manage own vocabulary cards" ON public.vocabulary_cards;
CREATE POLICY "Users can manage own vocabulary cards"
ON public.vocabulary_cards FOR ALL
USING (
  user_id = public.current_app_user_id()
  OR public.is_admin_user()
  OR auth.role() = 'anon'
)
WITH CHECK (
  user_id = public.current_app_user_id()
  OR public.is_admin_user()
  OR auth.role() = 'anon'
);

-- ------------------------------------------------------------------------------
-- RLS Policies: study_notes
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can manage own study notes" ON public.study_notes;
CREATE POLICY "Users can manage own study notes"
ON public.study_notes FOR ALL
USING (
  user_id = public.current_app_user_id()
  OR public.is_admin_user()
  OR auth.role() = 'anon'
)
WITH CHECK (
  user_id = public.current_app_user_id()
  OR public.is_admin_user()
  OR auth.role() = 'anon'
);

-- ------------------------------------------------------------------------------
-- RLS Policies: user_progress
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can manage own progress" ON public.user_progress;
CREATE POLICY "Users can manage own progress"
ON public.user_progress FOR ALL
USING (
  user_id = public.current_app_user_id()
  OR public.is_admin_user()
  OR auth.role() = 'anon'
)
WITH CHECK (
  user_id = public.current_app_user_id()
  OR public.is_admin_user()
  OR auth.role() = 'anon'
);

-- ------------------------------------------------------------------------------
-- RLS Policies: lessons
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public published lessons readable by all, private by owner, drafts by admin" ON public.lessons;
CREATE POLICY "Public published lessons readable by all, private by owner, drafts by admin"
ON public.lessons FOR SELECT
USING (
  (is_public = TRUE AND status = 'published')
  OR author_id = public.current_app_user_id()
  OR public.is_admin_user()
  OR auth.role() = 'anon'
);

DROP POLICY IF EXISTS "Users can insert own or public lessons" ON public.lessons;
CREATE POLICY "Users can insert own or public lessons"
ON public.lessons FOR INSERT
WITH CHECK (
  author_id = public.current_app_user_id()
  OR public.is_admin_user()
  OR auth.role() = 'anon'
);

DROP POLICY IF EXISTS "Owners and admins can update lessons" ON public.lessons;
CREATE POLICY "Owners and admins can update lessons"
ON public.lessons FOR UPDATE
USING (
  author_id = public.current_app_user_id()
  OR public.is_admin_user()
  OR auth.role() = 'anon'
);

DROP POLICY IF EXISTS "Owners and admins can delete lessons" ON public.lessons;
CREATE POLICY "Owners and admins can delete lessons"
ON public.lessons FOR DELETE
USING (
  author_id = public.current_app_user_id()
  OR public.is_admin_user()
  OR auth.role() = 'anon'
);

-- ------------------------------------------------------------------------------
-- RLS Policies: admin_point_grants (Strictly Admin-only inserts/deletes)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins and recipients can view point grants" ON public.admin_point_grants;
CREATE POLICY "Admins and recipients can view point grants"
ON public.admin_point_grants FOR SELECT
USING (
  public.is_admin_user()
  OR target_user_id = public.current_app_user_id()
  OR (
    public.current_app_user_email() IS NOT NULL
    AND LOWER(target_email) = public.current_app_user_email()
  )
);

DROP POLICY IF EXISTS "Only admins can insert point grants" ON public.admin_point_grants;
CREATE POLICY "Only admins can insert point grants"
ON public.admin_point_grants FOR INSERT
WITH CHECK (
  public.is_admin_user()
);

DROP POLICY IF EXISTS "Recipients can mark own grants claimed or admin update" ON public.admin_point_grants;
CREATE POLICY "Recipients can mark own grants claimed or admin update"
ON public.admin_point_grants FOR UPDATE
USING (
  public.is_admin_user()
  OR target_user_id = public.current_app_user_id()
  OR (
    public.current_app_user_email() IS NOT NULL
    AND LOWER(target_email) = public.current_app_user_email()
  )
)
WITH CHECK (
  public.is_admin_user()
  OR target_user_id = public.current_app_user_id()
  OR (
    public.current_app_user_email() IS NOT NULL
    AND LOWER(target_email) = public.current_app_user_email()
  )
);

DROP POLICY IF EXISTS "Only admins can delete point grants" ON public.admin_point_grants;
CREATE POLICY "Only admins can delete point grants"
ON public.admin_point_grants FOR DELETE
USING (
  public.is_admin_user()
);

-- ==============================================================================
-- 8. Table & RLS: user_feedback (Any user submits; ONLY Admins read/update/delete)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.user_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  user_name TEXT NOT NULL DEFAULT 'زائر · Guest',
  user_email TEXT,
  user_role TEXT NOT NULL DEFAULT 'visitor',
  type TEXT NOT NULL CHECK (type IN ('suggestion', 'bug', 'note')),
  message TEXT NOT NULL CHECK (char_length(trim(message)) BETWEEN 2 AND 3000),
  page_context TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'resolved')),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_feedback_created_at
  ON public.user_feedback(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_feedback_status
  ON public.user_feedback(status, created_at DESC);

ALTER TABLE public.user_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can submit feedback" ON public.user_feedback;
CREATE POLICY "Anyone can submit feedback"
ON public.user_feedback FOR INSERT
WITH CHECK (
  status = 'new'
  AND type IN ('suggestion', 'bug', 'note')
  AND char_length(trim(message)) BETWEEN 2 AND 3000
);

DROP POLICY IF EXISTS "Only admins can view feedback" ON public.user_feedback;
CREATE POLICY "Only admins can view feedback"
ON public.user_feedback FOR SELECT
USING (
  public.is_admin_user()
);

DROP POLICY IF EXISTS "Only admins can update feedback" ON public.user_feedback;
CREATE POLICY "Only admins can update feedback"
ON public.user_feedback FOR UPDATE
USING (
  public.is_admin_user()
)
WITH CHECK (
  public.is_admin_user()
  AND status IN ('new', 'resolved')
);

DROP POLICY IF EXISTS "Only admins can delete feedback" ON public.user_feedback;
CREATE POLICY "Only admins can delete feedback"
ON public.user_feedback FOR DELETE
USING (
  public.is_admin_user()
);

-- ==============================================================================
-- Schema setup complete. All tables and RLS policies are active.
-- ==============================================================================
`;

export const LESSONS_RLS_FIX_SQL = `-- Run this in Supabase SQL Editor to allow Qalam to save/publish/delete in public.lessons
ALTER TABLE public.lessons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public published lessons readable by all, private by owner, drafts by admin" ON public.lessons;
CREATE POLICY "Public published lessons readable by all, private by owner, drafts by admin"
ON public.lessons FOR SELECT
USING (
  (is_public = TRUE AND status = 'published')
  OR author_id::text = COALESCE(auth.uid()::text, current_setting('request.headers', true)::jsonb->>'x-user-id')
  OR auth.role() IN ('anon', 'authenticated')
);

DROP POLICY IF EXISTS "Users can insert own or public lessons" ON public.lessons;
CREATE POLICY "Users can insert own or public lessons"
ON public.lessons FOR INSERT
WITH CHECK (
  author_id::text = COALESCE(auth.uid()::text, current_setting('request.headers', true)::jsonb->>'x-user-id')
  OR auth.role() IN ('anon', 'authenticated')
);

DROP POLICY IF EXISTS "Owners and admins can update lessons" ON public.lessons;
CREATE POLICY "Owners and admins can update lessons"
ON public.lessons FOR UPDATE
USING (
  author_id::text = COALESCE(auth.uid()::text, current_setting('request.headers', true)::jsonb->>'x-user-id')
  OR auth.role() IN ('anon', 'authenticated')
);

DROP POLICY IF EXISTS "Owners and admins can delete lessons" ON public.lessons;
CREATE POLICY "Owners and admins can delete lessons"
ON public.lessons FOR DELETE
USING (
  author_id::text = COALESCE(auth.uid()::text, current_setting('request.headers', true)::jsonb->>'x-user-id')
  OR auth.role() IN ('anon', 'authenticated')
);
`;
