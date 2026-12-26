import { ProfileAvatar, ProfileEditor } from "@/components/ProfileIdentity";
import { takeGroupInviteAfterLogin } from "@/lib/study-groups";
import { takeKitAfterLogin } from "@/lib/study-kits";
import { destinoInicialWeb } from "@/lib/entrada-web";
import { bootReading, ReadingSettings } from "@/components/ReadingSettings";
import { usePageFocus } from "@/hooks/use-page-focus";
import { StudyNav, CreateMenu } from "@/components/StudyNav";
import { WebPrimaryNav, WebMenuDrawer, WebQuickLinks } from "@/components/WebStudyNavigation";
import { useExamMode } from "@/lib/exam-mode";
import { isNativeShell } from "@/lib/platform";
import { accountQueryKey, useAccountIdentity, useAdminRole } from "@/lib/account";
import {
  Activity,
  BookOpen,
  BookOpenCheck,
  ChevronDown,
  CircleUser,
  LogOut,
  RefreshCw,
  Settings,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AiSettings } from "@/components/ByokDialog";
import { useAiSettings } from "@/lib/use-ai-settings";
import { ReviewSettings } from "@/components/ReviewSettings";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OWNER_EMAIL } from "@/lib/owner";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  useNavigate,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { RecoveryForm } from "@/components/RecoveryForm";
import { AuthForm } from "@/components/AuthForm";
import { ReturnToApp } from "@/components/ReturnToApp";
import { NativeRuntime } from "@/components/NativeRuntime";
import {
  hideOfflineFlashcards,
  readOfflineFlashcardOwner,
  useOfflineFlashcardSync,
  usePrepareCadernoOffline,
} from "@/lib/flashcards-offline";
import { toast } from "sonner";
import { OfflineFlashcards, useCadernoOffline } from "@/components/OfflineFlashcards";
import { AdminServerAlertNotifier } from "@/components/AdminServerAlerts";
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

  if (offline)
    return (
      <p className="p-6">
        Esta área precisa de internet. <a href="/flashcards">Flashcards</a>
      </p>
    );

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
      { rel: "icon", href: "/editorial/icone-marca.webp", type: "image/webp" },
      { rel: "icon", href: "/caderno-favicon-vivo.svg", type: "image/svg+xml", sizes: "any" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/caderno-touch-vivo.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Lora:wght@400;500;600;700&family=Roboto:wght@400;500;700&family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0,0&display=swap",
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
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootReading }} />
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
  const path = useRouterState({select:r=>r.location.pathname});
  if (path.replace(/\/$/,"") === "/colaborar-ia") {
    return <QueryClientProvider client={queryClient}><Outlet /></QueryClientProvider>;
  }
  return (
    <QueryClientProvider client={queryClient}>
      <App queryClient={queryClient} />
    </QueryClientProvider>
  );
}

function reportPendingOfflineReviews(count: number) {
  toast.info(`${count} avaliação(ões) offline ainda aguardam sincronização.`, {
    id: "flashcards-offline-pending",
  });
}

