# Autenticação do Caderno nativo

O Android usa o projeto Supabase Auth do site. O UUID retornado pelo Supabase identifica a conta e seus dados. Cadernos, Flashcards e Banco Público continuam em modo de leitura na API de dados.

## Estado do Google no Lovable

O site publicado inicia o OAuth com o cliente Web gerenciado pelo Lovable `288002387414-6cvdo0ftcmsi36l9npigsaoj3m86oedc.apps.googleusercontent.com` e o callback `https://oauth.lovable.app/callback`. A documentação do Lovable descreve **um único cliente Google Web** no backend gerenciado. Ela não apresenta uma opção para manter o cliente gerenciado e liberar um segundo cliente Web para o Android. O projeto Google Cloud do cliente gerenciado teria de aceitar também os registros Android para reaproveitar esse mesmo ID. [Google Auth no Lovable](https://docs.lovable.dev/features/google-auth)

No Credential Manager, o Android solicita o ID token para o **cliente Web** configurado em `cadernoGoogleWebClientId`. Um nonce aleatório é criado para cada tentativa. O app envia o hash SHA-256 ao Google, confere a audiência e o nonce da resposta e envia o nonce original ao Supabase para verificação do token assinado. Existentes e novos usam o mesmo provedor `google` no mesmo projeto Supabase. [Google Auth no Supabase](https://supabase.com/docs/guides/auth/social-login/auth-google)

## Registros OAuth Android

Crie um registro OAuth do tipo **Android** para cada pacote e certificado na mesma configuração Google Cloud do cliente **Web** aprovado.

| APK | Pacote | SHA-1 do certificado verificado com `apksigner` |
| --- | --- | --- |
| Beta de teste assinado neste ambiente | `com.cadernomq.app.beta` | `CD:40:AE:3D:A6:21:1C:41:85:01:69:84:09:7A:8E:1B:1F:15:AD:7C` |
| APK final publicado do Caderno 1.2 | `com.cadernomq.app` | `39:2C:C3:49:15:6A:04:94:2B:91:AA:9F:9B:5E:03:AE:18:84:B0:D8` |

O registro final da tabela vale para um APK nativo futuro assinado com o mesmo certificado da versão publicada. Se a assinatura mudar, confira o novo arquivo com `apksigner verify --print-certs caminho.apk` e use seu SHA-1. O ID do registro **Android** fica no Google Cloud. O ID público **Web** vai no build. O segredo Web fica exclusivamente no painel do provedor.

A partir de `android-native/`, com JDK 17 ou superior e Android SDK 36:

```sh
./gradlew :app:assembleDebug :app:testDebugUnitTest -PcadernoGoogleWebClientId=SEU_ID_WEB.apps.googleusercontent.com
```

O APK fica em `app/build/outputs/apk/debug/`. O build sem o ID Web tem o botão Google desabilitado e permite testar o fluxo de e-mail. Para preparar o pacote final em um processo de distribuição aprovado, use também `-PcadernoApplicationId=com.cadernomq.app` e assine com o certificado final no processo de distribuição existente.

## Plano sujeito a aprovação em produção

1. Registre o cliente Web próprio e os dois clientes Android no Google Cloud. Prepare a tela de consentimento e autorize exatamente os callbacks de site que o Lovable utiliza hoje, incluindo `https://oauth.lovable.app/callback` e os callbacks de domínios selecionados no painel. Salve o estado atual do painel e a lista de callbacks antes da troca.
2. Após aprovação, troque **More → Users → Settings → Google → Managed by Lovable** por **Your own credentials** no Lovable. Confirme que o Supabase Auth do projeto aceita o ID Web novo como audiência no fluxo `id_token`, com **Skip nonce check** desativado. A troca pode mudar a tela de consentimento e interromper novas entradas no site se o cliente, os callbacks ou a audiência estiverem incorretos. O plano usa o projeto e as identidades existentes. [Google Auth no Lovable](https://docs.lovable.dev/features/google-auth)
3. Teste no site e no Android um usuário Google existente, comparando UUID, caderno e baralho, e um usuário Google novo, comparando seu UUID após entrar nos dois. Em caso de regressão, volte a **Managed by Lovable**, restaure a seleção anterior de callbacks e confira se o site volta a autenticar uma conta conhecida. O APK que usa o ID próprio fica sem Google até nova aprovação e configuração.

## E-mail e senha

O Android oferece cadastro, entrada, confirmação, reenvio e recuperação no mesmo Supabase. Use o código quando o e-mail o incluir ou copie o link original do e-mail de confirmação ou recuperação sem abri-lo e cole no app. Se já confirmou o cadastro no navegador, volte a **Entrar com e-mail**. A recuperação concluída pede a nova senha e volta para a entrada. A sessão de recuperação é separada da sessão de estudo e fica apenas em memória.

A confirmação permanece habilitada. O app usa os endpoints de Auth e pode consumir os links padrão do Supabase, dispensando um novo callback Android ou uma troca de template para esses links. A entrega e o formato real dos e-mails de produção ainda precisam ser conferidos no projeto Lovable. Use **More → Developer → Logs → Authentication logs** para o evento de Auth e **More → Emails → Analytics and logs → Email activity** ou o painel SMTP para localizar o resultado do envio. Se o endereço já usa OAuth, o cadastro repetido pode receber resposta sem um novo e-mail de confirmação. [Logs do Lovable](https://docs.lovable.dev/features/logs) · [Entrega no Lovable](https://docs.lovable.dev/features/custom-emails#analytics-and-logs) · [Identidades Supabase](https://supabase.com/docs/guides/auth/auth-identity-linking)

## Validação

- O teste opt-in `CADERNO_AUTH_INTEGRATION=1 ./gradlew :app:testDebugUnitTest` usa GoTrue em `127.0.0.1:17121/auth/v1`, Mailpit em `127.0.0.1:17123` e remetentes e endereços de teste. Ele verifica cadastro ainda não confirmado, reenvio, chegada ao SMTP de teste, confirmação, recuperação, rejeição da senha antiga e UUID estável com a nova senha.
- Para a troca de conta, confira que as leituras e a interface são vinculadas ao UUID da sessão. O teste de regressão alterna contas enquanto uma leitura da primeira ainda está pendente.
- Em produção, depois da autorização, valide uma conta Google existente e uma nova nos dois clientes, a chegada dos e-mails numa caixa real e o login do site. A checagem HTTP do OAuth verifica a chegada ao Google, sem autenticar uma conta.

## Google via navegador em homologação

A verificação do cliente gerenciado, as URLs exatas e o comparador Web estão em [Google PKCE em homologação](test-environment/GOOGLE-PKCE.md).
