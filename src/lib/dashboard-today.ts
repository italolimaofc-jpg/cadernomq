import { useEffect, useState } from "react";

export type LastStudyTopic = {
  area: string;
  subject: string;
  tab: "resumo" | "flashcards" | "questoes";
};

const topicKey = (userId: string) => `caderno-last-study-topic:${userId}`;

function validTopic(value: unknown): value is LastStudyTopic {
  if (!value || typeof value !== "object") return false;
  const { area, subject, tab } = value as Partial<LastStudyTopic>;
  return !!area?.trim() && !!subject?.trim() &&
    (tab === "resumo" || tab === "flashcards" || tab === "questoes");
}

export function readLastStudyTopic(userId: string | undefined) {
  if (!userId || typeof window === "undefined") return null;
  try {
    const value: unknown = JSON.parse(localStorage.getItem(topicKey(userId)) ?? "null");
    return validTopic(value) ? value : null;
  } catch { return null; }
}

export function saveLastStudyTopic(userId: string, topic: LastStudyTopic) {
  if (!validTopic(topic)) return;
  try { localStorage.setItem(topicKey(userId), JSON.stringify(topic)); } catch { /* optional shortcut */ }
}

export function isScheduledCardDue(nextDue: string | null, now = Date.now()) {
  return nextDue !== null && Date.parse(nextDue) <= now;
}

export function useReviewClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return now;
}
