# Importar resumos com imagens por ZIP

Em **Área de Estudo → Resumo → Importar resumo (.zip)**, selecione o pacote. O Caderno envia as imagens encontradas e abre um rascunho privado. Revise o resultado, confirme área e assunto e clique em **Salvar**. Se já houver um rascunho neste navegador, salve-o ou descarte-o antes de importar.

```text
meu-resumo.zip
├── resumo.html
└── imagens/
    ├── figura-01.png
    └── figura-02.jpg
```

Use HTML em UTF-8. Uma imagem precisa aparecer onde deve ficar, por exemplo: `<figure><img src="imagens/figura-01.png" alt="Esquema"><figcaption>Legenda original</figcaption></figure>`. Os caminhos devem corresponder aos nomes dos arquivos, inclusive maiúsculas. Use tabelas HTML reais. Imagens ausentes, inválidas ou que não forem enviadas viram **[Imagem pendente: …]** no trecho correspondente. Não é preciso hospedar as imagens publicamente.

Limites: 40 MB para o ZIP, 2 MB para o HTML, 8 MB por imagem e 250 referências a imagens. Formatos de imagem: PNG, JPG, WebP, GIF, AVIF e BMP. Os mesmos arquivos referenciados mais de uma vez são enviados uma vez.

## Prompt para o ChatGPT

> Exporte o resumo completo, sem reescrever, em um único arquivo ZIP. Coloque na raiz um `resumo.html` em UTF-8 e uma pasta `imagens/` com os arquivos originais disponíveis. Preserve a ordem, a hierarquia dos títulos, as listas, as referências, os valores e as tabelas como tabelas HTML editáveis. Onde cada imagem deve aparecer, use `<figure><img src="imagens/NOME-EXATO.png" alt="descrição"><figcaption>Legenda original</figcaption></figure>`. O caminho deve corresponder ao nome do arquivo no ZIP. Não use caminhos sandbox, links temporários nem imagens em base64. Se uma figura não estiver disponível, mantenha a posição com um `<img>` referindo-se ao nome esperado e um `alt` que identifique a figura; não invente a imagem. Respeite os limites de 250 referências a imagens e 40 MB para o ZIP. Entregue o ZIP como arquivo para download.
