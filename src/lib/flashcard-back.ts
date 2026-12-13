/** Splits explicit sections without guessing where a normal answer ends. */
const BACK_SECTION = /(?:^|\n)[ \t]*(\*\*)?(informa(?:ç|c)(?:ã|a)o[ \t]+completa|complemento|refer(?:ê|e)ncia(?:s)?(?:[ \t]+origina(?:l|is))?)[ \t]*(?::(?:\*\*)?|(?:\*\*)?:|(?:\*\*)?(?=[ \t]*(?:\r?\n|$)))[ \t]*/iu;

export function splitFlashcardBack(back: string) {
  const text = back.trim();
  const section = BACK_SECTION.exec(text);
  if (!section?.index) return { answer: text, complement: "" };
  const answer = text.slice(0, section.index).trimEnd();
  const start = section.index + section[0].length;
  const complement = (section[2]?.toLowerCase() === "complemento" ? text.slice(start) : text.slice(section.index)).trim();
  return answer && complement ? { answer, complement } : { answer: text, complement: "" };
}

export function joinFlashcardBack(answer: string, complement: string) {
  const content = complement.trim();
  if (!content) return answer.trim();
  const text = BACK_SECTION.exec(content)?.index === 0 ? content : "Complemento:\n" + content;
  return [answer.trim(), text].filter(Boolean).join("\n\n");
}
