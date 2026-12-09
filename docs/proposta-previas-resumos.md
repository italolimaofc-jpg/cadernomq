# Proposta de armazenamento das prévias dos resumos

A fase 2 funciona com o esquema atual. A listagem consulta metadados sob RLS e pede prévias em lotes de até 25 IDs. A função de aplicação lê os corpos daquele lote pela API de dados e devolve somente o trecho sanitizado de até 160 caracteres. Na Comunidade, a primeira busca por texto pode ler, no servidor, os corpos de todos os candidatos públicos do tema para aplicar a mesma busca literal por título e trecho que já existia. O navegador reaproveita os trechos por conta, visibilidade e versão do resumo.

Uma mudança de banco separada pode eliminar essa leitura. Armazenar `excerpt` na própria linha, sob as mesmas políticas de acesso, permitiria selecionar metadados e trecho juntos. A gravação deve atualizar `content` e `excerpt` na mesma transação e reaproveitar a implementação de `summaryExcerpt` para Markdown legado, HTML, entidades e sanitização. A cópia deve herdar o trecho junto com o conteúdo. O preenchimento dos resumos existentes deve ocorrer em lotes e tratar edições concorrentes por `updated_at`. Durante a transição, linhas sem trecho continuam usando a função de aplicação.

Se o volume justificar a busca no banco, propor uma consulta sob RLS com área e assunto opcionais e comparação literal sem distinção entre maiúsculas e minúsculas sobre título e trecho. A ordenação deve continuar alfabética na Área de Estudo e decrescente por data na Comunidade, com ID como desempate. Validar a equivalência com HTML, Markdown, espaços, acentos e pontuação antes de trocar a leitura.

Esta proposta requer aprovação para implementar e aplicar qualquer alteração de esquema.
