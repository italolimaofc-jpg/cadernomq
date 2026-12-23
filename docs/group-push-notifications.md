# Notificações de mensagens de grupos (Caderno Mobile)
Base Web: 0396c022d85023387fe6d56bbafc9f120d5bfe7b.
A migração 0059 é **aditiva**. Não modifica os registros de questões, tentativas,
progresso ou mensagens. O envio externo começa desabilitado.

## Contrato e comportamento
- study_group_list acrescenta muted_until apenas à própria associação ativa.
- study_group_set_mute aceita off, 8h, 7d, forever; o servidor calcula o vencimento.
- study_group_push_register vincula um token Expo a uma instalação aleatória
  e à sessão auth atual, retorna se o envio está habilitado.
- study_group_push_unregister atua somente na instalação da conta e sessão atuais.
- A inserção da mensagem enfileira avisos para membros ativos com dispositivo
  registrado, exceto remetente e silenciados. O worker revalida sessão, membro,
  silêncio e se a mensagem já foi lida antes de enviar. As mensagens não lidas
  continuam sendo contadas independentemente de notificações.
- Notificações incluem texto genérico; não enviam enunciado, conteúdo da conversa,
  nome, título do grupo ou autor ao Expo. O toque abre somente a conversa
  identificada e a conta destinatária; o backend continua autorizando a leitura.
- Enquanto a própria conversa está aberta, não exibe banner redundante.
- A fila envia em lotes de até 100, a cada 10 segundos, revê tickets/recibos do
  Expo e remove tokens DeviceNotRegistered. Rejeições temporárias HTTP são
  repetidas até 3 tentativas. Timeout ambíguo não causa repetição automática
  de aviso possivelmente entregue. Entrega em segundo plano depende do SO, rede
  e FCM/APNs; não é garantia de notificação instantânea ou exatamente uma vez.
  Um aviso já entregue/enviado ao serviço externo não pode ser recolhido por
  silenciamento posterior. O worker omite mensagens lidas e antigas (>24h).

## Ativação em homologação, depois produção com aceite
1. Criar ligação do aplicativo Expo/EAS no projeto correto. No Firebase criar
   aplicativo Android com package **app.lovable.cadernomobile.txh42m** (ou o
   package HML separado). Configurar FCM v1; subir a chave de conta de serviço
   FCM somente em EAS Credentials, não em Git, código, SQL ou chat. Fornecer
   google-services.json como arquivo de configuração na build. Para iOS,
   configurar também APNs e a capability Push Notifications, usando credenciais
   do projeto e bundle identifier correspondentes.
2. No build do app, CADERNO_EAS_PROJECT_ID pode receber o UUID do projeto Expo
   (também é lido da configuração EAS existente); CADERNO_GOOGLE_SERVICES_JSON
   deve apontar para o arquivo google-services.json de configuração do Firebase.
   Use ambientes/credenciais distintos para produção e HML; não reutilize o
   arquivo do package de produção na variante HML/diagnóstico. A exportação
   JavaScript não substitui uma nova build nativa com essas credenciais.
3. Aplicar 0059 no **backend de homologação** seguindo o fluxo de migrações do
   repositório. Não aplicar por consulta avulsa no banco de produção. Verificar
   que pg_net/pg_cron podem ser habilitados na hospedagem; se indisponíveis,
   substituir apenas o scheduler/worker por um serviço autenticado de servidor.
4. Recomendado: ativar segurança de envio Expo e guardar o access token no Vault
   como caderno_expo_push_access_token (nunca no cliente). O worker lê o segredo
   em tempo de envio; não concede acesso à tabela privada nem à fila HTTP aos
   usuários. Rodar docs/sql/group-push-enable.sql no ambiente homologado.
5. Instalar build em dois aparelhos físicos/teste. Abrir Conversas e conceder
   permissão. A enviar texto/material a grupo de B: B recebe aviso com app
   aberto fora do chat, em segundo plano e fechado; A não recebe. Tocar no aviso
   com app frio deve abrir grupo após restaurar a sessão. B silencia 8h, 7d e
   para sempre; novas mensagens não geram push e não lidas crescem; reativar
   volta a entregar. Testar troca de conta, logout, membro removido, solicitante
   pendente, dispositivo sem permissão, rede ruim e token inválido. Confirmar
   no banco apenas estado/códigos dos jobs, não tokens, conteúdo ou segredos.
6. Confirmar aceitação, publicar backend (migração + ativação) e gerar nova
   versão Android/iOS. Aplicar em produção apenas após autorização específica.
   Uma instalação antiga não recebe avisos sem a nova versão e registro.

## Reversão
Executar docs/sql/group-push-disable.sql para cancelar próximos envios
e desagendar o worker. Isso mantém usuários, mensagens, grupos e preferências.
O backend continua compatível com clientes antigos; a interface móvel oculta
a opção de silenciamento quando o campo não existe no servidor.

## Referências
- https://docs.expo.dev/push-notifications/push-notifications-setup/
- https://docs.expo.dev/push-notifications/fcm-credentials/
- https://docs.expo.dev/push-notifications/sending-notifications/
- https://supabase.com/docs/guides/database/extensions/pg_net
- https://supabase.com/docs/guides/cron/quickstart
