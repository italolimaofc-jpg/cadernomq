-- Substitua o valor abaixo pelo UUID mostrado na Web de teste após o primeiro
-- login Google. Execute somente no SQL Editor do projeto de teste.
begin;

do $$
declare
  test_user constant uuid := 'COLE_O_UUID_DO_USUARIO_DE_TESTE';
  notebook_id constant uuid := md5(test_user::text || '/pkce/notebook')::uuid;
  private_question_id constant uuid := md5(test_user::text || '/pkce/question')::uuid;
  deck_id constant uuid := md5(test_user::text || '/pkce/deck')::uuid;
begin
  if not exists (select 1 from auth.users where id = test_user) then
    raise exception 'Entre na Web de teste com Google e informe o UUID do usuário desse projeto.';
  end if;

  insert into public.question_notebooks (id, user_id, name)
    values (notebook_id, test_user, 'Caderno PKCE de teste') on conflict (id) do nothing;

  insert into public.questions (id, user_id, statement, options, answer, explanation)
    values (
      private_question_id, test_user, 'Quantos lados tem um quadrado?',
      '[{"letter":"A","text":"Três"},{"letter":"B","text":"Quatro"}]',
      'B', 'Um quadrado tem quatro lados iguais.'
    ) on conflict (id) do nothing;

  insert into public.question_notebook_items (id, user_id, notebook_id, private_question_id)
    values (md5(test_user::text || '/pkce/item')::uuid, test_user, notebook_id, private_question_id)
    on conflict (id) do nothing;

  insert into public.flashcard_decks (id, user_id, name, description)
    values (deck_id, test_user, 'Baralho PKCE de teste', 'Um cartão sintético da homologação.')
    on conflict (id) do nothing;

  insert into public.flashcards (id, user_id, deck_id, front, back)
    values (md5(test_user::text || '/pkce/card')::uuid, test_user, deck_id, 'Quanto é 2 × 3?', '6')
    on conflict (id) do nothing;
end $$;

commit;
