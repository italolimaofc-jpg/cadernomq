-- Preserve the current admin-only INSERT/UPDATE policies.
ALTER TABLE public.public_questions
  ADD COLUMN image_presentation jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT public_questions_image_presentation_object
    CHECK (jsonb_typeof(image_presentation) = 'object');
