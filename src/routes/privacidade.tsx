import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/privacidade")({
  head: () => ({
    meta: [
      { title: "Política de privacidade | Caderno" },
      {
        name: "description",
        content: "Como o site, o APK público e o piloto nativo do Caderno tratam dados pessoais.",
      },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <main className="app-container mx-auto max-w-3xl px-4 py-6 sm:py-10 lg:px-6">
      <Link
        to="/"
        className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
      >
        Voltar ao Caderno
      </Link>
      <article className="paper-card mt-3 space-y-7 p-5 text-base leading-relaxed sm:p-9">
        <header className="space-y-3">
          <div className="caderno-wordmark">
            <img src="/caderno-wordmark-vivo.svg" alt="Caderno" width={112} height={23} />
          </div>
          <h1 className="page-title">Política de privacidade</h1>
          <p className="text-muted-foreground">
            Esta política explica como o Caderno usa dados no site, no aplicativo Android público e
            no piloto nativo para Android.
          </p>
        </header>

        <section className="space-y-2">
          <h2 className="study-section-title">Cadastro e acesso no site e no APK público</h2>
          <p>
            Ao criar uma conta por e-mail, você informa nome, e-mail e senha. O serviço de
            autenticação usa esses dados para criar a conta, confirmar o endereço quando necessário
            e permitir seu acesso.
          </p>
          <p>
            Se você escolher entrar com o Google, o Caderno usa o identificador da conta, o e-mail e
            o nome de perfil disponibilizado no login para reconhecer sua conta e mostrar seu nome.
            No APK público, essa etapa abre no navegador do aparelho e depois retorna ao app.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="study-section-title">Dados de estudo e da Comunidade</h2>
          <p>
            No site e no APK público, o Caderno vincula à sua conta questões, respostas e
            tentativas, anotações, comentários, etiquetas, marcações salvas, cadernos, resumos,
            flashcards, imagens e histórico de revisão. Esses dados permitem retomar o estudo e
            acompanhar seu progresso.
          </p>
          <p>
            Ao publicar um caderno, resumo ou baralho na Comunidade, você disponibiliza o material
            compartilhado e seu nome de exibição para outras pessoas com conta no Caderno. Se você
            reportar um erro em uma questão, o Caderno registra a categoria, a descrição que você
            informar e o e-mail da sua conta junto ao relato.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="study-section-title">
            Armazenamento e uso offline no site e no APK público
          </h2>
          <p>
            O APK público para Android, na versão 1.2, abre o site dentro do aplicativo. O site e o
            APK público guardam dados de sessão, preferências, listas de tarefas de provas e
            rascunhos de resumos e simulados no aparelho.
          </p>
          <p>
            Ao baixar um baralho para estudar sem internet, o Caderno guarda uma cópia dos cartões e
            das imagens no aparelho. As avaliações feitas sem internet ficam em uma fila local. O
            site, inclusive quando aberto no APK público, tenta enviá-las ao servidor quando a
            conexão volta e a mesma conta está ativa.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="study-section-title">Android nativo em piloto</h2>
          <p>
            Nesta versão de teste, o cadastro por e-mail e o acesso com e-mail e senha usam a
            autenticação do Supabase. O app guarda a sessão no aparelho. A opção de entrar com o
            Google pelo navegador depende da configuração do ambiente do piloto.
          </p>
          <p>
            O piloto consulta, em modo de leitura, questões, o histórico de respostas, cadernos e
            flashcards já salvos na conta. Os baralhos baixados para estudo sem internet e as
            avaliações de flashcards feitas no piloto ficam no aparelho.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="study-section-title">Serviços usados pelo Caderno</h2>
          <p>
            O site é hospedado na Lovable. O Lovable Cloud usa serviços do Supabase para
            autenticação, banco de dados e armazenamento de arquivos. No site e no APK público, o
            Google participa do login quando você escolhe essa opção e fornece as fontes carregadas
            pela interface.
          </p>
          <p>
            Quando você usa recursos de inteligência artificial no site ou no APK público, como
            extrair questões de um PDF, aprofundar uma questão ou gerar flashcards, o Caderno envia
            o conteúdo necessário ao serviço de IA. Na extração, o texto é lido no aparelho. Com o
            Gemini, as páginas do PDF também podem ser enviadas ao provedor.
          </p>
          <p>
            A IA da plataforma usa o Lovable AI Gateway com um modelo da OpenAI. Se você configurar
            sua própria chave, o Caderno a guarda localmente e a usa nas solicitações ao provedor
            escolhido, que pode ser Google Gemini, OpenAI, Anthropic, Groq ou OpenRouter. O Caderno
            registra a conta, o recurso usado, o horário e se a chamada usou a chave própria ou a IA
            da plataforma para controlar o acesso e os limites de uso.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="study-section-title">Responsável e contato</h2>
          <p>Ítalo de Lima Sales é o responsável pelo tratamento de dados pessoais no Caderno.</p>
          <p>
            Para solicitar acesso, correção ou exclusão de dados pessoais, ou pedir a exclusão da
            conta, escreva para{" "}
            <a
              href="mailto:contato.cadernomq@gmail.com"
              className="text-primary-text underline underline-offset-4"
            >
              contato.cadernomq@gmail.com
            </a>
            .
          </p>
        </section>
      </article>
    </main>
  );
}
