# Capas de resumos — migração 0089

Aplicar somente após aprovação de publicação e backup. É aditiva: não reclassifica nenhuma
questão nem altera conteúdo, ID ou updated_at dos resumos. Nenhum backfill; capas sem metadados
são calculadas por FNV-1a do ID em web/mobile; 56 áreas catalogadas usam motivos temáticos,
áreas futuras/desconhecidas usam motivo neutro. A restauração grava a combinação automática e
limpa a referência à imagem, mantendo revisão monotônica para evitar gravação concorrente.

- Tabela summary_covers: metadados separados, leitura conforme política do resumo; RPC de
  alteração exclusivo ao proprietário, p_expected_revision compare-and-set, valida referência
  imutável no bucket summary-covers. Sem acesso anon. Imagem WebP 768×480 ≤300 KiB.
- Upload original preservado no aparelho: a miniatura recortada é nova, comprimida; nenhum
  Base64 em catálogo. O cliente tenta excluir a referência anterior após sucesso; não apaga
  caminho ainda referenciado. Um upload interrompido pode ficar órfão; manutenção futura deve
  remover exclusivamente objetos não referenciados mediante Storage API, nunca DELETE SQL
  direto sobre objetos reais.
- Capas em kits próprios usam os IDs dos resumos; cópias importadas usam ID novo, logo a capa
  padrão calculada; visibilidade do original não é ampliada.
- Cliente anterior ignora tabela nova sem perder funcionalidade. Cliente novo antes da migração
  mostra capa padrão e não oferece edição caso metadados não possam ser lidos.
- Rollback de aplicativo: restaurar site/APK anterior; manter tabela/bucket para preservar
  escolhas já gravadas. A alteração aditiva não interfere clientes antigos. Caso a migração
  ainda não tenha sido usada, rollback estrutural pode ser testado somente em homologação:
  retirar as três policies de storage, função, tabela e bucket vazio. Nunca remover bucket
  preenchido ou imagens sem backup/exportação e aprovação específica.
- Testes isolados PGlite incluem acesso proprietário/terceiro/anônimo, publicação/revogação
  da capa, concorrência otimista, cascata e conteúdo preservado. O Storage API binário precisa
  de smoke próprio em homologação real antes da publicação.
