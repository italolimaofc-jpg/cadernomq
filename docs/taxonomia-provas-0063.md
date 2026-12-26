# Taxonomia das provas — migração 0063

## Contrato
Banco Público apenas. A instituição fica separada da modalidade. Campos novos:
- modalidade: acesso_direto, r_mais, revalida, graduacao, titulo_especialista ou NULL (não identificada).
- especialidade_prova e subtipo_prova: apenas R+; subtipo pre_requisito, ano_adicional ou area_atuacao.
- instituicao_original: rótulo da procedência, preservado inclusive em edição/ano inseridos no rótulo.

O importador público aceita estas chaves e valida valores explícitos. O trigger normaliza rótulos legados inequívocos. UFPE, ENARE e demais instituições sem modalidade não são classificados automaticamente. O rótulo ambíguo Revalida / Residência permanece não identificado. Não alterar enunciado, alternativas, resposta, comentários, imagens, tags, área, assunto, IDs ou tentativas.

Filtro JSON p_filters.modalidade é uma lista de tokens OR: r_mais (pai), r_mais:Cardiologia (especialidade exata), nao_identificada (NULL), demais valores canônicos. R+ pai e filhos não se acumulam na UI. get_public_filter_meta mantém shape existente e adiciona kind modalidade (valor de filtro), especialidade_prova (parent=r_mais). RPCs de página, navegação e simulado continuam com assinaturas existentes. public_catalog_version acrescenta taxonomia:1 sem trocar geração/revisão/delta; gatilho existente registra IDs modificados no delta. APK anterior ignora atributos novos; a versão nova hidrata metadados quando detectar a capacidade.

## Publicação (não realizada)
1. Verificar versão atual do site e APK; preservar imagem web/proxy e metadados do APK.
2. Fazer backup de produção verificável antes de executar SQL: dump protegido do PostgreSQL ou snapshot equivalente; export adicional somente dos IDs/inst/banca/ano originais e contagens por tipo. Não registrar nem enviar dados de conta. Confirmar restauração em ambiente separado.
3. Aplicar 0063 em transação única num período de baixa atividade; não executar em paralelo com importação de questões. Monitorar lock (backfill de aproximadamente 11,9 mil linhas), catálogo e índice, sem alterar RLS. Confrontar contagens por modalidade, variantes SES/PSU, rótulos R+, Revalida/FEBRASGO, nulos e integridade dos IDs/facetas/questões.
4. Validar consultas autenticadas, RPCs e sincronização do app antigo; depois publicar a web compilada para Linux e APK atualizado. Sem necessidade de SQL adicional para o app antigo.
5. Em falha antes de COMMIT, rollback transacional. Após COMMIT, para regressão visual, reverta apenas imagem web/APK anterior, preservando as colunas aditivas. Uma reversão integral da taxonomia exige restauração a partir do backup pré-migração em ambiente separado e revisão de alterações posteriores; não apagar campos espontaneamente. Não usar TRUNCATE nem editar questões após backup sem plano compensatório.

## Testes
PGlite (PostgreSQL isolado): normalização de rótulos auditados, nulos, R+ pai/filho, facetas, versão/sync, paginação/navegação/simulado e aplicação repetida. Componentes reais React: filtro Modalidade com R+, seleção e JSON. Sem acesso de escrita ao DB de produção.