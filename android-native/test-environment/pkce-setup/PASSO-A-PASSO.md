# Caderno Homologação com Google

Use um projeto Supabase vazio e uma conta Google de teste. O APK de homologação usa o pacote `com.cadernomq.app.beta.hml` e recebe a referência e a chave publicável no aparelho. O cliente Google Web fica no Supabase, e este teste usa somente registros sintéticos.

A Web de teste pode ser aberta pelo link privado entregue com o APK. Para rodar a cópia local no computador, extraia o kit, abra um terminal na pasta extraída e execute:

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

Use `http://127.0.0.1:8765/pkce-web.html`. Mantenha a mesma origem e o mesmo navegador desde o começo do login até o retorno.

## 1. Criar o Supabase de teste

1. Em [Supabase → New project](https://supabase.com/dashboard/new), crie **Caderno HML** em uma organização sua. Escolha a região e guarde a senha do banco em um gerenciador de senhas.
2. Em **Project Settings → General**, copie o **Reference ID**. O **Project URL** correspondente é `https://REF.supabase.co`. Em **Project Settings → API Keys**, copie a chave **Publishable** que começa com `sb_publishable_`. São os dois campos usados no APK e no comparador.
3. Abra **SQL Editor → New query** nesse projeto e execute o conteúdo de `01-esquema.sql`. O script cria a superfície de leitura para o teste com RLS, limita o acesso autenticado ao material do próprio UUID e falha se as tabelas já existirem.

## 2. Criar o cliente Google de teste

1. Em [Google Cloud → Google Auth Platform](https://console.cloud.google.com/auth/overview), crie ou selecione um projeto de teste. Em **Branding**, preencha **App name** com **Caderno Homologação**, **User support email** com um endereço seu e **Developer contact information** com um endereço seu.
2. Em **Audience**, escolha **External**, mantenha **Testing** e adicione o endereço Google que fará o teste em **Test users**. Em **Data Access**, use apenas os escopos básicos de OpenID, e-mail e perfil.
3. Em **Clients → Create client**, escolha **Web application**, com o nome **Caderno HML via Supabase**. Em **Authorized redirect URIs**, adicione `https://REF.supabase.co/auth/v1/callback`, substituindo `REF`. O campo **Authorized JavaScript origins** pode ficar vazio nesse fluxo. O Android abre o navegador e o Google retorna ao Supabase.
4. Copie o **Client ID** e o **Client secret** diretamente do Google Cloud para **Supabase de teste → Authentication → Sign In / Providers → Google**. Ative **Google**, mantenha a verificação de nonce habilitada e salve. A chave do cliente Google fica no painel do Supabase.

[Documentação do Google Auth no Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

## 3. Configurar os retornos no Supabase

Em **Authentication → URL Configuration**, preencha **Site URL** com a URL Web exata que você vai abrir. Em **Redirect URLs**, inclua a URL Web e o retorno Android.

| Finalidade | Valor exato |
| --- | --- |
| Android de homologação | `com.cadernomq.app.beta.hml://auth/google` |
| Comparador Web local | `http://127.0.0.1:8765/pkce-web.html` |
| Comparador Web privado do ambiente, enquanto o link estiver ativo | `https://94cf8d0ad43881918907255dd31099a7--3000--preview.chatgpt.site/pkce-web.html` |

Use a Web privada ou a local. Abra a Web privada no navegador em que você tem acesso ao ambiente. Se fizer o teste local, abra a página no computador onde está rodando o servidor. A URL Android é adicionada ao Supabase. O Google Cloud recebe o callback HTTPS do Supabase da etapa 2.

[Documentação de Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)

## 4. Entrar na Web, criar os registros e comparar

1. No comparador Web, informe **Referência do projeto Supabase** e **Chave pública do projeto**. Clique em **Entrar com Google** e selecione a conta de teste.
2. Depois do retorno, clique em **Ler UUID, cadernos e baralhos** e copie o UUID exibido. No **SQL Editor** do projeto de teste, execute `02-dados.sql` com a marcação `COLE_O_UUID_DO_USUARIO_DE_TESTE` substituída pelo UUID. Isso cria **Caderno PKCE de teste**, **Baralho PKCE de teste**, uma questão e um cartão sintéticos. Repita a leitura na Web.
3. Instale **Caderno Homologação** no Android. Na tela inicial, informe a mesma referência e a mesma chave `sb_publishable_` e toque em **Conectar ao projeto de teste**. Depois, toque em **Entrar com Google pelo navegador** e escolha a mesma conta. Se o navegador oferecer **Abrir no app**, aceite para voltar ao APK.
4. No Android, compare **Mais → Minha conta → UUID de homologação** com o UUID da Web. Abra o caderno e o baralho de teste. Saia e entre novamente em um dos clientes para conferir que o UUID e os dados continuam iguais.

A configuração fica salva no APK de homologação. Para trocar de projeto, use **Configurações do Android → Apps → Caderno Homologação → Armazenamento → Limpar dados**. Isso reinicia a configuração e a sessão local desse APK.

## Validar respostas e avaliações

Se o projeto de homologação foi montado com `01-esquema.sql`, aplique `03-progresso.sql` uma vez nesse projeto. Em seguida, instale `../question-submission.sql` e a migração `drizzle/migrations/0026_offline_flashcard_reviews.sql` na raiz do repositório. Em uma homologação que já usa o esquema completo do Caderno com a migração 0026, basta instalar a RPC do arquivo `../question-submission.sql`.

1. Instale o APK privado com o pacote `com.cadernomq.app.beta.hml`. Use a mesma conta no Android e na Web de teste.
2. Responda uma questão em **Banco** no Android e aguarde a confirmação. Na Web de teste, toque em **Ler histórico de estudo** e compare a questão e a resposta.
3. Baixe um baralho, ative o modo avião, avalie um cartão e feche o app. Ao reabrir, confira a avaliação pendente em **Flashcards**.
4. Reconecte e aguarde a sincronização. Na Web de teste, atualize **Ler histórico de estudo** e confira um único registro para a avaliação. Cada avaliação tem um UUID próprio.
