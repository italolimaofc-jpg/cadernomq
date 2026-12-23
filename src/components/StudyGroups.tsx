import { StudyCompetition } from "@/components/StudyCompetition";
import { ProfileAvatar } from "@/components/ProfileIdentity";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Lock, Globe, Trophy, Plus, Users, Search, Send, Pin } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import {
  groupKey,
  groupNames,
  groupRpc,
  type Group,
  type GroupJoinMode,
  type GroupVisibility,
  type GroupViewTab,
  type PublicGroup,
  type GroupMessage,
  type GroupMaterial,
  type Member,
  type SharedMaterial,
  type ShareKind,
  type GroupKind,
} from "@/lib/study-groups";
import { kitRpc, type StudyKit, type KitItem } from "@/lib/study-kits";
import { prepareStudyKitImages } from "@/lib/shared-kit-images";
import { toSummaryHtml } from "@/lib/summary-content";
import { QuestionCard } from "@/components/QuestionCard";
import { mapPublicQuestion } from "@/lib/public-bank";
import { grade, incorporateGroupQuestion, type Question, type Attempt } from "@/lib/store";
import { refreshFlashcards } from "@/lib/flashcards";
import { toast } from "sonner";

type GroupView = {
  group?: string | undefined;
  groupInvite?: string | undefined;
  groupView?: GroupViewTab | undefined;
};
type Choice = {
  id: string;
  kind: ShareKind;
  title: string;
  area: string;
  subject: string;
  kit?: StudyKit;
};
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Não foi possível concluir. Tente novamente.";
const dateLabel = (s: string) =>
  new Date(s).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const kinds: { id: GroupKind; label: string }[] = [
  { id: "question", label: "Questões" },
  { id: "summary", label: "Resumos" },
  { id: "deck", label: "Flashcards" },
  { id: "kit", label: "Kits" },
];

function Modal({
  title,
  desc,
  close,
  children,
}: {
  title: string;
  desc: string;
  close: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{desc}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" className="status-panel space-y-2">
      <p>{errorText(error)}</p>
      {retry && (
        <Button variant="outline" onClick={retry}>
          Tentar novamente
        </Button>
      )}
    </div>
  );
}
function useAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false);
  async function run(task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}
function GroupCard({ g, open }: { g: Group; open: () => void }) {
  return (
    <button
      type="button"
      className="paper-card flex min-w-0 items-start gap-3 p-4 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      onClick={open}
      disabled={!g.active}
    >
      <span className="rounded-xl bg-brand-wine p-3 text-primary-text">
        <Users className="size-5" />
      </span>
      <span className="min-w-0 flex-1 space-y-2">
        <span className="block break-words font-display text-xl">{g.name}</span>
        <span className="chip inline-flex">
          {g.visibility === "public" ? (
            <Globe className="size-3 mr-1" />
          ) : (
            <Lock className="size-3 mr-1" />
          )}
          {g.visibility === "public" ? "Público" : "Privado"}
        </span>
        {g.competition_enabled && (
          <span className="chip inline-flex border-ring/30 bg-brand-wine text-primary-text ml-1">
            <Trophy className="size-3 mr-1" /> Competição
          </span>
        )}
        <span className="block break-words text-sm text-muted-foreground">
          {g.description || "Sala de estudos"}
        </span>
        <span className="flex flex-wrap justify-between text-sm text-muted-foreground">
          {g.active ? (
            <>
              {g.members} membros{" "}
              {g.unread > 0 && (
                <span className="font-semibold text-primary-text">{g.unread} novas</span>
              )}
            </>
          ) : (
            "Aguardando aprovação"
          )}
        </span>
      </span>
    </button>
  );
}

