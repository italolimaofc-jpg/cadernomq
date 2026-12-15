# Google no navegador do sistema

## Resultado para o cliente gerenciado

O Lovable documenta [retornos por esquema próprio](https://docs.lovable.dev/features/authentication-redirect-urls#add-an-address-outside-lovable). O retorno dedicado que o beta poderia registrar no fluxo gerenciado seria `com.cadernomq.app.beta://auth/google`, em **More → Users → Settings → Advanced → Redirect URLs**. Esse endereço é um retorno ao app. O callback Google usado pelo site permanece `https://oauth.lovable.app/callback`.

Apenas autorizar esse retorno não demonstra PKCE entre o Android e o Supabase. No Caderno publicado foram observados estes resultados, sem autenticar uma conta:

- `/~oauth/initiate` encaminha o pedido ao Lovable e mantém o callback Google do site. O broker envia um desafio próprio ao Google, diferente do desafio do Android. A tentativa com um desafio e um método PKCE inválidos no pedido do app também chegou à autorização Google. O PKCE observado nesse trecho liga Google ao broker.
- O beta dedicado ainda recebe `redirect_uri is not allowed`. Com o retorno web já permitido, a implementação atual do site recebe uma sessão e entrega `access_token` e `refresh_token` ao aplicativo Capacitor. Ela não expõe um contrato documentado de código Supabase trocável pelo verificador do Android.
- A rota padrão de PKCE do Supabase, `/auth/v1/authorize`, recusou Google com `Unsupported provider: missing OAuth secret`, mesmo usando o retorno web vigente. O servidor OAuth 2.1 do projeto também informou `feature_disabled` em sua descoberta pública. Ativá-lo exigiria uma configuração separada. [Servidor OAuth no Lovable](https://docs.lovable.dev/features/authentication-sessions#let-other-apps-connect-on-behalf-of-your-users)

A alternativa abaixo exercita o fluxo padrão do Supabase com um cliente próprio. O manifesto desse build só aceita o retorno dedicado à homologação. A autenticação gerenciada e os callbacks publicados não são modificados.

## Configuração isolada

Para usar o APK configurável e os dados sintéticos, siga o [passo a passo do kit](pkce-setup/PASSO-A-PASSO.md). As opções abaixo também permitem compilar um APK já vinculado a um projeto de teste.

1. Use um projeto Supabase de homologação com o esquema e as políticas de leitura do Caderno. Use contas e registros de teste, com um caderno e um baralho de nomes distintos vinculados à mesma conta. A conexão Supabase usada na verificação não listou um projeto acessível de homologação. O projeto Lovable **Triagem caderno** não tem banco Cloud habilitado.
2. No projeto Google Cloud de teste, use um cliente OAuth **Web application**. Em **Authorized redirect URIs**, autorize `https://<ref-homologacao>.supabase.co/auth/v1/callback`. Em **Supabase → Authentication → Providers → Google**, configure o ID e o segredo próprios de homologação. O segredo fica no painel. Se o consentimento estiver em modo de teste, adicione a conta de teste. [Configuração Google do Supabase](https://supabase.com/docs/guides/auth/social-login/auth-google)
3. Em **Supabase → Authentication → URL Configuration → Redirect URLs**, autorize estas duas URLs exatas para o teste. Use a URL Web como **Site URL** somente no projeto de homologação.

   - `com.cadernomq.app.beta.hml://auth/google`
   - `http://127.0.0.1:8765/pkce-web.html`

   O Android guarda o verificador e o estado, envia apenas o desafio S256, confere o estado no fragmento do retorno e troca o código em `/auth/v1/token?grant_type=pkce`. O retorno com tokens é recusado. O fragmento é preservado na rota PKCE do GoTrue e excluído da comparação com a allowlist. [Fluxo PKCE do Supabase](https://supabase.com/docs/guides/auth/sessions/pkce-flow)

4. Compile a variante privada a partir de `android-native/`. A chave abaixo é a chave pública do projeto de homologação. O build usa o pacote `com.cadernomq.app.beta.hml`, separado do beta de produção. O ID do cliente Google Web e o segredo são configurados no Supabase, fora do APK.

   ```sh
   CADERNO_PKCE_STAGE_PUBLISHABLE_KEY=sb_publishable_CHAVE_PUBLICA      ./gradlew :app:assembleDebug -PcadernoPkceStageProjectRef=REFERENCIA_HOMOLOGACAO
   ```

## Comparar Web e Android em homologação

1. Sirva esta pasta localmente com `python3 -m http.server 8765 --bind 127.0.0.1 --directory android-native/test-environment` a partir da raiz. Abra `http://127.0.0.1:8765/pkce-web.html`. O comparador usa o cliente JavaScript Supabase 2.118.0 e faz consultas de leitura.
2. Entre com uma conta Google conhecida de homologação. Em **Ler UUID, cadernos e baralhos**, registre localmente o UUID e os IDs e nomes dos registros de teste. Se a conta já existia em homologação, compare com seu UUID anterior.
3. Instale o APK no aparelho e escolha a mesma conta em **Entrar com Google pelo navegador**. Confirme a volta ao app, o UUID em **Mais → Minha conta** e a presença do caderno e do baralho. Compare com a lista Web. Depois de sair, entre de novo na Web e confira os mesmos dados.
4. Confirme que o callback foi completado com um código de uso único, que um retorno com estado divergente ou contendo tokens é recusado, e que a leitura de cadernos e baralhos segue sob o UUID autenticado.

Este teste compara duas sessões no mesmo projeto de **homologação**. Ele não transfere usuários ou registros de produção para o projeto de teste. A aceitação com o UUID e o conteúdo já existentes no site publicado requer um teste separado no mesmo backend de produção, depois de uma configuração aprovada e de acesso à conta Google de teste.

## Verificações locais

- O build isolado foi compilado com referência e chave fictícias para verificar o pacote, o manifesto e a separação do backend. Use a referência e a chave públicas reais de homologação antes de instalar para OAuth.
- Os testes de contrato simulam sessões Web e Android com o mesmo UUID e conferem os mesmos IDs de caderno e baralho.
- Um GoTrue local enviou um código via confirmação por e-mail para validar a allowlist exata e a troca Supabase. O retorno preservou o estado, trouxe só o código, rejeitou o verificador incorreto e o replay e manteve o UUID na troca válida. Esse teste não usa o Google real.
