# Importação incremental de baralhos grandes

O importador normal de JSON, ZIP pequeno e APKG pequeno continua disponível. O fluxo de arquivos grandes usa um Worker com leitura por intervalos do ZIP, e pede confirmação antes de qualquer gravação.

- Limite físico e lógico de 4 GiB por arquivo compactado, incluindo ZIP64. Diretório central limitado a 64 MiB e 200 mil entradas; validação dos caminhos, tamanhos, métodos e CRC32.
- APKG: até 250 mil cartões e coleção SQLite descompactada de até 256 MiB; tipos de notas, subbaralhos, cloze, imagens compatíveis e etiquetas mantidos. Não são executados scripts de modelos Anki. Audio, vídeo, modelos interativos, imagens com formatos/dimensões incompatíveis ou ausentes são registrados como ignorados, sem modificar o arquivo original.
- ZIP: até 500 mil cartões no manifesto (até 64 MiB), sem anexos anotados de setas/máscaras. Imagens PNG/JPEG/WebP.
- Leitura de um lote por vez, até 100 cartões no APKG e 150 no ZIP, cota de referência/imagens, máximo individual de 10 MiB por imagem e 20 MiB por cartão. As imagens não são armazenadas na memória de todo o catálogo. Um LRU de até 8 MiB (estimativa conservadora de dois bytes por code unit) e 256 imagens já verificadas pode reutilizar a decodificação entre lotes, sem alterar a contagem de mídia por lote.
- Gravações privadas são seriadas e limitadas a 50 cartões ou ~4 MiB de payload por chamada (cartão individual grande pode exceder a meta, até 28 MiB). IDs determinísticos por conta, arquivo, destino e conteúdo, inserção com conflito ignorado e confirmação por leitura. A RPC SECURITY INVOKER caderno_import_flashcards_batch confirma todos os IDs do proprietário e destino numa transação; o fluxo antigo de inserção e leitura é usado apenas se a função ainda não existir. Erros de resultado incerto mantêm o checkpoint e os mesmos IDs. Progresso e revisões existentes não são sobrescritos. Nenhum dado é enviado antes de escolher o destino/vínculo e confirmar.
- O checkpoint guarda apenas metadados locais por conta e fingerprint do diretório central ZIP. Ao selecionar o mesmo arquivo, a leitura reencontra o último lote confirmado (sem regravação); as tentativas cujo retorno foi incerto podem ser repetidas com os mesmos IDs. Arquivo original, permissões e banco público não são alterados.
- Em pausa ou término, o catálogo é atualizado sem carregar as imagens de todos os cartões. O app Android não recebe os limites web até concluir a adaptação de SQLite nativo, extração e sincronização por blocos e homologação de memória.

## Homologação reproduzível

`vitest run src/test/large-zip.test.ts src/test/large-anki.test.ts src/test/large-flashcard-import.test.ts src/test/large-deck-importer-ui.test.tsx`

O teste opcional `CADERNO_LARGE_ANKI_TEST_FILE` recebe um APKG local de 60.674 cartões. `CADERNO_LARGE_ANKI_TEST_REPORT` define uma saída de relatório opcional. Execute somente em ambiente com acesso autorizado ao arquivo. Esse teste sem gravação mede leitura em intervalos, CRC, número de cartões resultantes e memória; decodificação de pixels deve ser confirmada no navegador real. Em testes de regressão padrão, não há acesso ao arquivo local.

O fluxo grande não importa o histórico de estudo do Anki nem executa HTML ativo. Cartões não suportados persistem no arquivo original.
## Vínculos automáticos do Anki

APKGs pequenos e grandes oferecem classificação automática pelo caminho do subbaralho e tags. O catálogo utilizado é o canônico ativo (/api/catalogo/v2). As regras aceitam correspondências exatas, aliases aprovados e poucos sinônimos clínicos explicitamente escopados; subtemas podem usar assunto canônico exato da pasta-pai quando seguro. Uma classificação ambígua não cria rótulos: preserva uma área inequívoca com “Sem assunto”, ou “Sem vínculo”. URLs em tags são ignoradas como evidência. O nome do subbaralho, as tags e o conteúdo do cartão permanecem intactos. O usuário pode optar por vínculo manual. Em baralhos existentes, somente os novos cartões recebem a classificação; o vínculo e o histórico do destino não são alterados.

A classificação é guardada como parte das opções do trabalho incremental; seu catálogo efetivo é verificado na retomada. Se a taxonomia mudar, o usuário pode autorizar seguir com o catálogo atualizado, sem modificar lotes já confirmados. Os IDs de gravação derivam do material original, não da classificação, evitando duplicatas em retomadas. O relatório local de vínculos para revisão contém apenas o nome dos subbaralhos, área/assunto proposto e quantidade de cartões. Nenhum assunto ou área é criado no banco.