export function StudyGroups({
  owner,
  group,
  invite,
  view,
  change,
}: {
  owner: string;
  group?: string | undefined;
  invite?: string | undefined;
  view?: GroupViewTab | undefined;
  change: (next: GroupView) => void;
}) {
  const client = useQueryClient();
  const [newOpen, setNew] = useState(false),
    [invOpen, setInv] = useState(false),
    [search, setSearch] = useState("");
  const [browse, setBrowse] = useState(false);
  const list = useQuery({
    queryKey: groupKey(owner),
    queryFn: ({ signal }) => groupRpc<Group[]>("study_group_list", {}, signal),
    refetchInterval: 30000,
    retry: false,
  });
  const chosen = list.data?.find((g) => g.id === group && g.active);
  const refresh = () => client.invalidateQueries({ queryKey: groupKey(owner) });
  if (list.isPending) return <p role="status">Carregando grupos…</p>;
  if (list.isError) return <ErrorBox error={list.error} retry={() => void list.refetch()} />;
  return (
    <div className="min-w-0 space-y-4">
      {chosen ? (
        <GroupRoom
          key={chosen.id}
          owner={owner}
          g={chosen}
          groups={list.data ?? []}
          view={view}
          change={change}
          refresh={refresh}
        />
      ) : group ? (
        <div className="status-panel space-y-3">
          <p>Grupo indisponível ou solicitação ainda pendente.</p>
          <Button variant="outline" onClick={() => change({})}>
            Voltar aos grupos
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="study-section-title">Meus grupos</h2>
              <p className="text-sm text-muted-foreground">
                Converse, participe de comunidades públicas e organize seus estudos.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setInv(true)}>
                Entrar com convite
              </Button>
              <Button onClick={() => setNew(true)}>
                <Plus /> Criar grupo
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Tipos de grupo">
            <Button
              variant={browse ? "ghost" : "secondary"}
              aria-pressed={!browse}
              onClick={() => setBrowse(false)}
            >
              Meus grupos
            </Button>
            <Button
              variant={browse ? "secondary" : "ghost"}
              aria-pressed={browse}
              onClick={() => setBrowse(true)}
            >
              Explorar grupos públicos
            </Button>
          </div>
          {!browse && (
            <>
              <label className="relative block">
                <Search className="absolute start-3 top-3.5 size-4 text-muted-foreground" />
                <input
                  className="field ps-9"
                  placeholder="Buscar meus grupos"
                  aria-label="Buscar meus grupos"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                {(list.data ?? [])
                  .filter((g) => g.name.toLowerCase().includes(search.toLowerCase()))
                  .map((g) => (
                    <GroupCard key={g.id} g={g} open={() => change({ group: g.id })} />
                  ))}
              </div>
              {!list.data?.length && (
                <p className="status-panel">Você ainda não participa de grupos.</p>
              )}
            </>
          )}
          <PublicGroups
            owner={owner}
            full={browse}
            onJoin={async (id) => {
              await refresh();
              change({ group: id });
            }}
          />
        </>
      )}
      {newOpen && (
        <CreateGroup
          close={() => setNew(false)}
          saved={async (id) => {
            await refresh();
            setNew(false);
            change({ group: id });
          }}
        />
      )}
      {(invOpen || invite) && (
        <JoinGroup
          initial={invite ?? ""}
          close={() => {
            setInv(false);
            if (invite) change({});
          }}
          saved={refresh}
        />
      )}
    </div>
  );
}
function PublicGroups({
  owner,
  full,
  onJoin,
}: {
  owner: string;
  full: boolean;
  onJoin: (id: string) => Promise<void>;
}) {
  const [search, setSearch] = useState(""),
    [page, setPage] = useState(0);
  const op = useAction();
  const list = useQuery({
    queryKey: ["study-group-discover", owner, search, page],
    queryFn: ({ signal }) =>
      groupRpc<PublicGroup[]>(
        "study_group_discover",
        { p_search: search, p_offset: page * 24 },
        signal,
      ),
    retry: false,
    staleTime: 30_000,
  });
  return (
    <section className="space-y-3">
      <div>
        <h2 className="study-section-title">Explore grupos públicos</h2>
        <p className="text-sm text-muted-foreground">
          Entre sem precisar de um convite. O chat e os materiais permanecem restritos aos membros.
        </p>
      </div>
      {full && (
        <input
          type="search"
          className="field"
          placeholder="Buscar grupos públicos"
          aria-label="Buscar grupos públicos"
          maxLength={100}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
      )}
      {list.isPending ? (
        <p role="status">Carregando grupos públicos…</p>
      ) : list.isError ? (
        <p className="text-sm text-muted-foreground">
          Não foi possível carregar grupos públicos.{" "}
          <Button size="sm" variant="ghost" onClick={() => void list.refetch()}>
            Tentar novamente
          </Button>
        </p>
      ) : !list.data?.length ? (
        <p className="status-panel">Nenhum grupo público disponível.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {list.data.slice(0, full ? 24 : 4).map((g) => (
            <article key={g.id} className="paper-card space-y-3 p-4">
              <div className="flex gap-3">
                <span className="rounded-xl bg-brand-wine p-3 text-primary-text">
                  <Users className="size-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-xl break-words">{g.name}</h3>
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Globe className="size-3" /> Público · {g.members} membros
                  </p>
                </div>
              </div>
              <p className="break-words text-sm text-muted-foreground">
                {g.description || "Grupo de estudo"}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {g.competition_enabled ? (
                  <span className="chip inline-flex bg-brand-wine text-primary-text">
                    <Trophy className="mr-1 size-3" /> Competição
                  </span>
                ) : (
                  <span className="chip">Estudo colaborativo</span>
                )}
                <Button
                  size="sm"
                  disabled={op.busy}
                  onClick={() =>
                    void op.run(async () => {
                      await groupRpc("study_group_join_public", { p_group: g.id });
                      await onJoin(g.id);
                      toast.success("Você entrou no grupo!");
                    })
                  }
                >
                  Entrar
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
      {op.error && <ErrorBox error={op.error} />}
      {full && (page > 0 || list.data?.length === 24) && (
        <div className="flex justify-between">
          <Button variant="outline" disabled={page === 0} onClick={() => setPage((v) => v - 1)}>
            Anterior
          </Button>
          <Button
            variant="outline"
            disabled={list.data?.length !== 24}
            onClick={() => setPage((v) => v + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
    </section>
  );
}

const joinModes = [
  {
    id: "approval",
    title: "Convite com aprovação",
    description: "O convidado solicita entrada; um administrador decide se o aceita.",
  },
  {
    id: "direct",
    title: "Convite direto",
    description: "Quem recebe um convite válido entra automaticamente, sem aprovação.",
  },
] as const;

function JoinModeOptions({
  value,
  onChange,
  disabled,
}: {
  value: GroupJoinMode;
  onChange: (value: GroupJoinMode) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="mb-2 text-sm font-medium">Modo de entrada</legend>
      {joinModes.map((mode) => (
        <label
          key={mode.id}
          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${value === mode.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted"}`}
        >
          <input
            type="radio"
            name="group-join-mode"
            value={mode.id}
            checked={value === mode.id}
            onChange={() => onChange(mode.id)}
            className="mt-1 accent-primary"
          />
          <span className="min-w-0">
            <strong className="block text-sm">{mode.title}</strong>
            <span className="block text-sm text-muted-foreground">{mode.description}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function CreateGroup({
  close,
  saved,
}: {
  close: () => void;
  saved: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(""),
    [desc, setDesc] = useState(""),
    [joinMode, setJoinMode] = useState<GroupJoinMode>("approval");
  const [visibility, setVisibility] = useState<GroupVisibility>("private");
  const [competition, setCompetition] = useState(false);
  const op = useAction();
  return (
    <Modal
      title="Criar grupo"
      desc="Escolha a visibilidade e se deseja ativar a competição."
      close={() => !op.busy && close()}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void op.run(async () =>
            saved(
              await groupRpc<string>(
                visibility === "private" && !competition
                  ? "study_group_create_with_mode"
                  : "study_group_create_v2",
                {
                  p_name: name,
                  p_description: desc,
                  p_join_mode: joinMode,
                  ...(visibility === "public" || competition
                    ? { p_visibility: visibility, p_competition: competition }
                    : {}),
                },
              ),
            ),
          );
        }}
      >
        <label className="block text-sm space-y-1">
          Nome do grupo
          <input
            required
            maxLength={100}
            className="field"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="block text-sm space-y-1">
          Descrição (opcional)
          <textarea
            maxLength={600}
            className="field min-h-20"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
        </label>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Visibilidade</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["public", "private"] as const).map((v) => (
              <label
                key={v}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${visibility === v ? "border-ring bg-primary/5" : "border-border"}`}
              >
                <input
                  type="radio"
                  name="visibility"
                  checked={visibility === v}
                  onChange={() => setVisibility(v)}
                  disabled={op.busy}
                />
                {v === "public" ? (
                  <Globe className="size-5 text-primary-text" />
                ) : (
                  <Lock className="size-5 text-primary-text" />
                )}
                <span>
                  <strong className="block">{v === "public" ? "Público" : "Privado"}</strong>
                  <span className="text-xs text-muted-foreground">
                    {v === "public" ? "Qualquer estudante pode entrar." : "Somente por convite."}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {visibility === "private" && (
          <JoinModeOptions value={joinMode} onChange={setJoinMode} disabled={op.busy} />
        )}
        <label className="flex items-center gap-3 rounded-xl border border-border p-3">
          <span className="rounded-lg bg-brand-wine p-2 text-primary-text">
            <Trophy className="size-5" />
          </span>
          <span className="flex-1">
            <strong className="block">Modo competição</strong>
            <span className="text-sm text-muted-foreground">
              Ativa metas diárias e classificação.
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="size-5 accent-primary"
            checked={competition}
            onChange={(e) => setCompetition(e.target.checked)}
            disabled={op.busy}
          />
        </label>
        {op.error && <ErrorBox error={op.error} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={op.busy} onClick={close}>
            Cancelar
          </Button>
          <Button disabled={op.busy || !name.trim()} type="submit">
            Criar grupo
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function JoinGroup({
  initial,
  close,
  saved,
}: {
  initial: string;
  close: () => void;
  saved: () => Promise<unknown>;
}) {
  const [raw, setRaw] = useState(initial),
    [result, setResult] = useState("");
  const op = useAction();
  function token() {
    const v = raw.trim();
    try {
      return new URL(v).searchParams.get("groupInvite") ?? v;
    } catch {
      return v;
    }
  }
  return (
    <Modal
      title="Entrar com convite"
      desc="Cole o convite recebido. A entrada será direta ou dependerá de aprovação conforme a configuração do grupo."
      close={() => !op.busy && close()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void op.run(async () => {
            setResult(await groupRpc<string>("study_group_join", { p_token: token() }));
            await saved();
          });
        }}
        className="space-y-3"
      >
        <label className="block space-y-1 text-sm">
          Link ou código do convite
          <input className="field" value={raw} onChange={(e) => setRaw(e.target.value)} required />
        </label>
        {result && (
          <p role="status" className="status-panel">
            {result}
          </p>
        )}
        {op.error && <ErrorBox error={op.error} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={op.busy} onClick={close}>
            Fechar
          </Button>
          <Button disabled={op.busy || !raw.trim()} type="submit">
            Entrar com convite
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function MembersPanel({
  owner,
  g,
  close,
  left,
  refresh,
}: {
  owner: string;
  g: Group;
  close: () => void;
  left: () => void;
  refresh: () => Promise<unknown>;
}) {
  const client = useQueryClient();
  const op = useAction();
  const [link, setLink] = useState("");
  const [joinMode, setJoinMode] = useState<GroupJoinMode>(g.join_mode ?? "approval");
  const [confirm, setConfirm] = useState<string>();
  const admin = g.role !== "member";
  const m = useQuery({
    queryKey: ["group-members", owner, g.id],
    queryFn: ({ signal }) =>
      groupRpc<Member[]>("study_group_members_list", { p_group: g.id }, signal),
    retry: false,
  });
  const manage = (action: string, id: string) =>
    void op.run(async () => {
      await groupRpc("study_group_manage", {
        p_group: g.id,
        p_action: action,
        p_user: id,
      });
      if (action === "remove" && g.join_mode === "direct") setLink("");
      await m.refetch();
      await refresh();
      setConfirm(undefined);
      if (action === "leave") left();
    });
  return (
    <Modal
      title="Membros e convites"
      desc="Gerencie quem pode participar deste grupo."
      close={() => !op.busy && close()}
    >
      {g.role === "owner" && (
        <div className="paper-card p-3 flex items-center gap-3">
          <Trophy className="size-5 text-primary-text" />
          <div className="flex-1">
            <p className="font-semibold">Modo competição</p>
            <p className="text-xs text-muted-foreground">
              Desative para esconder o ranking e pausar pontos. O histórico será preservado.
            </p>
          </div>
          <input
            aria-label="Modo competição"
            type="checkbox"
            role="switch"
            className="size-5 accent-primary"
            disabled={op.busy}
            checked={!!g.competition_enabled}
            onChange={(e) => {
              const enabled = e.target.checked;
              void op.run(async () => {
                await groupRpc("study_group_set_competition", {
                  p_group: g.id,
                  p_enabled: enabled,
                });
                await refresh();
                toast.success(enabled ? "Competição ativada." : "Competição desativada.");
              });
            }}
          />
        </div>
      )}
      {g.role === "owner" && g.visibility !== "public" && (
        <div className="paper-card space-y-3 p-3">
          <JoinModeOptions value={joinMode} onChange={setJoinMode} disabled={op.busy} />
          {joinMode !== (g.join_mode ?? "approval") && (
            <>
              <p className="text-sm text-muted-foreground">
                A alteração revogará os convites existentes. Os pedidos pendentes continuarão
                aguardando aprovação.
              </p>
              <Button
                disabled={op.busy}
                onClick={() =>
                  void op.run(async () => {
                    await groupRpc("study_group_set_join_mode", {
                      p_group: g.id,
                      p_join_mode: joinMode,
                    });
                    setLink("");
                    await refresh();
                    toast.success("Modo de entrada atualizado.");
                  })
                }
              >
                Salvar modo de entrada
              </Button>
            </>
          )}
        </div>
      )}
      {admin && g.visibility !== "public" && (
        <div className="paper-card space-y-2 p-3">
          <Button
            disabled={op.busy}
            onClick={() =>
              void op.run(async () => {
                const token = await groupRpc<string>("study_group_invite", {
                  p_group: g.id,
                });
                setLink(location.origin + "/comunidade?groupInvite=" + token);
              })
            }
          >
            Gerar convite
          </Button>
          {link && (
            <div className="flex gap-2">
              <input readOnly aria-label="Link do convite" className="field" value={link} />
              <Button
                variant="outline"
                onClick={() =>
                  void navigator.clipboard.writeText(link).then(
                    () => toast.success("Link copiado."),
                    () => toast.error("Copie o link manualmente."),
                  )
                }
              >
                Copiar
              </Button>
            </div>
          )}
          <Button
            variant="ghost"
            disabled={op.busy}
            onClick={() =>
              void op.run(async () => {
                await groupRpc("study_group_manage", {
                  p_group: g.id,
                  p_action: "revoke_invites",
                  p_user: null,
                });
                setLink("");
                toast.success("Convites retirados.");
              })
            }
          >
            Revogar convites
          </Button>
          <p className="text-sm text-muted-foreground">
            Convites expiram em 7 dias.{" "}
            {g.join_mode === "direct"
              ? "Quem possui um convite válido entra diretamente. Ao remover um membro, os convites atuais são revogados."
              : "Novos pedidos precisam de aprovação."}
          </p>
        </div>
      )}
      {m.isError ? (
        <ErrorBox error={m.error} retry={() => void m.refetch()} />
      ) : m.isPending ? (
        <p role="status">Carregando membros…</p>
      ) : (
        <ul className="space-y-2">
          {m.data?.map((x) => (
            <li
              key={x.id}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2"
            >
              <div>
                <div className="flex items-center gap-2">
                  <ProfileAvatar name={x.name} path={x.avatar_path} className="size-7" />
                  <strong>{x.name}</strong>
                </div>
                <p className="text-sm text-muted-foreground">
                  {!x.active
                    ? "Pedido de entrada"
                    : x.role === "owner"
                      ? "Dono"
                      : x.role === "admin"
                        ? "Administrador"
                        : "Membro"}
                </p>
              </div>
              {admin &&
                x.id !== owner &&
                x.role !== "owner" &&
                (g.role === "owner" || x.role !== "admin") && (
                  <div className="flex flex-wrap gap-1">
                    {!x.active ? (
                      <Button disabled={op.busy} size="sm" onClick={() => manage("approve", x.id)}>
                        Aprovar
                      </Button>
                    ) : null}
                    {g.role === "owner" && x.active && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={op.busy}
                          onClick={() => manage(x.role === "admin" ? "demote" : "promote", x.id)}
                        >
                          {x.role === "admin" ? "Retirar admin" : "Tornar admin"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirm("transfer:" + x.id)}
                        >
                          Transferir propriedade
                        </Button>
                      </>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => setConfirm("remove:" + x.id)}>
                      {x.active ? "Remover" : "Recusar"}
                    </Button>
                  </div>
                )}
            </li>
          ))}
        </ul>
      )}
      {g.role !== "owner" && (
        <Button variant="outline" onClick={() => setConfirm("leave:" + owner)}>
          Sair do grupo
        </Button>
      )}
      {confirm && (
        <div className="status-panel space-y-2">
          <p>
            {confirm.startsWith("remove:") && g.visibility === "public"
              ? "Remover este membro também impedirá sua entrada direta neste grupo público. Confirma?"
              : "Confirma esta alteração de acesso ao grupo?"}
          </p>
          <Button variant="outline" onClick={() => setConfirm(undefined)}>
            Cancelar
          </Button>{" "}
          <Button
            disabled={op.busy}
            onClick={() => {
              const [a, id] = confirm.split(":");
              manage(a!, id!);
            }}
          >
            Confirmar
          </Button>
        </div>
      )}
      {op.error && <ErrorBox error={op.error} />}
      <Button
        variant="outline"
        disabled={op.busy}
        onClick={() => {
          void client.invalidateQueries({ queryKey: groupKey(owner) });
          close();
        }}
      >
        Fechar
      </Button>
    </Modal>
  );
}
function GroupRoom({
  owner,
  g,
  groups,
  view,
  change,
  refresh,
}: {
  owner: string;
  g: Group;
  groups: Group[];
  view?: GroupViewTab | undefined;
  change: (next: GroupView) => void;
  refresh: () => Promise<unknown>;
}) {
  const [members, setMembers] = useState(false),
    [picker, setPicker] = useState(false),
    [preview, setPreview] = useState<{ id: string; title: string } | null>(null);
  const client = useQueryClient();
  const refreshAll = async () => {
    await refresh();
    await client.invalidateQueries({
      queryKey: ["study-group-room", owner, g.id],
    });
  };
  return (
    <div className="min-w-0 space-y-4">
      <Button variant="outline" onClick={() => change({})}>
        <ArrowLeft /> Meus grupos
      </Button>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="rounded-xl bg-brand-wine p-3 text-primary-text">
            <Users />
          </span>
          <div>
            <h2 className="study-title break-words">{g.name}</h2>
            <p className="text-sm text-muted-foreground">
              Grupo {g.visibility === "public" ? "público" : "privado"} · {g.members} membros{" "}
              {g.competition_enabled && (
                <span className="chip ml-2 inline-flex bg-brand-wine text-primary-text">
                  <Trophy className="mr-1 size-3" /> Competição ativa
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {g.role !== "member" && g.visibility !== "public" && (
            <Button variant="outline" onClick={() => setMembers(true)}>
              Convidar
            </Button>
          )}
          <Button variant="outline" onClick={() => setMembers(true)}>
            {g.role === "owner" ? "Gerenciar" : "Membros"}
          </Button>
        </div>
      </header>
      <nav
        aria-label="Seções do grupo"
        className="flex gap-2 overflow-x-auto border-b border-border"
      >
        {(
          [
            ["Conversa", undefined],
            ["Materiais", "materials"],
            ...(g.competition_enabled
              ? [
                  ["Metas", "goals"],
                  ["Classificação", "ranking"],
                ]
              : []),
          ] as const
        ).map(([text, key]) => (
          <button
            type="button"
            key={text}
            className={
              "shrink-0 whitespace-nowrap px-2 py-3 sm:px-3 border-b-2 " +
              ((g.competition_enabled ? view : view === "materials" ? view : undefined) === key
                ? "border-primary-text font-semibold"
                : "border-transparent text-muted-foreground")
            }
            onClick={() => change({ group: g.id, groupView: key as GroupView["groupView"] })}
          >
            {text}
          </button>
        ))}
      </nav>
      {g.competition_enabled && (view === "goals" || view === "ranking") ? (
        <StudyCompetition
          group={g}
          owner={owner}
          tab={view}
          onTab={(next) => change({ group: g.id, groupView: next })}
        />
      ) : view === "materials" ? (
        <Materials owner={owner} g={g} share={() => setPicker(true)} open={setPreview} />
      ) : (
        <div className="grid min-w-0 gap-3 lg:grid-cols-[200px_minmax(0,1fr)]">
          <aside className="paper-card hidden p-3 lg:block space-y-2">
            <h3 className="font-semibold">Seus grupos</h3>
            {groups
              .filter((x) => x.active)
              .map((x) => (
                <button
                  key={x.id}
                  type="button"
                  className={
                    "block w-full rounded-lg p-2 text-left break-words " +
                    (x.id === g.id ? "bg-brand-wine" : "hover:bg-muted")
                  }
                  onClick={() => change({ group: x.id })}
                >
                  {x.name}
                </button>
              ))}
          </aside>
          <Chat
            owner={owner}
            g={g}
            share={() => setPicker(true)}
            open={setPreview}
            refresh={refresh}
          />
        </div>
      )}
      {members && (
        <MembersPanel
          owner={owner}
          g={g}
          close={() => setMembers(false)}
          left={() => change({})}
          refresh={refresh}
        />
      )}
      {picker && (
        <SharePicker
          owner={owner}
          g={g}
          close={() => setPicker(false)}
          done={async () => {
            setPicker(false);
            await refreshAll();
          }}
        />
      )}
      {preview && (
        <MaterialViewer
          key={preview.id}
          owner={owner}
          g={g}
          item={preview}
          close={() => setPreview(null)}
        />
      )}
    </div>
  );
}
function Chat({
  owner,
  g,
  share,
  open,
  refresh,
}: {
  owner: string;
  g: Group;
  share: () => void;
  open: (x: { id: string; title: string }) => void;
  refresh: () => Promise<unknown>;
}) {
  const [body, setBody] = useState(""),
    [reply, setReply] = useState<GroupMessage | null>(null),
    [before, setBefore] = useState<number | null>(null),
    [search, setSearch] = useState(""),
    [pinned, setPinned] = useState(false);
  const [confirm, setConfirm] = useState<number | null>(null);
  const op = useAction();
  const client = useQueryClient();
  const request = useRef<string>(crypto.randomUUID());
  const mentioning = /(?:^|\s)@([^@\s]{0,32})$/.exec(body);
  const mentionMembers = useQuery({
    queryKey: ["group-members", owner, g.id],
    enabled: !!mentioning,
    queryFn: ({ signal }) =>
      groupRpc<Member[]>("study_group_members_list", { p_group: g.id }, signal),
    retry: false,
  });
  const suggestions = mentioning
    ? (mentionMembers.data ?? [])
        .filter(
          (m) =>
            m.active &&
            m.id !== owner &&
            m.name.toLowerCase().startsWith((mentioning[1] ?? "").toLowerCase()),
        )
        .slice(0, 5)
    : [];
  const bottom = useRef<HTMLDivElement>(null);
  const lastRead = useRef(0);
  const key = ["study-group-room", owner, g.id, "chat", before, search, pinned];
  const messages = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      groupRpc<GroupMessage[]>(
        "study_group_messages_list",
        { p_group: g.id, p_before: before, p_search: search, p_pinned: pinned },
        signal,
      ),
    refetchInterval: 12000,
    retry: false,
  });
  useEffect(() => {
    const channel = supabase
      .channel("group-chat-" + g.id + "-" + owner)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "study_group_messages",
          filter: "group_id=eq." + g.id,
        },
        () =>
          void client.invalidateQueries({
            queryKey: ["study-group-room", owner, g.id],
          }),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [client, owner, g.id]);
  const latest = messages.data?.at(-1)?.seq;
  useEffect(() => {
    if (!before && !search && !pinned && latest && latest !== lastRead.current) {
      lastRead.current = latest;
      bottom.current?.scrollIntoView?.({ block: "nearest" });
      void groupRpc("study_group_mark_read", {
        p_group: g.id,
        p_seq: latest,
      }).then(
        () => refresh(),
        () => {},
      );
    }
  }, [before, search, pinned, latest, g.id, refresh]);
  const reload = () => client.invalidateQueries({ queryKey: ["study-group-room", owner, g.id] });
  function send() {
    if (!body.trim()) return;
    void op.run(async () => {
      await groupRpc("study_group_send", {
        p_group: g.id,
        p_request: request.current,
        p_body: body,
        p_reply: reply?.seq ?? null,
      });
      request.current = crypto.randomUUID();
      setBody("");
      setReply(null);
      setBefore(null);
      await reload();
    });
  }
  function moderate(m: GroupMessage, action: string) {
    void op.run(async () => {
      await groupRpc("study_group_message_manage", {
        p_group: g.id,
        p_seq: m.seq,
        p_action: action,
      });
      setConfirm(null);
      await reload();
    });
  }
  return (
    <div className="paper-card min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
        <strong>Conversa do grupo</strong>
        <div className="flex min-w-0 gap-2">
          <input
            className="field min-w-0"
            aria-label="Buscar mensagens"
            placeholder="Buscar mensagens"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setBefore(null);
            }}
          />
          <Button
            size="sm"
            variant={pinned ? "default" : "outline"}
            onClick={() => {
              setPinned((v) => !v);
              setBefore(null);
            }}
          >
            <Pin /> Fixadas
          </Button>
        </div>
      </div>
      <div className="min-h-[280px] max-h-[52dvh] overflow-auto p-3 sm:p-4 space-y-4">
        {messages.isError ? (
          <ErrorBox error={messages.error} retry={() => void messages.refetch()} />
        ) : messages.isPending ? (
          <p role="status">Carregando conversas…</p>
        ) : (
          <>
            {before !== null && (
              <Button variant="outline" size="sm" onClick={() => setBefore(null)}>
                Voltar às mais recentes
              </Button>
            )}
            {messages.data?.length === 40 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setBefore(messages.data?.[0]?.seq ?? null)}
              >
                Mensagens anteriores
              </Button>
            )}
            {!messages.data?.length && (
              <p className="status-panel">Nenhuma mensagem {search ? "encontrada" : "ainda"}.</p>
            )}
            {messages.data?.map((m) => (
              <article key={m.seq} className="flex gap-3 min-w-0">
                <ProfileAvatar name={m.author} path={m.avatar_path} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap gap-2 items-baseline">
                    <strong>{m.author}</strong>
                    <span className="text-xs text-muted-foreground">{dateLabel(m.created_at)}</span>
                    {m.pinned && <span className="text-xs text-primary-text">Fixada</span>}
                  </p>
                  {m.reply_seq && (
                    <blockquote className="border-l-2 border-primary px-2 text-sm text-muted-foreground break-words">
                      {m.reply_body || "Material compartilhado"}
                    </blockquote>
                  )}
                  {!!m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
                  {m.material_id && (
                    <div className="paper-card mt-2 space-y-2 p-3">
                      <p className="text-sm text-primary-text">
                        {groupNames[m.material_kind ?? "kit"]} compartilhado
                      </p>
                      <strong className="block break-words">{m.material_title}</strong>
                      <p className="text-sm text-muted-foreground">
                        {[m.material_area, m.material_subject].filter(Boolean).join(" · ")}
                      </p>
                      <Button
                        size="sm"
                        onClick={() =>
                          open({
                            id: m.material_id!,
                            title: m.material_title ?? "Material",
                          })
                        }
                      >
                        {m.material_kind === "question" ? "Resolver questão" : "Abrir material"}
                      </Button>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setReply(m)}>
                      Responder
                    </Button>
                    {g.role !== "member" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={op.busy}
                        onClick={() => moderate(m, m.pinned ? "unpin" : "pin")}
                      >
                        {m.pinned ? "Desafixar" : "Fixar"}
                      </Button>
                    )}
                    {(m.sender_id === owner || g.role !== "member") && (
                      <Button variant="ghost" size="sm" onClick={() => setConfirm(m.seq)}>
                        Excluir
                      </Button>
                    )}
                    {confirm === m.seq && (
                      <>
                        <span className="text-xs">
                          Excluir {m.material_id ? "mensagem e material" : "mensagem"} do grupo?
                        </span>
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={op.busy}
                          onClick={() => moderate(m, "delete")}
                        >
                          Confirmar
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setConfirm(null)}>
                          Cancelar
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </>
        )}
        <div ref={bottom} />
      </div>
      {reply && (
        <div className="border-t border-border p-2 text-sm flex justify-between">
          <span>
            Respondendo a {reply.author}: {reply.body.slice(0, 90) || "material"}
          </span>
          <Button size="sm" variant="ghost" onClick={() => setReply(null)}>
            Cancelar
          </Button>
        </div>
      )}
      {suggestions.length > 0 && (
        <div
          role="group"
          aria-label="Sugerir menção"
          className="border-t border-border flex flex-wrap gap-1 p-2"
        >
          {suggestions.map((m) => (
            <Button
              type="button"
              variant="outline"
              size="sm"
              key={m.id}
              onClick={() => setBody((v) => v.replace(/@[^@\s]*$/, "@" + m.name + " "))}
            >
              {m.name}
            </Button>
          ))}
        </div>
      )}
      <form
        className="flex min-w-0 gap-2 border-t border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <Button
          type="button"
          variant="outline"
          aria-label="Compartilhar material"
          disabled={op.busy}
          onClick={share}
        >
          <Plus />
        </Button>
        <textarea
          className="field flex-1 min-h-11"
          rows={1}
          maxLength={4000}
          aria-label="Escreva uma mensagem"
          placeholder="Escreva uma mensagem…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <Button disabled={op.busy || !body.trim()} type="submit">
          <Send className="size-4" /> Enviar
        </Button>
      </form>
      {op.error && (
        <div className="p-2">
          <ErrorBox error={op.error} />
        </div>
      )}
    </div>
  );
}
function Materials({
  owner,
  g,
  share,
  open,
}: {
  owner: string;
  g: Group;
  share: () => void;
  open: (x: { id: string; title: string }) => void;
}) {
  const [kind, setKind] = useState<GroupKind | "">(""),
    [term, setTerm] = useState(""),
    [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ["study-group-room", owner, g.id, "materials", kind, term, page],
    queryFn: ({ signal }) =>
      groupRpc<GroupMaterial[]>(
        "study_group_materials_list",
        { p_group: g.id, p_kind: kind, p_search: term, p_offset: page * 24 },
        signal,
      ),
    refetchInterval: 20000,
    retry: false,
  });
  return (
    <section className="min-w-0 space-y-3">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h3 className="study-section-title">Materiais compartilhados</h3>
          <p className="text-sm text-muted-foreground">
            O que foi enviado na conversa fica organizado aqui.
          </p>
        </div>
        <Button onClick={share}>
          <Plus /> Compartilhar material
        </Button>
      </div>
      <div className="flex flex-wrap gap-1">
        {[{ id: "", label: "Todos" }, ...kinds].map((k) => (
          <Button
            key={k.id}
            size="sm"
            variant={kind === k.id ? "default" : "outline"}
            onClick={() => {
              setKind(k.id as GroupKind | "");
              setPage(0);
            }}
          >
            {k.label}
          </Button>
        ))}
      </div>
      <input
        className="field"
        aria-label="Buscar materiais"
        placeholder="Buscar título ou assunto"
        value={term}
        maxLength={150}
        onChange={(e) => {
          setTerm(e.target.value);
          setPage(0);
        }}
      />
      {q.isError ? (
        <ErrorBox error={q.error} retry={() => void q.refetch()} />
      ) : q.isPending ? (
        <p role="status">Carregando materiais…</p>
      ) : !q.data?.length ? (
        <p className="status-panel">Nenhum material encontrado.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {q.data.map((t) => (
            <li key={t.id} className="paper-card space-y-2 p-4">
              <p className="text-primary-text text-sm">{groupNames[t.kind]}</p>
              <h4 className="font-display text-xl break-words">{t.title}</h4>
              <p className="text-sm text-muted-foreground">
                {[t.area, t.subject].filter(Boolean).join(" · ")}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground flex items-center gap-2">
                  <ProfileAvatar name={t.author} path={t.avatar_path} className="size-6" />{" "}
                  {t.author} · {dateLabel(t.created_at)}
                </span>
                <Button variant="outline" size="sm" onClick={() => open(t)}>
                  Abrir
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {(page > 0 || q.data?.length === 24) && (
        <div className="flex gap-2">
          <Button variant="outline" disabled={!page} onClick={() => setPage((p) => p - 1)}>
            Anterior
          </Button>
          <Button
            variant="outline"
            disabled={q.data?.length !== 24}
            onClick={() => setPage((p) => p + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
    </section>
  );
}
function SharePicker({
  owner,
  g,
  close,
  done,
}: {
  owner: string;
  g: Group;
  close: () => void;
  done: () => Promise<void>;
}) {
  const [kind, setKind] = useState<GroupKind>("question"),
    [privateBank, setPrivate] = useState(false),
    [term, setTerm] = useState(""),
    [choice, setChoice] = useState<Choice | null>(null),
    [body, setBody] = useState(""),
    [consent, setConsent] = useState(false),
    [allow, setAllow] = useState(false),
    [progress, setProgress] = useState("");
  const op = useAction();
  const request = useRef(crypto.randomUUID());
  const q = useQuery({
    queryKey: ["group-picker", owner, kind, privateBank, term],
    enabled: kind !== "question" || term.trim().length >= 3,
    retry: false,
    queryFn: async ({ signal }): Promise<Choice[]> => {
      if (kind === "kit") {
        const rows = await kitRpc("study_kits_list", {}, signal);
        return rows
          .filter((x) => x.title.toLowerCase().includes(term.toLowerCase()))
          .map((x) => ({
            id: x.id,
            title: x.title,
            area: "",
            subject: "",
            kind,
            kit: x,
          }));
      }
      if (kind === "question" && privateBank) {
        const { data, error } = await supabase
          .from("questions")
          .select("id,statement,area,subject")
          .eq("user_id", owner)
          .ilike("statement", "%" + term.trim() + "%")
          .limit(30)
          .abortSignal(signal);
        if (error) throw error;
        return data.map((x) => ({
          id: x.id,
          title: x.statement,
          area: x.area,
          subject: x.subject,
          kind: "private_question",
        }));
      }
      const rows = await kitRpc("study_kit_find", { p_kind: kind, p_search: term.trim() }, signal);
      return rows
        .filter((x) => x.available)
        .map((x) => ({
          id: x.id,
          title: x.title,
          area: x.area,
          subject: x.subject,
          kind: x.kind,
        }));
    },
  });
  function select(item: Choice) {
    setChoice(item);
    setConsent(false);
    request.current = crypto.randomUUID();
  }
  async function shareSelected() {
    if (!choice || !consent) return;
    const items: KitItem[] =
      choice.kit?.items ??
      (choice.kind === "summary"
        ? [
            {
              id: choice.id,
              kind: "summary",
              title: choice.title,
              area: choice.area,
              subject: choice.subject,
              available: true,
            },
          ]
        : []);
    try {
      const images = await prepareStudyKitImages({ items }, owner, (p) =>
        setProgress("Preparando imagens: " + p.done + " de " + p.total),
      );
      await groupRpc("study_group_share", {
        p_group: g.id,
        p_request: request.current,
        p_kind: choice.kind,
        p_source: choice.id,
        p_body: body,
        p_allow_import: allow,
        p_images: images ?? {},
      });
      await done();
    } finally {
      setProgress("");
    }
  }
  return (
    <Modal
      title="Compartilhar no grupo"
      desc={g.name + " · somente membros terão acesso à cópia."}
      close={() => !op.busy && close()}
    >
      <fieldset disabled={op.busy} className="min-w-0 space-y-3">
        <div className="flex flex-wrap gap-1">
          {kinds.map((k) => (
            <Button
              key={k.id}
              size="sm"
              variant={kind === k.id ? "default" : "outline"}
              onClick={() => {
                setKind(k.id);
                setTerm("");
                setChoice(null);
                setConsent(false);
              }}
            >
              {k.label}
            </Button>
          ))}
        </div>
        <input
          className="field"
          aria-label="Buscar material"
          placeholder="Buscar título, questão ou assunto"
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setChoice(null);
          }}
        />
        {kind === "question" && (
          <div className="flex gap-2">
            <Button
              variant={!privateBank ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setPrivate(false);
                setChoice(null);
              }}
            >
              Banco Público
            </Button>
            <Button
              variant={privateBank ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setPrivate(true);
                setChoice(null);
              }}
            >
              Meu Banco
            </Button>
          </div>
        )}
        <div className="max-h-44 overflow-auto space-y-1">
          {kind === "question" && term.trim().length < 3 ? (
            <p className="text-sm text-muted-foreground">Digite pelo menos 3 caracteres.</p>
          ) : q.isPending ? (
            <p role="status">Buscando…</p>
          ) : q.isError ? (
            <ErrorBox error={q.error} retry={() => void q.refetch()} />
          ) : q.data?.length ? (
            q.data.map((x) => (
              <button
                key={x.id}
                type="button"
                aria-pressed={choice?.id === x.id}
                className={
                  "w-full rounded-lg border p-2 text-left break-words " +
                  (choice?.id === x.id ? "border-primary bg-brand-wine" : "border-border")
                }
                onClick={() => select(x)}
              >
                <strong>{x.title.slice(0, 180)}</strong>
                <span className="block text-xs text-muted-foreground">
                  {[x.area, x.subject].filter(Boolean).join(" · ")}
                </span>
              </button>
            ))
          ) : (
            <p>Nenhum material encontrado.</p>
          )}
        </div>
        <label className="block text-sm space-y-1">
          Acrescente sua dúvida (opcional)
          <textarea
            maxLength={4000}
            className="field"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />{" "}
          Autorizo compartilhar o conteúdo e as mídias selecionadas com os membros deste grupo.
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={allow} onChange={(e) => setAllow(e.target.checked)} />{" "}
          Permitir que os membros copiem o material para seus acervos privados.
        </label>
      </fieldset>
      {progress && <p role="status">{progress}</p>}
      {op.error && <ErrorBox error={op.error} />}
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={op.busy} onClick={close}>
          Cancelar
        </Button>
        <Button
          disabled={!choice || !consent || op.busy}
          onClick={() => void op.run(shareSelected)}
        >
          Enviar ao grupo
        </Button>
      </div>
    </Modal>
  );
}
type Card = {
  front: string;
  back: string;
  image?: string | null;
  image_side?: string;
  image_id?: string | null;
  image_annotation?: {
    tip?: { x: number; y: number };
    label?: { x: number; y: number };
    mask?: { x: number; y: number; width: number; height: number };
    maskOnly?: boolean;
  } | null;
};
type SharedItem = {
  id: string;
  kind: "summary" | "deck" | "question";
  title: string;
  content?: string;
  cards?: Card[];
  images?: { id: string; source: string }[];
};
function GroupQuestion({ payload }: { payload: unknown }) {
  const q = { ...(payload as Question), source: "Grupo de estudo" };
  const [attempt, setAttempt] = useState<Attempt>();
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Resolução nesta conversa; não modifica o histórico pessoal.
      </p>
      <QuestionCard
        q={q}
        index={0}
        layout="study"
        restrictedStudy
        attempt={attempt}
        onAnswer={(selected, ms, response) =>
          setAttempt({
            selected,
            at: Date.now(),
            ...grade(q, selected),
            ...(ms !== undefined ? { ms } : {}),
            ...(response !== undefined ? { response } : {}),
          })
        }
      />
    </div>
  );
}
function GroupKitQuestion({ owner, id }: { owner: string; id: string }) {
  const query = useQuery({
    queryKey: ["group-public-question", owner, id],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("public_questions")
        .select("*")
        .eq("id", id)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  if (query.isError) return <ErrorBox error={query.error} />;
  if (query.isPending) return <p role="status">Carregando questão…</p>;
  return query.data ? (
    <GroupQuestion key={id} payload={mapPublicQuestion(query.data)} />
  ) : (
    <p>Questão indisponível.</p>
  );
}
function GroupDeck({ item }: { item: SharedItem }) {
  const cards = item.cards ?? [];
  const [index, setIndex] = useState(0),
    [back, setBack] = useState(false);
  const c = cards[index];
  if (!c) return <p>Nenhum cartão disponível.</p>;
  const sharedImage = item.images?.find((i) => i.id === c.image_id)?.source;
  const source = sharedImage ?? c.image;
  const annotation = c.image_annotation;
  const percent = (n: unknown) =>
    typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) * 100 : 0;
  return (
    <div className="paper-card p-3 space-y-3">
      <p className="text-sm text-muted-foreground">
        Cartão {index + 1} de {cards.length} · Prévia
      </p>
      <button
        type="button"
        className="w-full rounded-xl border border-border p-5 text-center"
        onClick={() => setBack((b) => !b)}
      >
        <div
          className="prose prose-invert max-w-none break-words"
          dangerouslySetInnerHTML={{
            __html: toSummaryHtml(back ? c.back : c.front),
          }}
        />
        {source &&
          (sharedImage || (back ? c.image_side !== "front" : c.image_side === "front")) &&
          /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(source) && (
            <div className="relative mx-auto w-fit max-w-full">
              <img src={source} alt="Imagem do cartão" className="block max-h-64 max-w-full" />
              {!back && annotation?.mask && (
                <span
                  className="absolute rounded-sm border-2 border-primary bg-brand-wine"
                  style={{
                    left: percent(annotation.mask.x) + "%",
                    top: percent(annotation.mask.y) + "%",
                    width: percent(annotation.mask.width) + "%",
                    height: percent(annotation.mask.height) + "%",
                  }}
                />
              )}
              {!annotation?.maskOnly && annotation?.tip && annotation?.label && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-0 h-full w-full pointer-events-none"
                >
                  <line
                    x1={percent(annotation.label.x)}
                    y1={percent(annotation.label.y)}
                    x2={percent(annotation.tip.x)}
                    y2={percent(annotation.tip.y)}
                    stroke="#CB2537"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx={percent(annotation.tip.x)}
                    cy={percent(annotation.tip.y)}
                    r="1.4"
                    fill="#CB2537"
                  />
                </svg>
              )}
            </div>
          )}
        <span className="text-xs text-muted-foreground block mt-3">Clique para virar</span>
      </button>
      <div className="flex justify-between">
        <Button
          variant="outline"
          disabled={index === 0}
          onClick={() => {
            setIndex((i) => i - 1);
            setBack(false);
          }}
        >
          Anterior
        </Button>
        <Button
          variant="outline"
          disabled={index === cards.length - 1}
          onClick={() => {
            setIndex((i) => i + 1);
            setBack(false);
          }}
        >
          Próximo
        </Button>
      </div>
    </div>
  );
}
function MaterialViewer({
  owner,
  g,
  item,
  close,
}: {
  owner: string;
  g: Group;
  item: { id: string; title: string };
  close: () => void;
}) {
  const client = useQueryClient();
  const op = useAction();
  const [selected, setSelected] = useState(0),
    [copied, setCopied] = useState(false);
  const q = useQuery({
    queryKey: ["study-group-room", owner, g.id, "detail", item.id],
    queryFn: ({ signal }) =>
      groupRpc<SharedMaterial>(
        "study_group_material_read",
        { p_group: g.id, p_id: item.id },
        signal,
      ),
    refetchOnWindowFocus: true,
    retry: false,
  });
  const items = (q.data?.payload as { items?: SharedItem[] } | undefined)?.items ?? [];
  const shown = items[selected];
  return (
    <Modal
      title={item.title}
      desc="Material compartilhado apenas neste grupo."
      close={() => !op.busy && close()}
    >
      {q.isError ? (
        <ErrorBox error={q.error} retry={() => void q.refetch()} />
      ) : q.isPending ? (
        <p role="status">Carregando material…</p>
      ) : q.data?.kind === "question" ? (
        <GroupQuestion payload={q.data.payload} />
      ) : (
        <>
          {items.length > 1 && (
            <select
              className="field"
              aria-label="Material do kit"
              value={selected}
              onChange={(e) => setSelected(Number(e.target.value))}
            >
              {items.map((x, i) => (
                <option key={i} value={i}>
                  {x.title}
                </option>
              ))}
            </select>
          )}
          {shown?.kind === "summary" ? (
            <div
              className="prose prose-invert max-w-none break-words"
              dangerouslySetInnerHTML={{
                __html: toSummaryHtml(shown.content ?? ""),
              }}
            />
          ) : shown?.kind === "deck" ? (
            <GroupDeck key={shown.id} item={shown} />
          ) : shown?.kind === "question" ? (
            <GroupKitQuestion owner={owner} id={shown.id} />
          ) : null}
        </>
      )}
      {q.data?.allow_import && (
        <Button
          disabled={op.busy || copied}
          onClick={() =>
            void op.run(async () => {
              const imported = await groupRpc<{ kind: string; id: string }>("study_group_import", {
                p_group: g.id,
                p_id: item.id,
              });
              setCopied(true);
              if (imported.kind === "question")
                void incorporateGroupQuestion(owner, imported.id).catch(() => {});
              if (imported.kind === "deck" || imported.kind === "kit")
                void refreshFlashcards().catch(() => {});
              await Promise.all([
                client.invalidateQueries({ queryKey: ["study-kits", owner] }),
                client.invalidateQueries({ queryKey: ["study-decks", owner] }),
                client.invalidateQueries({ queryKey: ["summary-catalog"] }),
              ]);
              toast.success("Material copiado para seu acervo privado.");
            })
          }
        >
          {copied ? "Importado" : "Importar para meu acervo"}
        </Button>
      )}
      {op.error && <ErrorBox error={op.error} />}
    </Modal>
  );
}
