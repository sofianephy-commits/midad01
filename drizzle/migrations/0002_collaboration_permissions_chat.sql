-- Room settings
ALTER TABLE public.rooms
  ADD COLUMN is_private boolean NOT NULL DEFAULT false,
  ADD COLUMN has_code boolean NOT NULL DEFAULT false,
  ADD COLUMN tools_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN chat_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN session_active boolean NOT NULL DEFAULT true,
  ADD COLUMN force_follow boolean NOT NULL DEFAULT false,
  ADD COLUMN presenter_id uuid;

-- Per-member permissions: a key set to false is denied, a missing key is allowed.
ALTER TABLE public.room_members
  ADD COLUMN perms jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN hand_raised_at timestamptz;
ALTER TABLE public.room_members DROP CONSTRAINT room_members_status_check;
ALTER TABLE public.room_members ADD CONSTRAINT room_members_status_check
  CHECK (status IN ('approved','waiting','banned','removed'));

CREATE OR REPLACE FUNCTION public.try_uuid(_v text)
RETURNS uuid LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
  RETURN _v::uuid;
EXCEPTION WHEN others THEN
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.room_role_rank(_role text)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE _role WHEN 'owner' THEN 4 WHEN 'host' THEN 3 WHEN 'cohost' THEN 2 ELSE 1 END
$$;

CREATE OR REPLACE FUNCTION public.is_room_manager(_room uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.room_members
    WHERE room_id = _room AND user_id = auth.uid() AND status = 'approved'
      AND role IN ('owner','host','cohost')
  )
$$;

-- One rule for every non-drawing permission check (pages, files, chat).
CREATE OR REPLACE FUNCTION public.member_can(_room uuid, _perm text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.room_members m JOIN public.rooms r ON r.id = m.room_id
    WHERE m.room_id = _room AND m.user_id = auth.uid() AND m.status = 'approved'
      AND (
        m.role IN ('owner','host','cohost')
        OR (
          r.session_active
          AND coalesce((m.perms->>_perm)::boolean, true)
          AND (
            (_perm = 'chat' AND r.chat_enabled)
            OR (_perm <> 'chat' AND m.role = 'participant' AND r.tools_enabled
                AND coalesce((m.perms->>'tools')::boolean, true))
          )
        )
      )
  )
