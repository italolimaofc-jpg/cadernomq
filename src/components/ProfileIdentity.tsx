import { useEffect, useRef, useState } from "react";
import { Camera, Trash2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { groupRpc } from "@/lib/study-groups";
import { toast } from "sonner";
import { convertSquarePhoto } from "@/lib/identity-image";

const bucket = "caderno-profile-avatars";
const validPath = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/i;
export type ProfileIdentity = { display_name: string | null; avatar_path?: string | null; bio?: string; is_public?: boolean };

function profileInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => Array.from(part)[0] ?? "")
      .join("")
      .toLocaleUpperCase("pt-BR") || "E"
  );
}
export function ProfileAvatar({
  name,
  path,
  className = "size-9",
}: {
  name: string;
  path?: string | null | undefined;
  className?: string;
}) {
  const url =
    path && validPath.test(path)
      ? supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
      : "";
  const [failed, setFailed] = useState("");
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-wine text-xs font-semibold text-primary-text ${className}`}
      aria-hidden="true"
    >
      {url && failed !== url ? (
        <img
          className="size-full object-cover"
          src={url}
          alt=""
          loading="lazy"
          onError={() => setFailed(url)}
        />
      ) : (
        profileInitials(name)
      )}
    </span>
  );
}

export function ProfileEditor({
  owner,
  identity,
  onSaved,
}: {
  owner: string;
  identity: ProfileIdentity;
  onSaved?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  if (!editing)
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
        <div className="flex min-w-0 items-center gap-3">
          <ProfileAvatar
            name={identity.display_name ?? "Estudante"}
            path={identity.avatar_path}
            className="size-12 text-lg"
          />
          <div className="min-w-0">
            <p className="font-semibold break-words">{identity.display_name ?? "Estudante"}</p>
            <p className="text-xs text-muted-foreground">Perfil da Comunidade</p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
          <Pencil /> Editar perfil
        </Button>
      </div>
    );
  return (
    <ProfileForm
      key={owner}
      owner={owner}
      identity={identity}
      onClose={() => setEditing(false)}
      onSaved={() => {
        setEditing(false);
        onSaved?.();
      }}
    />
  );
}
function ProfileForm({
  owner,
  identity,
  onClose,
  onSaved,
}: {
  owner: string;
  identity: ProfileIdentity;
  onClose: () => void;
  onSaved: () => void;
}) {
  const client = useQueryClient();
  const [name, setName] = useState(identity.display_name ?? "");
  const [bio, setBio] = useState(identity.bio ?? "");
  const [isPublic, setIsPublic] = useState(identity.is_public ?? false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [remove, setRemove] = useState(false);
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!photo) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  async function save() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    let uploaded: string | null = null;
    let committed = false;
    try {
      const previous = identity.avatar_path ?? null;
      let next = remove ? null : previous;
      if (photo) {
        const blob = await convertSquarePhoto(photo);
        const path = owner + "/" + crypto.randomUUID() + ".jpg";
        const { error } = await supabase.storage
          .from(bucket)
          .upload(path, blob, { contentType: "image/jpeg", cacheControl: "3600", upsert: false });
        if (error) throw error;
        uploaded = path;
        next = path;
      }
      await groupRpc("caderno_profile_save_details", {
        p_user: owner,
        p_display_name: name.trim(),
        p_avatar_path: next,
        p_bio: bio.trim(),
        p_is_public: isPublic,
      });
      committed = true;
      if (
        previous &&
        previous !== next &&
        validPath.test(previous) &&
        previous.startsWith(owner + "/")
      ) {
        const { error } = await supabase.storage.from(bucket).remove([previous]);
        if (error) toast.warning("Perfil salvo, mas não foi possível remover a foto antiga.");
      }
      await client.invalidateQueries({
        predicate: (q) =>
          [
            "account",
            "community-authors",
            "study-groups",
            "group-members",
            "study-group-room",
            "study-competition",
            "notebook-community",
            "study-kits",
            "community-kits",
          ].includes(String(q.queryKey[0])),
      });
      toast.success("Perfil atualizado.");
      onSaved();
    } catch (error) {
      if (uploaded && !committed)
        await supabase.storage
          .from(bucket)
          .remove([uploaded])
          .catch(() => undefined);
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o perfil.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <form
      className="space-y-4 rounded-xl border border-border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        {photo && preview ? (
          <img
            src={preview}
            alt="Prévia da nova foto"
            className="size-16 rounded-full object-cover"
          />
        ) : (
          <ProfileAvatar
            name={name}
            path={remove ? null : identity.avatar_path}
            className="size-16 text-xl"
          />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">Foto de perfil</h3>
          <p className="text-xs text-muted-foreground">
            {photo ? photo.name : "JPG, PNG ou WebP · até 5 MB"}
          </p>
          <input
            hidden
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Selecionar foto"
            onChange={(e) => {
              setPhoto(e.target.files?.[0] ?? null);
              setRemove(false);
            }}
          />
          <div className="mt-2 flex flex-wrap gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              <Camera /> Alterar foto
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy || (!photo && !identity.avatar_path)}
              onClick={() => {
                setPhoto(null);
                setRemove(true);
                if (input.current) input.current.value = "";
              }}
            >
              <Trash2 /> Remover
            </Button>
          </div>
        </div>
      </div>
      <label className="block space-y-1 text-sm">
        Nome de exibição
        <input
          className="field"
          value={name}
          onChange={(e) => setName(e.target.value)}
          minLength={2}
          maxLength={80}
          required
          disabled={busy}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        Seu nome e foto aparecem na Comunidade e nos grupos. O login e o histórico não mudam.
      </p>
      <label className="block space-y-1 text-sm">
        Bio
        <textarea className="field w-full min-h-20" value={bio} maxLength={280} onChange={e => setBio(e.target.value)} disabled={busy} placeholder="Conte um pouco sobre você" />
        <span className="block text-xs text-muted-foreground">{bio.length}/280</span>
      </label>
      <label className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
        <span><strong className="block text-sm">Perfil público</strong><span className="text-xs text-muted-foreground">Exibe bio, estatísticas e grupos visíveis aos membros. Grupos privados só aparecem para quem também participa deles.</span></span>
        <input type="checkbox" checked={isPublic} onChange={e => setIsPublic(e.target.checked)} disabled={busy} aria-label="Perfil público" />
      </label>
      <div className="flex gap-2 justify-end">
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" disabled={busy || name.trim().length < 2}>
          {busy ? "Salvando…" : "Salvar alterações"}
        </Button>
      </div>
    </form>
  );
}
