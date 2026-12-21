import { useRef } from "react";
import { saveStudyPdfPage, type StudyPdf } from "@/lib/study-pdfs";

/** Persist page turns in order and reuse the latest page when that file reopens. */
export function useStudyPdfPageMemory(owner: string) {
  const pages = useRef(new Map<string, number>());
  const queues = useRef(new Map<string, Promise<void>>());

  function remember(id: string, page: number) {
    pages.current.set(id, page);
    const previous = queues.current.get(id) ?? Promise.resolve();
    const operation = previous.catch(() => {}).then(() => saveStudyPdfPage(owner, id, page));
    queues.current.set(id, operation);
    void operation
      .finally(() => {
        if (queues.current.get(id) === operation) queues.current.delete(id);
      })
      .catch(() => {});
    return operation;
  }

  return {
    remember,
    lastPage: (pdf: StudyPdf) => pages.current.get(pdf.id) ?? pdf.last_page,
    forget: (id: string) => pages.current.delete(id),
  };
}
