import { useEffect, useRef, useState, type ReactNode, type PointerEvent } from "react";
import { Link } from "@tanstack/react-router";
import { BookOpen, Layers, CircleHelp, ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { CoverEditor, CoverFace } from "./SummaryCoverShelf";
import { groupStudyAreas, studyAreaCoverKey } from "@/lib/study-area-groups";
import {
  asSummaryCover,
  saveStudyAreaCover,
  studyAreaCoverBucket,
  useInvalidateStudyAreaCovers,
  useStudyAreaCovers,
} from "@/lib/study-area-covers";
import { studySlug } from "@/lib/study-navigation";
import { ImageSkeleton } from "./ui/skeleton";

type Row = {
  name: string;
  summaries: number;
  flashcards: number;
  publicCount?: number;
  privateCount?: number;
};
const defaultCover = { design: 1, tone: 1 };
const coverRow = (row: Row, key: string) => ({
  id: key,
  title: row.name,
  area: row.name,
  subject: row.name,
});
const count = (n: number | undefined) => (n === undefined ? "–" : n.toLocaleString("pt-BR"));

function AreaRail({
  name,
  rows,
  render,
}: {
  name: string;
  rows: Row[];
  render: (r: Row) => ReactNode;
}) {
  const ref = useRef<HTMLUListElement>(null);
  const [expanded, setExpanded] = useState(false);
  const drag = useRef<{
    x: number;
    left: number;
    lastX: number;
    time: number;
    velocity: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const [bounds, setBounds] = useState({ previous: false, next: false });
  function update() {
    const el = ref.current;
    if (el)
      setBounds({
        previous: el.scrollLeft > 2,
        next: el.scrollLeft < el.scrollWidth - el.clientWidth - 3,
      });
  }
  useEffect(() => {
    update();
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(update);
    o.observe(el);
    return () => o.disconnect();
  }, [expanded, rows.length]);
  const behavior = (): ScrollBehavior =>
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.dataset["motion"] === "Reduzido"
      ? "auto"
      : "smooth";
  function down(event: PointerEvent<HTMLUListElement>) {
    if (
      expanded ||
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      !(event.target instanceof Element) ||
      event.target.closest("button")
    )
      return;
    drag.current = {
      x: event.clientX,
      left: event.currentTarget.scrollLeft,
      lastX: event.clientX,
      time: performance.now(),
      velocity: 0,
      moved: false,
    };
    suppressClick.current = false;
  }
  function motion(event: PointerEvent<HTMLUListElement>) {
    const d = drag.current;
    if (!d || !(event.buttons & 1)) return;
    const now = performance.now();
    d.velocity = (d.lastX - event.clientX) / Math.max(1, now - d.time);
    d.lastX = event.clientX;
    d.time = now;
    if (Math.abs(event.clientX - d.x) > 5 || d.moved) {
      d.moved = true;
      suppressClick.current = true;
      event.currentTarget.classList.add("study-area-dragging");
      if (!event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.scrollLeft = d.left + d.x - event.clientX;
    }
  }
  function end(event: PointerEvent<HTMLUListElement>) {
    const d = drag.current;
    drag.current = null;
    event.currentTarget.classList.remove("study-area-dragging");
    if (!d?.moved) return;
    const el = event.currentTarget;
    const size = (el.firstElementChild?.getBoundingClientRect().width ?? 210) + 12;
    const velocity = behavior() === "auto" ? 0 : d.velocity;
    const target =
      Math.round((el.scrollLeft + Math.max(-size, Math.min(size, velocity * 150))) / size) * size;
    el.scrollTo({ left: target, behavior: behavior() });
    setTimeout(() => {
      suppressClick.current = false;
    }, 0);
  }
  function move(direction: number) {
    const el = ref.current;
    if (!el) return;

    const w = el.firstElementChild?.getBoundingClientRect().width ?? 210;
    el.scrollBy({
      left: direction * (w + 12) * Math.max(1, Math.floor(el.clientWidth / (w + 12))),
      behavior: behavior(),
    });
  }
  return (
    <section aria-label={name} className="study-area-shelf">
      <header className="study-area-shelf-heading">
        <div>
          <h3>{name}</h3>
          <span>
            {rows.length} {rows.length === 1 ? "área" : "áreas"}
          </span>
        </div>
        <div className="study-area-shelf-controls">
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Voltar" : "Ver todas"}
          </button>
          {!expanded && (
            <>
              <button
                className="study-area-shelf-arrow"
                aria-label={"Áreas anteriores de " + name}
                disabled={!bounds.previous}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={17} />
              </button>
              <button
                className="study-area-shelf-arrow"
                aria-label={"Próximas áreas de " + name}
                disabled={!bounds.next}
                onClick={() => move(1)}
              >
                <ChevronRight size={17} />
              </button>
            </>
          )}
        </div>
      </header>
      <ul
        ref={ref}
        onScroll={update}
        onPointerDown={down}
        onPointerMove={motion}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onDragStart={(event) => event.preventDefault()}
        onClickCapture={(event) => {
          if (suppressClick.current) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        className={"study-area-rail" + (expanded ? " study-area-grid" : "")}
        aria-label={name}
      >
        {rows.map(render)}
      </ul>
    </section>
  );
}
export function StudyAreaShelf({
  rows,
  userId,
  renderIcon,
  hasSummaries,
  hasFlashcards,
  hasPublic,
  hasPrivate,
}: {
  rows: Row[];
  userId: string | null;
  renderIcon: (name: string) => ReactNode;
  hasSummaries: boolean;
  hasFlashcards: boolean;
  hasPublic: boolean;
  hasPrivate: boolean;
}) {
  const keys = rows.map((r) => studyAreaCoverKey(r.name)).filter((k): k is string => !!k);
  const covers = useStudyAreaCovers(userId, keys);
  const invalidate = useInvalidateStudyAreaCovers(userId);
  const [editing, setEditing] = useState<Row | null>(null);
  const groups = groupStudyAreas(rows);
  const loading = !!userId && keys.length > 0 && covers.isPending && !covers.isError;
  const canEdit = !!userId && !loading && !covers.isError;
  const editingKey = editing && studyAreaCoverKey(editing.name);
  return (
    <div className="study-area-shelves" role="region" aria-label="Áreas">
      {covers.isError && (
        <div className="status-panel flex flex-wrap items-center gap-2 text-sm" role="alert">
          Não foi possível carregar suas capas. As áreas continuam disponíveis.{" "}
          <button className="underline" onClick={() => void covers.refetch()}>
            Tentar novamente
          </button>
        </div>
      )}
      {groups.map((group) => (
        <AreaRail
          key={group.name}
          name={group.name}
          rows={group.rows}
          render={(row) => {
            const key = studyAreaCoverKey(row.name);
            const cover = key ? asSummaryCover(covers.data?.[key]) : undefined;
            const publicCount = hasPublic ? (row.publicCount ?? 0) : undefined;
            const privateCount = hasPrivate ? (row.privateCount ?? 0) : undefined;
            return (
              <li className="study-area-tile" key={row.name}>
                <div className="study-area-image">
                  {loading ? (
                    <ImageSkeleton className="absolute inset-0" />
                  ) : (
                    <CoverFace
                      key={userId + ":" + (key ?? row.name) + ":" + String(cover?.revision ?? 0)}
                      row={coverRow(row, key ?? row.name)}
                      cover={cover}
                      userId={userId}
                      showTitle={false}
                      bucket={studyAreaCoverBucket}
                      defaultCover={defaultCover}
                    />
                  )}
                </div>
                {canEdit && key && (
                  <button
                    className="study-area-edit-cover"
                    aria-label={"Alterar capa de " + row.name}
                    title="Alterar capa"
                    onClick={() => setEditing(row)}
                  >
                    <Pencil size={16} />
                  </button>
                )}
                <div className="study-area-tile-info">
                  <div className="study-area-title-line">
                    {renderIcon(row.name)}
                    <h4>
                      <Link
                        className="study-area-link"
                        to="/area-estudo/$area"
                        params={{ area: studySlug(row.name) }}
                      >
                        {row.name}
                      </Link>
                    </h4>
                  </div>
                  <div className="study-area-counts">
                    <span
                      title="Resumos"
                      aria-label={count(hasSummaries ? row.summaries : undefined) + " resumos"}
                    >
                      <BookOpen size={15} />
                      {count(hasSummaries ? row.summaries : undefined)}
                    </span>
                    <span
                      title="Flashcards"
                      aria-label={count(hasFlashcards ? row.flashcards : undefined) + " flashcards"}
                    >
                      <Layers size={15} />
                      {count(hasFlashcards ? row.flashcards : undefined)}
                    </span>
                    <span
                      title="Questões"
                      aria-label={
                        count(
                          publicCount === undefined && privateCount === undefined
                            ? undefined
                            : (publicCount ?? 0) + (privateCount ?? 0),
                        ) + " questões"
                      }
                    >
                      <CircleHelp size={15} />
                      {count(
                        publicCount === undefined && privateCount === undefined
                          ? undefined
                          : (publicCount ?? 0) + (privateCount ?? 0),
                      )}
                    </span>
                  </div>
                  <p className="study-area-count-label">Resumos · Flashcards · Questões</p>
                  {(hasPublic || hasPrivate) && (
                    <p className="study-area-bank-count">
                      {[
                        hasPublic ? count(publicCount) + " públicas" : "",
                        hasPrivate ? count(privateCount) + " privadas" : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>
              </li>
            );
          }}
        />
      ))}
      {editing && editingKey && userId && (
        <CoverEditor
          key={userId + ":" + editingKey}
          row={coverRow(editing, editingKey)}
          cover={asSummaryCover(covers.data?.[editingKey])}
          userId={userId}
          onClose={() => setEditing(null)}
          adapter={{
            bucket: studyAreaCoverBucket,
            defaultCover,
            save: saveStudyAreaCover,
            invalidate,
          }}
        />
      )}
    </div>
  );
}
