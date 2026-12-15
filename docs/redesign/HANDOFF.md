# Continuidade do redesign

Branch redesign-site. Base main da6fce0. Último código verificado em 9d8cd84. A entrega é um PR em rascunho. Não fazer merge nem publicar sem autorização expressa.

- 0020b3e e 394e272 trouxeram sistema visual, navegação e Painel.
- 2b19b86 implementou filtros dos bancos e acesso ao PDF.
- 06ac0b9 integrou galeria, retomada de estudo e telas auxiliares.
- 94c8666 corrigiu tipagem estrita sem mudar configuração do compilador.
- 9d8cd84 separou apresentação nativa, revisou acessibilidade e adicionou testes.

Ver [resultados, capturas e limitações](PROGRESS.md). Para repetir a suíte sem banco, usar `npm test -- --exclude '**/*-db.test.*' --exclude '**/*migration*' --maxWorkers=3`. Conferir o conjunto de testes antes de qualquer execução futura.

## Pendências de aceite

1. Comparar cada rota do inventário com os guias nas seis larguras em ambiente de homologação com acesso autorizado e sem alterar produção. Verificar filtros, seleção, paginação, comentários, histórico e revisão.
2. Conferir o menu por perfil, o leitor de tela e o APK em dispositivo, incluindo a inicialização offline. O frontend compartilhado mantém risco residual de diferenças de layout.
3. Resolver lint antes do aceite. Não misturar uma reformatação integral do repositório com o redesign.

## Refinamento posterior

O PR #60 recebeu os ajustes de densidade, autenticação, temas e paginação descritos no [progresso](PROGRESS.md). A validação local de entrada e componentes inclui 430 px e os dois temas.
