# Caderno de Questões — Android e iOS

## O que está preparado

Aplicativo **híbrido Capacitor**, não uma recriação com telas nativas. Os projetos `android/` e `ios/` carregam `https://cadernomq.lovable.app`, com as mesmas contas, permissões e dados do site. A compilação Android inclui uma entrada offline compatível com a origem do WebView. Ela abre a aba Flashcards com as cópias baixadas e conserva a fila local para sincronização ao voltar à interface online. As demais áreas indicam que precisam de internet.

Integrações: vibração ao responder questões e avaliar flashcards, barra de status escura, áreas seguras, ícones, tela de abertura e botão Voltar Android (fecha edição privada/duplicatas; navega ou minimiza na primeira tela). Outros painéis inline continuam seguindo a navegação normal. Plugins não afetam o navegador.

Para testar o fluxo completo em homologação, aponte a compilação de teste para a versão web correspondente. Use a mesma origem HTTPS em todo o roteiro para que o WebView mantenha o IndexedDB. A entrada offline Android exige recompilar o APK.

## Android

Em um computador com Node 22+, Bun, Android Studio, SDK compatível com Capacitor 8 e JDK 21:

```sh
bun install
bun run native:sync
bun run native:android
```

Execute em um aparelho ou emulador pelo Android Studio. Para APK de teste, use Build APK(s); para Google Play, gere um Android App Bundle assinado, definindo versão e assinatura. Nunca versionar chaves de assinatura, senhas, `local.properties`, pastas `build/` ou `.gradle/`.

## iOS

Em um Mac com Xcode compatível com Capacitor 8:

```sh
bun install
bun run native:sync
bun run native:ios
```

Escolha a equipe Apple e o aparelho, ajuste versões e faça Archive para TestFlight/App Store. A conta Apple Developer e a assinatura são externas ao Lovable. O projeto usa Swift Package Manager.

## Verificações antes de distribuir

- Entrar com e-mail/senha existente, confirmar que questões e flashcards aparecem em celular e site; salvar uma resposta e confirmar a leitura no outro dispositivo após recarregar.
- Validar PDF/JSON/DOCX, imagens, exportação, simulados, revisão, edição e permissões de admin em aparelhos reais.
- Testar vibração, câmera/notch, teclado e Voltar em edição e duplicatas, incluindo gravação em andamento.
- **Google não está validado no aplicativo**: o fluxo web atual pode ser rejeitado em WebView ou abrir fora do aplicativo. Não declarar suporte até testar e, se necessário, implementar OAuth via navegador do sistema com retorno seguro e configuração autorizada. Não ampliar `allowNavigation` para domínios externos, não transportar tokens em URLs e não tentar contornar restrições do Google.
- Testar a abertura a frio Android em modo avião após baixar baralhos e conferir o retorno online pelo roteiro em [Flashcards offline](docs/flashcards-offline.md).
- Preparar política de privacidade, exclusão de conta, declarações de dados e materiais das lojas. Aprovação das lojas não é garantida; um wrapper remoto pode exigir funcionalidades adicionais. Não enviar às lojas antes destas verificações.

## Manutenção

Mudanças web entram no aplicativo após publicação; mudanças em plugins, permissões, ícones ou configuração exigem novo instalador. `webDir` é `native-shell`, **não** a saída SSR do TanStack Start. O identificador inicial é `com.cadernomq.app` e deve ser confirmado antes do primeiro envio às lojas.