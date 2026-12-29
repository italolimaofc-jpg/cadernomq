import { isNativeShell } from "@/lib/platform";
import { isAreaOnly, isUnlinked } from "@/lib/study-material-link";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PrivateBankStatus } from "@/components/PrivateBankStatus";
import { QuestionCard } from "@/components/QuestionCard";
import { SaveQuestionToNotebook } from "@/components/SaveQuestionToNotebook";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fetchPublicExplanation, usePublicBank, usePublicQuestionMeta } from "@/lib/public-bank";
import { PAGE_SIZE } from "@/lib/public-query";
import { useSession, useStore } from "@/lib/store";
import type { StudyBank } from "@/lib/study-navigation";

import {
  publicStudyQuestionFilters,
  sameQuestionTopic,
  type QuestionTopic as Topic,
} from "@/lib/study-question-filters";

import { ExamSwitch } from "@/components/StudyMode";
import { useTaxonomyV2 } from "@/lib/use-taxonomy-v2";
export function StudyTopicQuestions({
  area,
  subject,
  bank,
  onBankChange,
}: Topic & {
  bank: StudyBank;
  onBankChange: (bank: StudyBank) => void;
}) {
  if (isUnlinked({ area, subject })) {
    return (
      <p className="status-panel">
        Este material está sem vínculo na Área de Estudo. Para reunir questões, flashcards e resumos
        por tema, edite o material e escolha uma área ou assunto.
      </p>
    );
  }
  return (
    <section aria-label="Questões do assunto" className="min-w-0 space-y-3">
      <h2 className="study-section-title">Questões do assunto</h2>
      <ExamSwitch />
      <Tabs
        value={bank}
        onValueChange={(value) => {
          if (value === "public" || value === "private") onBankChange(value);
        }}
      >
        <TabsList aria-label="Origem das questões" className="max-w-full overflow-x-auto">
          <TabsTrigger value="public" className="min-h-11 px-3">
            Banco Público
          </TabsTrigger>
          <TabsTrigger value="private" className="min-h-11 px-3">
            Meu Banco
          </TabsTrigger>
        </TabsList>
        <TabsContent value="public">
          <PublicQuestions area={area} subject={subject} />
        </TabsContent>
        <TabsContent value="private">
          <PrivateQuestions area={area} subject={subject} />
        </TabsContent>
      </Tabs>
    </section>
  );
}

function PublicQuestions({ area, subject }: Topic) {
  const [page, setPage] = useState(0);
  const userId = useSession().session?.user.id;
  const meta = usePublicQuestionMeta();
  const taxonomy = useTaxonomyV2(Boolean(userId));
  const filters = useMemo(() => {
    const topic = { area, subject };
    const result = publicStudyQuestionFilters(topic, meta.data ?? [], taxonomy.data);
    return isAreaOnly(topic) ? { ...result, subject: [] } : result;
  }, [area, subject, meta.data, taxonomy.data]);
  const bank = usePublicBank({ ...filters, page }, !meta.isPending, undefined, true);
  if (meta.isPending) return <LoadingQuestions label="Localizando o assunto no Banco Público…" />;
  if (!bank.ready || bank.isPlaceholderData) {
    return bank.error ? (
      <div role="alert" className="status-panel space-y-3">
        <p>Não foi possível carregar as questões do Banco Público.</p>
        <Button variant="outline" onClick={() => void bank.retry()}>
          Tentar novamente
        </Button>
      </div>
    ) : (
      <LoadingQuestions label="Carregando questões do Banco Público…" />
    );
  }
  return (
    <div className="min-w-0 space-y-3">
      {bank.questions.length ? (
        bank.questions.map((q, i) => (
          <QuestionCard
            key={q.id}
            q={q}
            index={page * PAGE_SIZE + i + 1}
            layout="study"
            attempt={bank.attempts[q.id]}
            onAnswer={(selected, ms, response) => {
              void bank
                .answer(q, selected, response, ms)
                .catch((error) =>
                  toast.error(
                    error instanceof Error ? error.message : "Não foi possível salvar a resposta.",
                  ),
                );
            }}
            reportable
            publicMetadata={[q.instituicao, q.ano].filter(Boolean).join(" · ") || null}
            explanationSource={
              userId && q.explanationDeferred
                ? { owner: userId, load: (signal) => fetchPublicExplanation(q.id, signal) }
                : undefined
            }
            notebookAction={<SaveQuestionToNotebook bank="public" questionId={q.id} />}
          />
        ))
      ) : (
        <p className="status-panel">Não há questões deste assunto no Banco Público.</p>
      )}
      <PageButtons page={page} total={bank.total} onChange={setPage} />
      <Button asChild variant="outline">
        <Link to="/banco-publico" search={filters}>
          Abrir no Banco Público
        </Link>
      </Button>
    </div>
  );
}

