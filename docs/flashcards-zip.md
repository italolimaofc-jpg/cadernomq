# Flashcards de frente e verso por ZIP

Abra Flashcards, ou um baralho específico, e escolha **Importar JSON ou ZIP → Enviar ZIP**. **Modelo ZIP** baixa um exemplo pronto. Você pode criar outro baralho ou adicionar a um existente. Confira a prévia e confirme.

Inclua um `flashcards.json` e as imagens PNG, JPEG ou WebP. Os caminhos em `image` são relativos ao JSON e devem apontar para arquivos do próprio ZIP.

```json
{
  "deck": "Semiologia dermatológica",
  "cards": [
    {
      "front": "Qual é a lesão elementar?",
      "back": "Placa.",
      "complemento": "Lesão elevada e de superfície ampla.\n\nReferência: material da aula.",
      "image": "imagens/lesao-01.jpg",
      "image_side": "front"
    }
  ]
}
```

Em `back`, coloque só a resposta curta. Em `complemento` (opcional), coloque explicação, informação adicional e referências. O importador preenche a seção recolhida **Complemento** automaticamente e mantém só `back` dentro do cartão. Se usar complemento, preencha `back` com texto. A prévia mostra os dois campos separados. Cartões que já trazem rótulos como “Informação completa:” no próprio verso continuam compatíveis.

Para colocar a imagem no verso, use `"image_side": "back"`. O lado com imagem pode ficar sem texto; o lado oposto precisa de texto. Cartões sem imagem continuam aceitos. É uma imagem por cartão, de até 10 MB. Cada ZIP pode ter até 150 cartões e 20 MB. Arquivos inválidos, caminhos externos e imagens ausentes são rejeitados antes da gravação. Para setas e máscaras, continue usando o JSON existente.
