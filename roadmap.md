# Versão para celular
- [ ] Editor rico de resumos: formatação acadêmica, imagens por upload/colar/arrastar, leitura HTML e Markdown segura e salvamento automático serializado; validação essencial.
- [x] Lote 4: índices, filtros e paginação remotos de 25 questões; sorteio de simulados no banco; revisão paginada e estatísticas agregadas sem carregar o banco inteiro; contadores de questões nos filtros do Banco Público (Área, Assunto por área, Instituição e Ano); testes e validação autenticada.
- [x] Área de Estudo privada: galeria de áreas → assuntos → resumos, flashcards e questões; rotas próprias e links anteriores preservados. Sem mudanças na Comunidade ou no esquema do banco.
- [x] Vínculos de resumos e baralhos selecionados pelo catálogo do Banco Público e Meu Banco, com edição e confirmação explícita para materiais sem vínculo.
- [x] Ícones temáticos para áreas e assuntos, com personalização por conta no navegador.
- [ ] Lote 5: Área de Estudo e Comunidade (Tríade Resumo + Flashcards + Questões por assunto, editor de resumos, resumos públicos e cópia para a própria conta).
- [x] Lote 3: chaves próprias na extração, geração e Aprofundar; proteção de créditos para administradores, registro de uso e limite atômico de 300 chamadas por administrador em 24 horas. Geração real como administrador e configurações mobile verificadas; testes de permissões, limite e isolamento de chaves passaram.
- [ ] Lote 3, validação externa: extração real com chave própria depende de uma chave válida do usuário; não foi solicitada nem substituída por chave compartilhada. Validação da conta comum no navegador não realizada porque a criação da conta de teste foi recusada; regras verificadas em testes PostgreSQL.
- [x] Lote 1: largura mobile, cabeçalho compacto, navegação fixa e embaralhamento nos dois bancos; seis testes passaram e navegação autenticada validada em 360px. Áreas seguras físicas dependem de aparelho.
- [x] Preparar configuração conectada ao site publicado e ao mesmo Lovable Cloud.
- [x] Gerar projetos Android e iOS com ícones e tela de abertura.
- [x] Integrar vibração, áreas seguras e botão Voltar; 8 testes passaram, validação nativa depende de aparelhos.
- [x] Verificar navegação web autenticada e Flashcards no celular: sem erros de execução nem rolagem horizontal; conta de teste sem baralhos, gravação e sincronização nativas ainda não verificadas.
- [ ] Gerar instaladores assinados e testar em aparelhos: exige Android SDK/JDK, macOS/Xcode e credenciais de assinatura.
- [ ] Validar login Google no aparelho: o provedor pode rejeitar WebView; liberar distribuição apenas após validação ou integração dedicada com navegador do sistema.

## Kits de estudo na Web

- Vínculos privados abaixo da galeria da Área de Estudo: criação, ordem, leitura e remoção sem duplicar acervo.
- Dentro do kit: abas Resumos, Flashcards e Questões; um seletor de assunto filtra só seus materiais e preserva a seleção no retorno do baralho.
- Publicação por edição na Comunidade ou por link, com prévia, importação idempotente e vínculo por material (recibos e isolamento de conta).
- Para homologar: executar a migração SQL 0029 no ambiente de teste, validar importação com duas contas e conferir navegação em 360 px. Não publicar sem essa etapa.
- Fora da primeira versão: Android, anexos e Meu Banco, edição coletiva e atualização automática de cópias. Resumos podem manter referências HTTPS públicas e estáveis. Links de mídia protegidos e formatos incompatíveis bloqueiam a publicação; nenhuma URL privada é copiada. A edição congela o conteúdo e os vínculos, mas não os bytes de uma URL pública remota.

## Arquivos privados na Área de Estudo (site)

- **Primeira etapa:** enviar PDFs privados com vínculo opcional, abrir no leitor e retomar na última página. Roteiro em `docs/arquivos-pdf.md`.
- **Depois:** destaques, notas e atalhos para resumos e flashcards; recortes e integração com o app em uma etapa separada.


## Comentários pessoais nos resumos
- [x] Web: comentar trecho selecionado, editar/excluir, buscar em painel retrátil e retornar ao trecho; criar flashcard da seleção.
- [x] Migração 0038: anotações privadas vinculadas ao resumo próprio, RLS e âncora textual com contexto; versões publicadas e cópias não incluem comentários. Trechos removidos ou ambíguos permanecem como anotação sem vínculo.
- [ ] Homologação com duas contas e publicação após aplicar a migração; implementação nativa posterior usando o mesmo banco.

## Grupos públicos, competição e perfil (em implementação)
- [x] Galeria de grupos públicos e privados, entrada direta e preservação de convites privados.
- [x] Competição opcional por grupo; metas diárias por área/assunto, ranking semanal/mensal/geral e pontuação registrada no servidor por itens únicos.
- [x] Nome de exibição e foto de perfil, reaproveitados na Comunidade e nos grupos.
- [ ] Aplicar 0042_study_group_competitions.sql antes de publicar o site; homologar com múltiplas contas.
- [ ] Adaptar a UI móvel após homologação do site, mantendo a mesma base de dados.

## Navegação Web direta
- [x] Cabeçalho desktop com Painel, Banco Público, Meu Banco, Comunidade e Área de Estudo em um clique.
- [x] Site mobile conserva barra inferior com os mesmos cinco destinos; menu lateral no topo reúne todos os atalhos, inclusive criar/importar, estudo e conta.
- [x] Drawer acessível com foco restaurado, fechamento por Escape/clique externo e abertura de 280 ms respeitando movimento reduzido. Sem alteração no app nativo ou banco de dados.

- Comunidade (web): caixa de entrada de grupos em lista ordenada por atividade, busca e não lidas; painel de conversa lado a lado no desktop e abertura individual no mobile. Fotos de grupos opcionais na criação e edição por administradores, com Storage privado e acesso autorizado pela participação/visibilidade. Material compartilhado, convites, metas e classificação preservados. Migração 0043 é necessária para fotos e prévias das mensagens; os campos existentes das RPCs permanecem compatíveis com o app.

- Competições: duas metas diárias automáticas comuns aos membros de cada grupo (questões e flashcards), sorteio no servidor, bônus e progresso individuais; substitui criação manual. Migração 0044.