function PrivateQuestions({ area, subject }: Topic) {
  const [page, setPage] = useState(0);
  const bank = useStore();
  const questions = useMemo(
    () =>
      bank.questions.filter((q) =>
        sameQuestionTopic(
          { area, subject },
          isAreaOnly({ area, subject }) ? { area: q.area, subject } : q,
        ),
      ),
    [bank.questions, area, subject],
  );
  if (bank.bankStatus === "loading")
    return <LoadingQuestions label="Carregando questões do Meu Banco…" />;
  if (bank.bankStatus === "error")
    return <PrivateBankStatus status="error" className="status-panel" />;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(questions.length / PAGE_SIZE) - 1));
  const start = currentPage * PAGE_SIZE;
  return (
    <div className="min-w-0 space-y-3">
      {questions.length ? (
        questions
          .slice(start, start + PAGE_SIZE)
          .map((q, i) => (
            <QuestionCard
              key={q.id}
              q={q}
              index={start + i + 1}
              layout="study"
              attempt={bank.attempts[q.id]}
              onAnswer={(selected, ms, response) => bank.answer(q, selected, ms, response)}
              note={bank.notes[q.id]}
              onNote={(note) => bank.setNote(q.id, note)}
              tags={bank.tags[q.id] ?? []}
              onTags={(tags) => bank.setTags(q.id, tags)}
              highlights={bank.highlights[q.id] ?? []}
              onHighlights={(highlights) => bank.setHighlights(q.id, highlights)}
              notebookAction={<SaveQuestionToNotebook bank="private" questionId={q.id} />}
            />
          ))
      ) : (
        <p className="status-panel">Você ainda não tem questões deste assunto no Meu Banco.</p>
      )}
      <PageButtons page={currentPage} total={questions.length} onChange={setPage} />
      <Button asChild variant="outline">
        <Link to={isNativeShell ? "/" : "/meu-banco"}>
          {questions.length ? "Abrir Meu Banco" : "Adicionar questões no Meu Banco"}
        </Link>
      </Button>
    </div>
  );
}

function LoadingQuestions({ label }: { label: string }) {
  return (
    <div role="status" className="min-w-0 space-y-2">
      <span className="sr-only">{label}</span>
      <Skeleton aria-hidden="true" className="h-32 rounded-xl" />
    </div>
  );
}

function PageButtons({
  page,
  total,
  onChange,
}: {
  page: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.ceil(total / PAGE_SIZE);
  if (pages <= 1) return null;
  return (
    <nav
      aria-label="Paginação de questões"
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <Button variant="outline" disabled={page === 0} onClick={() => onChange(page - 1)}>
        Anterior
      </Button>
      <span className="text-sm text-muted-foreground" aria-live="polite">
        Página {page + 1} de {pages}
      </span>
      <Button variant="outline" disabled={page + 1 >= pages} onClick={() => onChange(page + 1)}>
        Próxima
      </Button>
    </nav>
  );
}
