import { useIsAdmin } from "@/lib/reports";
import { BookOpen, CircleUser, Globe, GraduationCap, Library, TriangleAlert, Layers, Target, Plus } from "lucide-react";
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
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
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
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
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
      { name: "theme-color", content: "#0a0a0a" },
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
  const isCallback = useRouterState({ select: (r) => r.location.pathname }) === "/auth/callback";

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
        <nav className="topbar mx-auto max-w-7xl px-5">
          <Link to="/" className="flex min-w-0 items-center gap-2 font-display text-xl">
            <BookOpen className="h-6 w-6 text-primary" />
            <span>Caderno<span className="text-primary">.</span></span>
          </Link>
          {session && (
            <>
              <div className="topbar-tabs">
                <Link to="/banco-publico" className="nav-link">Banco Público</Link>
                <Link to="/" className="nav-link" activeOptions={{ exact: true }}>Meu Banco</Link>
                <Link to="/erros" className="nav-link">Revisar erros</Link>
                <Link to="/simulado" className="nav-link">Simulado</Link>
                <Link to="/flashcards" className="nav-link">Flashcards</Link>
                <Link to="/area-estudo" className="nav-link">Área de Estudo</Link>
                <Link to="/comunidade" className="nav-link">Comunidade</Link>
                <Link to="/painel" className="nav-link tab-extra">Painel</Link>
                {session.user.email?.toLowerCase() === OWNER_EMAIL && <Link to="/admins" className="nav-link tab-extra">Admins</Link>}
              </div>
              <div className="flex items-center gap-2 shrink-0 sm:gap-3">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label="Menu da conta"
                    className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <CircleUser className="h-7 w-7 shrink-0" />
                    <span className="hidden max-w-[9rem] truncate sm:inline">{displayName ?? session.user.email}</span>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44 rounded-xl border-border bg-card p-1 text-sm shadow-lg">
                    <DropdownMenuItem asChild className="menu-extra cursor-pointer rounded-lg px-3 py-2.5">
                      <Link to="/painel">Painel</Link>
                    </DropdownMenuItem>
                    {session.user.email?.toLowerCase() === OWNER_EMAIL && (
                      <DropdownMenuItem asChild className="menu-extra cursor-pointer rounded-lg px-3 py-2.5">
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
                <Button asChild size="sm" className="shrink-0 px-2.5 min-[400px]:px-4">
                  <Link to="/adicionar" aria-label="Adicionar questão"><Plus /><span className="hidden min-[400px]:inline">Adicionar</span></Link>
                </Button>
              </div>
            </>
          )}
        </nav>
      </header>
      <div className="app-container mx-auto max-w-3xl px-5 pb-24">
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
      </div>
      <Toaster richColors position="top-center" />
    </QueryClientProvider>
  );
}
