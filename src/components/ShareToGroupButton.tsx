import { LoadingBlock } from "@/components/ui/skeleton";
import { useRef, useState, type RefObject } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { groupKey, groupRpc, type Group, type ShareKind } from "@/lib/study-groups";
import { prepareStudyKitImages } from "@/lib/shared-kit-images";
import { kitRpc, type KitItem } from "@/lib/study-kits";
import { toast } from "sonner";

type Props = { kind: ShareKind; id: string; title: string; className?: string | undefined };
export function useShareToGroup() {
  const [open, setOpen] = useState<string | null>(null);
  async function start() {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session) {
      toast.error("Entre na sua conta para compartilhar.");
      return;
    }
    setOpen(data.session.user.id);
  }
  return { open, start, close: () => setOpen(null) };
}
export function ShareToGroupButton(props: Props) {
  const { open, start, close } = useShareToGroup();
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={props.className}
        onClick={() => void start()}
      >
        <Users className="size-4" /> Compartilhar no grupo
      </Button>
      {open && <ShareDialog key={open} {...props} owner={open} close={close} />}
    </>
  );
}
export function ShareDialog({
  kind,
  id,
  title,
  owner,
  close,
  returnFocus,
}: Props & { owner: string; close: () => void; returnFocus?: RefObject<HTMLButtonElement | null> }) {
  const [group, setGroup] = useState(""),
    [body, setBody] = useState(""),
    [consent, setConsent] = useState(false),
    [allow, setAllow] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [progress, setProgress] = useState("");
  const request = useRef(crypto.randomUUID()),
    lock = useRef(false);
  const client = useQueryClient();
  const list = useQuery({
    queryKey: groupKey(owner),
    retry: false,
    queryFn: ({ signal }) => groupRpc<Group[]>("study_group_list", {}, signal),
  });
  async function send() {
    if (lock.current || !group || !consent) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const { data, error: err } = await supabase.auth.getSession();
      if (err || data.session?.user.id !== owner)
        throw new Error("A conta mudou. Reabra a janela.");
      let items: KitItem[] = [];
      if (kind === "summary") items = [{ id, kind, title, area: "", subject: "", available: true }];
      if (kind === "kit") {
        const kits = await kitRpc("study_kits_list", {});
        const kit = kits.find((k) => k.id === id);
        if (!kit) throw new Error("Kit indisponível.");
        items = kit.items;
      }
      let sourceKind = kind;
      if (kind === "private_question") {
        const { data, error } = await supabase
          .from("questions")
          .select("id")
          .eq("user_id", owner)
          .eq("id", id)
          .maybeSingle();
        if (error) throw error;
        if (!data) sourceKind = "question";
      }
      const images = await prepareStudyKitImages({ items }, owner, (p) =>
        setProgress(`Preparando imagens: ${p.done} de ${p.total}`),
      );
      const check = await supabase.auth.getSession();
      if (check.error || check.data.session?.user.id !== owner)
        throw new Error("A conta mudou. Reabra a janela.");
      await groupRpc("study_group_share", {
        p_group: group,
        p_request: request.current,
        p_kind: sourceKind,
        p_source: id,
        p_body: body,
        p_allow_import: allow,
        p_images: images ?? {},
      });
      await client.invalidateQueries({ queryKey: ["study-group-room", owner, group] });
      toast.success("Material compartilhado no grupo.");
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível compartilhar.");
    } finally {
      setProgress("");
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <DialogContent className="z-[110] max-h-[90dvh] overflow-auto" onCloseAutoFocus={returnFocus ? (event) => { event.preventDefault(); returnFocus.current?.focus(); } : undefined}>
        <DialogHeader>
          <DialogTitle>Compartilhar no grupo</DialogTitle>
          <DialogDescription>
            Escolha o grupo privado que poderá ver este conteúdo.
          </DialogDescription>
        </DialogHeader>
        <p className="break-words font-medium">{title.slice(0, 160)}</p>
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          {list.isError ? (
            <p role="alert">
              Não foi possível carregar os grupos.{" "}
              <Button variant="outline" size="sm" onClick={() => void list.refetch()}>
                Tentar novamente
              </Button>
            </p>
          ) : list.isPending ? (
            <LoadingBlock kind="list" label="Carregando grupos…" />
          ) : (
            <label className="block space-y-1 text-sm">
              Grupo
              <select
                className="field"
                value={group}
                onChange={(e) => {
                  setGroup(e.target.value);
                  setConsent(false);
                  request.current = crypto.randomUUID();
                }}
              >
                <option value="">Escolha um grupo</option>
                {list.data
                  ?.filter((g) => g.active)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label className="block space-y-1 text-sm">
            Mensagem ou dúvida (opcional)
            <textarea
              className="field"
              maxLength={4000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          <label className="flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            Autorizo compartilhar o conteúdo e as mídias com este grupo.
          </label>
          <label className="flex gap-2 text-sm">
            <input type="checkbox" checked={allow} onChange={(e) => setAllow(e.target.checked)} />
            Permitir cópia para o acervo privado dos membros.
          </label>
        </fieldset>
        {progress && <p role="status">{progress}</p>}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => close()}>
            Cancelar
          </Button>
          <Button disabled={busy || !group || !consent} onClick={() => void send()}>
            Enviar ao grupo
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
