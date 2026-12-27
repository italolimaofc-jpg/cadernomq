# Versão publicada e sincronização do Caderno

## Referência de produção

- Site: imagem Docker `caderno-site:discursivas-imagens-20261226`.
- Identificador da imagem: `sha256:562a85a17e754f8760a68d6a574f0e42b5f6fc2e2ea20b6049091c6a449ae11b`.
- Banco: migrações de produção até `0075_incidence_performance.sql`.
- Notificações: a implementação publicada usa `0060_group_push_notifications.sql`. A proposta anterior `0059_study_group_push.sql` permanece no histórico Git, mas não deve ser executada junto com a implementação de produção.
- APK nativo distribuído: Caderno 1.0.14, versionCode 15 (repositório caderno-mobile).

## Regra de publicação

Toda alteração publicada deve corresponder a um commit verificável da main. Parta da versão em produção, revise e teste em cópia isolada, integre sem force-push, publique exatamente o código associado ao commit, registre a revisão e confirme as rotas e a versão pública. Se a publicação falhar, preserve a versão anterior e documente a divergência antes de tentar novamente.

Nunca incluir senhas, tokens privados, certificados, arquivos de assinatura, configurações locais com segredos, backups, dados do banco ou arquivos de usuários nos commits. Use variáveis de ambiente e configuração privada do servidor. O banco e mídias dos usuários não fazem parte do repositório.

## Release 2026-12-26 - imagens nas discursivas
- Commit do codigo publicado: 2962ded8121c03004454b6b0fe3703a436cbb202. Sem migracao SQL ou mudancas no APK.
- Validacao: 50 testes do importador, TypeScript e build OK; arquivo real com 83 discursivas e 44 imagens preservadas. Suite geral 810/811; a falha private-answer-mirror ja existia na revisao anterior.
- Rollback: imagem anterior caderno-site:incidencia-otimizada-20261226 e copia do compose em discursivas-imagens-20261226/app-compose.before.yml. Rotas publicas e locais conferidas.
