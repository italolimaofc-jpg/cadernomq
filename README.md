# Cadernomq

Gostaria de criar um app que é uma interface de resolução de questões no qual seja enviado um PDF com questões e ele acrescente no app as questões no pdf. Gostaria também que houvesse uma área dedicada a resolução de questões que você errou e umm filtro que adicione somente as questões de um único assunto do PDF

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://cadernomq.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/f47d6958-a163-43c9-a1f7-7b03874da753).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Catálogo público para a Triagem

`GET /api/catalogo` usa apenas os rótulos pré-calculados de área e assunto do
Banco Público. Ele não retorna questões, gabaritos, contagens nem dados
pessoais. Os dados vindos do banco são revalidados a cada cinco minutos, e o
catálogo versionado continua disponível como reserva. O cabeçalho
`X-Catalogo-Fonte` identifica a origem (`banco` ou `snapshot`).
