# Execução automatizada temporária — mídia legada
O piloto de cinco imagens foi confirmado no site e no app. Mais 25 foram migradas por operação manual com conferência de tamanho e ETag na origem/cópia e SHA-256 da entrega publicada. Total inicial: 30 de 628, todos os originais retidos. O executor evita manter o computador do proprietário ocupado.

## Implantação
1. Aplicar SQL 0052 depois de 0051. Essa migração não lê ou copia imagens automaticamente. Não cria rota utilizável sem job.
2. Publicar o código do servidor. A rota de manutenção aceita apenas POST, um token forte e expira após 4h. Não recebe caminhos, IDs, URL/tokens do Storage ou ações do cliente. Uma única imagem é concedida por vez conforme a fila privada. A chave de serviço é a já provisionada no servidor, nunca entregue ao operador.
3. Validar que POST sem token e com token aleatório retorna 404; não deve consultar/transmitir mídia.
4. Gerar um token aleatório de 32 bytes (64 caracteres hex) em ambiente operacional privado. Guardar temporariamente em memória/arquivo com permissão restrita; não versionar, enviar em chat nem logar. Calcular SHA-256 dos caracteres hex, não dos bytes decodificados. No SQL Editor de administrador apenas (não chamar via API pública):
   ```sql
   SELECT caderno_media_internal.start_legacy_job(
     'https://c--f47d6958-a163-43c9-a1f7-7b03874da753-prod.lovable.cloud',
     'HASH_SHA256_DO_TOKEN_EM_HEX',
     598
   );
   ```
   Confira o count; se houver alterações concorrentes use o limite aprovado; não inclui os 274 casos de outras contas nem objetos sem referências. Garante que só um job esteja ativo.
5. Definir as variáveis de processo `CADERNO_MIGRATION_TOKEN` (token bruto da etapa 4, apenas ambiente privado), `CADERNO_SITE_ORIGIN` (https://cadernomq.lovable.app). Rodar:
   ```sh
   node scripts/run-legacy-media-job.mjs 25
   ```
   Processa até 25 arquivos sequencialmente. Cada item valida a assinatura raster, persiste o SHA, reserva o destino privado, copia sem sobrescrever, baixa a cópia e compara SHA-256, baixa o original novamente, chama a transação 0051 e exige recibo/referência confirmados. Nenhuma exclusão. Se timeout de rede, verifique status e aguarde lease de 2 minutos antes de tentar a mesma operação; não iniciar outros jobs em paralelo. O script não imprime caminhos, conteúdo, tokens ou IDs de conta.
6. Ao fim de cada 25, confirme recibos e entrega por SHA-256 com o novo caminho gerenciado. Se uma falha ocorrer, pare: o job pausa e mantém o original. Não forçar nem pular. Repetir até concluído. O token já não concede trabalho ao fim ou expiração. Remover a rota após a operação; manter os recibos e as estruturas de mídia gerenciada.
7. Consultas de status (só no SQL Editor):
   ```sql
   SELECT j.state, j.expires_at,
     count(*) FILTER (WHERE i.state='done') AS concluidos,
     count(*) FILTER (WHERE i.state='blocked') AS bloqueados,
     count(*) FILTER (WHERE i.state IN ('pending','running')) AS restantes
   FROM caderno_media_internal.legacy_jobs j
   LEFT JOIN caderno_media_internal.legacy_job_items i ON i.job_id=j.id
   GROUP BY j.id ORDER BY j.created_at DESC;
   ```
   Uma interrupção imediata para novos itens pode ser feita parando o cliente. O item em voo pode terminar. Se necessário pausar/cancelar pelo SQL Editor, selecionar o ID exato da operação e mudar o estado só após conferir o item em execução. Nenhum original será apagado em qualquer etapa. O token não autoriza seleção manual de caminhos.
