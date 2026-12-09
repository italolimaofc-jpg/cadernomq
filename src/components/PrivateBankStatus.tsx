import { Button } from "@/components/ui/button";
import { retryPrivateBank } from "@/lib/store";

export function PrivateBankStatus({ status, className }: {
  status: "loading" | "error";
  className?: string;
}) {
  return status === "loading" ? (
    <p role="status" className={className}>Carregando questões do Meu Banco…</p>
  ) : (
    <div role="alert" className={className}>
      <p>Não foi possível carregar o Meu Banco.</p>
      <Button className="mt-2 min-h-10" variant="outline" onClick={() => void retryPrivateBank()}>
        Tentar novamente
      </Button>
    </div>
  );
}
