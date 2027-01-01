import { pictures } from "@/lib/card-media";
import { visualPrompt } from "@/lib/visual-card";
import { StudyMaterialLinkFields } from "@/components/StudyMaterialLinkFields";
import {
  MATERIAL_LINK_REQUIRED,
  resolveMaterialLink,
  suggestMaterialLink,
  UNDECIDED,
  type MaterialLink,
} from "@/lib/study-material-link";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  classifyAnkiDeck,
  makeAnkiTaxonomyClassifier,
  isPreparedAnkiPath,
} from "@/lib/anki-taxonomy";
import { ankiDeckLeafName } from "@/lib/anki-deck-name";
import { ankiHierarchyPath, visibleHierarchyPath } from "@/lib/flashcard-deck-hierarchy";
import { toast } from "sonner";
import { parseDeckJson, FLASHCARD_JSON_TEMPLATE, type ParsedDeck } from "@/lib/flashcard-json";
import { splitFlashcardBack } from "@/lib/flashcard-back";
import { FlashcardComplement } from "./FlashcardComplement";
import type { AnkiPreview } from "@/lib/anki-package";
import type { Deck } from "@/lib/flashcards";
import PROMPT from "@/assets/prompt-flashcards-json.txt?raw";

const LargeDeckImporter = lazy(() =>
  import("./LargeDeckImporter").then((m) => ({ default: m.LargeDeckImporter })),
);

