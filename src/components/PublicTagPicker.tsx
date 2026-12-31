import { LoadingBlock } from "@/components/ui/skeleton";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/store";
import {
  cleanPublicTag,
  collectPublicTagOptions,
  filterPublicTagOptions,
  isMissingPublicTagSchema,
  PUBLIC_TAGS_UNAVAILABLE,
  MAX_PUBLIC_TAG_LENGTH,
  MAX_PUBLIC_TAGS,
  publicTagKey,
  type PublicTagOption,
} from "@/lib/public-tags";

const NO_SCOPE: string[] = [];
const SCOPED_PAGE_SIZE = 500;
const SUGGESTION_LIMIT = 12;

export function PublicTagPicker({
  tags,
  onChange,
  editable = false,
  disabled = false,
  areas = NO_SCOPE,
  subjects = NO_SCOPE,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  editable?: boolean;
  disabled?: boolean;
  areas?: string[];
  subjects?: string[];
}) {
  const inputId = useId();
  const { session } = useSession();
  const [draft, setDraft] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [term, setTerm] = useState("");
  const selected = new Set(tags.map(publicTagKey));
  const atLimit = selected.size >= MAX_PUBLIC_TAGS;
  const label = cleanPublicTag(draft);
  const key = publicTagKey(label);
  const invalidLength = [...label].length > MAX_PUBLIC_TAG_LENGTH;
  const canAdd = !!key && !selected.has(key) && !invalidLength && !atLimit && !disabled;

  const scoped = !editable && (areas.length > 0 || subjects.length > 0);
  const activeTerm = scoped ? key : term;
  useEffect(() => {
    if (scoped) return;
    const timer = setTimeout(() => setTerm(key), 250);
    return () => clearTimeout(timer);
  }, [key, scoped]);

  // Normalize the selection order so the same scope reuses its tag cache.
  const areaScope = scoped ? [...new Set(areas)].sort() : NO_SCOPE;
  const subjectScope = scoped ? [...new Set(subjects)].sort() : NO_SCOPE;
  const suggestions = useQuery({
    queryKey: scoped
      ? ["public-tags", session?.user.id, "scope", areaScope, subjectScope]
      : ["public-tags", session?.user.id, term],
    enabled: !!session && showSuggestions && !atLimit && !disabled && !invalidLength,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      if (scoped) {
        return collectPublicTagOptions(async (after) => {
          let page = supabase.from("public_questions").select("id,tags")
            .not("tags", "eq", "{}").order("id").limit(SCOPED_PAGE_SIZE);
          if (areaScope.length) page = page.in("area", areaScope);
          if (subjectScope.length) page = page.in("subject", subjectScope);
          if (after) page = page.gt("id", after);
          const { data, error } = await page.abortSignal(signal);
          if (error && isMissingPublicTagSchema(error)) throw new Error(PUBLIC_TAGS_UNAVAILABLE);
          if (error) throw error;
          return data ?? [];
        }, SCOPED_PAGE_SIZE);
      }
      const { data, error } = await supabase
        .rpc("search_public_tags" as never, { p_search: term, p_limit: SUGGESTION_LIMIT } as never)
        .abortSignal(signal);
      if (error && isMissingPublicTagSchema(error)) throw new Error(PUBLIC_TAGS_UNAVAILABLE);
      if (error) throw error;
      return (data ?? []) as PublicTagOption[];
    },
  });
  const options = scoped
    ? filterPublicTagOptions(suggestions.data ?? [], activeTerm, selected, SUGGESTION_LIMIT)
    : (suggestions.data ?? []).filter((tag) => !selected.has(tag.key));

  function addTag(value: string) {
    onChange([...tags, value]);
    setDraft("");
    setShowSuggestions(false);
  }

  function addDraft() {
    if (!canAdd) return;
    addTag(options.find((tag) => tag.key === key)?.label ?? label);
  }

  return (
    <div
      className="min-w-0 space-y-2"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setShowSuggestions(false);
      }}
    >
      <label htmlFor={inputId} className="block text-sm text-muted-foreground">
        {editable ? "Tags oficiais" : "Filtrar por tags"}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={inputId}
          className="field min-w-0 flex-1 basis-40"
          placeholder={editable ? "Digite ou reutilize uma tag" : "Buscar tags…"}
          value={draft}
          disabled={atLimit || disabled}
          onFocus={() => setShowSuggestions(true)}
          onClick={() => setShowSuggestions(true)}
          onChange={(e) => {
            setDraft(e.target.value);
            setShowSuggestions(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && showSuggestions) {
              e.stopPropagation();
              setShowSuggestions(false);
            }
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (editable) addDraft();
              else if (showSuggestions && activeTerm === key && options[0]) addTag(options[0].label);
            }
          }}
        />
        {editable && (
          <button type="button" className="chip" disabled={!canAdd} onClick={addDraft}>
            Adicionar tag
          </button>
        )}
      </div>
      {atLimit && (
        <p className="text-xs text-muted-foreground">Limite de {MAX_PUBLIC_TAGS} tags.</p>
      )}
      {invalidLength && (
        <p role="status" className="text-xs text-destructive">
          Use até {MAX_PUBLIC_TAG_LENGTH} caracteres por tag.
        </p>
      )}
      {!atLimit && !editable && tags.length > 0 && (
        <p className="text-xs text-muted-foreground">
          A questão deve conter todas as tags selecionadas.
        </p>
      )}
      {showSuggestions &&
        !atLimit &&
        !disabled &&
        !invalidLength &&
        (suggestions.error?.message === PUBLIC_TAGS_UNAVAILABLE ? (
          <p role="status" className="text-xs text-muted-foreground">
            {PUBLIC_TAGS_UNAVAILABLE}
          </p>
        ) : suggestions.isError ? (
          <button type="button" className="chip" onClick={() => void suggestions.refetch()}>
            Tentar carregar tags novamente
          </button>
        ) : activeTerm !== key || suggestions.isLoading ? (
          <LoadingBlock kind="text" label="Buscando tags…" />
        ) : options.length > 0 ? (
          <ul aria-label="Sugestões de tags" className="flex flex-wrap gap-2">
            {options.map((tag) => (
              <li key={tag.key} className="max-w-full">
                <button
                  type="button"
                  className="chip max-w-full break-all text-left"
                  onClick={() => addTag(tag.label)}
                >
                  {tag.label}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="text-xs text-muted-foreground">
            {scoped ? "Nenhuma tag encontrada para esta seleção." : "Nenhuma tag encontrada."}
          </p>
        ))}
      {tags.length > 0 && (
        <ul aria-label="Tags selecionadas" className="flex flex-wrap gap-2">
          {tags.map((tag) => (
            <li key={publicTagKey(tag)} className="max-w-full">
              <button
                type="button"
                className="chip chip-active max-w-full break-all text-left"
                aria-label={`Remover tag ${tag}`}
                disabled={disabled}
                onClick={() =>
                  onChange(tags.filter((value) => publicTagKey(value) !== publicTagKey(tag)))
                }
              >
                {tag} <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
