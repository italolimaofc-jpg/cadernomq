import { Activity, ChevronRight, LogOut, RefreshCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { LoadingBlock } from "@/components/ui/skeleton";
import { ProfileEditor, ProfilePresentation, type ProfileIdentity } from "@/components/ProfileIdentity";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

const row = "min-h-12 w-full justify-start gap-3 rounded-none border-0 bg-transparent px-3 text-left font-semibold shadow-none hover:bg-accent";

export function AccountDialog({
  open, onOpenChange, onCloseAutoFocus, owner, identity, email, offline,
  loadingIdentity, identityError, isAdmin, isOwner, onSwitchAccount, onSignOut,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  owner?: string | undefined;
  identity?: ProfileIdentity | undefined;
  email?: string | undefined;
  offline: boolean;
  loadingIdentity: boolean;
  identityError: boolean;
  isAdmin?: boolean | undefined;
  isOwner: boolean;
  onSwitchAccount: () => void;
  onSignOut: () => void;
}) {
  const canEdit = !!owner && !offline && !!identity;
  const close = () => onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Minha conta</DialogTitle>
          <DialogDescription className="sr-only">Seu perfil e as ações da conta atual.</DialogDescription>
        </DialogHeader>
        {owner && !offline && loadingIdentity && (
          <LoadingBlock kind="account" label="Carregando perfil." />
        )}
        {owner && !offline && identityError && !identity && (
          <p role="alert" className="text-sm text-destructive">Não foi possível carregar o perfil.</p>
        )}
        {canEdit && owner && identity ? (
          <ProfileEditor key={owner} owner={owner} identity={identity} email={email} />
        ) : (
          <ProfilePresentation name={identity?.display_name ?? "Estudante"} email={email ?? "Sessão offline"} />
        )}
        <section aria-label="Conta" className="min-w-0 space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Conta</h3>
          <div className="overflow-hidden rounded-xl border border-border bg-muted/30">
            <Button type="button" variant="ghost" className={row} onClick={() => { close(); onSwitchAccount(); }}>
              <RefreshCw aria-hidden="true" /> Trocar conta <ChevronRight aria-hidden="true" className="ml-auto text-muted-foreground" />
            </Button>
          </div>
        </section>
        {(isAdmin || isOwner) && (
          <section aria-label="Administração" className="min-w-0 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Administração</h3>
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-muted/30">
              {isAdmin && (
                <Button asChild variant="ghost" className={row} onClick={close}>
                  <Link reloadDocument={offline} to="/relatos">
                    <TriangleAlert aria-hidden="true" /> Erros reportados <ChevronRight aria-hidden="true" className="ml-auto text-muted-foreground" />
                  </Link>
                </Button>
              )}
              {isAdmin && (
                <Button asChild variant="ghost" className={row} onClick={close}>
                  <Link reloadDocument={offline} to="/monitoramento">
                    <Activity aria-hidden="true" /> Monitoramento <ChevronRight aria-hidden="true" className="ml-auto text-muted-foreground" />
                  </Link>
                </Button>
              )}
              {isOwner && (
                <Button asChild variant="ghost" className={row} onClick={close}>
                  <Link reloadDocument={offline} to="/admins">
                    <ShieldCheck aria-hidden="true" /> Administradores <ChevronRight aria-hidden="true" className="ml-auto text-muted-foreground" />
                  </Link>
                </Button>
              )}
            </div>
          </section>
        )}
        <Button type="button" variant="outline" className="min-h-12 w-full justify-start gap-3 rounded-xl border-destructive/30 bg-destructive/5 px-3 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => { close(); onSignOut(); }}>
          <LogOut aria-hidden="true" /> Sair
        </Button>
      </DialogContent>
    </Dialog>
  );
}
