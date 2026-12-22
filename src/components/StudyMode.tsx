import { setExamMode, useExamMode } from "@/lib/exam-mode";
export function ExamSwitch() {
  const exam = useExamMode();
  return (
    <div role="group" aria-label="Exibição de pistas" className="flex flex-wrap gap-1">
      {[false, true].map((value) => (
        <button
          key={String(value)}
          type="button"
          className="study-toggle"
          aria-pressed={exam === value}
          onClick={() => setExamMode(value)}
        >
          {value ? "Modo prova" : "Modo estudo"}
        </button>
      ))}
    </div>
  );
}
