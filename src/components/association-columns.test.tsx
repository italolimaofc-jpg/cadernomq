// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { parseAssociationColumns } from "./association-columns";
import { TextWithTables } from "./RichText";

const example = "O tocotraumatismo é caracterizado por uma deficiência da função ou estrutura corporal do recém-nascido causada por eventos adversos que ocorrem ao nascimento, evitáveis ou não. Relacione a coluna I com os respectivos tocotraumatismos listados na coluna II.\nColuna I: 1- Crepitação palpada no tórax superior; 2- Edema em couro cabeludo, não respeita suturas; 3- Pega do fórceps; 4- Paralisia braquial superior; 5- Consistência cística, respeita suturas.\nColuna II: A- Erb-Duchenne; B- Marca de Baudelocque; C- Fratura de clavícula; D- Cefalohematoma; E- Bossa serossanguínea.\nAssinale a alternativa que contém a sequência CORRETA.";
const variants: string[] = ["Correlacione às duas colunas e assinale a alternativa CORRETA, quanto as associações mais prováveis.\nColuna 1: 1. Rotura prematura das membranas; 2. Placenta prévia; 3. Prematuridade; 4. Gemelaridade; 5. RCIU.\nColuna 2: A. DPPNI; B. Gestação múltipla; C. Sulfato de magnésio; D. Rotura uterina; E. Oligoamnio.","Relacione os exames de avaliação morfofuncional do trato urinário com as suas características; COLUNA I – Exames complementares;\n\n1. Uretrocitografia miccional;\n2. Cintilografia renal estática;\n3. Cintilografia renal dinâmica;\n4. Ultrassonografia dinâmica;\n\nCOLUNA II – Características;\n\n( ) Determinação da capacidade vesical;\n( ) Diferenciação de processos obstrutivos funcionais dos anatômicos;\n( ) Avaliação de válvula de uretra posterior;\n( ) Detecção precoce de lesões corticais agudas;\n\nAssinale a alternativa que apresenta a sequência CORRETA.","Relacione adequadamente as colunas a seguir:\nCOLUNA 1\n1 - Menacme;\n2 - Senilidade;\n3 - Menopausa precoce; COLUNA 2\n( ) Período reprodutivo da mulher;\n( ) A última menstruação natural acontece antes dos 40 anos;\n( ) Período da vida que se segue ao climatério e tem início aos 65 anos. A sequência está CORRETA em:","Analisando os fatores de risco e as neoplasias, relacione a Coluna 1 à Coluna 2. Coluna 1:\n1. Câncer de mama; 2. Câncer de colo uterino.\n3. Câncer de endométrio;\n4. Câncer de ovário. Coluna 2:\n( ) Baixo nível socioeconômico;\n( ) Mutação dos genes BRCA1 e BRCA2;\n( ) Obesidade pós-menopausa;\n( ) Ciclos anovulatórios. A ordem correta de preenchimento dos parênteses, de cima para baixo, é:","Relacione a Coluna 1 à Coluna 2, associando a classe de anti-hipertensivos aos eventos adversos possíveis.\nColuna 1\n1. Hiperpotassemia. 2. Broncoespasmo. 3. Edema de membros inferiores. 4. Hiperglicemia.\nColuna 2\n( ) Ramipril. ( ) Anlodipino. ( ) Atenolol. ( ) Hidroclorotiazida.\nA ordem correta de preenchimento dos parênteses, de cima para baixo, é:","RELACIONAR DUAS COLUNAS. DERMATOZOONOSES E TRATAMENTO.\nColuna 1:\nCIMIDIASE,\nTUNGIASE,\nESCABIOSE,\nLARVA MIGRANS,\nPEDICULOSE DO COURO CABELUDO.\nColuna 2:\nPERMETRINA LOÇÃO 5% + VINAGRE E ÁGUA,\nPERMETRINA LOCAO 5% + IVERMECTINA ORAL,\nANTIHISTAMINICO E CORTICOIDE,\nTIABENDAZOL TÓPICO OU IVERMECTINA ORAL,\nENUCLEACAO","Durante o trabalho de parto espontâneo de uma gestação com 40 semanas e dois dias e complicada por hipotiroidismo materno, o traçado cardiotocográfico foi obtido e está apresentado a seguir. Interprete o registro gráfico nas regiões marcadas como A, B, C e D. Faça a correspondência dessas regiões na coluna 1 com os achados descritos na coluna 2 e assinale a sequência CORRETA: COLUNA 1: Região A; Região B; Região C; Região D. COLUNA 2: ( ) Aceleração transitória da frequência cardíaca fetal; ( ) Contrações uterinas; ( ) Movimento fetal; ( ) Linha de base da frequência cardíaca fetal.","Relacione a coluna 1 à coluna 2, associando as alterações de líquido amniótico com as possíveis causas etiológicas:\n\nColuna 1:\n1. Oligodramnia;\n2. Polidramnia.\n\nColuna 2:\n( ) Insuficiência placentária;\n( ) Obstrução baixa do trato urinário fetal;\n( ) Doença hemolítica perinatal;\n( ) Diabetes gestacional;\n( ) Anencefalia.\n\nA ordem CORRETA de preenchimento dos parênteses, de cima para baixo, é:","Não existem respostas definitivas sobre quais medicamentos são os mais seguros durante a gestação e lactação. A Food and Drug Administration (FDA), agência norte-americana, classifica os fármacos em cinco categorias de risco para o uso durante a gravidez. Relacione a Coluna 1 à Coluna 2, associando os exemplos de fármacos às categorias com sua definição.\nColuna 1\n1. Ácido valproico.\n2. Acetaminofeno.\n3. Aspirina.\n4. Lítio.\n5. Ferro.\nColuna 2\n( ) Categoria A: ausência de risco para o feto em estudos controlados com seres humanos.\n( ) Categoria B: ausência de risco para o feto em estudos com animais, mas sem estudos controlados para seres humanos, ou risco para o feto em animais, sem risco em estudos bem controlados com seres humanos.\n( ) Categoria C: efeitos adversos para o feto em animais; sem disponibilidade de dados para seres humanos.\n( ) Categoria D: risco observado para fetos humanos (pode ser usado em situação potencialmente letal).\n( ) Categoria X: risco comprovado para fetos humanos (sem indicação para uso, mesmo em situações potencialmente letais).\nA ordem correta de preenchimento dos parênteses, de cima para baixo, é:"];
afterEach(cleanup);

