# Importação JSON no Banco Público: consulta por candidatos

- O índice de 160 caracteres usa um prefixo alfanumérico, sem acentos e sem distinção entre maiúsculas/minúsculas, apenas para selecionar **candidatos** pelo enunciado. O navegador ainda confere o fingerprint existente: enunciado, alternativas (na mesma ordem) e resposta. Prefixo vazio ou repetido é pesquisado; não há mudança na definição de repetida.
- A prévia lê comentários, imagens e demais campos apenas das versões salvas correspondentes. A confirmação consulta novamente as identidades das novas questões, sem baixar comentários e imagens. As substituições seguem usando o ID existente; a escolha em lote, a revisão individual e o destino Meu Banco não mudam.
- No Banco Público, a atualização da lista ocorre uma vez após a tentativa se houve tentativa de gravação, mesmo se parte de um lote foi gravada antes de um erro. A API de inserção, os grupos de 100, as validações, permissões e triggers de gravação não foram alterados.
- Duas importações simultâneas não se tornam transacionais por essa mudança: a conferência já existente protege o reenvio depois de falha parcial, mas não fecha a janela de corrida entre a consulta e a inserção concorrente. Não foi criada uma restrição única que pudesse conflitar com duplicatas históricas.

## Aplicação e retorno

Revisar e aplicar somente `0028_public_json_import_candidates.sql` no ambiente aprovado. A migração cria uma extensão de consulta (função e índice), não altera as linhas de questões nem o esquema de escrita. O índice não concorrente usa bloqueio de escrita durante sua criação; confirmar o tempo em HML antes de produção. O caminho anterior é usado se a RPC estiver ausente do cache do PostgREST; falhas de acesso e de rede não são confundidas com ausência de duplicatas. Não executar uma fila ampla de migrações em produção sem revisar o histórico da base.

Reversão preferida: voltar o frontend. A migração é compatível com o frontend antigo. Para remover os objetos posteriormente, em migração revisada, remover primeiro a RPC e o índice e por último a função auxiliar, sem mexer nas questões ou nos históricos.

## Validação de HML

1. Comparar as duas versões com o compilado de 325 questões e com um lote com imagens, V/F, discursivas, gabarito em branco e tags. Medir tempo até a prévia e da confirmação até a lista atualizada, além de requisições e bytes.
2. Verificar a mesma ordem das versões, escolha individual e em lote, manter versão do banco, e IDs, histórico e contagem após substituição.
3. Simular falha parcial e reenvio. Verificar o que está persistido, atualização única da lista e ausência de segunda cópia das novas já gravadas. Repetir com perfil sem permissão de escrita.

### Resultado local (sem tráfego contra produção)

Na simulação com o compilado de 325 itens e 9.499 linhas em PostgreSQL isolado
(PGlite), o filtro antigo e o novo acharam os mesmos 143 IDs de versões salvas.
Da prévia até a reconferência, houve 48 → 2 consultas para os campos de
identidade, transferindo 9.593.814 → 163.857 bytes serializados sem compressão.
Não estão incluídas nessa conta as leituras de detalhes, as gravações e a
atualização da lista. O plano para uma chave seletiva usou o índice.
Os números variam com a proporção de correspondências e não são um tempo medido
no site publicado.
