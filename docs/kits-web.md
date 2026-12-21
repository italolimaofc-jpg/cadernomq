# Kits de estudo — Caderno Web
## Escopo
- Área de Estudo mantém as rotas existentes e lista kits próprios/importados em seção abaixo do acervo. A montagem usa referências ordenadas; excluir kit não exclui materiais.
- O autor escolhe uma edição não listada por link ou listada na Comunidade. Publicar outra edição ou retirar a publicação desativa o link anterior. Entrar na conta é necessário para acessar a prévia e importar.
- A edição guarda somente os campos compartilháveis. Questões públicas continuam referências, e um resumo ou baralho copiado aparece também no assunto de destino. Se uma questão não estiver mais disponível, o usuário é avisado e os demais itens são importados.
- Cópias são privadas. Uma nova edição não sobrescreve cópias anteriores. Uma confirmação perdida pode ser repetida com o mesmo identificador; o banco retorna o mesmo resultado. A reimportação padrão abre o kit existente.
- Baralhos mantêm fotos incorporadas, posições, setas e máscaras, mas começam sem revisões. Resumos não incluem destaques do autor. Imagens de resumos em URLs públicas HTTPS estáveis ficam como referências; links de mídia assinados, privados ou incompatíveis impedem publicar. Sem chamadas de rede no servidor para URLs de terceiros.
- Limites iniciais: 200 referências e 35 MiB por edição. Arquivos, questões do Meu Banco, edição colaborativa e Android nativo ficam fora.
## Estudar dentro de um kit
- A página do kit tem abas Resumos, Flashcards e Questões e um único seletor de assunto formado apenas pelos materiais do kit. Links de estudo e o botão de retorno do baralho preservam a aba e o assunto. Materiais antigos sem classificação ficam em Sem vínculo; questões continuam referências individuais do Banco Público.
- A mudança de navegação usa os dados da migração 0029, sem SQL adicional.
## Homologação (não aplicar automaticamente em produção)
1. Aplicar `drizzle/migrations/0029_study_kits.sql` em um banco de homologação com a estrutura atual. Se for pelo editor, executar o arquivo inteiro em uma transação (`BEGIN` / `COMMIT`). Não executar as migrações-base novamente.
2. Na conta A, montar um kit com resumo de Pediatria, baralho de Neonatologia que tenha imagem e máscara, e três questões públicas. Salvar, reordenar, abrir os itens e verificar que o acervo privado não duplicou nenhum.
3. Compartilhar por link; entrar como B e confirmar que não está listado na Comunidade, mas a prévia abre pelo link. Publicar uma nova edição na Comunidade e verificar que o link anterior é retirado.
4. Como B, importar e conferir o assunto de cada item. Fazer uma segunda tentativa com a mesma edição: deve abrir o kit existente. Conferir que a máscara funciona sem herdar a fila de revisão. Testar cancelamento, assunto ausente, “Sem vínculo”, material excluído e retirada por A.
5. Conferir duas larguras (360 px e desktop), navegação por teclado, voltar/recarregar o link, e regressão das três abas já existentes da Comunidade.
## Reversão
Reverter o código para remover as entradas da interface. Manter as tabelas, recibos e cópias: não apagar materiais ou publicações do usuário como parte da reversão. Se houver necessidade de bloquear publicações sem retirar o recurso, decidir separadamente como tratar links já compartilhados.
