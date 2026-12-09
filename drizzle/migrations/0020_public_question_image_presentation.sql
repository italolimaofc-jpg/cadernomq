-- Preserve the current admin-only INSERT/UPDATE policies.
-- Allow the owner to pre-create the matching column in the SQL editor while the migration runner is unavailable.
ALTER TABLE public.public_questions
  ADD COLUMN IF NOT EXISTS image_presentation jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT public_questions_image_presentation_object
    CHECK (jsonb_typeof(image_presentation) = 'object');
