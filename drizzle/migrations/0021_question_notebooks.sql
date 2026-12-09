-- Também pode ser executada no Editor SQL antes da migração formal.
-- Uma instalação reconhecida é validada e mantida; objetos preexistentes
-- ou políticas divergentes fazem toda a operação falhar sem mudanças.
DO $caderno_0021$
DECLARE
  marker constant text := 'caderno:0021-question-notebooks:ff79e121190ff4e5cbbe06d830ebe7cfc47d9364';
  notebook_table regclass;
  item_table regclass;
  signatures constant text[] := ARRAY[
    'public.notebook_list(uuid)',
    'public.notebook_set_question(uuid,uuid,text,uuid,boolean)',
    'public.notebook_create(uuid,text,text,uuid)',
    'public.notebook_rename(uuid,uuid,text)',
    'public.notebook_delete(uuid,uuid)'
  ];
  signature text;
BEGIN
  PERFORM pg_advisory_xact_lock(214473, 21);
  notebook_table := to_regclass('public.question_notebooks');
  item_table := to_regclass('public.question_notebook_items');

  IF notebook_table IS NULL AND item_table IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM unnest(signatures) AS rpc(name)
      WHERE to_regprocedure(rpc.name) IS NOT NULL
    ) THEN
      RAISE EXCEPTION '0021: funções do Caderno já existem sem as tabelas. Nenhuma alteração foi aplicada.';
    END IF;
    CREATE TABLE public.question_notebooks (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
      name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 60),
      is_default boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (id, user_id),
      CHECK (is_default = (lower(name) = 'questões salvas'))
    );

    CREATE UNIQUE INDEX question_notebooks_one_default
      ON public.question_notebooks (user_id) WHERE is_default;
    CREATE UNIQUE INDEX question_notebooks_unique_name
      ON public.question_notebooks (user_id, lower(name));

    CREATE TABLE public.question_notebook_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      notebook_id uuid NOT NULL,
      user_id uuid NOT NULL DEFAULT auth.uid(),
      public_question_id uuid REFERENCES public.public_questions(id) ON DELETE CASCADE,
      private_question_id uuid REFERENCES public.questions(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY (notebook_id, user_id) REFERENCES public.question_notebooks(id, user_id) ON DELETE CASCADE,
      CHECK (num_nonnulls(public_question_id, private_question_id) = 1),
      UNIQUE (notebook_id, public_question_id),
      UNIQUE (notebook_id, private_question_id)
    );
    CREATE INDEX question_notebook_items_owner ON public.question_notebook_items (user_id, notebook_id);
    CREATE INDEX question_notebook_items_public ON public.question_notebook_items (public_question_id) WHERE public_question_id IS NOT NULL;
    CREATE INDEX question_notebook_items_private ON public.question_notebook_items (private_question_id) WHERE private_question_id IS NOT NULL;

    ALTER TABLE public.question_notebooks ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.question_notebook_items ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.question_notebooks, public.question_notebook_items FROM PUBLIC, anon, authenticated;
    GRANT SELECT, INSERT, DELETE ON public.question_notebooks, public.question_notebook_items TO authenticated;
    GRANT UPDATE (name) ON public.question_notebooks TO authenticated;
    GRANT ALL ON public.question_notebooks, public.question_notebook_items TO service_role;

    CREATE POLICY "read own notebooks" ON public.question_notebooks
      FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
    CREATE POLICY "create own notebooks" ON public.question_notebooks
      FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
    CREATE POLICY "rename own custom notebooks" ON public.question_notebooks
      FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid()) AND NOT is_default)
      WITH CHECK (user_id = (SELECT auth.uid()) AND NOT is_default);
    CREATE POLICY "delete own custom notebooks" ON public.question_notebooks
      FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()) AND NOT is_default);

    CREATE POLICY "read own notebook links" ON public.question_notebook_items
      FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
    CREATE POLICY "remove own notebook links" ON public.question_notebook_items
      FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));
    CREATE POLICY "save own visible questions" ON public.question_notebook_items
      FOR INSERT TO authenticated WITH CHECK (
        user_id = (SELECT auth.uid())
        AND (
          (private_question_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.questions q
            WHERE q.id = private_question_id AND q.user_id = (SELECT auth.uid())
          ))
          OR
          (public_question_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.public_questions q WHERE q.id = public_question_id
          ))
        )
      );

    CREATE FUNCTION public.notebook_list(p_user_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
    DECLARE
      result jsonb;
    BEGIN
      IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Conta inválida para carregar cadernos.';
      END IF;

      IF NOT EXISTS (SELECT 1 FROM public.question_notebooks n WHERE n.user_id = p_user_id AND n.is_default) THEN
        INSERT INTO public.question_notebooks (user_id, name, is_default) VALUES (p_user_id, 'Questões salvas', true)
        ON CONFLICT (user_id) WHERE is_default DO NOTHING;
      END IF;

      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', n.id, 'name', n.name, 'isDefault', n.is_default,
        'questions', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'bank', CASE WHEN i.public_question_id IS NOT NULL THEN 'public' ELSE 'private' END,
            'questionId', COALESCE(i.public_question_id, i.private_question_id)
          ) ORDER BY i.created_at, i.id)
          FROM public.question_notebook_items i WHERE i.user_id = p_user_id AND i.notebook_id = n.id
        ), '[]'::jsonb)
      ) ORDER BY n.is_default DESC, n.created_at, n.id), '[]'::jsonb)
      INTO result FROM public.question_notebooks n WHERE n.user_id = p_user_id;
      RETURN result;
    END;
    $$;

    CREATE FUNCTION public.notebook_set_question(
      p_user_id uuid, p_notebook_id uuid, p_bank text, p_question_id uuid, p_saved boolean
    ) RETURNS void
    LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
    BEGIN
      IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Conta inválida para atualizar cadernos.';
      END IF;
      IF p_bank IS NULL OR p_bank NOT IN ('public', 'private') OR p_question_id IS NULL OR p_saved IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Questão inválida.';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.question_notebooks n WHERE n.id = p_notebook_id AND n.user_id = p_user_id) THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Caderno indisponível.';
      END IF;

      IF p_saved THEN
        INSERT INTO public.question_notebook_items (notebook_id, user_id, public_question_id, private_question_id)
        VALUES (p_notebook_id, p_user_id,
           CASE WHEN p_bank = 'public' THEN p_question_id END,
           CASE WHEN p_bank = 'private' THEN p_question_id END)
        ON CONFLICT DO NOTHING;
      ELSE
        DELETE FROM public.question_notebook_items
        WHERE notebook_id = p_notebook_id AND user_id = p_user_id
        AND ((p_bank = 'public' AND public_question_id = p_question_id)
          OR (p_bank = 'private' AND private_question_id = p_question_id));
      END IF;
    END;
    $$;

    CREATE FUNCTION public.notebook_create(p_user_id uuid, p_name text, p_bank text DEFAULT NULL, p_question_id uuid DEFAULT NULL)
    RETURNS uuid
    LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
    DECLARE
      notebook_id uuid;
    BEGIN
      IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Conta inválida para criar cadernos.';
      END IF;

      INSERT INTO public.question_notebooks (user_id, name) VALUES (p_user_id, btrim(p_name))
      RETURNING id INTO notebook_id;
      IF p_bank IS NOT NULL OR p_question_id IS NOT NULL THEN
        PERFORM public.notebook_set_question(p_user_id, notebook_id, p_bank, p_question_id, true);
      END IF;
      RETURN notebook_id;
    END;
    $$;

    CREATE FUNCTION public.notebook_rename(p_user_id uuid, p_notebook_id uuid, p_name text)
    RETURNS void
    LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
    BEGIN
      IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Conta inválida para renomear cadernos.';
      END IF;
      UPDATE public.question_notebooks SET name = btrim(p_name)
      WHERE id = p_notebook_id AND user_id = p_user_id AND NOT is_default;
      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Caderno indisponível.';
      END IF;
    END;
    $$;

    CREATE FUNCTION public.notebook_delete(p_user_id uuid, p_notebook_id uuid)
    RETURNS void
    LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
    BEGIN
      IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Conta inválida para excluir cadernos.';
      END IF;
      DELETE FROM public.question_notebooks WHERE id = p_notebook_id AND user_id = p_user_id AND NOT is_default;
      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Caderno indisponível.';
      END IF;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.notebook_list(uuid), public.notebook_set_question(uuid, uuid, text, uuid, boolean),
      public.notebook_create(uuid, text, text, uuid), public.notebook_rename(uuid, uuid, text),
      public.notebook_delete(uuid, uuid) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.notebook_list(uuid), public.notebook_set_question(uuid, uuid, text, uuid, boolean),
      public.notebook_create(uuid, text, text, uuid), public.notebook_rename(uuid, uuid, text),
      public.notebook_delete(uuid, uuid) TO authenticated;

    COMMENT ON TABLE public.question_notebooks IS 'caderno:0021-question-notebooks:ff79e121190ff4e5cbbe06d830ebe7cfc47d9364';
    COMMENT ON TABLE public.question_notebook_items IS 'caderno:0021-question-notebooks:ff79e121190ff4e5cbbe06d830ebe7cfc47d9364';
    notebook_table := 'public.question_notebooks'::regclass;
    item_table := 'public.question_notebook_items'::regclass;
  ELSIF notebook_table IS NULL OR item_table IS NULL
     OR obj_description(notebook_table, 'pg_class') IS DISTINCT FROM marker
     OR obj_description(item_table, 'pg_class') IS DISTINCT FROM marker THEN
    RAISE EXCEPTION '0021: instalação parcial ou não reconhecida do Caderno. Nenhuma alteração foi aplicada.';
  END IF;

  IF (SELECT count(*) FROM pg_class WHERE oid IN (notebook_table, item_table) AND relrowsecurity) <> 2
     OR has_table_privilege('anon', notebook_table, 'SELECT')
     OR has_table_privilege('anon', item_table, 'SELECT')
     OR (SELECT count(*) FROM pg_policy WHERE polrelid = notebook_table) <> 4
     OR (SELECT count(*) FROM pg_policy WHERE polrelid = item_table) <> 3
     OR (SELECT count(*) FROM pg_policy WHERE polrelid = notebook_table
           AND polname IN ('read own notebooks', 'create own notebooks',
             'rename own custom notebooks', 'delete own custom notebooks')) <> 4
     OR (SELECT count(*) FROM pg_policy WHERE polrelid = item_table
           AND polname IN ('read own notebook links', 'remove own notebook links',
             'save own visible questions')) <> 3 THEN
    RAISE EXCEPTION '0021: as políticas esperadas do Caderno não estão ativas. Nenhuma alteração foi aplicada.';
  END IF;

  FOREACH signature IN ARRAY signatures LOOP
    IF to_regprocedure(signature) IS NULL
       OR NOT has_function_privilege('authenticated', to_regprocedure(signature), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(signature), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc WHERE oid = to_regprocedure(signature) AND prosecdef) THEN
      RAISE EXCEPTION '0021: função divergente: %. Nenhuma alteração foi aplicada.', signature;
    END IF;
  END LOOP;
END;
$caderno_0021$;
