# Segurança da mídia — lote 3, etapa A

## Correção para novos uploads
- Bucket de imagens continua privado. Novos uploads raster são registrados por RPC autenticada, com verificação do proprietário, caminho, existência e MIME.
- Site e app persistem só uma referência HTTPS opaca e revogável, não uma URL assinada do Storage. O endereço não revela caminho de armazenamento/conta. A rota fixa do Caderno confere as referências no banco e emite redirecionamento para uma URL assinada com validade de 120 segundos; não armazena nem registra tokens, recebe somente UUID, não recebe caminhos/URLs externos.
- A referência funciona para um portador do link enquanto existir material autorizado que a utilize. Isto preserva o compartilhamento e os APKs atuais, que renderizam imagens por HTTPS; **não é controle de leitura por sessão**. Uma URL assinada já emitida pode funcionar até expirar, e cópias offline/físicas já baixadas não podem ser recolhidas.
- Se a última referência legítima for removida, a próxima solicitação da referência recebe 404. Upload ainda não anexado tem até 24h de uso no rascunho; depois da primeira vinculação esse prazo não reabre ao remover. O acesso direto do usuário ao Storage para arquivos registrados é bloqueado: apenas o servidor emite credenciais. A política adicional também impede exclusão enquanto houver referência registrada. Arquivos fisicamente retidos serão tratados em limpeza auditada.
- Referências estrangeiras arbitrárias não prolongam o acesso. Cópias legítimas usam as RPCs existentes de baralhos, resumos, grupos e kits, com concessão de cópia depois da validação do material original. Revogar um kit não apaga a imagem de uma cópia já importada.
- Não há consulta de mídia durante a sincronização inicial; a resolução ocorre só ao carregar a imagem. O endereço estável permite o cache offline já usado pelo app. A imagem é servida no formato original.
- As políticas limitam novos arquivos a PNG/JPEG/WebP/GIF; SVG ou arquivos arbitrários não entram pelo upload.

## Ordem de implantação
1. Integrar PR web. Aplicar as migrações 0048, 0049 e 0050, nessa ordem, no banco do Caderno. Não publicar antes das três.
2. Publicar o site. Testar novo upload de questão, resumo e flashcard, compartilhamento e importação. Verificar revogação exclusivamente com mídia de teste descartável.
3. Integrar/gerar novo APK nativo. Versão antiga continua visualizando referências HTTPS, mas ainda emite URLs longas quando faz uploads; atualizar para a versão corrigida.
4. HML: a tabela privada caderno_media_internal.settings define a origem do próprio ambiente; em HML configure sua origem HTTPS antes de registrar imagens, nunca a origem de produção.

## Etapa B — legado
Nenhum objeto anterior, link antigo, imagem de questão, conteúdo importado ou histórico é alterado nestas migrações. A solução não pode revogar URL assinada pelo Storage antes de sua expiração simplesmente por editar o banco.
O inventário somente leitura em `docs/sql/media-legacy-audit.sql` verifica referências reconhecíveis em questões, resumos, baralhos, edições de kits, grupos e outros textos. Em 23/12/2026 encontrou 1.612 objetos: 902 com referência reconhecida, 710 sem referência reconhecida (705 com mais de sete dias). **Não apagar por essa contagem:** referências externas ou formatos antigos podem não aparecer no inventário.

Para fechar o legado, primeiro executar migração auditável em lotes: copiar os objetos ainda utilizados a um novo caminho privado, registrar a nova referência, reescrever exclusivamente os endereços nas fontes persistidas/snapshots autorizados, verificar acesso e integridade (inclusive cópias e imagens públicas/offline) e só depois, com aprovação explícita, remover os caminhos antigos pela API do Storage. Evitar DELETE direto em storage.objects. Exigir prova de ausência de referências antes de remover candidatos órfãos. Não há autorização de exclusão física nesta etapa.

As migrações 0048–0050 preservam os arquivos antigos deliberadamente. Uma URL antiga pode continuar válida até que o objeto antigo seja removido/rotacionado. Portanto, o aviso de URLs antigas não pode ser considerado totalmente encerrado ainda.