$$;
REVOKE EXECUTE ON FUNCTION public.is_room_manager(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.member_can(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_room_manager(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.member_can(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.user_editable_room_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT room_id FROM public.room_members
  WHERE user_id = auth.uid() AND status = 'approved' AND public.member_can(room_id, 'pages')
$$;
COMMENT ON FUNCTION public.user_editable_room_ids() IS 'DEPRECATED: replaced by member_can(room, perm)';

-- Pages and files follow the per-member permissions.
DROP POLICY "Editors add pages" ON public.room_pages;
DROP POLICY "Editors change pages" ON public.room_pages;
CREATE POLICY "Members with page rights add pages" ON public.room_pages
  FOR INSERT TO authenticated
  WITH CHECK (created_by = (select auth.uid()) AND public.member_can(room_id, 'pages'));
CREATE POLICY "Members with page rights change pages" ON public.room_pages
  FOR UPDATE TO authenticated
  USING (public.member_can(room_id, 'pages'))
  WITH CHECK (public.member_can(room_id, 'pages'));

DROP POLICY "Room editors upload room files" ON storage.objects;
CREATE POLICY "Room members with file rights upload room files" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'room-files'
              AND public.member_can(public.try_uuid((storage.foldername(name))[1]), 'files'));

-- Access code, readable by room managers only
CREATE TABLE public.room_access (
  room_id uuid PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
  access_code text NOT NULL CHECK (char_length(access_code) BETWEEN 4 AND 32)
);
GRANT SELECT ON public.room_access TO authenticated;
GRANT ALL ON public.room_access TO service_role;
ALTER TABLE public.room_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Managers read the access code" ON public.room_access
  FOR SELECT TO authenticated USING (public.is_room_manager(room_id));

-- Chat
CREATE TABLE public.room_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  deleted_by uuid
);
CREATE INDEX room_messages_room_idx ON public.room_messages (room_id, created_at);
CREATE INDEX room_messages_user_idx ON public.room_messages (user_id);
GRANT SELECT ON public.room_messages TO authenticated;
GRANT ALL ON public.room_messages TO service_role;
ALTER TABLE public.room_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read room messages" ON public.room_messages
  FOR SELECT TO authenticated USING (room_id IN (select public.user_room_ids()));

CREATE OR REPLACE FUNCTION public.send_message(_room uuid, _body text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _id uuid;
  _text text := btrim(coalesce(_body, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT public.member_can(_room, 'chat') THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF char_length(_text) < 1 OR char_length(_text) > 2000 THEN
    RAISE EXCEPTION 'invalid_message' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.room_messages (room_id, user_id, body)
  VALUES (_room, auth.uid(), _text) RETURNING id INTO _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.delete_message(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _msg public.room_messages%ROWTYPE;
BEGIN
  SELECT * INTO _msg FROM public.room_messages WHERE id = _id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'message_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NULL
     OR NOT (public.is_room_manager(_msg.room_id)
             OR (_msg.user_id = auth.uid() AND public.member_can(_msg.room_id, 'chat'))) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.room_messages
    SET body = '', deleted_at = now(), deleted_by = auth.uid()
    WHERE id = _id AND deleted_at IS NULL;
END $$;

-- Entering a room by invite link
CREATE OR REPLACE FUNCTION public.enter_room(_token text, _code text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _room public.rooms%ROWTYPE;
  _uid uuid := auth.uid();
  _status text;
  _stored text;
  _new text;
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
  ELSIF _status IN ('approved','waiting') THEN
    RETURN jsonb_build_object('room_id', _room.id, 'status', _status, 'name', _room.name);
  END IF;
  IF _room.is_locked THEN
    RAISE EXCEPTION 'room_locked' USING ERRCODE = '42501';
  END IF;
  IF NOT _room.session_active THEN
    RAISE EXCEPTION 'session_ended' USING ERRCODE = '42501';
  END IF;
  IF _room.has_code THEN
    SELECT access_code INTO _stored FROM public.room_access WHERE room_id = _room.id;
    IF _stored IS NOT NULL THEN
      IF coalesce(_code, '') = '' THEN
        RAISE EXCEPTION 'code_required' USING ERRCODE = '42501';
      ELSIF _code <> _stored THEN
        RAISE EXCEPTION 'wrong_code' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  _new := CASE WHEN _room.is_private THEN 'waiting' ELSE 'approved' END;
  INSERT INTO public.room_members (room_id, user_id, role, status)
  VALUES (_room.id, _uid, 'participant', _new)
  ON CONFLICT (room_id, user_id) DO UPDATE
    SET role = 'participant', status = _new, perms = '{}'::jsonb,
        hand_raised_at = NULL, joined_at = now();
  RETURN jsonb_build_object('room_id', _room.id, 'status', _new, 'name', _room.name);
END $$;
REVOKE EXECUTE ON FUNCTION public.join_room(text) FROM public, anon, authenticated;
COMMENT ON FUNCTION public.join_room(text) IS 'DEPRECATED: replaced by enter_room(token, code)';

-- Room settings, managers only
CREATE OR REPLACE FUNCTION public.set_room_settings(_room uuid, _settings jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_room_manager(_room) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.rooms SET
    is_locked = coalesce((_settings->>'is_locked')::boolean, is_locked),
    is_private = coalesce((_settings->>'is_private')::boolean, is_private),
    tools_enabled = coalesce((_settings->>'tools_enabled')::boolean, tools_enabled),
    chat_enabled = coalesce((_settings->>'chat_enabled')::boolean, chat_enabled),
    session_active = coalesce((_settings->>'session_active')::boolean, session_active),
    force_follow = coalesce((_settings->>'force_follow')::boolean, force_follow),
    presenter_id = CASE
      WHEN (_settings->>'force_follow')::boolean IS TRUE THEN auth.uid()
      WHEN (_settings->>'force_follow')::boolean IS FALSE THEN NULL
      ELSE presenter_id END
  WHERE id = _room;
  -- "Allow everyone" also clears individual restrictions.
  IF (_settings->>'reset_perms')::boolean IS TRUE THEN
    UPDATE public.room_members SET perms = '{}'::jsonb
    WHERE room_id = _room AND perms <> '{}'::jsonb;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.set_room_access_code(_room uuid, _code text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _clean text := btrim(coalesce(_code, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_room_manager(_room) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF _clean = '' THEN
    DELETE FROM public.room_access WHERE room_id = _room;
    UPDATE public.rooms SET has_code = false WHERE id = _room;
  ELSIF char_length(_clean) BETWEEN 4 AND 32 THEN
    INSERT INTO public.room_access (room_id, access_code) VALUES (_room, _clean)
    ON CONFLICT (room_id) DO UPDATE SET access_code = excluded.access_code;
    UPDATE public.rooms SET has_code = true WHERE id = _room;
  ELSE
    RAISE EXCEPTION 'invalid_code' USING ERRCODE = '22023';
  END IF;
END $$;

-- Returns the target's current role after checking the caller outranks them.
CREATE OR REPLACE FUNCTION public.assert_can_manage(_room uuid, _user uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _mine text;
  _theirs text;
BEGIN
  SELECT role INTO _mine FROM public.room_members
    WHERE room_id = _room AND user_id = auth.uid() AND status = 'approved';
  SELECT role INTO _theirs FROM public.room_members
    WHERE room_id = _room AND user_id = _user;
  IF _mine IS NULL OR _theirs IS NULL OR _user = auth.uid()
     OR public.room_role_rank(_mine) < 2
     OR public.room_role_rank(_theirs) >= public.room_role_rank(_mine) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  RETURN _mine;
END $$;
REVOKE EXECUTE ON FUNCTION public.assert_can_manage(uuid, uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_member_role(_room uuid, _user uuid, _role text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _mine text := public.assert_can_manage(_room, _user);
BEGIN
  IF _role NOT IN ('host','cohost','participant','viewer')
     OR public.room_role_rank(_role) >= public.room_role_rank(_mine) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.room_members SET role = _role WHERE room_id = _room AND user_id = _user;
END $$;

CREATE OR REPLACE FUNCTION public.set_member_perms(_room uuid, _user uuid, _perms jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _clean jsonb;
BEGIN
  PERFORM public.assert_can_manage(_room, _user);
  -- Keep only known keys that are switched off.
  SELECT coalesce(jsonb_object_agg(k, false), '{}'::jsonb) INTO _clean
  FROM unnest(ARRAY['tools','draw','erase','text','shapes','files','modify','edit_all','pages','chat','export']) k
  WHERE jsonb_typeof(_perms->k) = 'boolean' AND (_perms->>k)::boolean = false;
  UPDATE public.room_members SET perms = _clean WHERE room_id = _room AND user_id = _user;
END $$;

CREATE OR REPLACE FUNCTION public.set_member_status(_room uuid, _user uuid, _status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_can_manage(_room, _user);
  IF _status NOT IN ('approved','removed','banned') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  UPDATE public.room_members
    SET status = _status,
        hand_raised_at = NULL,
        role = CASE WHEN _status = 'approved' THEN role ELSE 'participant' END
    WHERE room_id = _room AND user_id = _user;
END $$;

CREATE OR REPLACE FUNCTION public.set_hand(_room uuid, _user uuid, _raised boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF _user <> auth.uid() THEN
    IF _raised OR NOT public.is_room_manager(_room) THEN
      RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
    END IF;
  END IF;
  UPDATE public.room_members
    SET hand_raised_at = CASE WHEN _raised THEN now() ELSE NULL END
    WHERE room_id = _room AND user_id = _user AND status = 'approved';
END $$;

REVOKE EXECUTE ON FUNCTION public.send_message(uuid, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.delete_message(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.enter_room(text, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.set_room_settings(uuid, jsonb) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.set_room_access_code(uuid, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.set_member_role(uuid, uuid, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.set_member_perms(uuid, uuid, jsonb) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.set_member_status(uuid, uuid, text) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.set_hand(uuid, uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.send_message(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_message(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enter_room(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_room_settings(uuid, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_room_access_code(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_member_role(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_member_perms(uuid, uuid, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_member_status(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_hand(uuid, uuid, boolean) TO authenticated, service_role;

-- Drawing writes: same conflict rule as before, now checked against each member's permissions.
CREATE OR REPLACE FUNCTION public.save_elements(_page_id uuid, _elements jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _room uuid;
  _uid uuid := auth.uid();
  _n integer;
  _role text;
  _status text;
  _p jsonb;
  _active boolean;
  _tools boolean;
  _bad integer;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT room_id INTO _room FROM public.room_pages
    WHERE id = _page_id AND deleted_at IS NULL;
  IF _room IS NULL THEN
    RAISE EXCEPTION 'page_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT role, status, perms INTO _role, _status, _p FROM public.room_members
    WHERE room_id = _room AND user_id = _uid;
  IF _role IS NULL OR _status <> 'approved' THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(_elements) <> 'array' OR jsonb_array_length(_elements) > 2000 THEN
    RAISE EXCEPTION 'invalid_elements' USING ERRCODE = '22023';
  END IF;

  IF _role NOT IN ('owner','host','cohost') THEN
    SELECT session_active, tools_enabled INTO _active, _tools FROM public.rooms WHERE id = _room;
    IF _role <> 'participant' OR NOT _active OR NOT _tools
       OR NOT coalesce((_p->>'tools')::boolean, true) THEN
      RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
    END IF;
    -- Count the changes that would be applied but that this member may not make.
    SELECT count(*) INTO _bad
    FROM (
      SELECT
        CASE e->>'type' WHEN 'freedraw' THEN 'draw' WHEN 'text' THEN 'text'
                        WHEN 'image' THEN 'files' ELSE 'shapes' END AS kind,
        coalesce((e->>'isDeleted')::boolean, false) AS deleted,
        pe.element_id IS NOT NULL AS existing,
        pe.created_by = _uid AS own,
        coalesce((pe.data->>'isDeleted')::boolean, false) AS was_deleted
      FROM jsonb_array_elements(_elements) e
      LEFT JOIN public.page_elements pe
        ON pe.page_id = _page_id AND pe.element_id = e->>'id'
      WHERE jsonb_typeof(e) = 'object'
        AND char_length(coalesce(e->>'id', '')) BETWEEN 1 AND 100
        AND (e->>'version') ~ '^[0-9]{1,9}$'
        AND jsonb_typeof(coalesce(e->'isDeleted', 'false'::jsonb)) = 'boolean'
        AND (pe.element_id IS NULL
             OR pe.version < (e->>'version')::integer
             OR (pe.version = (e->>'version')::integer
                 AND pe.version_nonce > coalesce((e->>'versionNonce')::bigint, 0)))
    ) x
    WHERE NOT (
      CASE
        WHEN NOT x.existing THEN coalesce((_p->>x.kind)::boolean, true)
        WHEN NOT x.own AND NOT coalesce((_p->>'edit_all')::boolean, true) THEN false
        WHEN x.deleted AND NOT x.was_deleted THEN coalesce((_p->>'erase')::boolean, true)
        ELSE coalesce((_p->>'modify')::boolean, true)
             OR (x.own AND coalesce((_p->>x.kind)::boolean, true))
      END
    );
    IF _bad > 0 THEN
      RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
    END IF;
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
    AND jsonb_typeof(coalesce(e->'isDeleted', 'false'::jsonb)) = 'boolean'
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

ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE public.room_messages;

-- Live channel (cursors, presence, host view): topics are room:<room_id>:live and room:<room_id>:host.
CREATE OR REPLACE FUNCTION public.can_use_room_topic(_topic text, _send boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT split_part(_topic, ':', 1) = 'room' AND EXISTS (
    SELECT 1 FROM public.room_members m
    WHERE m.room_id = public.try_uuid(split_part(_topic, ':', 2))
      AND m.user_id = auth.uid() AND m.status = 'approved'
      AND (NOT _send OR split_part(_topic, ':', 3) = 'live'
           OR m.role IN ('owner','host','cohost'))
  )
$$;
REVOKE EXECUTE ON FUNCTION public.can_use_room_topic(text, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_use_room_topic(text, boolean) TO authenticated, service_role;

CREATE POLICY "Room members receive room live events" ON realtime.messages
  FOR SELECT TO authenticated
  USING (public.can_use_room_topic((select realtime.topic()), false));
CREATE POLICY "Room members send room live events" ON realtime.messages
  FOR INSERT TO authenticated
  WITH CHECK (public.can_use_room_topic((select realtime.topic()), true));