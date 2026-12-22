import { useEffect, useState } from "react";
import { BookOpen, CirclePlay, Download, GraduationCap, Layers, Users, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { isNativeShell } from "@/lib/platform";
import { Button } from "@/components/ui/button";

export const TUTORIAL_KEY = "caderno_tutorial_v1_seen";
export const OPEN_TUTORIAL_EVENT = "caderno:open-tutorial";

const TUTORIAL_MEDIA_VERSION = "2";

function tutorialMedia(lessonId: string, format: "webp" | "mp4") {
  return `/tutorial/${lessonId}.${format}?v=${TUTORIAL_MEDIA_VERSION}`;
}

const LESSONS = [
  {
    id: "banco-publico",
    icon: BookOpen,
    title: "Filtrar e responder questões",
    to: "/banco-publico",
    destination: "Abrir Banco Público",
    image: "Tela do Banco Público com os filtros de Área e Assunto.",
    steps: [
      "Abra Banco Público na navegação. No celular, toque em Público.",
      isNativeShell
        ? "Use os filtros Área e Assunto. Outros filtros ficam em Mais filtros."
        : "No celular, toque em Filtros. No computador, use Área, Assunto e Mais filtros.",
      "Selecione uma alternativa e leia a correção. Para retomar o que errou, abra Mais → Revisar erros.",
    ],
  },
  {
    id: "importar-json",
    icon: Download,
    title: "Como importar questões",
    to: "/adicionar",
    destination: "Abrir Adicionar questão",
    image: "Prévia de importação exibindo a área e o assunto das questões.",
    steps: [
      "Exporte o JSON no Triagem. No Caderno, abra Adicionar questão.",
      "Abra a aba Importar JSON, clique em Enviar JSON e selecione o arquivo do Triagem.",
      "Confira o total, a área e o assunto na prévia. Se estiver tudo certo, clique em Confirmar importação.",
    ],
  },
  {
    id: "area-estudo",
    icon: GraduationCap,
    title: "Estudar um assunto",
    to: "/area-estudo",
    destination: "Abrir Área de Estudo",
    image: "Nova lista de resumos na Área de Estudo, filtrada por tema.",
    steps: [
      "Abra a Área de Estudo (Estudo no celular). Na galeria, escolha uma área e depois um assunto.",
      "Use as abas Resumos, Flashcards e Questões para estudar o assunto.",
      "Em Questões, escolha entre Público e Meu Banco.",
    ],
  },
] as const;

export function TutorialDialog({ suppressInvite = false }: { suppressInvite?: boolean } = {}) {
  const [invite, setInvite] = useState(false);
  const [open, setOpen] = useState(false);
  const [lessonId, setLessonId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const lesson = LESSONS.find(({ id }) => id === lessonId);

  useEffect(() => {
    try {
      if (!suppressInvite && !localStorage.getItem(TUTORIAL_KEY)) {
        if (isNativeShell) setOpen(true);
        else setInvite(true);
      }
    } catch {
      /* sem storage */
    }
    const show = () => {
      setLessonId(null);
      setPlaying(false);
      setOpen(true);
    };
    window.addEventListener(OPEN_TUTORIAL_EVENT, show);
    return () => window.removeEventListener(OPEN_TUTORIAL_EVENT, show);
  }, [suppressInvite]);

  function change(value: boolean) {
    setOpen(value);
    if (!value) {
      setInvite(false);
      setPlaying(false);
      setLessonId(null);
      try {
        localStorage.setItem(TUTORIAL_KEY, "1");
      } catch {
        /* sem storage */
      }
    }
  }

  function choose(id: string | null) {
    setPlaying(false);
    setLessonId(id);
  }

  return (
    <>
      {!suppressInvite && invite && (
        <aside className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <button
            type="button"
            className="flex min-h-11 items-center gap-2 text-start"
            onClick={() => change(true)}
          >
            <BookOpen className="size-4 shrink-0" aria-hidden="true" />
            Abrir Guia do Usuário
          </button>
          <button
            type="button"
            className="grid size-11 shrink-0 place-items-center"
            aria-label="Dispensar convite"
            onClick={() => {
              change(false);
              document.getElementById("conteudo")?.focus({ preventScroll: true });
            }}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </aside>
      )}
      <Dialog open={open} onOpenChange={change}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            const trigger = document.getElementById("web-more-trigger");
            if (trigger) {
              event.preventDefault();
              trigger.focus();
            }
          }}
          className="max-h-[calc(100dvh-2rem)] max-w-xl gap-4 overflow-y-auto p-4 sm:p-6"
        >
          <DialogHeader className="pr-7">
            <DialogTitle>{lesson?.title ?? "Guia do Usuário"}</DialogTitle>
            <DialogDescription>
              {lesson
                ? "Demonstração com dados de exemplo. O vídeo tem instruções na tela e sons suaves de clique."
                : "Escolha o que quer aprender. Cada aula tem uma demonstração e um passo a passo."}
            </DialogDescription>
          </DialogHeader>
          {lesson ? (
            <section key={lesson.id} aria-label={lesson.title} className="min-w-0 space-y-3">
              {playing ? (
                <video
                  controls
                  playsInline
                  autoPlay
                  preload="metadata"
                  poster={tutorialMedia(lesson.id, "webp")}
                  src={tutorialMedia(lesson.id, "mp4")}
                  aria-label={`Vídeo: ${lesson.title}`}
                  className="w-full rounded-lg border border-border bg-background"
                />
              ) : (
                <figure className="space-y-2">
                  <img
                    src={tutorialMedia(lesson.id, "webp")}
                    alt={lesson.image}
                    width={1024}
                    height={576}
                    className="h-auto w-full rounded-lg border border-border"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-10 gap-2"
                    onClick={() => setPlaying(true)}
                  >
                    <CirclePlay aria-hidden="true" /> Assistir ao vídeo
                  </Button>
                </figure>
              )}
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                {lesson.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <div className="flex flex-wrap justify-between gap-2">
                <Button variant="outline" className="min-h-10" onClick={() => choose(null)}>
                  Todas as aulas
                </Button>
                <Button asChild className="min-h-10">
                  <Link to={lesson.to} onClick={() => change(false)}>
                    {lesson.destination}
                  </Link>
                </Button>
              </div>
            </section>
          ) : (
            <div className="space-y-2">
              {LESSONS.map(({ id, title, icon: Icon }) => (
                <Button
                  key={id}
                  type="button"
                  variant="outline"
                  className="h-auto min-h-11 w-full justify-start gap-3 whitespace-normal py-2 text-left"
                  onClick={() => choose(id)}
                >
                  <Icon aria-hidden="true" className="shrink-0 text-primary-text" /> {title}
                </Button>
              ))}
              <details className="rounded-md border border-border px-3 text-sm">
                <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-medium">
                  <Layers className="size-4" aria-hidden="true" /> Atalhos de flashcards
                </summary>
                <p className="pb-3 text-muted-foreground">
                  Espaço vira o cartão. Use 1 para Errei, 2 para Difícil e 3 para Fácil. Seta para a
                  direita avança. Seta para a esquerda ou P volta.
                </p>
              </details>
              <details className="rounded-md border border-border px-3 text-sm">
                <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-medium">
                  <Users className="size-4" aria-hidden="true" /> Comunidade e instalação
                </summary>
                <p className="pb-3 text-muted-foreground">
                  Na Comunidade, copie resumos e baralhos para o seu caderno. Para instalar o app no
                  celular, procure “Adicionar à tela inicial” no menu do navegador.
                </p>
              </details>
              <Button variant="ghost" className="mt-1 min-h-10" onClick={() => change(false)}>
                Fechar guia
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
