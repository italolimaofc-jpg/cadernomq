export type ExamFilters = {
  source: "privado" | "publico";
  areas: string[];
  subjects: string[];
  institutions: string[];
  years: string[];
  tags: string[];
  modalidade?: string[];
  origem?: string;
  unanswered: boolean;
};
let transfer: { owner: string; filters: ExamFilters } | undefined;
export function prepareExam(owner: string | undefined, filters: ExamFilters) {
  transfer = owner ? { owner, filters } : undefined;
}
export function preparedExam(owner: string) {
  return transfer?.owner === owner ? transfer.filters : undefined;
}
export function clearPreparedExam() {
  transfer = undefined;
}
