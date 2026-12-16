# Homologação local do Caderno Beta

O adaptador de homologação executa as migrações do Caderno em PGlite com duas contas sintéticas. O APK de teste local usa o pacote `com.cadernomq.app.beta.local` e não acessa os dados do site publicado.

## Iniciar

1. Use Node, uma cópia deste repositório com as dependências web e uma instalação de `@electric-sql/pglite`. A variável `CADERNO_TEST_DEPS` pode apontar para o diretório que contém a instalação já utilizada nos testes de flashcards.
2. A partir da raiz do repositório, execute `node android-native/test-environment/server.cjs .`. A API escuta em `127.0.0.1:4382`. O servidor mantém os dados em memória durante a sessão.
3. Em uma cópia local do site, configure `VITE_SUPABASE_URL` e `SUPABASE_URL` para `http://127.0.0.1:4382`. Configure `VITE_SUPABASE_PUBLISHABLE_KEY` e `SUPABASE_PUBLISHABLE_KEY` para `caderno-isolado-public`. Inicie a cópia com `vite --host 127.0.0.1 --port 4383 --strictPort`.
4. Compile o APK em `android-native/` com `./gradlew -PcadernoLocalStudyPort=4382 :app:testDebugUnitTest :app:assembleDebug` (JDK 17 ou superior, Android SDK 36). Execute `adb -s SERIAL reverse tcp:4382 tcp:4382` antes de instalar o APK debug. Entre com `autora@teste.local` ou `leitora@teste.local`, senha local `caderno-teste-06`. A variável `CADERNO_TEST_PASSWORD` permite trocar a senha ao iniciar o servidor.

## Validar

Na conta autora, responda a primeira questão de cada banco no Android. O adaptador devolve HTTP 503 após gravar a primeira submissão Android de cada banco. Use **Tentar enviar novamente**. O banco confirma o mesmo UUID e mantém uma tentativa por questão.

Baixe **Texto e imagens**, ative o modo avião e avalie um cartão. Feche e reabra o APK e confirme que a avaliação continua pendente. Reconecte e confira que o contador de pendências desaparece. O adaptador descarta também a primeira confirmação de revisão, depois de gravar. O app reenvia com o mesmo UUID e o histórico remoto mantém uma única linha para o evento.

Com Playwright instalado, `CADERNO_PLAYWRIGHT_ROOT` pode apontar para seu diretório. Rode `node android-native/test-environment/verify-web.cjs` depois das duas respostas no Android. O roteiro usa a interface do site para conferir as respostas e os indicadores de 7 dias, responde às duas segundas questões, repete a comparação e verifica o isolamento da segunda conta. A opção `empty` valida o site antes da primeira resposta.

O roteiro `node android-native/test-environment/verify-web.cjs refazer` verifica o botão **Refazer** do Banco Público. Use uma instância nova, pois o roteiro registra respostas nas duas contas. Ele verifica se a questão reabre e aceita outra resposta e se as respostas da outra questão e da outra conta continuam registradas.

Para fazer esse teste em paralelo com uma sessão em uso, defina `CADERNO_TEST_API_PORT` e `CADERNO_TEST_SITE_PORT` no servidor e no roteiro. Inicie uma segunda cópia do site na porta correspondente, apontando `VITE_SUPABASE_URL` e `SUPABASE_URL` para a nova porta da API. A sessão usada pelo APK continua nas portas padrão.
