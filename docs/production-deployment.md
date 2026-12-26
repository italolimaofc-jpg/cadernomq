# Versão publicada e sincronização do Caderno

## Referência de produção

- Site: imagem Docker `caderno-site:monitor-rede-20261226`.
- Identificador da imagem: `sha256:b9263dd25522a877661af5526da22ba2c1110ec1539dd85674a633fe549d75b4`.
- Banco: migrações de produção até `0073_catalog_media_cursors.sql`.
- Notificações: a implementação publicada usa `0060_group_push_notifications.sql`. A proposta anterior `0059_study_group_push.sql` permanece no histórico Git, mas não deve ser executada junto com a implementação de produção.
- APK nativo distribuído: Caderno 1.0.14, versionCode 15 (repositório caderno-mobile).

## Regra de publicação

Toda alteração publicada deve corresponder a um commit verificável da main. Parta da versão em produção, revise e teste em cópia isolada, integre sem force-push, publique exatamente o código associado ao commit, registre a revisão e confirme as rotas e a versão pública. Se a publicação falhar, preserve a versão anterior e documente a divergência antes de tentar novamente.

Nunca incluir senhas, tokens privados, certificados, arquivos de assinatura, configurações locais com segredos, backups, dados do banco ou arquivos de usuários nos commits. Use variáveis de ambiente e configuração privada do servidor. O banco e mídias dos usuários não fazem parte do repositório.
