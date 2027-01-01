# Minhas áreas — versão 0095

- A tela raiz de Área de Estudos utiliza cinco fileiras; áreas desconhecidas permanecem em Outras áreas. A mesma classificação visual nos dois clientes não altera nenhuma classificação de questão, resumo ou flashcard.
- 56 áreas conhecidas usam a arte 01 da própria coleção como padrão; as 560 capas existentes estão disponíveis em ambas plataformas. O fluxo antigo de ícones é independente. Uma preferência de capa não altera ícones, materiais ou IDs.
- Os dados ficam em `public.study_area_covers` (PK `user_id,area_key`); leitura somente do dono, alteração exclusiva via RPC `study_area_cover_save`. A revisão começa em 1. A troca concorrente devolve PT409, inclusive gravação inicial. A restauração do padrão mantém a revisão e desfaz escolha cross-area e imagem.
- Favor não alterar os slugs nem o algoritmo compartilhado de chave. Nomes canônicos correspondem à galeria ignorando acentos/caixa. Nomes não canônicos ficam em outra seção, com chave escapada por pontos de código NFC, sem mesclar nomes similares; chave acima de 512 caracteres não permite personalização, mas o material permanece navegável.
- Fotos seguem a compressão WebP e o recorte 768×480 do editor de resumos, até 300 KiB. Upload imutável no bucket privado `study-area-covers` em `<uid>/<area_key>/<uuid>.webp`. A imagem referenciada não pode ser removida por Storage; após alteração, o cliente remove apenas imagem anterior não mais referenciada. O bucket de resumos permanece separado.

## Homologação

1. Executar TypeScript, testes focados e suíte integral no checkout. Testes focados: `study-area-covers-db.test.ts`, `study-catalog.test.tsx`, `summary-cover-gallery-ui.test.tsx`. Mobile: testes Bun, TypeScript native/web, APK assinado e fixture nativa/web. 
2. Criar uma instância isolada de PostgreSQL/PostgREST/Storage com a mesma configuração do ambiente alvo, dados sintéticos e duas contas de teste A/B. Não reutilizar tokens/contas de produção. Aplicar 0095 em transação somente nessa instância, confirmar NOTIFY/reload.
3. Usar Bearer da conta A (e apikey da HML, quando exigida) para GET `/rest/v1/study_area_covers?select=*` (vazio inicialmente). POST `/rest/v1/rpc/study_area_cover_save` JSON:
   ```json
   {"p_area_key":"pediatria","p_expected_revision":0,"p_design":2,"p_tone":1,"p_image_path":null,"p_cover_area":"cardiologia","p_cover_original":true}
   ```
   Esperado HTTP 200, dono A, chave pediatria, arte cardiologia, revision 1. Repetir exatamente deve dar HTTP 409/PT409 e preservar linha. Tentar INSERT/UPDATE direto sem RPC deve ser recusado.
4. Fazer GET como B; nenhuma linha de A (a própria preferência do B pode ser criada com revision 0). GET e RPC anon devem falhar. Tentar slug fora da galeria ou caminho de imagem de A em conta B deve ser recusado, sem efeitos colaterais.
5. Usar Storage REST autenticado para POST `/storage/v1/object/study-area-covers/<uid-A>/pediatria/<uuid>.webp` com Content-Type image/webp e arquivo de teste abaixo de 300 KiB. Assinar/salvar seu caminho com `p_expected_revision:1` e ler novamente, esperado revision 2. Confirmar leitura permitida apenas para A, B/anon não veem a imagem; alteração de MIME/dimensão/tamanho é validada também pelo fluxo de recorte dos clientes. Tentar caminho de especialidade diferente ou inexistente deve falhar. Tentar DELETE da imagem ativa deve falhar ou retornar nenhuma remoção, sem perda do objeto.
6. No web HML, abrir Área de Estudos raiz, selecionar outra área/arte, tom e salvar; verificar mesma escolha ao abrir no mobile HML autenticado na mesma conta. Alternar conta: escolha não vaza. Fazer upload, atualizar e restaurar; confirmação revision incrementada, sem imagens antigas referenciadas, ícones e dados intactos. Verificar busca por área/assunto, somente meus materiais (web), compacta, Ver todas, arraste/setas/toque, sem overflow e com esqueleto em carregamento. Mobile nativo preserva seu catálogo de materiais próprios, sem nova inclusão de temas de banco público.
7. Comparar contagens/hashes de tabelas protegidas (resumos, questões, flashcards, classificações e histórico) antes/depois, validar esquema/grants/lista de objetos. A migração não contém atualização/remoção de dados existentes.

## Reversão

A migração é aditiva. Reverter cliente web/mobile à versão anterior mantendo a tabela, função, bucket e as escolhas é preferido e não invalida clientes antigos. `drizzle/rollback/0095_study_area_covers.sql` só remove estrutura vazia em HML, após interromper clientes e Storage; aborta explicitamente se houver qualquer preferência ou imagem. Nunca apagar essas preferências/imagens após publicação. Fazer backup consistente e usar procedimento de release do servidor já estabelecido.
