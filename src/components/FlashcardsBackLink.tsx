import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { StudyReturnSearch } from "@/lib/study-navigation";

export function FlashcardsBackLink({
  origin,
  className,
  children,
}: {
  origin: StudyReturnSearch;
  className: string;
  children: ReactNode;
}) {
  if (origin.studyKit)
    return (
      <Link
        to="/area-estudo"
        search={{ studyKit: origin.studyKit, kitView: "flashcards", kitTopic: origin.kitTopic }}
        className={className}
      >
        {children}
      </Link>
    );
  return origin.studyArea && origin.studySubject ? (
    <Link
      to="/area-estudo/$area/$assunto"
      params={{ area: origin.studyArea, assunto: origin.studySubject }}
      search={{ tab: "flashcards" }}
      className={className}
    >
      {children}
    </Link>
  ) : (
    <Link to="/flashcards" className={className}>
      {children}
    </Link>
  );
}
