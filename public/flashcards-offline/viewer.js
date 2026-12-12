import { activeOwner, listDecks, listReviews, removeDeck, saveReview } from "./store.js";

const screen = document.querySelector("#screen");
const feedback = document.querySelector("#feedback");
const sync = document.querySelector("#sync");
const ratings = [["nao_sei", "Não sei"], ["dificil", "Tenho dificuldade"], ["sei", "Sei"]];
const title = (text) => { feedback.textContent = text; };
function el(tag, text, className) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (className) n.className = className;
  return n;
}
function button(text, action, className) {
  const b = el("button", text, className);
  b.type = "button"; b.addEventListener("click", action); return b;
}
const owner = activeOwner();
let pending = 0;
let navigation = 0;
const validOwner = () => owner && activeOwner() === owner;
function syncLabel() {
  sync.textContent = pending ? pending + " avaliação(ões) no aparelho. Volte ao Caderno online para sincronizar."
    : "Revise os baralhos baixados neste aparelho.";
}
async function menu() {
  const step = ++navigation;
  screen.replaceChildren();
  if (!validOwner()) { title("Entre no Caderno online e baixe um baralho primeiro."); return; }
  try {
    const [decks, reviews] = await Promise.all([listDecks(owner), listReviews(owner)]);
    if (step !== navigation || !validOwner()) return;
    pending = reviews.length; syncLabel();
    title(decks.length ? "Escolha um baralho." : "Ainda não há baralhos baixados.");
    for (const deck of decks.sort((a,b) => a.name.localeCompare(b.name, "pt-BR"))) {
      const row = el("article", null, "card");
      row.append(el("h2", deck.name), el("p", deck.cards.length + " cartões", "muted"));
      const actions = el("div", null, "row");
      actions.append(button("Revisar", () => study(deck, reviews)), button("Remover deste aparelho", async () => {
        if (!validOwner() || !confirm("Remover a cópia baixada? As avaliações ainda não sincronizadas serão mantidas.")) return;
        try { await removeDeck(owner, deck.id); await menu(); }
        catch { title("Não foi possível remover a cópia baixada."); }
      }));
      row.append(actions); screen.append(row);
    }
  } catch { if (step === navigation) title("Não foi possível abrir os baralhos salvos neste aparelho."); }
}
function addImage(parent, source, simple = true) {
  if (!source || !/^data:image\/(?:png|jpeg|webp|gif|avif);base64,/.test(source)) return false;
  const img = el("img", null, simple ? "simple" : "");
  img.src = source; img.alt = simple ? "Imagem do cartão" : "Imagem de estudo";
  parent.append(img); return true;
}
function svg(tag) { return document.createElementNS("http://www.w3.org/2000/svg", tag); }
const pct = (n) => Math.max(0, Math.min(1, Number(n) || 0)) * 100 + "%";

