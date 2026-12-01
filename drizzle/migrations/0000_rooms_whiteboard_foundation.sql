-- Profiles
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users can read profiles" ON public.profiles
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (select auth.uid())) WITH CHECK (id = (select auth.uid()));

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (
    NEW.id,
    left(coalesce(
      nullif(trim(NEW.raw_user_meta_data->>'display_name'), ''),
      nullif(trim(NEW.raw_user_meta_data->>'full_name'), ''),
      nullif(trim(NEW.raw_user_meta_data->>'name'), ''),
      split_part(coalesce(NEW.email, ''), '@', 1),
      ''
    ), 80)
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM public, anon, authenticated;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Rooms
CREATE TABLE public.rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  invite_token text NOT NULL UNIQUE
    DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  is_locked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rooms_owner_id_idx ON public.rooms (owner_id, created_at DESC);

CREATE TABLE public.room_members (
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'participant'
    CHECK (role IN ('owner','host','cohost','participant','viewer')),
  status text NOT NULL DEFAULT 'approved'
    CHECK (status IN ('approved','waiting','banned')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX room_members_user_room_idx ON public.room_members (user_id, room_id);

CREATE OR REPLACE FUNCTION public.user_room_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT room_id FROM public.room_members
  WHERE user_id = auth.uid() AND status = 'approved'
$$;
CREATE OR REPLACE FUNCTION public.user_editable_room_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT room_id FROM public.room_members
  WHERE user_id = auth.uid() AND status = 'approved'
    AND role IN ('owner','host','cohost','participant')
$$;
REVOKE EXECUTE ON FUNCTION public.user_room_ids() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.user_editable_room_ids() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.user_room_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.user_editable_room_ids() TO authenticated, service_role;

GRANT SELECT, INSERT, DELETE ON public.rooms TO authenticated;
GRANT UPDATE (name, is_locked) ON public.rooms TO authenticated;
GRANT ALL ON public.rooms TO service_role;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their rooms" ON public.rooms
  FOR SELECT TO authenticated
  USING (owner_id = (select auth.uid()) OR id IN (select public.user_room_ids()));
CREATE POLICY "Users create own rooms" ON public.rooms
  FOR INSERT TO authenticated WITH CHECK (owner_id = (select auth.uid()));
CREATE POLICY "Owners update rooms" ON public.rooms
  FOR UPDATE TO authenticated
  USING (owner_id = (select auth.uid())) WITH CHECK (owner_id = (select auth.uid()));
CREATE POLICY "Owners delete rooms" ON public.rooms
  FOR DELETE TO authenticated USING (owner_id = (select auth.uid()));

GRANT SELECT ON public.room_members TO authenticated;
GRANT ALL ON public.room_members TO service_role;
ALTER TABLE public.room_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read room membership" ON public.room_members
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR room_id IN (select public.user_room_ids()));

CREATE OR REPLACE FUNCTION public.handle_new_room()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.room_members (room_id, user_id, role, status)
  VALUES (NEW.id, NEW.owner_id, 'owner', 'approved');
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.handle_new_room() FROM public, anon, authenticated;
CREATE TRIGGER on_room_created
  AFTER INSERT ON public.rooms
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_room();

-- Pages
CREATE TABLE public.room_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  position integer NOT NULL DEFAULT 0,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX room_pages_room_idx ON public.room_pages (room_id, position);
GRANT SELECT, INSERT, UPDATE ON public.room_pages TO authenticated;
GRANT ALL ON public.room_pages TO service_role;
ALTER TABLE public.room_pages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read pages" ON public.room_pages
  FOR SELECT TO authenticated USING (room_id IN (select public.user_room_ids()));
CREATE POLICY "Editors add pages" ON public.room_pages
  FOR INSERT TO authenticated
  WITH CHECK (created_by = (select auth.uid())
              AND room_id IN (select public.user_editable_room_ids()));
CREATE POLICY "Editors change pages" ON public.room_pages
  FOR UPDATE TO authenticated
  USING (room_id IN (select public.user_editable_room_ids()))
  WITH CHECK (room_id IN (select public.user_editable_room_ids()));

-- Elements
CREATE TABLE public.page_elements (
  page_id uuid NOT NULL REFERENCES public.room_pages(id) ON DELETE CASCADE,
  element_id text NOT NULL,
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  version integer NOT NULL,
  version_nonce bigint NOT NULL DEFAULT 0,
  data jsonb NOT NULL,
  created_by uuid NOT NULL,
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (page_id, element_id)
);
CREATE INDEX page_elements_room_idx ON public.page_elements (room_id);
CREATE INDEX page_elements_page_updated_idx ON public.page_elements (page_id, updated_at);
GRANT SELECT ON public.page_elements TO authenticated;
GRANT ALL ON public.page_elements TO service_role;
ALTER TABLE public.page_elements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read elements" ON public.page_elements
  FOR SELECT TO authenticated USING (room_id IN (select public.user_room_ids()));

CREATE OR REPLACE FUNCTION public.save_elements(_page_id uuid, _elements jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _room uuid;
  _uid uuid := auth.uid();
  _n integer;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT room_id INTO _room FROM public.room_pages
    WHERE id = _page_id AND deleted_at IS NULL;
  IF _room IS NULL THEN
    RAISE EXCEPTION 'page_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.room_members
    WHERE room_id = _room AND user_id = _uid AND status = 'approved'
      AND role IN ('owner','host','cohost','participant')
  ) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(_elements) <> 'array' OR jsonb_array_length(_elements) > 2000 THEN
    RAISE EXCEPTION 'invalid_elements' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.page_elements
    (page_id, element_id, room_id, version, version_nonce, data, created_by, updated_by)
  SELECT DISTINCT ON (e->>'id')
    _page_id, e->>'id', _room, (e->>'version')::integer,
    coalesce((e->>'versionNonce')::bigint, 0), e, _uid, _uid
  FROM jsonb_array_elements(_elements) e
  WHERE jsonb_typeof(e) = 'object'
    AND char_length(coalesce(e->>'id', '')) BETWEEN 1 AND 100
    AND (e->>'version') ~ '^[0-9]{1,9}$'
  ORDER BY e->>'id', (e->>'version')::integer DESC
  ON CONFLICT (page_id, element_id) DO UPDATE
    SET version = excluded.version,
        version_nonce = excluded.version_nonce,
        data = excluded.data,
        updated_by = excluded.updated_by,
        updated_at = now()
    WHERE page_elements.version < excluded.version
       OR (page_elements.version = excluded.version
           AND page_elements.version_nonce > excluded.version_nonce);
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;
REVOKE EXECUTE ON FUNCTION public.save_elements(uuid, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_elements(uuid, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.join_room(_token text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _room public.rooms%ROWTYPE;
  _uid uuid := auth.uid();
  _status text;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO _room FROM public.rooms WHERE invite_token = _token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invite_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT status INTO _status FROM public.room_members
    WHERE room_id = _room.id AND user_id = _uid;
  IF _status = 'banned' THEN
    RAISE EXCEPTION 'banned' USING ERRCODE = '42501';
  ELSIF _status IS NOT NULL THEN
    RETURN _room.id;
  END IF;
  IF _room.is_locked THEN
    RAISE EXCEPTION 'room_locked' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.room_members (room_id, user_id, role, status)
  VALUES (_room.id, _uid, 'participant', 'approved');
  RETURN _room.id;
END $$;
REVOKE EXECUTE ON FUNCTION public.join_room(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.join_room(text) TO authenticated, service_role;

ALTER PUBLICATION supabase_realtime ADD TABLE public.page_elements;
ALTER PUBLICATION supabase_realtime ADD TABLE public.room_pages;

-- Room files (private bucket "room-files", path "<room_id>/<file_id>")
CREATE POLICY "Room members read room files" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'room-files'
         AND (storage.foldername(name))[1] IN (select r::text from public.user_room_ids() r));
CREATE POLICY "Room editors upload room files" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'room-files'
              AND (storage.foldername(name))[1] IN (select r::text from public.user_editable_room_ids() r));
CREATE POLICY "Room owners delete room files" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'room-files'
         AND (storage.foldername(name))[1] IN (select id::text from public.rooms where owner_id = (select auth.uid())));