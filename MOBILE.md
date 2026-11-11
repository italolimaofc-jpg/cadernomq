# Caderno de Questões — Android e iOS

## O que está preparado

Aplicativo **híbrido Capacitor**, não uma recriação com telas nativas. Os projetos `android/` e `ios/` carregam exclusivamente `https://cadernomq.lovable.app`, usando as mesmas contas, permissões e dados do site. Requer internet; a página local de erro permite tentar novamente e não oferece estudo offline.

Integrações: vibração ao responder questões e avaliar flashcards, barra de status escura, áreas seguras, ícones, tela de abertura e botão Voltar Android (fecha edição privada/duplicatas; navega ou minimiza na primeira tela). Outros painéis inline continuam seguindo a navegação normal. Plugins não afetam o navegador.

**Publique as alterações web antes de testar o aplicativo**, pois ele carrega a versão publicada, não o preview. Os projetos nativos ficam no código, não são incluídos no site. Não há APK ou IPA gerado neste ambiente.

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
- Testar perda de conexão na abertura e recuperação pela página local.
- Preparar política de privacidade, exclusão de conta, declarações de dados e materiais das lojas. Aprovação das lojas não é garantida; um wrapper remoto pode exigir funcionalidades adicionais. Não enviar às lojas antes destas verificações.

## Manutenção

Mudanças web entram no aplicativo após publicação; mudanças em plugins, permissões, ícones ou configuração exigem novo instalador. `webDir` é `native-shell`, **não** a saída SSR do TanStack Start. O identificador inicial é `com.cadernomq.app` e deve ser confirmado antes do primeiro envio às lojas.