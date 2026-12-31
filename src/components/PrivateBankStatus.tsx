import { LoadingBlock, LoadingLine } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { retryPrivateBank } from "@/lib/store";

export function PrivateBankStatus({
  status,
  className,
  kind = "question",
}: {
  status: "loading" | "error";
  kind?: "question" | "performance" | "calendar" | "table" | "line" | "editor";
  className?: string;
}) {
  if (status === "loading") {
    const label = "Carregando questões do Meu Banco…";
    return kind === "line" ? (
      <LoadingLine label={label} />
    ) : (
      <LoadingBlock kind={kind} label={label} className={className} />
    );
  }
  return (
    <div role="alert" className={className}>
      <p>Não foi possível carregar o Meu Banco.</p>
      <Button className="mt-2 min-h-10" variant="outline" onClick={() => void retryPrivateBank()}>
        Tentar novamente
      </Button>
    </div>
  );
}
