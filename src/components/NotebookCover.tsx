import { notebookPresetUrl, readNotebookPreset } from "@/lib/notebook-cover-presets";
import { isNativeShell } from "@/lib/platform";
import { BookOpen, Bookmark, HeartPulse, Microscope, Save, Stethoscope } from "lucide-react";
import { useState } from "react";
import { useNotebookCover } from "@/lib/notebooks";
import { cn } from "@/lib/utils";

export const NOTEBOOK_COVER_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const NOTEBOOK_COVER_MAX_BYTES = 2 * 1024 * 1024;

type NotebookCoverVariant = "default" | "gallery";

export const notebookGalleryCardClass =
  isNativeShell ? "overflow-hidden rounded-xl border border-border bg-card text-card-foreground motion-safe:transition-[translate,border-color,box-shadow] motion-safe:duration-150 [@media(hover:hover)]:hover:border-ring/60 [@media(hover:hover)]:motion-safe:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-md focus-within:border-ring/60" : "rounded-2xl border border-transparent bg-transparent text-card-foreground motion-safe:transition-[translate,border-color] motion-safe:duration-150 [@media(hover:hover)]:motion-safe:hover:-translate-y-1 focus-within:border-ring/60";

export const notebookGalleryTitleClass =
  "font-display text-lg leading-tight font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-xl";

function pickBookIcon(name: string | undefined, isDefault: boolean) {
  if (isDefault) return Bookmark;
  const lower = (name ?? "").toLowerCase();
  if (/cardio|cora|hemo|clinica|clínica/.test(lower)) return HeartPulse;
  if (/pedia|obst|ginec|derma|anatom|neuro|semiolog/.test(lower)) return Stethoscope;
  if (/patol|micro|farmac|histol|biolog|imun/.test(lower)) return Microscope;
  return BookOpen;
}

function hashTone(seed: string | undefined): "wine" | "cream" {
  if (!seed) return "wine";
  let sum = 0;
  for (let i = 0; i < seed.length; i++) sum += seed.charCodeAt(i);
  return sum % 2 === 0 ? "cream" : "wine";
}

const galleryCoverFrameClass = "relative grid aspect-[4/4.3] w-full place-items-center px-3 pt-2 pb-4";
const galleryCoverFaceClass = "relative h-full w-full max-w-[11.5rem]";

