# Grupos privados de estudo — Web
## Implantação
Aplique em homologação `drizzle/migrations/0036_private_study_groups.sql` após a migração 0034 dos kits. A migração não depende da 0035, nem reintroduz PDFs. Depois publique a versão Web correspondente. Não execute em produção antes do aceite. Não há alteração no Android.
## Funcionamento
Comunidade > Grupos privados. Crie um grupo, gere convite por link e aprove a solicitação; apenas membros ativos acessam mensagens e materiais. O proprietário pode delegar administração, remover membros, revogar convites e transferir a propriedade. Há respostas, busca, menções sugeridas, mensagens fixadas e galeria de materiais.
Questões públicas, questões próprias, resumos, baralhos e kits podem ser enviados pelo seletor do chat ou pela ação de compartilhamento. O conteúdo compartilhado não é publicado na Comunidade. São copiados apenas os materiais escolhidos, sem tentativas ou progresso; a importação individual depende de autorização do autor. A cópia importada permanece no acervo pessoal. Imagens de resumos e baralhos usam o mecanismo de captura de mídia existente, sem expor URLs assinadas. Questões com URLs privadas/assinadas não suportadas devem ser corrigidas antes de compartilhar. O chat recebe atualizações enquanto aberto, com consulta periódica de contingência.
## Aceite com duas contas de teste
- Criar grupo, convidar segunda conta, testar acesso negado antes da aprovação e após remoção.
- Enviar mensagens, responder, fixar/desafixar, buscar, testar revogação de convite e troca de administrador.
- Compartilhar cada tipo de material com e sem permissão de cópia, incluindo imagens, máscaras e setas. Validar importação no acervo correto, sem publicar na comunidade e sem duplicar ao repetir a operação.
- Verificar acesso direto às RPCs com usuário estranho, pendente, removido e anônimo.
- Testar responsividade, atualização de mensagens entre contas e retorno pelo convite após autenticação.
## Reversão
Se necessário, reverta a interface antes de qualquer remoção de banco; preserve os dados dos grupos. Não apague tabelas ou conteúdo dos usuários para reverter uma publicação.
