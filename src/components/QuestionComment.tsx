import { useId, useState, type ReactNode } from "react";
import { ChevronDown, MessageSquareText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function QuestionComment({ children }: { children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();

  return (
    <div className="mt-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={cn(
          "min-h-11 editorial-comment-trigger",
          open && "editorial-comment-open",
        )}
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((value) => !value)}
      >
        <MessageSquareText aria-hidden="true" />
        {open ? "Ocultar comentários" : "Mostrar comentários"}
        <ChevronDown aria-hidden="true" className={cn("opacity-80", open && "rotate-180")} />
      </Button>
      <div id={contentId} hidden={!open} className="study-comment-enter mt-1 min-w-0 text-muted-foreground">
        {open && children()}
      </div>
    </div>
  );
}
