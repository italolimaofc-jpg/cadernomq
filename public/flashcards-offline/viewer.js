import { activeOwner, listDecks, listReviews, removeDeck, saveReview } from "./store.js";

const BACK_SECTION = /(?:^|\n)[ \t]*(\*\*)?(informa(?:ç|c)(?:ã|a)o[ \t]+completa|complemento|refer(?:ê|e)ncia(?:s)?(?:[ \t]+origina(?:l|is))?)[ \t]*(?::(?:\*\*)?|(?:\*\*)?:|(?:\*\*)?(?=[ \t]*(?:\r?\n|$)))[ \t]*/iu;

function splitFlashcardBack(back) {
  const text = back.trim();
  const section = BACK_SECTION.exec(text);
  if (!section?.index) return { answer: text, complement: "" };
  const answer = text.slice(0, section.index).trimEnd();
  const start = section.index + section[0].length;
  const complement = (section[2].toLowerCase() === "complemento" ? text.slice(start) : text.slice(section.index)).trim();
  return answer && complement ? { answer, complement } : { answer: text, complement: "" };
}

const ratings = [
  ["nao_sei", "Não sei"],
  ["dificil", "Tenho dificuldade"],
  ["sei", "Sei"],
];
function el(tag, text, className) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (className) n.className = className;
  return n;
}
function button(text, action, className) {
  const b = el("button", text, className);
  b.type = "button";
  b.addEventListener("click", action);
  return b;
}
export function mountOfflineDecks(container, owner) {
  const sync = el("p", null, "muted");
  const feedback = el("p");
  feedback.setAttribute("role", "status");
  const screen = el("section");
  screen.setAttribute("aria-label", "Revisão offline");
  container.replaceChildren(sync, feedback, screen);
  const title = (text) => {
    feedback.textContent = text;
  };
  const dialog = el("dialog", null, "offline-image-dialog");
  dialog.setAttribute("aria-label", "Imagem do flashcard");
  const heading = el("header", null, "offline-image-header");
  const close = button("Fechar imagem", () => dialog.close());
  close.autofocus = true;
  heading.append(el("strong", "Imagem do flashcard"), close);
  const imageViewport = el("div", null, "offline-image-viewport");
  dialog.append(heading, imageViewport);
  container.append(dialog);
  let restoreImageFocus;
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    const restore = restoreImageFocus;
    restoreImageFocus = undefined;
    imageViewport.replaceChildren();
    restore?.();
  });

  function showImage(content, restore) {
    imageViewport.replaceChildren(content);
    restoreImageFocus = restore;
    if (!dialog.open) dialog.showModal();
  }

  let pending = 0;
  let navigation = 0;
  let mounted = true;
  const validOwner = () => mounted && owner && activeOwner() === owner;
  function syncLabel() {
    sync.textContent = pending
      ? pending + " avaliação(ões) no aparelho. Volte ao Caderno online para sincronizar."
      : "Revise os baralhos baixados neste aparelho.";
  }
  async function menu() {
    restoreImageFocus = undefined;
    if (dialog.open) dialog.close();
    const step = ++navigation;
    screen.replaceChildren();
    delete screen.dataset.studying;
    sync.textContent = "";
    if (!validOwner()) {
      title("Entre no Caderno com internet e use “Baixar offline” em um baralho.");
      return;
    }
    try {
      const [decks, reviews] = await Promise.all([listDecks(owner), listReviews(owner)]);
      if (step !== navigation || !validOwner()) return;
      pending = reviews.length;
      syncLabel();
      title(
        decks.length
          ? ""
          : "Ainda não há baralhos baixados. Com internet, abra um baralho e toque em “Baixar para offline”.",
      );
      for (const deck of decks.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))) {
        const row = el("article", null, "offline-deck-row");
        row.append(el("h2", deck.name), el("p", deck.cards.length + " cartões", "muted"));
        const actions = el("div", null, "row");
        actions.append(
          button("Revisar", () => study(deck, reviews)),
          button("Remover deste aparelho", async () => {
            if (
              !validOwner() ||
              !confirm(
                "Remover a cópia baixada? As avaliações ainda não sincronizadas serão mantidas.",
              )
            )
              return;
            try {
              await removeDeck(owner, deck.id);
              await menu();
            } catch {
              title("Não foi possível remover a cópia baixada.");
            }
          }),
        );
        row.append(actions);
        screen.append(row);
      }
    } catch {
      if (step === navigation) title("Não foi possível abrir os baralhos salvos neste aparelho.");
    }
  }
  function localImage(deck, key) {
    if (!key) return null;
    const source = Object.hasOwn(deck.images ?? {}, key) ? deck.images[key] : key;
    return /^data:image\/(?:png|jpeg|webp|gif|avif);base64,/.test(source) ? source : null;
  }
  function addImage(parent, source, simple = true) {
    const message = () =>
      el(
        "p",
        "A imagem não ficou disponível neste aparelho. Baixe o baralho novamente com internet.",
      );
    if (!source) {
      parent.append(message());
      return false;
    }
    const img = el("img", null, simple ? "simple" : "");
    if (!simple) img.addEventListener("error", () => parent.replaceChildren(message()), { once: true });
    img.src = source;
    img.alt = simple ? "Imagem do cartão" : "Imagem de estudo";
    if (simple) {
      const trigger = button("", () => {
        const full = el("img", null, "offline-image-expanded");
        full.src = source;
        full.alt = img.alt;
        showImage(full, () => trigger.focus({ preventScroll: true }));
      }, "offline-image-trigger");
      trigger.setAttribute("aria-label", "Ver imagem em tela cheia");
      trigger.setAttribute("aria-haspopup", "dialog");
      trigger.append(img, el("span", "Tela cheia", "offline-image-chip"));
      img.addEventListener("error", () => trigger.replaceWith(message()), { once: true });
      parent.append(trigger);
    } else {
      parent.append(img);
    }
    return true;
  }
  function svg(tag) {
    return document.createElementNS("http://www.w3.org/2000/svg", tag);
  }
  const pct = (n) => Math.max(0, Math.min(1, Number(n) || 0)) * 100 + "%";

  function study(deck, earlier) {
    ++navigation;
    if (!validOwner()) {
      void menu();
      return;
    }
    screen.dataset.studying = "";
    const previous = new Set(earlier.filter((r) => r.deckId === deck.id).map((r) => r.cardId));
    const groups = new Map();
    for (const card of deck.cards) {
      const key = card.group ? "image:" + card.group : card.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(card);
    }
    const items = [...groups.values()].sort(
      (a, b) =>
        Number(a.every((c) => previous.has(c.id))) - Number(b.every((c) => previous.has(c.id))),
    );
    const done = new Set(previous),
      opened = new Set();
    let saved = 0;
    let i = 0,
      active = null,
      clean = false,
      busy = false;
    const next = (direction) => {
      i += direction;
      opened.clear();
      active = null;
      clean = false;
      render();
    };
    async function rate(card, rating) {
      if (busy || done.has(card.id) || !opened.has(card.id)) return;
      if (!validOwner()) {
        void menu();
        return;
      }
      busy = true;
      const step = navigation;
      render();
      try {
        await saveReview({
          owner,
          id: crypto.randomUUID(),
          deckId: deck.id,
          cardId: card.id,
          rating,
          at: Date.now(),
        });
        done.add(card.id);
        saved++;
        pending++;
        syncLabel();
        window.dispatchEvent(new Event("caderno:offline-review"));
      } catch {
        title("Não foi possível salvar a avaliação. Tente novamente antes de sair.");
        busy = false;
        screen.querySelectorAll("[data-rate]").forEach((b) => (b.disabled = false));
        return;
      }
      busy = false;
      if (navigation === step) render();
    }
    function rateButtons(item, card) {
      const row = el("div", null, "row");
      if (done.has(card.id)) {
        row.append(el("p", "Avaliação salva neste aparelho.", "muted"));
        item.append(row);
        return;
      }
      for (const [value, label] of ratings) {
        const b = button(label, () => void rate(card, value));
        b.disabled = busy;
        b.dataset.rate = "true";
        row.append(b);
      }
      item.append(row);
    }
    function renderGroup(item, cards) {
      const picture = el("div", null, "figure");
      const { group } = cards[0];
      const key = deck.groupSources?.[group] ?? group;
      if (!addImage(picture, localImage(deck, key), false)) {
        item.append(picture);
        return;
      }
      if (!clean) {
        const overlay = svg("svg");
        overlay.setAttribute("viewBox", "0 0 100 100");
        overlay.setAttribute("preserveAspectRatio", "none");
        overlay.setAttribute("aria-hidden", "true");
        cards.forEach((c, index) => {
          const a = c.annotation,
            chosen = active === c.id;
          const color = /^#[0-9a-f]{6}$/i.test(a.color ?? "") ? a.color : "#f4a6b1";
          if (!a.maskOnly) {
            const line = svg("line");
            for (const [k, v] of Object.entries({
              x1: a.label.x * 100,
              y1: a.label.y * 100,
              x2: a.tip.x * 100,
              y2: a.tip.y * 100,
              stroke: color,
              "stroke-width": 2,
              "vector-effect": "non-scaling-stroke",
            }))
              line.setAttribute(k, String(v));
            const tip = svg("circle");
            tip.setAttribute("cx", String(a.tip.x * 100));
            tip.setAttribute("cy", String(a.tip.y * 100));
            tip.setAttribute("r", "0.75");
            tip.setAttribute("fill", color);
            overlay.append(line, tip);
          }
          const select = (event) => {
            opened.add(c.id);
            active = c.id;
            const target = event.currentTarget;
            const insideDialog = dialog.open && dialog.contains(target);
            render();
            if (insideDialog) imageViewport.querySelectorAll(".pin")[index]?.focus({ preventScroll: true });
          };
          if (a.mask && !opened.has(c.id)) {
            const mask = button(String(index + 1), select, "mask");
            Object.assign(mask.style, {
              left: pct(a.mask.x),
              top: pct(a.mask.y),
              width: pct(a.mask.width),
              height: pct(a.mask.height),
              zIndex: "1",
            });
            mask.setAttribute("aria-label", "Revelar máscara " + (index + 1));
            picture.append(mask);
          }
          const pin = button(
            opened.has(c.id) ? c.back : String(index + 1),
            select,
            "pin" + (chosen ? " selected" : ""),
          );
          pin.setAttribute(
            "aria-label",
            (opened.has(c.id) ? "Resposta " : "Revelar marca ") + (index + 1),
          );
          pin.setAttribute("aria-pressed", String(opened.has(c.id)));
          Object.assign(pin.style, {
            left: pct(a.label.x),
            top: pct(a.label.y),
            borderColor: color,
            zIndex: chosen ? "3" : "2",
          });
          picture.append(pin);
        });
        picture.append(overlay);
      }
      item.append(picture);
      const actions = el("div", null, "row");
      const expand = button("Ver imagem em tela cheia", openGroupPhoto);
      expand.setAttribute("aria-haspopup", "dialog");
      actions.append(expand);
      function openGroupPhoto() {
        showImage(picture, () => {
          render();
          screen.querySelector(".offline-group-expand")?.focus({ preventScroll: true });
        });
      }
      expand.classList.add("offline-group-expand");
      if (dialog.open) openGroupPhoto();
      actions.append(
        button(clean ? "Mostrar marcações" : "Só imagem", () => {
          clean = !clean;
          render();
        }),
      );
      actions.append(
        button("Fechar todas", () => {
          opened.clear();
          active = null;
          render();
        }),
      );
      item.append(actions);
      if (!clean) {
        const keyboardChoices = el("div", null, "row");
        cards.forEach((c, k) => {
          const name = (c.annotation.maskOnly ? "Máscara " : "Seta ") + (k + 1);
          keyboardChoices.append(
            button(
              name,
              () => {
                opened.add(c.id);
                active = c.id;
                render();
              },
              active === c.id ? "selected" : "",
            ),
          );
        });
        item.append(keyboardChoices);
        const selected = cards.find((c) => c.id === active);
        if (selected && opened.has(selected.id)) {
          item.append(el("p", selected.back, "card-copy answer"));
          rateButtons(item, selected);
        }
      }
    }
    function render() {
      if (!validOwner()) {
        void menu();
        return;
      }
      screen.replaceChildren();
      if (i >= items.length) {
        title("Sessão concluída: " + saved + " avaliações salvas nesta sessão.");
        screen.append(button("Voltar aos baralhos", () => void menu()));
        return;
      }
      title(deck.name + " · " + (i + 1) + " de " + items.length);
      const cards = items[i],
        card = cards[0],
        item = el("article", null, "card");
      if (card.group && card.annotation) renderGroup(item, cards);
      else {
        item.append(el("div", card.front, "card-copy"));
        for(const key of card.front_images??[]) addImage(item,localImage(deck,key));
        if (card.image && card.imageSide === "front") addImage(item, localImage(deck, card.image));
        if (!opened.has(card.id))
          item.append(
            button("Mostrar resposta", () => {
              opened.add(card.id);
              render();
            }),
          );
        else {
          const { answer, complement } = splitFlashcardBack(card.back);
          if (answer) item.append(el("p", answer, "card-copy answer"));
          let media = item;
          if (complement) {
            const details = el("details", null, "offline-complement");
            const body = el("div", null, "offline-complement-body");
            body.append(el("p", complement));
            details.append(el("summary", "Complemento"), body);
            item.append(details);
            media = body;
          }
          for(const key of card.back_images??[]) addImage(item,localImage(deck,key));
          if (card.image && card.imageSide !== "front")
            addImage(media, localImage(deck, card.image));
          rateButtons(item, card);
        }
      }
      screen.append(item);
      const nav = el("nav", null, "row");
      const back = button("Anterior", () => next(-1));
      back.disabled = i === 0 || busy;
      const forward = button(i + 1 === items.length ? "Concluir" : "Próximo", () => next(1));
      forward.disabled = busy;
      nav.append(
        back,
        forward,
        button("Baralhos offline", () => {
          if (!busy) void menu();
        }),
      );
      screen.append(nav);
    }
    render();
  }
  let authorized = validOwner();
  const onOwnerChange = () => {
    const current = validOwner();
    if (current !== authorized) {
      authorized = current;
      void menu();
    }
  };
  const onSynced = (event) => {
    if (!validOwner() || event.detail?.owner !== owner) return;
    void listReviews(owner).then((reviews) => {
      if (!validOwner()) return;
      pending = reviews.length;
      syncLabel();
    }).catch(() => {});
  };
  window.addEventListener("caderno:offline-sync-status", onSynced);
  window.addEventListener("storage", onOwnerChange);
  window.addEventListener("caderno:offline-owner", onOwnerChange);
  window.addEventListener("pageshow", onOwnerChange);
  void menu();
  return () => {
    mounted = false;
    navigation++;
    window.removeEventListener("caderno:offline-sync-status", onSynced);
    window.removeEventListener("storage", onOwnerChange);
    window.removeEventListener("caderno:offline-owner", onOwnerChange);
    window.removeEventListener("pageshow", onOwnerChange);
    container.replaceChildren();
  };
}