describe("association question layout", () => {
  it("keeps the statement, ordered items, and instruction in the original order", () => {
    const parsed = parseAssociationColumns(example)!;
    expect(parsed.columns.map((column) => column.items.length)).toEqual([5, 5]);
    expect(parsed.columns[0].items[1]!.text).toMatch(/^2- Edema/);
    expect(parsed.columns[1].items[0]!.text).toMatch(/^A- Erb/);
    expect(parsed.before.text).toMatch(/^O tocotraumatismo/);
    expect(parsed.after.text).toBe("Assinale a alternativa que contém a sequência CORRETA.");
  });

  it("does not lose or rearrange content in existing formats", () => {
    for (const text of [example, ...variants]) {
      const parsed = parseAssociationColumns(text);
      expect(parsed).not.toBeNull();
      if (!parsed) continue;
      const slices = [parsed.before, ...parsed.columns.flatMap((c) => [c.title, ...(c.subtitle ? [c.subtitle] : []), ...c.items]), parsed.after];
      expect(slices.map((s) => s.text).join("").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
      for (const s of slices) expect(text.slice(s.offset, s.offset + s.text.length)).toBe(s.text);
    }
  });

  it("renders two independent lists and preserves highlights in the original coordinates", () => {
    const target = "Marca de Baudelocque";
    const offset = example.indexOf(target);
    render(<TextWithTables text={example} hl={[`s:${offset}:${offset + target.length}`]} field="s" associationColumns />);
    const views = screen.getAllByRole("list");
    expect(views).toHaveLength(2);
    expect(within(views[0]!).getAllByRole("listitem")).toHaveLength(5);
    expect(within(views[1]!).getAllByRole("listitem")).toHaveLength(5);
    expect(within(views[1]!).getByText(target).tagName).toBe("MARK");
    expect(screen.getByText("Assinale a alternativa que contém a sequência CORRETA.")).toBeTruthy();
  });

  it("does not convert a mention of columns or an incomplete pair", () => {
    expect(parseAssociationColumns("Relacione a coluna I com a coluna II.")).toBeNull();
    expect(parseAssociationColumns("Coluna I: primeiro; segundo.")).toBeNull();
    expect(parseAssociationColumns("Coluna I: elemento único\nColuna II: elemento único")).toBeNull();
  });

  it("leaves existing Markdown tables in their original renderer", async () => {
    render(<TextWithTables text={"| Coluna I | Coluna II |\n| --- | --- |\n| Item 1 | Item A |"} hl={[]} field="s" associationColumns />);
    expect(await screen.findByRole("table")).toBeTruthy();
  });
});