function App({ queryClient }: { queryClient: QueryClient }) {
  const { ready, session, accountVersion, recovering } = useSession();
  const offline = useCadernoOffline();
  usePrepareCadernoOffline();
  useOfflineFlashcardSync(ready, session?.user.id ?? null, reportPendingOfflineReviews);
  const { data: identity } = useAccountIdentity();
  const displayName = identity?.display_name;
  const { data: isAdmin } = useAdminRole();
  const [accountOpen, setAccountOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const aiSettings = useAiSettings();

  useEffect(
    () => () => {
      queryClient.removeQueries({ queryKey: accountQueryKey(accountVersion) });
    },
    [accountVersion, queryClient],
  );
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  usePageFocus(pathname);
  const exam = useExamMode();
  const isCallback = pathname === "/auth/callback";
  const navigateAfterLogin = useNavigate();
  const entradaVerificada = useRef<string | undefined>(undefined);
  const conta = session?.user.id;
  useEffect(() => {
    if (!conta || !ready || offline || isNativeShell || isCallback) {
      entradaVerificada.current = undefined;
      return;
    }
    // Login OAuth e navegação inicial dividem a mesma decisão, sem disputar dois redirects.
    const visita = conta + ":" + pathname;
    if (entradaVerificada.current === visita) return;
    entradaVerificada.current = visita;
    const destino = destinoInicialWeb(pathname, takeKitAfterLogin, takeGroupInviteAfterLogin);
    if (destino) void navigateAfterLogin(destino);
  }, [conta, ready, offline, isCallback, pathname, navigateAfterLogin]);
  const flashcardsTab = pathname === "/flashcards" || pathname.startsWith("/flashcards/");
  const isOwner = session?.user.email?.toLowerCase() === OWNER_EMAIL;
  const wide =
    [
      "/",
      "/banco-publico",
      "/meu-banco",
      "/erros",
      "/area-estudo",
      "/comunidade",
      "/flashcards",
      "/painel",
      "/simulado",
      "/caderno",
    ].includes(pathname.replace(/\/$/, "") || "/") ||
    pathname.startsWith("/caderno/") ||
    pathname.startsWith("/area-estudo/");

  function restoreAccount(event: Event) {
    const anchor = document.getElementById("web-more-trigger");
    if (anchor) {
      event.preventDefault();
      anchor.focus();
    }
  }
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
    await lovable.auth.signInWithOAuth("google", {
      redirect_uri: window.location.origin,
      extraParams: { prompt: "select_account" },
    });
  }

  async function signOut() {
    hideOfflineFlashcards();
    await supabase.auth.signOut({ scope: "local" });
  }

  if (pathname.replace(/\/$/, "") === "/privacidade") {
    return (
      <>
        <NativeRuntime />
        <Outlet />
      </>
    );
  }

  return (
    <>
      <NativeRuntime />
      <a href="#conteudo" className="skip-link">
        Ir para o conteúdo
      </a>

      <header className="topbar-shell">
        <nav className="topbar mx-auto max-w-7xl px-4 lg:px-6" aria-label="Navegação do Caderno">
          <Link
            reloadDocument={offline}
            to="/painel"
            activeProps={{ "aria-current": undefined }}
            className="caderno-wordmark"
            aria-label="Caderno — Painel"
          >
            <img
              src="/caderno-wordmark-vivo.svg"
              alt="Caderno"
              width={219}
              height={45}
              className="legacy-wordmark h-auto w-[clamp(7rem,15vw,8.25rem)] shrink-0"
            />
            {!isNativeShell && <span className="editorial-wordmark" aria-hidden="true"><img src="/editorial/icone-marca.webp" width={32} height={32} alt="" /><span>Caderno<span className="editorial-logo-dot">.</span></span></span>}
          </Link>
          {!recovering && (session || offline) && (
            <>
              {isNativeShell ? <StudyNav offline={offline} /> : <WebPrimaryNav offline={offline} />}
              <div
                className={isNativeShell ? "flex shrink-0 items-center gap-1" : "web-nav-controls"}
              >
                {isNativeShell && !offline && <CreateMenu />}
                {!isNativeShell && <WebQuickLinks offline={offline} />}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="min-h-10 rounded-full px-3 text-muted-foreground hover:bg-card hover:text-foreground data-[state=open]:bg-brand-wine data-[state=open]:text-foreground"
                      id="web-more-trigger"
                      aria-label="Menu da conta"
                    >
                      <ProfileAvatar
                        name={displayName ?? "Estudante"}
                        path={identity?.avatar_path}
                        className="size-7"
                      />
                      <span className="hidden sm:inline">Conta</span>
                      <ChevronDown
                        className="hidden size-3.5 opacity-75 md:inline"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="web-more-menu w-60" sideOffset={6}>
                    {(displayName || session?.user.email) && (
                      <DropdownMenuLabel className="truncate px-3 py-1 text-xs font-normal text-muted-foreground">
                        {displayName ?? session?.user.email}
                      </DropdownMenuLabel>
                    )}
                    <DropdownMenuItem onSelect={() => setAccountOpen(true)}>
                      <CircleUser aria-hidden="true" /> Minha conta
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setSettingsOpen(true)}>
                      <Settings aria-hidden="true" /> Configurações
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => window.dispatchEvent(new Event(OPEN_TUTORIAL_EVENT))}
                    >
                      <BookOpenCheck aria-hidden="true" /> Guia do Usuário
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void switchAccount()}>
                      <RefreshCw aria-hidden="true" /> Trocar conta
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void signOut()}><LogOut aria-hidden="true" /> Sair</DropdownMenuItem>
                    {(isAdmin || isOwner) && <DropdownMenuLabel>Administração</DropdownMenuLabel>}
                    {isAdmin && (
                      <DropdownMenuItem asChild>
                        <Link to="/banco-publico"><BookOpen aria-hidden="true" /> Gerenciar Banco Público</Link>
                      </DropdownMenuItem>
                    )}
                    {isAdmin && (
                      <DropdownMenuItem asChild>
                        <Link reloadDocument={offline} to="/relatos">
                          <TriangleAlert aria-hidden="true" /> Erros reportados
                        </Link>
                      </DropdownMenuItem>
                    )}
                    {isAdmin && (
                      <>
                <DropdownMenuItem asChild><Link reloadDocument={offline} to="/monitoramento"><Activity aria-hidden="true" /> Monitoramento</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link reloadDocument={offline} to="/colaboracao-ia"><ShieldCheck aria-hidden="true" /> Colaboração com IA</Link></DropdownMenuItem>
                </>
                    )}
                    {isOwner && (
                      <DropdownMenuItem asChild>
                        <Link reloadDocument={offline} to="/admins">
                          <ShieldCheck aria-hidden="true" /> Admins
                        </Link>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                {!isNativeShell && (
                  <WebMenuDrawer
                    offline={offline}
                    name={displayName ?? "Estudante"}
                    avatarPath={identity?.avatar_path}
                    isAdmin={!!isAdmin}
                    isOwner={isOwner}
                    onAccount={() => setAccountOpen(true)}
                    onSettings={() => setSettingsOpen(true)}
                    onTutorial={() => window.dispatchEvent(new Event(OPEN_TUTORIAL_EVENT))}
                    onSwitchAccount={() => void switchAccount()}
                    onSignOut={() => void signOut()}
                  />
                )}
              </div>
            </>
          )}
        </nav>
      </header>
      {session && !recovering && (
        <nav className="bottom-nav" aria-label="Navegação principal">
          {isNativeShell ? (
            <StudyNav offline={offline} mobile />
          ) : (
            <WebPrimaryNav offline={offline} mobile />
          )}
        </nav>
      )}
      <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
        <DialogContent
          onCloseAutoFocus={restoreAccount}
          className="max-w-lg max-h-[90dvh] overflow-auto"
        >
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Minha conta</DialogTitle>
            <DialogDescription>
              {displayName ? `${displayName} · ` : ""}
              {session?.user.email ?? "Sessão offline"}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5">
            {session?.user.id && !offline && identity && (
              <ProfileEditor owner={session.user.id} identity={identity} />
            )}
            {isAdmin && (
              <Button
                asChild
                variant="outline"
                className="min-h-11 w-full justify-start"
                onClick={() => setAccountOpen(false)}
              >
                <Link reloadDocument={offline} to="/relatos">
                  <TriangleAlert aria-hidden="true" /> Erros reportados
                </Link>
              </Button>
            )}
            {isAdmin && (
              <Button asChild variant="outline" className="min-h-11 w-full justify-start" onClick={() => setAccountOpen(false)}>
                <Link reloadDocument={offline} to="/monitoramento"><Activity aria-hidden="true" /> Monitoramento</Link>
              </Button>
            )}
            {isOwner && (
              <Button
                asChild
                variant="outline"
                className="min-h-11 w-full justify-start"
                onClick={() => setAccountOpen(false)}
              >
                <Link reloadDocument={offline} to="/admins">
                  <ShieldCheck aria-hidden="true" /> Administradores
                </Link>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full justify-start"
              onClick={() => {
                setAccountOpen(false);
                void switchAccount();
              }}
            >
              <RefreshCw aria-hidden="true" /> Trocar conta
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full justify-start text-destructive hover:text-destructive"
              onClick={() => {
                setAccountOpen(false);
                void signOut();
              }}
            >
              <LogOut aria-hidden="true" /> Sair
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent
          onCloseAutoFocus={restoreAccount}
          className="max-w-md max-h-[90dvh] overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Configurações</DialogTitle>
            <DialogDescription>
              Preferências de revisão, chave própria de IA e guia do usuário.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            <section className="space-y-3 border-b border-border pb-4">
              <h3 className="text-sm font-semibold text-foreground">Revisão de erros</h3>
              <ReviewSettings />
            </section>
            <ReadingSettings />
            <section className="space-y-2 border-b border-border pb-4">
              <h3 className="text-sm font-semibold text-foreground">Inteligência Artificial</h3>
              <AiSettings settings={aiSettings} />
            </section>
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => {
                  setSettingsOpen(false);
                  window.dispatchEvent(new Event(OPEN_TUTORIAL_EVENT));
                }}
              >
                <BookOpenCheck aria-hidden="true" /> Abrir Guia do Usuário
              </Button>
              <Button type="button" className="min-h-11" onClick={() => setSettingsOpen(false)}>
                Concluir
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <main
        id="conteudo"
        tabIndex={-1}
        data-session={session ? "" : undefined}
        className={`app-container mx-auto px-4 pb-12 lg:px-6 ${session && wide ? "max-w-7xl" : "max-w-3xl"}`}
      >
        {offline && (
          <p className="mt-3 text-sm text-muted-foreground" role="status">
            Você está offline
          </p>
        )}
        {!offline && !isCallback && ready && <AndroidUpdateBanner />}
        {!offline && !isCallback && ready && <WebUpdateBanner pathname={pathname} />}
        {!offline &&
          !isCallback &&
          ready &&
          (!session || pathname === "/" || pathname === "/painel") && <AndroidDownloadBanner />}
        {offline ? (
          flashcardsTab ? (
            <div className="space-y-4 py-4">
              <h1 className="study-title">Flashcards</h1>
              <OfflineFlashcards
                key={accountVersion}
                owner={session?.user.id ?? readOfflineFlashcardOwner()}
              />
            </div>
          ) : (
            <p className="py-8">Esta área precisa de internet</p>
          )
        ) : isCallback ? (
          <Outlet />
        ) : !ready ? (
          <p className="py-16 text-center text-muted-foreground">Carregando…</p>
        ) : recovering ? (
          <RecoveryForm />
        ) : session ? (
          <Fragment key={accountVersion}>
            <ReturnToApp />
            {isAdmin===true&&!offline&&<AdminServerAlertNotifier/>}
            <TutorialDialog
              suppressInvite={
                exam ||
                pathname.startsWith("/flashcards/estudar/") ||
                pathname.startsWith("/simulado")
              }
            />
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
