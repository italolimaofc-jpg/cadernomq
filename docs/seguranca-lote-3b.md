# Lote 3B — migração de imagens legadas sem perda de conteúdo

## Objetivo e limites
O lote 3A já protege novos uploads. Links assinados antigos continuam válidos enquanto o objeto original existir. O lote 3B prepara uma migração conservadora: copiar o objeto, comparar bytes (SHA-256), reescrever as referências exatas e preservar os originais. Não elimina ainda os antigos tokens.

Inventário de produção somente leitura (23/12/2026): 1.612 objetos em `question-images`, 902 com links reconhecidos, zero objetos ausentes. 628 elegíveis com dono coincidente e 274 vinculados a documentos de outras contas (250 em resumos, 13 flashcards, 9 questões privadas e 2 públicas). 710 sem referência reconhecida — podem ser utilizados por exportações ou compartilhamentos externos; não são automaticamente órfãos. Nenhuma referência foi alterada na auditoria.

## Entrega
- `0051_legacy_media_migration.sql`: inventário, reserva privada da cópia, commit transacional por imagem, registro de origem/destino confirmado. A aplicação da migração SQL sozinha **não** copia ou altera conteúdo.
- `scripts/migrate-legacy-media.mjs`: ferramenta de operação sem rota HTTP administrativa nova. Usa Storage API; baixa e verifica a imagem original, reserva o destino, envia sem sobrescrever, baixa a cópia, compara SHA-256 e relê o original, então chama a transação.
- Testes PostgreSQL (PGlite) e mocks da API de Storage.

O registro de destino impede que clientes emitam links antigos durante a cópia. O app continua vendo o mesmo arquivo, nas mesmas proporções. IDs de questões/resumos/baralhos, respostas, comentários, revisões, progressos, tags e permissões não são redefinidos; os triggers existentes de sincronização detectam as alterações de conteúdo normalmente. Os lotes ficam pequenos (máximo 25 objetos) para reduzir o impacto. Nenhuma mudança no APK é necessária para ler as URLs gerenciadas, mas versões antigas ainda podem gerar novos links legados — atualizar o app antes da etapa de retirada definitiva.

## Sequência de homologação
1. Integrar e aplicar a migração 0051 em HML. Usar somente dados sintéticos; testar com duas contas e objetos de PNG/JPEG/GIF/WebP válidos. Confirmar leitura, cópia, compartilhamento, edição, importação e exclusão lógica da última referência. Usar credenciais de HML, nunca a chave de serviço no navegador.
2. Inventário de produção em SQL Editor, após 0051, somente leitura:
   ```sql
   SELECT public.caderno_media_legacy_plan(
     'https://c--f47d6958-a163-43c9-a1f7-7b03874da753-prod.lovable.cloud'
   )->'counts' AS inventario;
   ```
3. A execução da cópia exige ambiente de operação seguro com Node, dependências do repositório e `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `LEGACY_MEDIA_ORIGIN` definidos pelas credenciais do projeto. A última variável é o origin exato dos links antigos (no principal, o origin acima). Não colar, imprimir, enviar por chat ou colocar a chave de serviço em arquivo público. Não usar VITE_* para a chave.
   ```sh
   umask 077
   node scripts/migrate-legacy-media.mjs --plan /diretorio-privado/inventario.json
   # após revisão e autorização operacional: piloto com até cinco arquivos
   node scripts/migrate-legacy-media.mjs --apply /diretorio-privado/inventario.json 5
   ```
   O manifesto contém apenas caminhos/IDs de registros, não bytes nem tokens, ainda assim é privado. Não commitar ou anexar publicamente. Não editar manualmente. Se interromper, reutilizar o mesmo manifesto; o destino e o checksum são persistidos antes de upload. Se o processo morrer com um .lock, só remover o lock após confirmar que nenhum executor está em curso. Se perder o manifesto, executar novo dry-run: reservas existentes preservam destino e hash. Não rodar múltiplos operadores simultaneamente.
4. Testar as cinco imagens no site e APK em seus respectivos materiais: exibição, zoom, modo offline após sincronização, importação/compartilhamento. Revisar integridade, evolução do catálogo e erros.
5. Continuar com lotes de até 25; repetir dry-run ao fim. Se uma referência mudou ou a API falhou, o lote para no item bloqueado. Não apagar nem sobrescrever o original ou a cópia. Replanejar e investigar em vez de forçar.
6. Separar os 274 casos envolvendo donos diferentes. Não criar permissões retrospectivas com base apenas no caminho. Verificar proveniência (fork/importação, publicação), validar que o acesso antigo era legítimo ou criar cópias independentes, mediante autorização. Tratar também referências não reconhecidas e links externos antes da limpeza.

## Proteções e reversão operacional
- A API de migração exige service_role. Funções auxiliares e manifesto ficam fora do alcance de anon/authenticated. O plano só retorna caminhos e IDs necessários ao operador. A transação confere dono e número de referências, bloqueia o registro, altera só campos rastreados, verifica que o novo vínculo está registrado e falha integralmente se houver divergência. Origem e destino precisam ser caminhos do mesmo proprietário e mesma extensão, MIME e tamanho. Conteúdo externo e campos desconhecidos bloqueiam o item; kits revogados não são reativados.
- O objeto antigo não é movido/deletado; o arquivo novo não é sobrescrito. A reserva continua privada mesmo em caso de falha. Se a cópia não for confirmada, nenhuma referência muda. Se o commit ocorreu mas a resposta se perdeu, a repetição do mesmo manifesto devolve o recibo idempotente.
- Depois de commit, confirmar a nova referência no aplicativo. Se necessário, restaurar a entrega da mídia usando os bytes do original retido e um novo destino gerenciado, com transação auditada; não fazer substituição massiva inversa sem rever edições posteriores. Não remover 0051, seu registro ou 0048 enquanto houver URLs gerenciadas: isso quebraria materiais. Não revogar a chave global do Storage para tentar corrigir links antigos.
- O inventário distingue originais migrados ainda retidos e contabiliza os que têm referências reconhecidas. **Zero referências reconhecidas não é autorização para apagar.** A futura remoção física dos originais requer outro passo explícito, com confirmação após piloto, análise de versões antigas/links externos e verificação das cópias. Usar Storage API, nunca DELETE em storage.objects. Os tokens legados só deixam de funcionar após a remoção/rotação física aprovada.

## Validação local
Teste da migração PostgreSQL em fixture derivada do lote 3A e simulação do Storage: bloqueio de usuário comum, inventário sem efeitos, caminhos não autorizados, reserva privada, igualdade dos bytes, retry, falha transacional, reescrita preservando campos, revogação após remoção do vínculo final. Nenhum teste de cópia real no Storage de produção foi realizado.
