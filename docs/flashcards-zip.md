# Flashcards com imagens na frente e no verso

No site, abra **Flashcards → Importar JSON ou ZIP**. Escolha criar um baralho ou adicionar os cartões a um existente. No Android, abra **Gerenciar** no baralho de destino e escolha **Importar JSON ou ZIP**. Confira os dois lados na prévia e confirme para gravar.

O importador lê JSON ou ZIP no formato do Caderno. Ao preparar uma coleção do Anki, associe cada imagem ao lado em que deve aparecer. Não é preciso extrair o texto das imagens. Um arquivo `.apkg` precisa ser convertido antes da importação.

## Estrutura do ZIP

Coloque um único `flashcards.json` no pacote. Os caminhos abaixo são relativos à pasta do manifesto. Inclua os três arquivos em `imagens/`. Cada nome precisa corresponder ao arquivo, inclusive maiúsculas e minúsculas. Não use URLs, caminhos absolutos, barras invertidas, segmentos vazios, `.` ou `..`.

```json
{
  "deck": "Sequências visuais",
  "cards": [
    {
      "front": "Quais são as duas próximas etapas?",
      "back": "",
      "front_images": ["imagens/1.png"],
      "back_images": ["imagens/2.png", "imagens/3.png"],
      "area": "Matemática",
      "topic": "Sequências",
      "tags": ["Contagem"],
      "difficulty": "easy"
    },
    {
      "front": "",
      "back": "",
      "front_images": ["imagens/1.png", "imagens/2.png"],
      "back_images": ["imagens/3.png"]
    }
  ]
}
```

## JSON avulso

Substitua cada caminho por uma data URI completa, como `data:image/png;base64,` seguida dos bytes da imagem em Base64. Baixe **Modelo JSON** para obter um exemplo funcional. As listas seguem a ordem de exibição. Cada lado precisa de texto, de pelo menos uma imagem ou de ambos. O campo opcional `complemento` requer uma resposta curta em `back`. A exportação conserva o complemento na seção rotulada do verso. O campo `subject` do formato antigo também identifica a área. Use `topic` para o assunto.

Cartões com `image` e `image_side` continuam legíveis. Escolha `front` ou `back` para o lado da foto antiga. Não combine uma imagem antiga com listas preenchidas no mesmo cartão. Para máscaras e setas, use os grupos `images` do JSON, separados dos cartões comuns. Exporte baralhos com marcações em JSON.

## Limites e conferência

- PNG, JPEG ou WebP de até 10 MiB e 25 milhões de pixels por imagem.
- Até 12 imagens por lado. Para cartões de frente e verso, até 300 referências e 20 MiB de imagens por importação, incluindo repetições.
- ZIP de até 20 MiB, 150 cartões, 300 entradas contando pastas, manifesto de até 1 MiB e até 20 MiB descompactados entre manifesto e mídias lidas.
- Arquivo JSON de até 32 MiB. Divida coleções maiores em lotes. No Android, selecione o baralho de destino a cada lote.
- A comparação de duplicatas no lote considera os textos dos dois lados, sem distinguir maiúsculas ou espaços consecutivos, e os bytes das imagens na ordem de cada lado. A prévia mostra quantos cartões serão ignorados.

No editor, use **Imagens da frente** e **Imagens do verso**. Os controles **Subir**, **Descer** e **Remover** atuam só na lista escolhida. Ao estudar, toque numa imagem para ampliá-la. Vire o cartão para acessar as imagens da resposta. Para estudar offline, conclua o download do baralho atualizado antes de desligar a conexão.