/** Imports a deck from JSON (file or pasted text), with preview and target-deck selection. */
export function DeckImporter({
  decks,
  defaultDeckId,
  onCreate,
  onImport,
}: {
  decks: Deck[];
  defaultDeckId?: string;
  onCreate: (name: string, link: MaterialLink, hierarchyPath?: string[]) => Promise<string>;
  onImport: (deckId: string, deck: ParsedDeck) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);
  const ankiInput = useRef<HTMLInputElement>(null);
  const [anki, setAnki] = useState<AnkiPreview | null>(null);
  const [autoAnki, setAutoAnki] = useState(true);
  const [largeFile, setLargeFile] = useState<File | null>(null);
  const [acceptAnkiLoss, setAcceptAnkiLoss] = useState(false);
  const [reading, setReading] = useState(false);
  const [pasted, setPasted] = useState("");
  const [preview, setPreview] = useState<ParsedDeck | null>(null);
  const [target, setTarget] = useState<string>("novo");
  const [saving, setSaving] = useState(false);
  const catalog = useStudyMaterialCatalog();
  const ankiClassifier = useMemo(
    () => (catalog.taxonomy ? makeAnkiTaxonomyClassifier(catalog.taxonomy) : undefined),
    [catalog.taxonomy],
  );
  const [link, setLink] = useState<MaterialLink>(UNDECIDED);
  const pendingNewDeck = useRef<{ id: string; name: string } | null>(null);
  const preparedLink =
    anki && autoAnki && preview && ankiClassifier && isPreparedAnkiPath(preview.deck)
      ? ankiClassifier.deck(preview.deck).link
      : undefined;
  const resolvedLink =
    preparedLink && preparedLink.area === link.area && preparedLink.subject === link.subject
      ? preparedLink
      : resolveMaterialLink(link, catalog.facets, catalog.taxonomy);
  const previewName = preview ? (anki ? ankiDeckLeafName(preview.deck) : preview.deck) : "";
  const previewCards = preview
    ? [...preview.cards, ...preview.images.flatMap((image) => image.cards)]
    : [];

  function previewDeck(parsed: ParsedDeck, classify = false) {
    setPreview(classify && ankiClassifier ? classifyAnkiDeck(parsed, ankiClassifier) : parsed);
    pendingNewDeck.current = null;
    setLink(
      classify && ankiClassifier
        ? ankiClassifier.deck(parsed.deck).link
        : suggestMaterialLink([...parsed.cards, ...parsed.images.flatMap((image) => image.cards)]),
    );
    setTarget(parsed.images.length ? "novo" : (defaultDeckId ?? "novo"));
  }

  // If the canonical catalog finishes loading after the APKG preview, suggest the exact
  // canonical links without overwriting an explicit manual choice.
  const activeAnkiDeck = anki?.decks[0];
  const appliedAutoLink = useRef<{ deck: ParsedDeck; hash: string } | null>(null);
  useEffect(() => {
    if (!activeAnkiDeck || !autoAnki || !ankiClassifier) {
      appliedAutoLink.current = null;
      return;
    }
    if (
      appliedAutoLink.current?.deck === activeAnkiDeck &&
      appliedAutoLink.current.hash === ankiClassifier.manifestHash
    )
      return;
    appliedAutoLink.current = { deck: activeAnkiDeck, hash: ankiClassifier.manifestHash };
    setPreview((p) =>
      p && p.deck === activeAnkiDeck.deck ? classifyAnkiDeck(p, ankiClassifier) : p,
    );
    setLink(ankiClassifier.deck(activeAnkiDeck.deck).link);
  }, [activeAnkiDeck, autoAnki, ankiClassifier]);

  async function previewJson(raw: string) {
    const parsed = parseDeckJson(raw);
    const { validateDecode } = await import("@/lib/flashcard-zip");
    const sources = new Set([
      ...parsed.images.map((i) => i.source),
      ...parsed.cards.flatMap((c) => [...pictures(c, "front"), ...pictures(c, "back")]),
    ]);
    for (const src of sources) await validateDecode(src, "JSON");
    previewDeck(parsed);
  }
  async function parse(raw: string) {
    if (reading || saving) return;
    setReading(true);
    setPreview(null);
    setAnki(null);
    setAcceptAnkiLoss(false);
    try {
      await previewJson(raw);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao ler o JSON");
    } finally {
      setReading(false);
    }
  }

  async function onFile(file: File) {
    if (reading || saving) return;
    setReading(true);
    setPreview(null);
    setAnki(null);
    setAcceptAnkiLoss(false);
    try {
      if (
        (/\.apkg$/i.test(file.name) && file.size > 100 * 1024 * 1024) ||
        (/\.zip$/i.test(file.name) && file.size > 20 * 1024 * 1024)
      ) {
        setLargeFile(file);
        return;
      }
      if (/\.apkg$/i.test(file.name)) {
        const { readAnkiPackage } = await import("@/lib/anki-reader");
        const result = await readAnkiPackage(file);
        setAutoAnki(true);
        setAnki(result);
        if (result.decks[0]) {
          previewDeck(result.decks[0], true);
          setTarget("novo");
        }
      } else if (/\.zip$/i.test(file.name)) {
        const { parseFlashcardZip } = await import("@/lib/flashcard-zip");
        previewDeck(await parseFlashcardZip(file));
      } else {
        if (file.size > 32 * 1024 * 1024) throw Error("JSON acima de 32 MB.");
        await previewJson(await file.text());
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível ler o arquivo.";
      // A compact package can still exceed the older aggregate card/media limits.
      if (
        /\.(apkg|zip)$/i.test(file.name) &&
        /limite|cartões; exporte|cartões no flashcards|acima de|excede|arquivos demais|divida o baralho|estrutura ZIP não suportada/i.test(
          message,
        )
      )
        setLargeFile(file);
      else toast.error(message);
    } finally {
      setReading(false);
      if (input.current) input.current.value = "";
      if (zipInput.current) zipInput.current.value = "";
      if (ankiInput.current) ankiInput.current.value = "";
    }
  }

  async function downloadZipModel() {
    try {
      const [{ default: JSZip }, { FLASHCARD_ZIP_TEMPLATE }] = await Promise.all([
        import("jszip"),
        import("@/lib/flashcard-zip"),
      ]);
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 160;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("Imagem de exemplo indisponível.");
      ctx.fillStyle = "#18161a";
      ctx.fillRect(0, 0, 320, 160);
      ctx.fillStyle = "#ee3442";
      ctx.beginPath();
      ctx.arc(160, 80, 45, 0, Math.PI * 2);
      ctx.fill();
      const image = await new Promise<Blob>((ok, fail) =>
        canvas.toBlob((b) => (b ? ok(b) : fail(Error("Imagem indisponível."))), "image/png"),
      );
      const zip = new JSZip();
      zip.file("flashcards.json", JSON.stringify(FLASHCARD_ZIP_TEMPLATE, null, 2));
      zip.file("imagens/circulo.png", await image.arrayBuffer());
      const link = document.createElement("a");
      const href = URL.createObjectURL(await zip.generateAsync({ type: "blob" }));
      link.href = href;
      link.download = "modelo-flashcards.zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch {
      toast.error("Não foi possível baixar o modelo ZIP.");
    }
  }

  async function confirm() {
    if (!preview || reading || saving || (anki && anki.skipped > 0 && !acceptAnkiLoss)) return;
    if (target === "novo" && !resolvedLink) {
      toast.error(MATERIAL_LINK_REQUIRED);
      return;
    }
    setSaving(true);
    try {
      let destination = target;
      if (destination === "novo" && resolvedLink) {
        destination = anki
          ? await onCreate(previewName, resolvedLink, ankiHierarchyPath(preview.deck))
          : await onCreate(previewName, resolvedLink);
        pendingNewDeck.current = { id: destination, name: previewName };
        setTarget(destination);
      }
      const prepared = anki
        ? autoAnki && ankiClassifier
          ? classifyAnkiDeck(preview, ankiClassifier)
          : target === "novo" && resolvedLink
            ? { ...preview, cards: preview.cards.map((c) => ({ ...c, ...resolvedLink })) }
            : preview
        : preview;
      await onImport(destination, prepared);
      toast.success(`${previewCards.length} cartões importados`);
      if (anki) {
        const remaining = anki.decks.slice(1);
        if (remaining[0]) {
          setAnki({ ...anki, decks: remaining });
          previewDeck(remaining[0], autoAnki);
          setTarget("novo");
        } else {
          setAnki(null);
          setPreview(null);
        }
      } else setPreview(null);
      setPasted("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar");
    } finally {
      setSaving(false);
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(FLASHCARD_JSON_TEMPLATE, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "modelo-flashcards.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (largeFile)
    return (
      <Suspense fallback={<p role="status">Preparando importação em lotes…</p>}>
        <LargeDeckImporter
          file={largeFile}
          decks={decks}
          {...(defaultDeckId ? { defaultDeckId } : {})}
          onClose={() => setLargeFile(null)}
        />
      </Suspense>
    );

  return (
    <div className="paper-card space-y-3 p-6">
      <p className="font-display text-2xl">Importar flashcards</p>
      <p className="text-sm text-muted-foreground">
        Envie um JSON, ZIP ou pacote Anki (.apkg) com as imagens dos cartões de frente e verso. Nada
        é salvo antes da prévia.
      </p>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])}
      />
      <input
        ref={zipInput}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        hidden
        onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])}
      />
      <input
        ref={ankiInput}
        type="file"
        accept=".apkg"
        hidden
        onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={saving || reading}
          onClick={() => ankiInput.current?.click()}
        >
          Enviar Anki (.apkg)
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={saving || reading}
          onClick={() => input.current?.click()}
        >
          Enviar JSON
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={saving || reading}
          onClick={() => zipInput.current?.click()}
        >
          Enviar ZIP
        </button>
        <button type="button" className="chip" onClick={downloadTemplate}>
          Modelo JSON
        </button>
        <button type="button" className="chip" onClick={() => void downloadZipModel()}>
          Modelo ZIP
        </button>
      </div>
      {reading && (
        <p role="status" className="text-sm text-muted-foreground">
          Conferindo cartões e imagens…
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        APKG e ZIP de até 4 GiB por arquivo. Arquivos grandes são importados em lotes com retomada.
        Para ZIP, use <code>flashcards.json</code> e imagens PNG, JPEG ou WebP. Use{" "}
        <code>back</code> para a resposta curta e <code>complemento</code> para a explicação
        opcional. Use <code>front_images</code> e <code>back_images</code> com até 12 imagens por
        lado, em ordem. No JSON, use Base64. No ZIP, use caminhos internos. A leitura em lotes
        mantém as cotas de mídia por lote; setas e máscaras continuam no JSON.
      </p>
      <textarea
        aria-label="Conteúdo JSON dos flashcards"
        className="note-box"
        rows={3}
        placeholder='Ou cole aqui: { "deck": "...", "cards": [...] }'
        value={pasted}
        onChange={(e) => setPasted(e.target.value)}
      />
      {pasted.trim() && (
        <button
          type="button"
          className="chip"
          disabled={reading || saving}
          onClick={() => parse(pasted)}
        >
          Pré-visualizar conteúdo colado
        </button>
      )}
      <details className="rounded border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium">
          Prompt para gerar flashcards com IA externa
        </summary>
        <div className="mt-3 space-y-2">
          <p className="text-sm text-muted-foreground">
            1. Copie o prompt. 2. Cole numa IA (ChatGPT, Gemini, Claude) junto com seu material. 3.
            Salve a resposta como .json ou cole acima. Até 30 cartões por vez.
          </p>
          <button
            type="button"
            className="chip"
            onClick={() =>
              navigator.clipboard.writeText(PROMPT).then(
                () => toast.success("Prompt copiado"),
                () => toast.error("Não foi possível copiar"),
              )
            }
          >
            Copiar prompt
          </button>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-xs text-muted-foreground">
            {PROMPT}
          </pre>
        </div>
      </details>
      {anki && (
        <div role="status" className="space-y-1 rounded border border-border p-3 text-sm">
          <p>
            <strong>Anki:</strong> {anki.total} cartões encontrados; {anki.decks.length} baralho(s)
            ainda por importar; {anki.duplicates} duplicado(s) no arquivo; {anki.skipped}{" "}
            cartão(ões) não importável(is).
          </p>
          <p>
            Subbaralhos usam somente o título específico; o caminho original é usado na
            classificação. Para arquivos grandes, use importação em lotes de até 4 GiB. Histórico de
            estudo, áudio e estilos personalizados não são importados. Duplicados são detectados
            dentro deste arquivo; ao adicionar a um baralho existente, verifique se os cartões já
            estão nele.
          </p>
          {ankiClassifier && (
            <label className="flex gap-2 items-center">
              <input
                type="checkbox"
                checked={autoAnki}
                disabled={saving}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  setAutoAnki(enabled);
                  if (!enabled && anki.decks[0]) {
                    const original = anki.decks[0];
                    setPreview((p) =>
                      p
                        ? {
                            ...p,
                            cards: p.cards.map((c, i) => ({
                              ...c,
                              area: original.cards[i]?.area ?? c.area,
                              subject: original.cards[i]?.subject ?? c.subject,
                            })),
                          }
                        : p,
                    );
                    setLink(suggestMaterialLink(original.cards));
                  }
                }}
              />
              Identificar áreas e assuntos pelo caminho do subbaralho e pelas tags
            </label>
          )}
          {ankiClassifier && autoAnki && (
            <p className="text-xs text-muted-foreground">
              Apenas vínculos canônicos existentes. Assuntos ambíguos ficam sem assunto ou sem
              vínculo.
            </p>
          )}
          {anki.skipped > 0 && anki.decks.length > 0 && (
            <label className="flex gap-2 items-center">
              <input
                type="checkbox"
                checked={acceptAnkiLoss}
                onChange={(e) => setAcceptAnkiLoss(e.target.checked)}
                disabled={saving}
              />{" "}
              Confirmo que os cartões não importáveis serão ignorados.
            </label>
          )}
          {Object.keys(anki.reasons).length > 0 && (
            <ul>
              {Object.entries(anki.reasons).map(([reason, count]) => (
                <li key={reason}>
                  {count} — {reason}
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="chip"
            disabled={saving}
            onClick={() => {
              setAnki(null);
              setPreview(null);
            }}
          >
            Encerrar importação Anki
          </button>
        </div>
      )}
      {preview && (
        <div className="space-y-3 rounded border border-border p-3">
          <p className="text-sm">
            <strong>{previewCards.length}</strong> cartões em{" "}
            <em title={preview.deck}>{previewName}</em>
            {preview.images.length > 0 && (
              <span>
                {" "}
                · {preview.images.length} {preview.images.length === 1 ? "imagem" : "imagens"}
              </span>
            )}
            {preview.duplicates > 0 && (
              <span className="text-muted-foreground">
                {" "}
                · {preview.duplicates} duplicado(s) ignorado(s)
              </span>
            )}
          </p>
          {anki && target === "novo" && (
            <p className="text-xs text-muted-foreground break-words">
              Hierarquia: {visibleHierarchyPath(preview.deck.split("::")).join(" › ")}
            </p>
          )}
          {previewCards.length > 100 && (
            <p className="text-xs text-muted-foreground">
              Mostrando os primeiros 100 cartões de {previewCards.length}.
            </p>
          )}
          <ul className="max-h-72 space-y-2 overflow-auto text-sm">
            {previewCards.slice(0, 100).map((c, i) => {
              const { answer, complement } = c.annotation
                ? { answer: c.back, complement: "" }
                : splitFlashcardBack(c.back);
              return (
                <li key={i} className="rounded bg-muted p-2">
                  <p className="text-xs text-muted-foreground">
                    {i + 1}. {c.area} · {c.subject}
                    {c.difficulty ? ` · ${c.difficulty}` : ""}
                  </p>
                  {c.front && <p className="line-clamp-2 font-medium">{c.front}</p>}
                  {answer && <p className="line-clamp-2 text-muted-foreground">{answer}</p>}
                  {complement && (
                    <div className="mt-2">
                      <FlashcardComplement text={complement} />
                    </div>
                  )}
                  {!c.image &&
                    (["front", "back"] as const).map(
                      (side) =>
                        pictures(c, side).length > 0 && (
                          <section key={side}>
                            <strong>{side === "front" ? "Frente" : "Verso"}</strong>
                            {pictures(c, side).map((src, index) => (
                              <img
                                key={index}
                                src={src}
                                loading="lazy"
                                alt={(side === "front" ? "Frente " : "Verso ") + (index + 1)}
                                className="max-h-40 max-w-full object-contain"
                              />
                            ))}
                          </section>
                        ),
                    )}
                  {c.image && (
                    <p className="mt-1 text-xs text-primary-text">
                      Imagem {c.image_side === "front" ? "na frente" : "no verso"}
                    </p>
                  )}
                  {c.image && i < preview.cards.length && !c.annotation && (
                    <div>
                      {c.image_side !== "front" && visualPrompt(c.front) && (
                        <p>Esta pergunta pode depender da imagem. Confira a posição.</p>
                      )}
                      <button
                        type="button"
                        className="quiet-action"
                        disabled={saving || !(c.image_side === "front" ? c.front : c.back).trim()}
                        onClick={() =>
                          setPreview({
                            ...preview,
                            cards: preview.cards.map((v, j) =>
                              j === i
                                ? { ...v, image_side: v.image_side === "front" ? "back" : "front" }
                                : v,
                            ),
                          })
                        }
                      >
                        Mover para {c.image_side === "front" ? "verso" : "frente"}
                      </button>
                    </div>
                  )}
                  {c.image && (
                    <img
                      src={c.image}
                      loading="lazy"
                      alt={c.image_side === "front" ? "Imagem da frente" : "Imagem do verso"}
                      className="mt-1 max-h-28 max-w-full rounded object-contain"
                    />
                  )}
                </li>
              );
            })}
          </ul>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">
              Baralho de destino
            </span>
            <select
              className="tag-input w-full"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="novo">Criar novo: {previewName}</option>
              {pendingNewDeck.current &&
                !decks.some((d) => d.id === pendingNewDeck.current?.id) && (
                  <option value={pendingNewDeck.current.id}>
                    Adicionar a: {pendingNewDeck.current.name}
                  </option>
                )}
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  Adicionar a: {d.name}
                </option>
              ))}
            </select>
          </label>
          {target === "novo" && (
            <StudyMaterialLinkFields
              value={link}
              onChange={(value) => {
                setLink(value);
                if (anki) {
                  setAutoAnki(false);
                  setPreview((p) =>
                    p ? { ...p, cards: p.cards.map((c) => ({ ...c, ...value })) } : p,
                  );
                }
              }}
              catalog={catalog}
              disabled={saving}
            />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={saving || !!(anki && anki.skipped > 0 && !acceptAnkiLoss)}
              onClick={confirm}
            >
              {saving ? "Salvando…" : "Confirmar importação"}
            </button>
            <button
              type="button"
              className="chip"
              disabled={saving}
              onClick={() => {
                setPreview(null);
                setAnki(null);
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
