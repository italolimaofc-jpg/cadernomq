# Flashcards offline

No Caderno conectado, abra um baralho da sua conta e toque em **Baixar para offline**. O app baixa os cartões e as imagens deste baralho neste aparelho. Em **Baralhos offline** é possível revisar texto, imagens e marcações, avaliar os cartões e remover a cópia local sem perder avaliações pendentes. Não há edição nem publicação offline. Evite baixar baralhos em aparelhos compartilhados.

A seção offline usa arquivos estáticos e IndexedDB. O service worker tenta a rede antes do fallback, exclusivamente na entrada do Caderno e nas rotas de flashcards. Não guarda HTML da sessão, tokens, respostas do Supabase ou dados de outras páginas. A sessão offline não equivale à autenticação no servidor. A sincronização confere novamente a conta e só retira a avaliação da fila após confirmação.

## Liberação

1. Aplicar `0026_offline_flashcard_reviews.sql` ao banco de teste antes de testar a sincronização. Uma avaliação que veio antes da última revisão online entra no histórico sem reverter a agenda mais nova. A mesma avaliação reenviada não é duplicada. Se o cartão for apagado online, a avaliação permanece na fila local.
2. Em Android com o APK, baixar um baralho de texto e outro com mais de uma imagem. Ativar o modo avião, fechar completamente, reabrir, revelar duas setas fora de ordem e avaliar. Testar em navegador móvel e WebView; não presumir que a abertura a frio em WebView funcione sem validar no aparelho.
3. Voltar a ficar online, abrir os Flashcards normais e verificar histórico e agenda. Repetir com troca de conta e conferir que não há dados de outro perfil na interface. Verificar cotas e ausência de rede durante um download.
4. Antes de publicar, aplicar a migração ao banco correto. Não reutilizar a versão do cache estático quando o visualizador mudar.
