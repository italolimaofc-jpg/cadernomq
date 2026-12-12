# Download público do Caderno para Android

O aviso aparece apenas no navegador do Android, na entrada, em Meu Banco e no Painel. Esse aviso de instalação fica oculto no app nativo, no app web instalado, no iPhone e no desktop. Com a configuração vazia, não aparece nenhum link.

## Gerar o APK

O fluxo **Gerar APK Android** original continua sendo de teste (debug). Para distribuição, execute **Gerar APK Android para distribuição** com uma versão e um número da versão crescente. Para atualizar instalações antigas, use a mesma chave da distribuição anterior. Não reutilize a chave de debug para distribuição e não envie chaves ou senhas por mensagens.

O administrador deve criar os quatro segredos em **Settings → Secrets and variables → Actions** do repositório: `ANDROID_RELEASE_KEYSTORE_BASE64`, `ANDROID_RELEASE_KEY_ALIAS`, `ANDROID_RELEASE_STORE_PASSWORD` e `ANDROID_RELEASE_KEY_PASSWORD`. A chave deve ficar com o responsável pelo app e ter cópia de segurança protegida. O workflow só guarda o APK assinado e seu SHA-256 como artefatos.

## Habilitar o botão

1. Valide a instalação em um aparelho de teste. Para uma atualização, valide também por cima da versão anterior, sem desinstalar.
2. Na mesma alteração, coloque o APK assinado em `public/downloads/caderno-android-<versão>.apk` e atualize `public/downloads/android.json`:

```json
{"apk":"/downloads/caderno-android-1.1.apk","version":"1.1","versionCode":2}
```

3. Publique o Caderno e verifique o download pelo navegador Android, inclusive sem login. O arquivo deve ser servido como `application/vnd.android.package-archive` ou `application/octet-stream`. Não aponte o aviso para um artefato privado ou temporário do GitHub.
4. Para retirar a versão, volte os três campos a `null`. Para trocar, publique o novo APK com um nome versionado e atualize a configuração. O aviso só é exibido quando o arquivo está disponível.

Veja também [como funciona o aviso de atualização](android-download.md).
