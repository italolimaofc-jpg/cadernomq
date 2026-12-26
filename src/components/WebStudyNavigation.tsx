import { useEffect, useRef, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Activity,
  LayoutDashboard,
  BookOpen,
  BookMarked,
  UsersRound,
  GraduationCap,
  ClipboardCheck,
  RotateCcw,
  Layers,
  Book,
  Package,
  Users,
  PlusCircle,
  FileJson,
  FileUp,
  FileText,
  CircleUser,
  Settings,
  BookOpenCheck,
  Shield,
  TriangleAlert,
  ShieldCheck,
  Sparkles,
  LogOut,
  RefreshCw,
  Menu,
  X,
  type LucideIcon,
} from "lucide-react";
import { ProfileAvatar } from "@/components/ProfileIdentity";

const primary = [
  { label: "Painel", icon: LayoutDashboard, glyph: "home", to: "/painel", mobile: ["Painel"] },
  { label: "Banco", icon: BookOpen, glyph: "description", to: "/banco-publico", mobile: ["Banco"] },
  { label: "Cadernos", icon: Book, glyph: "book", to: "/caderno", mobile: ["Cadernos"] },
  {
    label: "Área de Estudos",
    icon: GraduationCap,
    glyph: "school",
    to: "/area-estudo",
    mobile: ["Área de", "Estudos"],
  },
] as const;
const directLinks = [
  { label: "Meu Banco", icon: BookMarked, glyph: "bookmark", to: "/meu-banco" },
  { label: "Comunidade", icon: UsersRound, glyph: "groups", to: "/comunidade" },
] as const;

// Keep the original outline mark and the word together, independent of raster-image layout rules.
export function WebBrandWordmark() {
  return (
    <span className="editorial-wordmark" aria-hidden="true">
      <svg className="editorial-brand-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.55} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 20.25 C10.45 18.55 8.4 17.9 5.9 18.1 L2.8 18.32 Q1.9 18.39 1.9 17.45 V5.78 Q1.9 4.86 2.82 4.79 L6.05 4.57 C8.52 4.4 10.55 5.08 12 6.65 C13.45 5.08 15.48 4.4 17.95 4.57 L21.18 4.79 Q22.1 4.86 22.1 5.78 V17.45 Q22.1 18.39 21.2 18.32 L18.1 18.1 C15.6 17.9 13.55 18.55 12 20.25 Z M12 6.65 V20.25" />
      </svg>
      <span>Caderno<span className="editorial-logo-dot">.</span></span>
    </span>
  );
}

export function MaterialSymbol({
  name,
  fallback: Fallback,
}: {
  name: string;
  fallback: LucideIcon;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!document.fonts) return;
    void document.fonts.ready
      .then(() => document.fonts.load('24px "Material Symbols Outlined"', name))
      .then((fonts) => {
        if (alive) setReady(fonts.length > 0);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [name]);
  return ready ? (
    <span aria-hidden="true" className="material-symbols-outlined">
      {name}
    </span>
  ) : (
    <Fallback aria-hidden="true" className="size-6" strokeWidth={1.75} />
  );
}

export function WebQuickLinks({ offline }: { offline: boolean }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <div className="web-direct-links" aria-label="Acesso rápido">
      {directLinks.filter(({ to }) => to !== "/meu-banco").map(({ label, glyph, to, icon }) => (
        <Link
          key={to}
          to={to}
          reloadDocument={offline}
          preload={false}
          className="nav-link web-direct-link"
          aria-label={label}
          title={label}
          aria-current={matchesPath(pathname, to) ? "page" : undefined}
          data-status={matchesPath(pathname, to) ? "active" : undefined}
        >
          <MaterialSymbol name={glyph} fallback={icon} />
          <span className="web-direct-label">{label}</span>
        </Link>
      ))}
    </div>
  );
}

function matchesPath(path: string, target: string) {
  const current = path.replace(/\/$/, "") || "/";
  return (
    (target === "/painel" && current === "/") ||
    current === target ||
    current.startsWith(target + "/")
  );
}

