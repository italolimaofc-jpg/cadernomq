# Colaboração temporária com IA — piloto

## Fluxo
1. Entre como administrador e abra **Colaboração com IA** pelo menu.
2. Escolha um nome para a IA, a área do catálogo, de 1 a 50 questões e validade de 1 a 24 horas.
3. Copie o link individual no momento da criação. O código aleatório de 256 bits aparece uma única vez e não é armazenado em texto no banco. O fragmento da URL é removido ao abrir o portal. Não compartilhe o link fora do colaborador escolhido.
4. No portal, baixe ou copie as questões JSON e as instruções para a IA. O piloto usa apenas questões objetivas sem explicação e sem imagens. É possível devolver partes do lote ou a lista inteira.
5. Envie o array JSON com o ID e explicação. Cada comentário deve incluir **Resumo do conteúdo** (seis parágrafos em linhas separadas), **Resolução**, **Pontos-chave para prova** e **Fontes consultadas**; **Atenção** quando necessário. A análise científica ainda exige revisão humana. Para corrigir o gabarito, a IA pode propor uma letra distinta e fornecer justificativa. A resposta não é alterada até o administrador aprovar explicitamente a proposta.
6. No histórico, revogue entradas para impedir novos envios, examine comentários e propostas ou reverta um lote. A reversão protege alterações posteriores verificando a versão da questão, e devolve o número de conflitos sem sobrescrevê-los.

## API
O navegador usa somente as RPCs de colaboração com o token temporário. Não é preciso compartilhar uma sessão do administrador, senha do PostgreSQL, chave de serviço ou acesso SSH.

- `POST /rest/v1/rpc/ai_collab_read`: JSON `{"p_token":"<código temporário>"}`.
- `POST /rest/v1/rpc/ai_collab_submit`: JSON contendo `p_token` e `p_items` (array). Cada objeto aceita exclusivamente `id`, `explicacao`, e opcionalmente `resposta_proposta` e `justificativa`. Autenticação padrão do gateway com chave pública do site; nenhuma chave privilegiada.
- Erros de estrutura ou IDs fora da reserva rejeitam todo o lote. Reenvio idêntico não duplica gravação. Prazo, escopo e concorrência checados pelo PostgreSQL, não pelo navegador.

## Segurança e operações
A migração `0065_ai_collaboration.sql` cria esquema privado sem privilégios dos clientes e funções SECURITY DEFINER com search_path fechado e parâmetros estritos. A reserva é única para cada questão; expiração libera reservas na próxima alocação. Uma impressão digital da linha impede sobrescrita quando a questão muda. Somente explicação é gravada automaticamente; aprovações de gabarito e reversões exigem administradores, com histórico de antes/depois. Não há exclusão de questão pelo colaborador. As funções de atualização acionam os mecanismos existentes de revisão do catálogo. A migração é aditiva; antes de aplicar em produção, verificar backup e executar teste piloto.
