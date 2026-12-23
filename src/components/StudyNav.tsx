import { Link, useRouterState } from "@tanstack/react-router";

import { Home, Library, RotateCcw, GraduationCap, BookOpen, Plus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { isNativeShell } from "@/lib/platform";
import { Button } from "@/components/ui/button";

const groups = [
  { label: "Início", icon: Home, items: [["Painel", "/painel"]] },
  {
    label: "Questões",
    icon: BookOpen,
    items: [
      ["Banco Público", "/banco-publico"],
      ["Meu Banco", isNativeShell ? "/" : "/meu-banco"],
      ["Simulados", "/simulado"],
    ],
  },
  {
    label: "Revisar",
    icon: RotateCcw,
    items: [
      ["Revisão de erros", "/erros"],
      ["Flashcards", "/flashcards"],
    ],
  },
  {
    label: "Estudar",
    icon: GraduationCap,
    items: [
      ["Área de Estudo e resumos", "/area-estudo"],
      ["Meus kits", "/area-estudo"],
    ],
  },
  {
    label: "Biblioteca",
    icon: Library,
    items: [
      ["Meus cadernos", "/caderno"],
      ["Comunidade", "/comunidade"],
      ["Meus grupos", "/comunidade"],
    ],
  },
] as const;
export function StudyNav({ mobile = false, offline }: { mobile?: boolean; offline: boolean }) {
  const { pathname, search, hash } = useRouterState({ select: (s) => s.location });
  const path = pathname.replace(/\/$/, "") || "/";
  const personalKit = path === "/area-estudo" && (!!search.studyKit || hash === "kits-de-estudo");
  function active(label: string, to: string) {
    if (to === "/area-estudo" && path === to)
      return label === (personalKit ? "Meus kits" : "Área de Estudo e resumos");
    if (label === "Meus kits") return false;
    if (to === "/comunidade")
      return (
        path === to && label === (search.groupTab || search.group ? "Meus grupos" : "Comunidade")
      );
    return path === to || (to !== "/" && path.startsWith(to + "/"));
  }
  return (
    <div className={mobile ? "contents" : "topbar-tabs"}>
      {groups.map(({ label, items, icon: Icon }) => {
        const selected = items.some(([title, to]) => active(title, to));
        const props = {
          className: mobile ? "bn-item" : "nav-link",
          "data-status": selected ? "active" : undefined,
        };
        const content = (
          <>
            <Icon className={mobile ? "size-5" : "hidden size-4 xl:block"} aria-hidden="true" />
            <span>{label}</span>
          </>
        );
        if (label === "Início")
          return (
            <Link
              key={label}
              {...props}
              reloadDocument={offline}
              to="/painel"
              activeOptions={{ exact: true }}
            >
              {content}
            </Link>
          );
        return (
          <DropdownMenu key={label}>
            <DropdownMenuTrigger {...props} aria-label={selected ? label + ", seção atual" : label}>
              {content}
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="w-56"
              side={mobile ? "top" : "bottom"}
              collisionPadding={8}
            >
              {items.map(([title, to]) => (
                <DropdownMenuItem key={title} asChild>
                  <Link
                    to={to}
                    reloadDocument={offline}
                    search={title === "Meus grupos" ? { groupTab: true } : {}}
                    {...(title === "Meus kits" ? { hash: "kits-de-estudo" } : {})}
                    activeOptions={{ exact: true, includeSearch: false }}
                    activeProps={{
                      "aria-current": active(title, to) && path === to ? "page" : undefined,
                    }}
                    className={active(title, to) ? "font-semibold underline" : ""}
                  >
                    {title}
                  </Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      })}
    </div>
  );
}
export function CreateMenu() {
  return (
    <DropdownMenu modal={isNativeShell}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Criar ou importar"
          className="min-h-10 rounded-full px-3 text-muted-foreground hover:bg-brand-wine/60 hover:text-foreground data-[state=open]:bg-brand-wine data-[state=open]:text-foreground"
        >
          <Plus className="size-4" aria-hidden="true" />
          Criar
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={8}
        sideOffset={6}
        className={isNativeShell ? "w-56" : "web-more-menu w-56 animate-none!"}
      >
        <DropdownMenuItem asChild>
          <Link preload={false} to="/adicionar">Adicionar questão</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link preload={false} to="/adicionar" hash="json">
            Importar JSON
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link preload={false} to={isNativeShell ? "/" : "/meu-banco"} hash="pdf">
            Importar PDF
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link preload={false} to="/area-estudo">Resumos e kits</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link preload={false} to="/flashcards/novo">Criar flashcards</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link preload={false} to="/caderno">Meus cadernos</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