function study(deck, earlier) {
  ++navigation;
  if (!validOwner()) { void menu(); return; }
  const previous = new Set(earlier.filter((r) => r.deckId === deck.id).map((r) => r.cardId));
  const groups = new Map();
  for (const card of deck.cards) {
    const key = card.group ? "image:" + card.group : card.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(card);
  }
  const items = [...groups.values()].sort((a,b) => Number(a.every(c => previous.has(c.id))) - Number(b.every(c => previous.has(c.id))));
  const done = new Set(), opened = new Set();
  let i = 0, active = null, clean = false, busy = false;
  const next = (direction) => {
    i += direction; opened.clear(); active = null; clean = false; render();
  };
  async function rate(card, rating) {
    if (busy || done.has(card.id) || !opened.has(card.id)) return;
    if (!validOwner()) { void menu(); return; }
    busy = true; const step = navigation; render();
    try {
      await saveReview({ owner, id: crypto.randomUUID(), deckId: deck.id, cardId: card.id, rating, at: Date.now() });
      done.add(card.id); pending++; syncLabel();
    } catch {
      title("Não foi possível salvar a avaliação. Tente novamente antes de sair.");
      busy = false; screen.querySelectorAll("[data-rate]").forEach((b) => b.disabled = false);
      return;
    }
    busy = false;
    if (navigation === step) render();
  }
  function rateButtons(item, card) {
    const row = el("div", null, "row");
    if (done.has(card.id)) { row.append(el("p", "Avaliação salva neste aparelho.", "muted")); item.append(row); return; }
    for (const [value, label] of ratings) {
      const b = button(label, () => void rate(card, value));
      b.disabled = busy; b.dataset.rate = "true"; row.append(b);
    }
    item.append(row);
  }
  function renderGroup(item, cards) {
    const picture = el("div", null, "figure");
    if (!addImage(picture, deck.images[deck.groupSources?.[cards[0].group] ?? cards[0].group], false)) {
      item.append(el("p", "A imagem não ficou disponível neste aparelho.")); return;
    }
    if (!clean) {
      const overlay = svg("svg");
      overlay.setAttribute("viewBox", "0 0 100 100"); overlay.setAttribute("preserveAspectRatio", "none");
      overlay.setAttribute("aria-hidden", "true");
      cards.forEach((c, index) => {
        const a = c.annotation, chosen = active === c.id;
        const color = /^#[0-9a-f]{6}$/i.test(a.color ?? "") ? a.color : "#f4a6b1";
        if (!a.maskOnly) {
          const line = svg("line");
          for (const [k,v] of Object.entries({x1:a.label.x*100,y1:a.label.y*100,x2:a.tip.x*100,y2:a.tip.y*100,stroke:color,"stroke-width":2,"vector-effect":"non-scaling-stroke"})) line.setAttribute(k,String(v));
          const tip = svg("circle"); tip.setAttribute("cx",String(a.tip.x*100)); tip.setAttribute("cy",String(a.tip.y*100)); tip.setAttribute("r","0.75"); tip.setAttribute("fill",color);
          overlay.append(line,tip);
        }
        const select = () => { opened.add(c.id); active = c.id; render(); };
        if (a.mask && !opened.has(c.id)) {
          const mask = button(String(index + 1), select, "mask");
          Object.assign(mask.style,{left:pct(a.mask.x),top:pct(a.mask.y),width:pct(a.mask.width),height:pct(a.mask.height),zIndex:"1"});
          mask.setAttribute("aria-label", "Revelar máscara " + (index + 1)); picture.append(mask);
        }
        const pin = button(opened.has(c.id) ? c.back : String(index + 1), select, "pin" + (chosen ? " selected" : ""));
        pin.setAttribute("aria-label", (opened.has(c.id) ? "Resposta " : "Revelar marca ") + (index + 1));
        pin.setAttribute("aria-pressed", String(opened.has(c.id)));
        Object.assign(pin.style,{left:pct(a.label.x),top:pct(a.label.y),borderColor:color,zIndex:chosen?"3":"2"});
        picture.append(pin);
      });
      picture.append(overlay);
    }
    item.append(picture);
    const actions = el("div", null, "row");
    actions.append(button(clean ? "Mostrar marcações" : "Só imagem", () => { clean = !clean; render(); }));
    actions.append(button("Fechar todas", () => { opened.clear(); active = null; render(); }));
    item.append(actions);
    if (!clean) {
      const keyboardChoices = el("div", null, "row");
      cards.forEach((c, k) => {
        const name = (c.annotation.maskOnly ? "Máscara " : "Seta ") + (k + 1);
        keyboardChoices.append(button(name, () => { opened.add(c.id); active = c.id; render(); }, active === c.id ? "selected" : ""));
      });
      item.append(keyboardChoices);
      const selected = cards.find((c) => c.id === active);
      if (selected && opened.has(selected.id)) { item.append(el("p", selected.back, "card-copy answer")); rateButtons(item, selected); }
    }
  }
  function render() {
    if (!validOwner()) { void menu(); return; }
    screen.replaceChildren();
    if (i >= items.length) {
      title("Sessão concluída: " + done.size + " avaliações salvas no aparelho.");
      screen.append(button("Voltar aos baralhos", () => void menu()));
      return;
    }
    title(deck.name + " · " + (i + 1) + " de " + items.length);
    const cards = items[i], card = cards[0], item = el("article", null, "card");
    if (card.group && card.annotation) renderGroup(item, cards);
    else {
      item.append(el("div", card.front, "card-copy"));
      if (card.imageSide === "front") addImage(item, card.image);
      if (!opened.has(card.id)) item.append(button("Mostrar resposta", () => { opened.add(card.id); render(); }));
      else {
        item.append(el("p", card.back, "card-copy answer"));
        if (card.imageSide !== "front") addImage(item, card.image);
        rateButtons(item, card);
      }
    }
    screen.append(item);
    const nav = el("nav", null, "row");
    const back = button("Anterior", () => next(-1)); back.disabled = i === 0 || busy;
    const forward = button(i + 1 === items.length ? "Concluir" : "Próximo", () => next(1)); forward.disabled = busy;
    nav.append(back, forward, button("Baralhos offline", () => { if (!busy) void menu(); }));
    screen.append(nav);
  }
  render();
}
window.addEventListener("storage", () => { if (!validOwner()) void menu(); });
void menu();
