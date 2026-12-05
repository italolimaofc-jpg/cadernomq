import { useEffect, useState } from "react";
import { BookOpen, Layers, GraduationCap, Users } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export const TUTORIAL_KEY = "caderno_tutorial_v1_seen";
export const OPEN_TUTORIAL_EVENT = "caderno:open-tutorial";

const STEPS = [
  { icon: BookOpen, title: "Bancos de Questões", text: "Use “Meu Banco” para suas questões (inclusive extraídas de PDF) e o “Banco Público” para questões prontas. Filtre por área, assunto, instituição e ano, embaralhe e monte simulados. Questões erradas vão para “Revisar erros”." },
  { icon: Layers, title: "Flashcards com Atalhos", text: "Estude sem esperar: Espaço vira o cartão, 1 = Errei, 2 = Difícil, 3 = Fácil. As setas navegam e → ou P pulam. A repetição espaçada agenda a próxima revisão." },
  { icon: GraduationCap, title: "Área de Estudo (Tríade)", text: "Escolha uma área e um assunto e alterne entre Resumo (em Markdown), Flashcards e Questões do mesmo tema, sem perder o contexto." },
  { icon: Users, title: "Comunidade e Offline", text: "Na Comunidade, copie resumos e baralhos prontos para o seu caderno. No celular, instale o app pelo menu do navegador (“Adicionar à tela inicial”)." },
];

export function TutorialDialog() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    try { if (!localStorage.getItem(TUTORIAL_KEY)) setOpen(true); } catch { /* sem storage */ }
    const show = () => { setStep(0); setOpen(true); };
    window.addEventListener(OPEN_TUTORIAL_EVENT, show);
    return () => window.removeEventListener(OPEN_TUTORIAL_EVENT, show);
  }, []);

  function change(v: boolean) {
    setOpen(v);
    if (!v) { try { localStorage.setItem(TUTORIAL_KEY, "1"); } catch { /* ignore */ } }
  }

  const s = STEPS[step]!;
  const Icon = s.icon;
  const last = step === STEPS.length - 1;
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-md">
        <DialogHeader>
          <p className="text-xs text-muted-foreground">Guia do Usuário · passo {step + 1} de {STEPS.length}</p>
          <DialogTitle className="flex items-center gap-2">
            <Icon className="h-6 w-6 shrink-0 text-primary-text" />
            {s.title}
          </DialogTitle>
          <DialogDescription className="pt-2 text-sm leading-relaxed">{s.text}</DialogDescription>
        </DialogHeader>
        <div className="flex justify-center gap-2" aria-hidden>
          {STEPS.map((_, i) => <span key={i} className={`h-2 w-2 rounded-full ${i === step ? "bg-primary" : "bg-muted"}`} />)}
        </div>
        <div className="flex justify-between gap-2">
          <Button variant="outline" className="min-h-10" onClick={() => (step ? setStep(step - 1) : change(false))}>{step ? "Voltar" : "Pular"}</Button>
          <Button className="min-h-10" onClick={() => (last ? change(false) : setStep(step + 1))}>{last ? "Começar" : "Próximo"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
