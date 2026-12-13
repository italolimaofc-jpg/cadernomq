import { accountQueryKey, useAccountProfile, useAdminRole } from "@/lib/account";
import {
  CircleUser,
  Globe,
  GraduationCap,
  Library,
  Plus,
  Ellipsis,
  BookOpenCheck,
  NotebookPen,
  LayoutDashboard,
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
import { Fragment, useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { AuthForm } from "@/components/AuthForm";
import { ReturnToApp } from "@/components/ReturnToApp";
import { NativeRuntime } from "@/components/NativeRuntime";
import { hideOfflineFlashcards, readOfflineFlashcardOwner, useOfflineFlashcardSync, usePrepareCadernoOffline } from "@/lib/flashcards-offline";
import { toast } from "sonner";
import { OfflineFlashcards, useCadernoOffline } from "@/components/OfflineFlashcards";
import { AndroidUpdateBanner } from "@/components/AndroidUpdateBanner";
import { WebUpdateBanner } from "@/components/WebUpdateBanner";
import { AndroidDownloadBanner } from "@/components/AndroidDownloadBanner";
import { TutorialDialog, OPEN_TUTORIAL_EVENT } from "@/components/TutorialDialog";
import { useSession } from "@/lib/store";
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
  const offline = useCadernoOffline();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  if (offline) return <p className="p-6">Esta área precisa de internet. <a href="/flashcards">Flashcards</a></p>;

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
      { title: "Caderno" },
      { name: "theme-color", content: "#121214" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Caderno" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "description", content: "Resolva questões dos seus PDFs de prova." },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "stylesheet", href: "/flashcards-offline/style.css" },
      { rel: "icon", href: "/caderno-favicon-vivo.png", type: "image/png", sizes: "48x48" },
      { rel: "icon", href: "/caderno-favicon-vivo.svg", type: "image/svg+xml", sizes: "any" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/caderno-touch-vivo.png" },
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
  return (
    <QueryClientProvider client={queryClient}>
      <App queryClient={queryClient} />
    </QueryClientProvider>
  );
}

function reportPendingOfflineReviews(count: number) {
  toast.info(`${count} avaliação(ões) offline ainda aguardam sincronização.`, { id: "flashcards-offline-pending" });
}

function App({ queryClient }: { queryClient: QueryClient }) {
  const { ready, session, accountVersion } = useSession();
  const offline = useCadernoOffline();
  usePrepareCadernoOffline();
  useOfflineFlashcardSync(ready, session?.user.id ?? null, reportPendingOfflineReviews);
  const { data: displayName } = useAccountProfile();
  const { data: isAdmin } = useAdminRole();
  useEffect(() => () => {
    queryClient.removeQueries({ queryKey: accountQueryKey(accountVersion) });
  }, [accountVersion, queryClient]);
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const isCallback = pathname === "/auth/callback";
  const flashcardsTab = pathname === "/flashcards" || pathname.startsWith("/flashcards/");
  const wide = [
    "/",
    "/banco-publico",
    "/erros",
    "/area-estudo",
    "/comunidade",
    "/flashcards",
    "/painel",
    "/simulado",
    "/caderno",
  ].includes(pathname.replace(/\/$/, "") || "/") || pathname.startsWith("/caderno/");

  async function switchAccount() {
    hideOfflineFlashcards();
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
    hideOfflineFlashcards();
    await supabase.auth.signOut({ scope: "local" });
  }

  return (
    <>
      <NativeRuntime />
      <a href="#conteudo" className="skip-link">
        Ir para o conteúdo
      </a>
      <header className="topbar-shell">
        <nav className="topbar mx-auto max-w-7xl px-4 lg:px-6" aria-label="Navegação do Caderno">
          <Link reloadDocument={offline} to="/" className="caderno-wordmark">
            <img
              src="/caderno-wordmark-vivo.svg"
              alt="Caderno"
              width={219}
              height={45}
              className="h-auto w-[clamp(7rem,15vw,8.25rem)] shrink-0"
            />
          </Link>
          {(session || offline) && (
            <>
              <div className="topbar-tabs">
                <Link reloadDocument={offline} to="/painel" className="nav-link">
                  Painel
                </Link>
                <Link reloadDocument={offline} to="/banco-publico" className="nav-link">
                  Banco Público
                </Link>
                <Link reloadDocument={offline} to="/" className="nav-link" activeOptions={{ exact: true }}>
                  Meu Banco
                </Link>
                <Link reloadDocument={offline} to="/caderno" className="nav-link">
                  Caderno
                </Link>
                <Link reloadDocument={offline} to="/area-estudo" className="nav-link">
                  Área de Estudo
                </Link>
              </div>
              <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="min-h-11 px-2"
                      aria-label="Mais destinos"
                    >
                      <Ellipsis aria-hidden="true" /> Mais
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuItem asChild>
                      <Link reloadDocument={offline} to="/erros">Revisar erros</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link reloadDocument={offline} to="/simulado">Simulado</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link reloadDocument={offline} to="/flashcards">Flashcards</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link reloadDocument={offline} to="/comunidade">Comunidade</Link>
                    </DropdownMenuItem>
                    {session?.user.email?.toLowerCase() === OWNER_EMAIL && (
                      <DropdownMenuItem asChild>
                        <Link reloadDocument={offline} to="/admins">Admins</Link>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="size-11 shrink-0 px-0 lg:w-auto lg:px-3"
                >
                  <Link reloadDocument={offline} to="/adicionar" aria-label="Adicionar questão">
                    <Plus />
                    <span className="hidden lg:inline">Adicionar</span>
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
                      className="min-h-11 px-2"
                      aria-label={displayName || session?.user.email ? `Menu da conta de ${displayName ?? session?.user.email}` : "Menu da conta"}
                      title="Menu da conta"
                    >
                      <CircleUser />
                      <span className="hidden max-w-24 truncate min-[1400px]:inline">
                        {displayName ?? session?.user.email}
                      </span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    {isAdmin && (
                      <DropdownMenuItem asChild className="cursor-pointer rounded-lg px-3 py-2.5">
                        <Link reloadDocument={offline} to="/relatos">Erros reportados</Link>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      className="cursor-pointer rounded-lg px-3 py-2.5"
                      onSelect={() => window.dispatchEvent(new Event(OPEN_TUTORIAL_EVENT))}
                    >
                      Guia do Usuário / Tutorial
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="cursor-pointer rounded-lg px-3 py-2.5"
                      onSelect={() => void switchAccount()}
                    >
                      Trocar conta
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="cursor-pointer rounded-lg px-3 py-2.5"
                      onSelect={() => void signOut()}
                    >
                      Sair
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </>
          )}
        </nav>
      </header>
      {session && (
        <nav className="bottom-nav" aria-label="Navegação principal">
          <Link reloadDocument={offline} to="/painel" className="bn-item">
            <LayoutDashboard aria-hidden="true" />
            <span>Painel</span>
          </Link>
          <Link reloadDocument={offline} to="/banco-publico" className="bn-item" aria-label="Banco Público">
            <Globe aria-hidden="true" />
            <span>Público</span>
          </Link>
          <Link reloadDocument={offline} to="/" className="bn-item" activeOptions={{ exact: true }}>
            <Library aria-hidden="true" />
            <span>Meu Banco</span>
          </Link>
          <Link reloadDocument={offline} to="/caderno" className="bn-item">
            <NotebookPen aria-hidden="true" />
            <span>Caderno</span>
          </Link>
          <Link reloadDocument={offline} to="/area-estudo" className="bn-item" aria-label="Área de Estudo">
            <GraduationCap aria-hidden="true" />
            <span>Estudo</span>
          </Link>
        </nav>
      )}
      <main
        id="conteudo"
        tabIndex={-1}
        data-session={session ? "" : undefined}
        className={`app-container mx-auto px-4 pb-12 lg:px-6 ${session && wide ? "max-w-7xl" : "max-w-3xl"}`}
      >
        {offline && <p className="mt-3 text-sm text-muted-foreground" role="status">Você está offline</p>}
        {!offline && !isCallback && ready && <AndroidUpdateBanner />}
        {!offline && !isCallback && ready && <WebUpdateBanner pathname={pathname} />}
        {!offline && !isCallback && ready && (!session || pathname === "/" || pathname === "/painel") && <AndroidDownloadBanner />}
        {offline ? (
          flashcardsTab ? (
            <div className="space-y-4 py-4">
              <h1 className="study-title">Flashcards</h1>
              <OfflineFlashcards key={accountVersion} owner={session?.user.id ?? readOfflineFlashcardOwner()} />
            </div>
          ) : <p className="py-8">Esta área precisa de internet</p>
        ) : isCallback ? (
          <Outlet />
        ) : !ready ? (
          <p className="py-16 text-center text-muted-foreground">Carregando…</p>
        ) : session ? (
          <Fragment key={accountVersion}>
            <ReturnToApp />
            <TutorialDialog />
            <Outlet />
          </Fragment>
        ) : (
          <AuthForm />
        )}
      </main>
      <Toaster richColors position="top-center" />
    </>
  );
}
