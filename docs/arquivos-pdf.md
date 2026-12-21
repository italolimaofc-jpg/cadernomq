# PDFs privados no Caderno Web

No site: **Área de Estudo → Área → Assunto → Arquivos → Adicionar PDF**. Um arquivo de até 20 MiB por envio. No assunto aberto, o vínculo é automático; **Arquivos da área** reúne os PDFs daquela área. **Todos os arquivos** na galeria continua acessível e permite enviar sem vínculo ou escolher um assunto. O leitor usa o visualizador PDF já existente, renderiza uma página por vez, permite ir a uma página ou ajustar o zoom e salva a última página. PDFs protegidos por senha ou danificados podem não abrir. Não inclui marcações, OCR, compartilhamento ou app Android.

## Implantação e verificação

1. Em HML, confirme o Supabase Storage disponível e que o limite global permite 20 MiB. Aplique `drizzle/migrations/0031_study_pdfs.sql` inteiro, uma vez. O bucket deve ficar privado. Não altere políticas de outros buckets.
2. Com a conta A, abra a biblioteca, envie um PDF curto, tente um arquivo de outro tipo, abra o leitor, vá à página 2, recarregue e confirme que a página foi salva. Confira em largura de celular.
3. Com a conta B, confirme biblioteca vazia e que não consegue listar, abrir ou excluir o arquivo de A. Não crie links públicos nem envie documentos reais para a homologação.
4. Simule uma interrupção de envio. O registro fica pendente, e **Concluir envio** permite tentar de novo com o mesmo arquivo. A confirmação no banco é idempotente. A remoção confirmada pela interface chama a API de Storage antes de apagar os metadados.
5. Só depois do aceite, aplique a mesma migração no banco do site e publique a Web. Não é necessário gerar APK. Sem a migração, a aba mostra que o armazenamento ainda não está ativo e não habilita uploads.

## Privacidade e operação

O binário fica em um bucket exclusivo e privado, separado dos metadados. O aplicativo baixa com o JWT da sessão, não usa URL aberta ou assinada, nem grava os bytes em cache persistente do Caderno. Apenas o dono pode enviar, baixar ou remover. Filtros são aplicados por conta e RLS também impede acessar arquivos de outra sessão. A leitura não executa links nem formulários do PDF. Limites de Storage e tráfego continuam sendo os do projeto.

Para desativar, reverta primeiro a versão do site; preserve a tabela, políticas e arquivos. Não apague metadados do Storage diretamente em SQL: os binários devem ser removidos pela API de Storage se houver intenção explícita de excluir. Limpeza de arquivos de uma conta removida fora do Caderno deve ser efetuada pelo administrador via Storage, sem torná-los públicos.
