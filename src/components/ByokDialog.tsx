import { useEffect, useState } from "react";
import { KeyRound, Trash2, Save } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { getByok, setByok, DEFAULT_MODELS, PROVIDER_LABELS, ProviderSchema, type Provider } from "@/lib/byok";
import type { AiSettingsState } from "@/lib/use-ai-settings";
import { toast } from "sonner";
const LINKS: Record<Provider, string> = { gemini: "https://aistudio.google.com/apikey", groq: "https://console.groq.com/keys", openai: "https://platform.openai.com/api-keys", claude: "https://console.anthropic.com/settings/keys", openrouter: "https://openrouter.ai/settings/keys" };
export function AiSettings({ settings }: { settings: AiSettingsState }) {
  return <div className="space-y-2">
    <Button type="button" variant="outline" size="sm" onClick={() => settings.setOpen(true)}><KeyRound />{settings.byok ? `Minha chave · ${PROVIDER_LABELS[settings.byok.provider]}` : "Configurar minha chave de IA"}</Button>
    <p className="text-xs text-muted-foreground">{!settings.ready ? "Verificando acesso à IA…" : settings.byok ? "Uso cobrado pelo seu provedor, sem créditos da plataforma." : settings.isAdmin ? "IA do Caderno · até 300 chamadas em 24 horas por administrador." : "A IA do Caderno é exclusiva de administradores. Use sua chave própria ou uma IA externa."}</p>
    <ByokDialog settings={settings} />
  </div>;
}
function ByokDialog({ settings }: { settings: AiSettingsState }) {
  const [provider, setProvider] = useState<Provider>("gemini");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  useEffect(() => {
    if (!settings.open || !settings.userId) return;
    const current = getByok(settings.userId);
    setProvider(current?.provider ?? "gemini"); setApiKey(current?.apiKey ?? ""); setModel(current?.model ?? "");
  }, [settings.open, settings.userId]);
  const save = () => {
    if (!settings.userId) return;
    try {
      setByok(settings.userId, { provider, apiKey: apiKey.trim(), ...(model.trim() ? { model: model.trim() } : {}) });
      toast.success("Chave salva para sua conta neste navegador"); settings.setOpen(false);
    } catch { toast.error("Não foi possível salvar a chave neste navegador."); }
  };
  const remove = () => {
    if (!settings.userId) return;
    try { setByok(settings.userId, null); setApiKey(""); toast.success("Chave removida"); settings.setOpen(false); }
    catch { toast.error("Não foi possível remover a chave."); }
  };
  return <Dialog open={settings.open} onOpenChange={settings.setOpen}><DialogContent className="max-w-md"><DialogHeader>
    <DialogTitle>Minha chave de IA</DialogTitle>
    <DialogDescription>A chave fica somente neste navegador, vinculada à sua conta, e é enviada ao servidor apenas durante suas solicitações; não é salva no servidor. Não salve em aparelhos compartilhados.</DialogDescription>
  </DialogHeader><div className="space-y-4">
    <Select value={provider} onValueChange={(v) => { const p = ProviderSchema.safeParse(v); if (p.success) { setProvider(p.data); setApiKey(""); setModel(""); } }}><SelectTrigger aria-label="Provedor de IA"><SelectValue /></SelectTrigger><SelectContent>{ProviderSchema.options.map((p) => <SelectItem key={p} value={p}>{PROVIDER_LABELS[p]}</SelectItem>)}</SelectContent></Select>
    <label className="block space-y-1 text-sm"><span>Chave de API</span><Input type="password" autoComplete="off" aria-label="Chave de API" value={apiKey} onChange={(e) => setApiKey(e.target.value)} /></label>
    <label className="block space-y-1 text-sm"><span>Modelo (opcional)</span><Input aria-label="Modelo de IA" placeholder={DEFAULT_MODELS[provider]} value={model} maxLength={100} onChange={(e) => setModel(e.target.value)} /></label>
          <a
            className="text-sm text-primary-text underline"
            href={LINKS[provider]}
            target="_blank"
            rel="noreferrer"
          >
            Criar chave no {PROVIDER_LABELS[provider]} ↗
          </a>
    <div className="flex flex-wrap justify-between gap-2"><Button type="button" variant="ghost" onClick={remove}><Trash2 />{settings.isAdmin ? "Remover / usar IA do Caderno" : "Remover chave"}</Button><Button type="button" disabled={apiKey.trim().length < 8} onClick={save}><Save />Salvar</Button></div>
  </div></DialogContent></Dialog>;
}
