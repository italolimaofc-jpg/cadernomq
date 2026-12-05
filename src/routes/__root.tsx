import { useIsAdmin } from "@/lib/reports";
import {
  BookOpen,
  CircleUser,
  Globe,
  GraduationCap,
  Library,
  TriangleAlert,
  Layers,
  Target,
  Plus,
  Ellipsis,
  BookOpenCheck,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OWNER_EMAIL } from "@/lib/owner";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { AuthForm } from "@/components/AuthForm";
import { ReturnToApp } from "@/components/ReturnToApp";
import { NativeRuntime } from "@/components/NativeRuntime";
import { TutorialDialog, OPEN_TUTORIAL_EVENT } from "@/components/TutorialDialog";
import { useStore } from "@/lib/store";
import { supabase } from "@/integrations/supabase/client";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A página pode ter sido movida ou removida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Não foi possível carregar a página
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Atualize a página para tentar novamente.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Voltar ao início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Caderno de Questões" },
      { name: "theme-color", content: "#121214" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Caderno" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "description", content: "Resolva questões dos seus PDFs de prova." },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,600;1,9..144,400&family=IBM+Plex+Sans:wght@400;500;600&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const { ready, session, displayName } = useStore();
  const isAdmin = useIsAdmin(session?.user.id);
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const isCallback = pathname === "/auth/callback";
  const wide = [
    "/",
    "/banco-publico",
    "/erros",
    "/area-estudo",
    "/comunidade",
    "/flashcards",
    "/painel",
  ].includes(pathname.replace(/\/$/, "") || "/");

  async function switchAccount() {
    await supabase.auth.signOut({ scope: "local" });
    const { Capacitor } = await import("@capacitor/core");
    if (Capacitor.isNativePlatform()) {
      const { startNativeGoogle } = await import("@/lib/native-auth");
      await startNativeGoogle();
      return;
    }
    const { lovable } = await import("@/integrations/lovable/index");
    await lovable.auth.signInWithOAuth("google", { redirect_uri: window.location.origin, extraParams: { prompt: "select_account" } });
  }

  async function signOut() {
    await supabase.auth.signOut({ scope: "local" });
  }

  return (
    <QueryClientProvider client={queryClient}>
      <NativeRuntime />
      <header className="topbar-shell">
        <nav className="topbar mx-auto max-w-7xl px-4 lg:px-6" aria-label="Navegação do Caderno">
          <Link to="/" className="flex min-w-0 items-center gap-2 font-display text-xl">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-brand-wine text-primary-text">
              <BookOpen className="size-[18px]" aria-hidden="true" />
            </span>
            <span>
              Caderno<span className="text-primary-text">.</span>
            </span>
          </Link>
          {session && (
            <>
              <div className="topbar-tabs">
                <Link to="/banco-publico" className="nav-link">Banco Público</Link>
                <Link to="/" className="nav-link" activeOptions={{ exact: true }}>Meu Banco</Link>
                <Link to="/erros" className="nav-link">Revisar erros</Link>
                <Link to="/simulado" className="nav-link desktop-secondary">
                  Simulado
                </Link>
                <Link to="/flashcards" className="nav-link">Flashcards</Link>
                <Link to="/area-estudo" className="nav-link desktop-secondary">
                  Área de Estudo
                </Link>
                <Link to="/comunidade" className="nav-link desktop-secondary">
                  Comunidade
                </Link>
                <Link to="/painel" className="nav-link desktop-wide">
                  Painel
                </Link>
                {session.user.email?.toLowerCase() === OWNER_EMAIL && (
                  <Link to="/admins" className="nav-link desktop-wide">
                    Admins
                  </Link>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="topbar-overflow hidden md:inline-flex"
                      aria-label="Mais destinos"
                      title="Mais destinos"
                    >
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild className="min-[1100px]:hidden">
                      <Link to="/simulado">Simulado</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="min-[1100px]:hidden">
                      <Link to="/area-estudo">Área de Estudo</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="min-[1100px]:hidden">
                      <Link to="/comunidade">Comunidade</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="min-[1280px]:hidden">
                      <Link to="/painel">Painel</Link>
                    </DropdownMenuItem>
                    {session.user.email?.toLowerCase() === OWNER_EMAIL && (
                      <DropdownMenuItem asChild className="min-[1280px]:hidden">
                        <Link to="/admins">Admins</Link>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button asChild size="sm" className="shrink-0">
                  <Link to="/adicionar" aria-label="Adicionar questão">
                    <Plus />
                    <span>Adicionar</span>
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="hidden lg:inline-flex"
                  aria-label="Guia do Usuário"
                  title="Guia do Usuário"
                  onClick={() => window.dispatchEvent(new Event(OPEN_TUTORIAL_EVENT))}
                >
                  <BookOpenCheck />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Menu da conta"
                      title="Menu da conta"
                    >
                      <CircleUser />
                      <span className="hidden max-w-24 truncate min-[1400px]:inline">
                        {displayName ?? session.user.email}
                      </span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuItem asChild className="md:hidden">
                      <Link to="/painel">Painel</Link>
                    </DropdownMenuItem>
                    {session.user.email?.toLowerCase() === OWNER_EMAIL && (
                      <DropdownMenuItem asChild className="md:hidden">
                        <Link to="/admins">Admins</Link>
                      </DropdownMenuItem>
                    )}
                    {isAdmin && (
                      <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-3 py-2.5">
                        <Link to="/relatos">Erros reportados</Link>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-3 py-2.5">
                      <Link to="/comunidade">Comunidade</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer rounded-lg px-3 py-2.5" onSelect={() => window.dispatchEvent(new Event(OPEN_TUTORIAL_EVENT))}>
                      Guia do Usuário / Tutorial
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="cursor-pointer rounded-lg px-3 py-2.5" onSelect={() => void switchAccount()}>
                      Trocar conta
                    </DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer rounded-lg px-3 py-2.5" onSelect={() => void signOut()}>
                      Sair
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </>
          )}
        </nav>
      </header>
      <main
        data-session={session ? "" : undefined}
        className={`app-container mx-auto px-4 pb-12 lg:px-6 ${session && wide ? "max-w-7xl" : "max-w-3xl"}`}
      >
        {session && (
          <nav className="bottom-nav" aria-label="Navegação principal">
            <Link to="/banco-publico" className="bn-item"><Globe /><span>Público</span></Link>
            <Link to="/" className="bn-item" activeOptions={{ exact: true }}><Library /><span>Meu Banco</span></Link>
            <Link to="/erros" className="bn-item"><TriangleAlert /><span>Erros</span></Link>
            <Link to="/flashcards" className="bn-item"><Layers /><span>Flashcards</span></Link>
            <Link to="/area-estudo" className="bn-item"><GraduationCap /><span>Estudo</span></Link>
            <Link to="/simulado" className="bn-item"><Target /><span>Simulado</span></Link>
          </nav>
        )}
        {isCallback ? <Outlet /> : !ready ? <p className="py-16 text-center text-muted-foreground">Carregando…</p> : session ? <><ReturnToApp /><TutorialDialog /><Outlet /></> : <AuthForm />}
      </main>
      <Toaster richColors position="top-center" />
    </QueryClientProvider>
  );
}
