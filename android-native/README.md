# Caderno Beta para Android

O módulo usa o mesmo projeto Supabase que o site. A tela de entrada oferece e-mail e senha e, quando configurado, **Entrar com Google** pelo Credential Manager. O app usa a conta retornada pelo Supabase para as consultas a Cadernos, Flashcards e Banco Público.

## Preparar o login Google para teste

1. No mesmo projeto Google Cloud, configure um cliente OAuth **Web application** e outro **Android**. Registre no cliente Android o pacote `com.cadernomq.app.beta` e o SHA-1 do certificado que assina o APK de teste. Use `./gradlew :app:signingReport` para conferir a assinatura local ou `apksigner verify --print-certs app-debug.apk` para conferir o arquivo que será instalado.
2. No projeto Supabase do site, confirme que o provedor Google aceita o ID **Web** como audiência de tokens nativos e que a verificação de nonce está habilitada. Se for necessário alterar o Google gerenciado no Lovable, revise **More → Users → Settings → Google → Your own credentials** com o responsável pelo projeto. Preserve os callbacks vigentes do site. O Android troca um ID token de forma direta, sem URI de callback própria.
3. Na compilação a partir de `android-native/`, informe o ID público **Web** em `cadernoGoogleWebClientId` ou na variável `CADERNO_GOOGLE_WEB_CLIENT_ID`. O ID do cliente **Android** fica registrado no Google Cloud. O APK não usa o segredo do cliente Web.

```sh
./gradlew :app:assembleDebug :app:testDebugUnitTest -PcadernoGoogleWebClientId=SEU_ID_WEB.apps.googleusercontent.com
```

O APK fica em `app/build/outputs/apk/debug/`. Se o ID público Web não for fornecido, o botão Google fica desabilitado e o login por e-mail permanece disponível.

## Conferir a conta no celular

Entre no site com a conta Google existente e anote um caderno e um baralho que já estejam nela. No Android com Google Play Services, escolha essa mesma conta e abra ambos os itens. Em **More → Users** no Lovable, confira se a entrada do usuário existente recebeu o novo login e se o UUID do usuário continua o mesmo. Esse UUID é o que identifica o conteúdo da conta nas consultas do app.
