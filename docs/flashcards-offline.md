# Flashcards offline

Com internet, abra um baralho da sua conta e toque em **Baixar para offline**. A aba **Flashcards** mostra as cópias do aparelho em **Baralhos baixados**. Se estiver sem internet, abra **Mais → Flashcards**. A navegação do Caderno permanece disponível e as demais áreas indicam que precisam de internet.

A revisão aceita imagens na frente e no verso, mais de uma figura por baralho e setas e máscaras independentes. **Só imagem** alterna a visibilidade das marcações. O modo offline permite avaliar cartões. Ao voltar ao Caderno online, as avaliações entram no histórico e na agenda da mesma conta.

## Download e atualização

O formato do IndexedDB foi preservado. A revisão resolve as referências de `card.image` e de `groupSources` no mapa `deck.images`, inclusive nas cópias da versão anterior. Um download só substitui a cópia depois que cada imagem local decodifica. Se houver erro, o Caderno identifica o cartão ou a figura e permite tentar novamente. Remover uma cópia mantém as avaliações pendentes.

- Erros HTTP, formatos incompatíveis, limites de tamanho e imagens corrompidas geram mensagens distintas.
- O navegador pode informar falha de rede e CORS da mesma forma para o JavaScript. Para confirmar CORS, examine o erro de rede nas ferramentas do navegador e a política de origem do servidor da imagem.
- Quando o navegador emite uma violação CSP para o download ou a prévia, a mensagem identifica `connect-src` ou `img-src`. A entrada estática inclui permissão para imagens locais `data:`.

O service worker guarda apenas a entrada pública e os recursos da interface offline. A ativação da nova versão remove o cache estático anterior e mantém o IndexedDB. A conta ativa é identificada pelo login do Caderno. A RPC existente `sync_offline_flashcard_review` confirma cada UUID antes da remoção da fila. Um evento reapresentado com o mesmo UUID tem um único registro no servidor.

## Validação antes da distribuição

1. Use duas contas de teste e um banco isolado com a migração `0026_offline_flashcard_reviews.sql`. Baixe um baralho de texto com imagens dos dois lados e outro com mais de uma figura, setas e máscaras.
2. Ative o modo avião, encerre o navegador ou a PWA e reabra pelo início. Abra Caderno ou Painel e confirme o aviso. Em **Mais → Flashcards**, decodifique as imagens, alterne **Só imagem**, revele máscaras fora de ordem e avalie.
3. Reconecte e volte à interface online. Confirme um registro por UUID. Repita perdendo a primeira confirmação após a gravação e confira a retirada da fila somente depois da confirmação seguinte.
4. Repita com um perfil que instalou o service worker anterior e guardou baralhos e avaliações. Confirme que a atualização troca os recursos da interface e conserva os registros. Saia da conta, entre na segunda e verifique a lista online e offline.
5. Execute o roteiro no APK separadamente. Instale a compilação de teste do Android com assinatura de depuração. A entrada offline é empacotada no APK e servida na mesma origem HTTPS da interface online. Isso conserva o IndexedDB do WebView. Uma atualização do site não instala essa entrada no APK anterior.
