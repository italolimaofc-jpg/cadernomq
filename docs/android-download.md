# Atualização do APK no Caderno

O manifesto público `public/downloads/android.json` deve indicar somente o APK publicado. Atualize-o no mesmo commit do arquivo e do SHA-256, com `apk`, `version` e o `versionCode` numérico do pacote assinado. Mantenha o ID `com.cadernomq.app`, a mesma assinatura e aumente `versionCode` a cada versão. Não publique o APK antes de validar instalação por cima do anterior e o modo avião.

Quando conectado, o Caderno lê a versão instalada usando Capacitor App. Só apresenta a atualização em Android nativo, se a versão publicada for mais nova e o download responder com um tipo APK válido, sem redirecionamento. Não instala nada sozinho. Dispensa por 24 horas e por versão; uma publicação mais nova pode ser exibida mesmo que um aviso anterior tenha sido dispensado.

Teste no APK anterior, na versão atual, em Android pelo navegador e em modo avião. Valide o botão no aparelho e a manutenção dos dados da instalação anterior.