export function NotebookCover({ src, isDefault = false, variant = "default", title }: {
  src: string | null | undefined;
  isDefault?: boolean;
  variant?: NotebookCoverVariant | undefined;
  title?: string | undefined;
}) {
  const [failed, setFailed] = useState<string>();
  const showImage = !!src && src !== failed;
  if (isNativeShell && variant === "gallery") {
    const Icon = isDefault ? Save : BookOpen;
    return (
      <div className="relative grid aspect-[16/10] w-full place-items-center overflow-hidden border-b border-border bg-muted">
        {showImage ? (
          <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover"
            onError={() => setFailed(src)} />
        ) : (
          <div aria-hidden="true" data-default-notebook-cover={isDefault || undefined} className={cn(
            "absolute inset-0 grid place-items-center",
            isDefault ? "bg-accent text-primary-text" : "bg-secondary text-muted-foreground",
          )}>
            <div className="absolute inset-y-0 left-[10%] w-px bg-current opacity-20" />
            <div className="relative grid h-[70%] max-h-32 aspect-[3/4] place-items-center rounded-r-xl rounded-l-sm border border-current/25 bg-background/25 shadow-md">
              <div className="absolute inset-y-0 left-2 border-l border-current/25" />
              <Icon className="size-7 sm:size-9" strokeWidth={1.65} />
              <div className="absolute right-2 bottom-2.5 left-5 border-t border-current/25" />
            </div>
          </div>
        )}
      </div>
    );
  }
  const preset = !isNativeShell && variant === "gallery" && !isDefault && showImage
    ? readNotebookPreset(src)
    : null;
  const presetImage = preset ? notebookPresetUrl(preset) : null;
  if (presetImage && presetImage !== failed) {
    return (
      <div className={galleryCoverFrameClass}>
        <div className={cn(galleryCoverFaceClass, "motion-safe:transition-transform motion-safe:group-hover:scale-[1.02]")}>
          {/* The artwork includes the page edges and ribbon beyond the shared cover face. */}
          <img src={presetImage} alt="" loading="lazy" width={320} height={406}
            className="absolute inset-0 h-[112%] w-[106.5%] max-w-none"
            onError={() => setFailed(presetImage)} />
        </div>
      </div>
    );
  }
  if (variant === "gallery") {
    const Icon = pickBookIcon(title, isDefault);
    const tone = isDefault ? "wine" : hashTone(title);
    const isWine = tone === "wine";

    return (
      <div className={galleryCoverFrameClass}>
        <div
          className={cn(
            galleryCoverFaceClass,
            "rounded-r-2xl rounded-l-md shadow-[0_18px_28px_-10px_rgba(0,0,0,0.8)] transition-transform duration-200 group-hover:scale-[1.02]",
            !showImage && (isWine
              ? "border border-[#7E3443]/60 bg-gradient-to-br from-[#612230] via-[#45232E] to-[#271017] text-[#F4E6E8]"
              : "border border-[#F5E6D6]/70 bg-gradient-to-br from-[#F0DEC9] via-[#E5CCB4] to-[#CFAF93] text-[#5D242E]"),
            showImage && "overflow-hidden border border-border bg-muted",
          )}
        >
          {/* Spine shadow crease */}
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-y-0 left-0 z-20 w-3.5 border-r",
              showImage
                ? "border-black/25 bg-gradient-to-r from-black/45 to-transparent"
                : isWine
                  ? "border-black/35 bg-gradient-to-r from-black/35 via-white/5 to-transparent"
                  : "border-[#9C785C]/35 bg-gradient-to-r from-[#8A674C]/30 via-white/20 to-transparent",
            )}
          />

          {/* Layered pages along right and bottom edges */}
          {!showImage && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-1.5 -right-1 w-1.5 rounded-r-sm border-y border-r border-[#C4AE9A]/60 bg-[#E6D5C4]"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-1 -bottom-1.5 left-2.5 h-2 rounded-b-sm border-x border-b border-[#B39B85]/60 bg-gradient-to-b from-[#DFCEBC] to-[#C8B29D]"
              />
            </>
          )}

          {/* Red ribbon bookmark tucked between pages near the spine */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-3.5 left-4 z-10 h-5 w-3 rounded-b-[2px] bg-gradient-to-b from-[#D92B3E] to-[#9E1423] shadow-sm"
            style={{ clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%)" }}
          />

          {showImage ? (
            <img
              src={src}
              alt=""
              loading="lazy"
              className="size-full object-cover"
              onError={() => setFailed(src)}
            />
          ) : (
            <div aria-hidden="true" data-default-notebook-cover={isDefault || undefined} className="relative z-10 grid size-full place-items-center px-5">
              <div className={cn(
                "grid size-14 place-items-center rounded-2xl border",
                isWine ? "border-[#F4E6E8]/20 bg-black/15" : "border-[#6B2B37]/20 bg-white/25",
              )}>
                <Icon className="size-8" strokeWidth={1.6} />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative grid aspect-video w-full place-items-center overflow-hidden bg-muted text-primary">
      {!showImage && (isDefault ? (
        <div aria-hidden="true" data-default-notebook-cover
          className="grid size-16 place-items-center rounded-2xl border border-primary/25 bg-background/60 text-primary shadow-sm">
          <Save className="size-9" strokeWidth={1.75} />
        </div>
      ) : (
        <BookOpen aria-hidden="true" className="size-9 opacity-70" />
      ))}
      {showImage && (
        <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover"
          onError={() => setFailed(src)} />
      )}
    </div>
  );
}

export function SavedNotebookCover({ userId, id, revision, isDefault, variant, title }: {
  userId: string;
  id: string;
  revision: string | null;
  isDefault: boolean;
  variant?: NotebookCoverVariant;
  title?: string;
}) {
  const cover = useNotebookCover(userId, id, revision);
  return <NotebookCover src={cover.data} isDefault={isDefault} variant={variant} title={title} />;
}
