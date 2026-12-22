import { useState } from "react";
import { useExamMode } from "@/lib/exam-mode";
import { ExamSwitch } from "@/components/StudyMode";
export function useStudyMode(scope: string, total: number, start = 0) {
  const exam = useExamMode();
  const [cursor, setCursor] = useState<{ scope: string; index: number } | null>(null);
  const single = cursor?.scope === scope && total > 0;
  const position = Math.min(Math.max(0, total - 1), single ? cursor.index : start);
  const pick = (index: number) => setCursor({ scope, index });
  const controls = (jump: (index: number) => void, locked = false) => (
    <div className="flex flex-wrap items-center gap-3">
      <ExamSwitch />
      {single ? (
        <>
          <button
            className="chip"
            disabled={locked || !position}
            onClick={() => jump(position - 1)}
          >
            Anterior
          </button>
          <span role="status">
            {position + 1} de {total}
          </span>
          <button
            className="chip"
            disabled={locked || position + 1 >= total}
            onClick={() => jump(position + 1)}
          >
            Próxima
          </button>
          <button
            className="quiet-action"
            onClick={() => {
              jump(position);
              setCursor(null);
            }}
          >
            Voltar à lista
          </button>
        </>
      ) : (
        <button
          className="btn-primary min-h-11"
          disabled={!total || locked}
          onClick={() => pick(position)}
        >
          Resolver uma por vez
        </button>
      )}
    </div>
  );
  return { single, exam, position, controls, pick };
}
