-- 360° virtual tours (issue #71): rooms (scenes) of a rentable unit, linked by arrows.
CREATE TABLE IF NOT EXISTS public.unit_tours (
  unit_id uuid PRIMARY KEY REFERENCES public.rentable_units (unit_id) ON DELETE CASCADE,
  published_at timestamptz,
  start_scene_id uuid,
  published_by uuid REFERENCES public.users (user_id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tour_scenes (
  scene_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id uuid NOT NULL REFERENCES public.unit_tours (unit_id) ON DELETE CASCADE,
  media_id uuid NOT NULL REFERENCES public.media (media_id) ON DELETE CASCADE,
  name text NOT NULL,
  position smallint NOT NULL DEFAULT 0,
  -- Where the camera looks when the room opens, in radians.
  start_yaw real NOT NULL DEFAULT 0,
  -- Arrows to other rooms: [{ "to": scene_id, "yaw": radians, "pitch": radians }]
  links jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tour_scenes_unit_idx ON public.tour_scenes (unit_id, position);
