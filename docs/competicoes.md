# Competições e perfis — implantação Web

Aplique `drizzle/migrations/0042_study_group_competitions.sql` **uma vez, integralmente**, no banco de homologação antes de publicar o código. Requer 0036–0041. A migração é transacional; grupos existentes são privados e competição permanece desativada até o dono optar por ativá-la. Não recria PDFs nem modifica materiais de estudo.

## Funcionalidades
- Comunidade > Grupos: galeria de grupos próprios e públicos. Entrada pública direta (limite 1.000), convite/aprovação privada preservados (limite 100). Remoção administrativa impede reentrada pública pelo usuário removido.
- Dono ativa/desativa competição em Gerenciar; administradores podem publicar até 10 metas por dia para hoje ou até 30 dias à frente. Desativar pausa a contagem e conserva histórico.
- Área/assunto exatos do catálogo; flashcards utilizam área e assunto do baralho, não o texto do cartão. Meta sem assunto abrange a área.
- 2 pontos por questão distinta respondida (pública ou privada própria), 1 por flashcard distinto revisado. Limites por participante/grupo/dia: 300 questões, 500 cartões. Uma meta recompensa uma única vez; cada participante recebe seu bônus ao atingir o alvo. Empates compartilham posição. Contagem no horário de Brasília, na data do recebimento pelo servidor; eventos de autenticação aceitos com timestamp de até 3 dias atrás não contam retroativamente para dias anteriores. Reenvios de um evento e repetições diárias não pontuam novamente.
- Placar por grupo, semana/mês/geral, acessível apenas por participantes ativos. Metas e placar não exigem leitura geral do banco público. Os registros de resolução e revisão do app também alimentam a competição quando chegam ao servidor; a interface Android é uma próxima etapa.
- Conta > Minha conta > Editar perfil: nome de exibição e imagem. Foto JPG/PNG/WebP de até 5 MB é convertida para JPEG quadrado de 256 px; o bucket de avatares é público intencionalmente, com gravação e exclusão restritas à pasta do usuário. Só o nome e avatar públicos aparecem nos materiais e grupos, nunca o e-mail.

## Homologação
1. Testar com duas contas distintas: criar grupo privado e público, entrar em público, comprovar que visitante não lê chat ou classificação; verificar convite/aprovação antiga.
2. Ativar competição, criar metas por área e assunto; responder duas questões distintas e repetir uma, revisar dois cartões e repetir um. Conferir base e bônus nas metas/classificação e ausência em outro grupo.
3. Desativar/reativar competição; confirmar histórico preservado. Conferir que membro não administrador não consegue publicar metas.
4. Editar nome e foto; verificar Conta, chat, autores de resumos/baralhos/kits/cadernos e ranking. Trocar e remover foto. Confirmar que uma conta não grava ou usa a foto de outra.
5. Validar em 360 px, 768 px e desktop; verificar ausência de scroll horizontal na página, abas funcionais, teclado, loading e estados vazios.

Sem execução desta migração no banco de produção nem publicação automática. Caso haja erro, a transação deve ser revertida integralmente e a causa identificada antes de reaplicar.

## Atualização 0044: metas automáticas
- Duas metas sorteadas uma vez por grupo e dia (Brasília), uma de questões e outra de flashcards; todos os integrantes recebem os mesmos objetivos e bônus, com progresso individual. Não há publicação manual.
- O catálogo de questões e baralhos públicos disponíveis é consultado uma vez ao dia; os baralhos importáveis compartilhados no próprio grupo também podem ser sorteados. Se não houver baralhos disponíveis, o tema de flashcards é sorteado do catálogo oficial e o estudante pode criar um baralho correspondente. A meta só fica sem área se o catálogo estiver vazio.
- Quantidades variam de 10 a 20, limitadas pelo material disponível quando pertinente; bônus de duas vezes o alvo de questões e uma vez o alvo de flashcards. Pontos normais e histórico anterior preservados.
- O primeiro registro de estudo ou acesso às metas/classificação gera as duas metas do dia em uma transação, sem agendamento externo. O sorteio estável protege a classificação contra duplicação e não usa dados privados de outros participantes.
- Aplique a migração 0044 completa antes de publicar o site. Ela interrompe com segurança se encontrar metas manuais atuais/futuras; metas históricas não são apagadas. A interface anterior não poderá criar novas metas manuais.