export function WebPrimaryNav({ mobile = false, offline }: { mobile?: boolean; offline: boolean }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <div
      className={mobile ? "web-primary-mobile contents" : "web-primary-desktop"}
      data-web-primary={mobile ? "mobile" : "desktop"}
    >
      {primary.map(({ label, glyph, to, mobile: lines, icon }) => {
        const active =
          matchesPath(pathname, to) ||
          (to === "/banco-publico" && matchesPath(pathname, "/meu-banco"));
        return (
          <Link
            key={to}
            to={to}
            search={{}}
            preload={false}
            reloadDocument={offline}
            activeOptions={{ exact: false, includeSearch: false }}
            className={mobile ? "bn-item web-primary-link" : "nav-link web-primary-link"}
            data-status={active ? "active" : undefined}
            aria-label={label}
            aria-current={active ? "page" : undefined}
          >
            <MaterialSymbol name={glyph} fallback={icon} />
            {mobile ? (
              <span className="web-primary-mobile-label">
                {lines.map((line) => (
                  <span key={line}>{line}</span>
                ))}
              </span>
            ) : (
              <span>{label}</span>
            )}
          </Link>
        );
      })}
    </div>
  );
}

type MenuDestination =
  | "/painel"
  | "/banco-publico"
  | "/meu-banco"
  | "/comunidade"
  | "/area-estudo"
  | "/simulado"
  | "/erros"
  | "/flashcards"
  | "/caderno"
  | "/adicionar"
  | "/flashcards/novo"
  | "/flashcards/ia"
  | "/privacidade"
  | "/colaboracao-ia"
  | "/monitoramento"
  | "/relatos"
  | "/admins";
type Entry = {
  label: string;
  icon: LucideIcon;
  to: MenuDestination;
  hash?: string;
  search?: { groupTab?: true; novoResumo?: true; tab?: "resumo" };
};
const study: Entry[] = [
  { label: "Simulados", icon: ClipboardCheck, to: "/simulado" },
  { label: "Revisão de erros", icon: RotateCcw, to: "/erros" },
  { label: "Flashcards", icon: Layers, to: "/flashcards" },
  { label: "Meus cadernos", icon: Book, to: "/caderno" },
  { label: "Kits de estudo", icon: Package, to: "/area-estudo", hash: "kits-de-estudo" },
  { label: "Meus grupos", icon: Users, to: "/comunidade", search: { groupTab: true } },
];
const create: Entry[] = [
  { label: "Adicionar questão", icon: PlusCircle, to: "/adicionar" },
  { label: "Importar questões em JSON", icon: FileJson, to: "/adicionar", hash: "json" },
  { label: "Importar prova em PDF", icon: FileUp, to: "/meu-banco", hash: "pdf" },
  {
    label: "Novo resumo",
    icon: FileText,
    to: "/area-estudo",
    search: { novoResumo: true, tab: "resumo" },
  },
  { label: "Criar flashcards", icon: Layers, to: "/flashcards/novo" },
  { label: "Gerar flashcards com IA", icon: Sparkles, to: "/flashcards/ia" },
];
type DrawerProps = {
  offline: boolean;
  name: string;
  avatarPath?: string | null | undefined;
  isAdmin: boolean;
  isOwner: boolean;
  onAccount: () => void;
  onSettings: () => void;
  onTutorial: () => void;
  onSwitchAccount: () => void;
  onSignOut: () => void;
};

