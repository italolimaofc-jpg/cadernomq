# Histórico compartilhado com o Caderno Mobile

Base Web em `3a3b938b10a78966f5d5d63fd8ad2671e242a2e5`. O app está em `italolimaofc-jpg/caderno-mobile`, branch `fix/expo-sync-comentarios-capas`. A mudança cobre questões fechadas e certo ou errado. Discursivas e sequências V/F mantêm o fluxo atual.

## Contrato em revisão

O arquivo [tentativas.sql](tentativas.sql) é uma proposta única para os dois clientes, fora das migrações automáticas. Não aplicar a cópia do app e a do site em sequência. Se uma versão preliminar de seis parâmetros já tiver sido instalada em algum ambiente, revisar a substituição antes de aplicar. Uma segunda sobrecarga com argumentos opcionais tornaria o contrato ambíguo.

O servidor confere o usuário autenticado, o acesso à questão e a alternativa. Um recibo por usuário e evento identifica reenvios. Na mesma transação, a função serializa a leitura e atualização por usuário, banco e questão. No Meu Banco, atualiza questions.attempt.hist e o espelho em user_answers. No Banco Público, atualiza user_answers.detail.hist. A janela das últimas 50 entradas segue pushHist. Uma tentativa atrasada entra em ordem cronológica sem trocar um resultado mais recente. O tempo e o limite de revisão enviados pela Web são opcionais. O Expo continua enviando seis argumentos.

Após a confirmação pelo UUID do evento, a Web relê a tentativa. Em caso de falha da RPC, não tenta o caminho de duas gravações. As abas já abertas não recebem notificações em tempo real. Para consultar alterações externas, reabrir o banco ou recarregar a página.

## Isolamento

1. Usar apenas um projeto Supabase de homologação separado, com as tabelas e políticas de acesso da Web. Revisar o SQL, as permissões e a retenção dos recibos. Não executar em produção.
2. Apontar VITE_SUPABASE_URL para https://&lt;ref&gt;.supabase.co e configurar VITE_SUPABASE_PUBLISHABLE_KEY, VITE_SUPABASE_PROJECT_ID e as variáveis de servidor para o mesmo projeto do Expo. Usar somente chaves públicas no cliente.
3. Definir VITE_HML_PROJECT_REF com a mesma referência de EXPO_PUBLIC_HML_PROJECT_REF. Essa configuração isolada bloqueia o registro das questões compartilhadas até a aprovação da RPC.
4. Só após a validação do contrato nesse ambiente, definir VITE_HML_RPC_VALIDADA e EXPO_PUBLIC_HML_RPC_VALIDADA com a referência exata do projeto HML. A Web sem as duas variáveis VITE_HML mantém o fluxo anterior. O envio de tentativas do Expo segue bloqueado fora da homologação.

A proposta não foi aplicada. As alterações desta branch não foram testadas. Permanecem pendentes a validação com duas contas reais de teste, a concorrência com resets, os reenvios e a conferência do histórico entre Web e Android.
