# Comentários pessoais nos resumos

## Implantação
Migração manual `drizzle/migrations/0038_summary_comments.sql` antes da publicação Web. Não requer bucket, segredo, IA ou alteração das tabelas de resumos/kits. O editor continua trabalhando somente com o HTML do resumo.

## Regras
- Há consulta apenas ao abrir um resumo da própria biblioteca (inclusive ao abrir pelo kit); a prévia de publicação e a comunidade não consultam nem copiam comentários.
- Notas são textuais, privadas; a RLS limita aos autores. Criação exige resumo próprio. Somente o corpo pode ser atualizado; compartilhamento e importação continuam trabalhando com os campos explícitos do resumo.
- As âncoras são citação exata, contexto esquerdo/direito e posição em UTF-16. O texto canônico concatena nós textuais do leitor sanitizado, excluindo botões/elementos decorativos. Repetições sem contexto inequívoco e trechos alterados ficam sem vínculo, nunca reescritos.
- Os grifos atuais permanecem temporários e não excluem as anotações. A marcação do comentário é uma sobreposição independente do HTML.
- Notas de um resumo excluído são removidas por FK; a exclusão do texto dentro de um resumo mantém as notas sem vínculo.
- Nenhuma consulta durante carregamento geral da Área de Estudo; aplicativo nativo será implementado separadamente.

## Homologação recomendada (duas contas)
1. Abra seu resumo privado e selecione um trecho entre texto normal e negrito. Comente, grife e crie um flashcard. Reabra após recarregar e confirme a nota.
2. Abra/feche o painel; busque uma nota, edite, retorne ao trecho e exclua outra nota. Repita em janela de 360 px, com teclado e tela cheia.
3. Edite o resumo antes da seleção, depois exclua a frase comentada; confirme realocação quando inequívoca e alerta de trecho não localizado.
4. Publique o resumo ou kit; importe como segunda conta. Confira que nenhuma anotação privada acompanha a publicação. Crie nota na cópia e confira isolamento.
5. Confirme visualização das imagens e tabelas, sumário, grifos temporários e compartilhamento nos grupos. Use ambiente de homologação.