export function WebMenuDrawer({
  offline,
  name,
  avatarPath,
  isAdmin,
  isOwner,
  onAccount,
  onSettings,
  onTutorial,
  onSwitchAccount,
  onSignOut,
}: DrawerProps) {
  const [open, setOpen] = useState(false);
  const location = useRouterState({ select: (s) => s.location });
  const path = location.pathname;
  const pending = useRef<(() => void) | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const routeKey = location.href;
  useEffect(() => {
    setOpen(false);
  }, [routeKey]);

  function run(action: () => void) {
    pending.current = action;
    setOpen(false);
  }
  function current(entry: Entry) {
    if (!matchesPath(path, entry.to)) return false;
    if (entry.hash) return location.hash === entry.hash;
    if (entry.search?.groupTab) return !!location.search.groupTab || !!location.search.group;
    if (entry.search?.novoResumo) return false;
    if (entry.to === "/comunidade") return !location.search.groupTab && !location.search.group;
    if (entry.to === "/area-estudo")
      return location.hash !== "kits-de-estudo" && !location.search.studyKit;
    if (entry.to === "/meu-banco" || entry.to === "/adicionar")
      return location.hash !== "pdf" && location.hash !== "json";
    if (entry.to === "/flashcards")
      return !path.startsWith("/flashcards/novo") && !path.startsWith("/flashcards/ia");
    return true;
  }
  function menuLink(entry: Entry) {
    const Icon = entry.icon,
      active = current(entry);
    return (
      <Dialog.Close asChild key={entry.label}>
        <Link
          to={entry.to}
          search={entry.search ?? {}}
          {...(entry.hash ? { hash: entry.hash } : {})}
          preload={false}
          reloadDocument={offline}
          activeOptions={{ exact: false, includeSearch: false }}
          className="web-menu-row"
          data-status={active ? "active" : undefined}
          aria-current={active ? "page" : undefined}
        >
          <Icon aria-hidden="true" />
          <span>{entry.label}</span>
          {active && <span className="web-menu-dot" aria-hidden="true" />}
        </Link>
      </Dialog.Close>
    );
  }
  const action = (label: string, Icon: LucideIcon, fn: () => void) => (
    <button type="button" className="web-menu-row" onClick={() => run(fn)}>
      <Icon aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <span className="web-menu-separator" aria-hidden="true" />
      <Dialog.Trigger asChild>
        <button className="web-menu-trigger" type="button" aria-label="Todas as funções">
          <Menu aria-hidden="true" />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="web-menu-overlay" />
        <Dialog.Content
          className="web-menu-drawer"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            closeButton.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            if (pending.current) {
              e.preventDefault();
              const fn = pending.current;
              pending.current = null;
              fn();
            }
          }}
        >
          <header className="web-menu-header">
            <span className="web-menu-symbol">
              <Menu aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="font-display text-2xl font-semibold leading-tight">
                Menu
              </Dialog.Title>
              <Dialog.Description className="text-xs text-muted-foreground">
                Todas as funções do Caderno
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="web-menu-close"
                aria-label="Fechar menu"
                ref={closeButton}
                data-menu-close
              >
                <X aria-hidden="true" />
              </button>
            </Dialog.Close>
          </header>
          <nav className="web-menu-scroll" aria-label="Todas as funções do site">
            <section className="web-menu-section" aria-labelledby="web-menu-study">
              <h3 id="web-menu-study">Estudo e revisão</h3>
              {study.map(menuLink)}
            </section>
            {!offline && (
              <section className="web-menu-section" aria-labelledby="web-menu-create">
                <h3 id="web-menu-create">Criar e importar</h3>
                {create.map(menuLink)}
              </section>
            )}
            <section className="web-menu-section" aria-labelledby="web-menu-primary">
              <h3 id="web-menu-primary">Navegação principal</h3>
              {[...primary, ...directLinks].map(menuLink)}
            </section>
            <section className="web-menu-section" aria-labelledby="web-menu-account">
              <h3 id="web-menu-account">Conta e suporte</h3>
              {action("Minha conta", CircleUser, onAccount)}
              {action("Configurações", Settings, onSettings)}
              {action("Guia do usuário", BookOpenCheck, onTutorial)}
              {menuLink({ label: "Privacidade", icon: Shield, to: "/privacidade" })}
              {action("Trocar conta", RefreshCw, onSwitchAccount)}
            </section>
            {(isAdmin || isOwner) && (
              <section className="web-menu-section" aria-labelledby="web-menu-admin">
                <h3 id="web-menu-admin">Administração</h3>
                {isAdmin &&
                  menuLink({
                    label: "Gerenciar Banco Público",
                    icon: BookOpen,
                    to: "/banco-publico",
                  })}
                {isAdmin &&
                  menuLink({ label: "Erros reportados", icon: TriangleAlert, to: "/relatos" })}
                {isAdmin &&
                  menuLink({ label: "Monitoramento", icon: Activity, to: "/monitoramento" })}
                {isAdmin && menuLink({ label: "Colaboração com IA", icon: Sparkles, to: "/colaboracao-ia" })}
                {isOwner &&
                  menuLink({ label: "Administradores", icon: ShieldCheck, to: "/admins" })}
              </section>
            )}
          </nav>
          <div className="web-menu-scrollhint" aria-hidden="true">
            ↓ Role para ver mais atalhos
          </div>
          <footer className="web-menu-footer">
            <button type="button" onClick={() => run(onAccount)} className="web-menu-profile">
              <ProfileAvatar name={name} path={avatarPath} className="size-9" />
              <span className="min-w-0">
                <strong className="block truncate text-foreground">{name}</strong>
                <span className="text-xs text-muted-foreground">Minha conta</span>
              </span>
            </button>
            <button
              type="button"
              className="web-menu-close"
              aria-label="Sair da conta"
              onClick={() => run(onSignOut)}
            >
              <LogOut aria-hidden="true" />
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
