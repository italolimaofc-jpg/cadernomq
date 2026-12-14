const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { chromium } = createRequire(resolve(process.env.CADERNO_PLAYWRIGHT_ROOT || ".", "package.json"))("playwright");

const site = `http://127.0.0.1:${Number(process.env.CADERNO_TEST_SITE_PORT || 4383)}`;
const api = `http://127.0.0.1:${Number(process.env.CADERNO_TEST_API_PORT || 4382)}`;
const password = process.env.CADERNO_TEST_PASSWORD || "caderno-teste-06";
const apikey = "caderno-isolado-public";
const author = "autora@teste.local", reader = "leitora@teste.local";
const authorId = "10000000-0000-4000-8000-000000000001";
const banks = [
  { name: "Meu Banco", path: "/", first: "Questão Privada A da homologação", next: "Segunda questão privada da homologação" },
  { name: "Banco Público", path: "/banco-publico", first: "Questão pública da homologação", next: "Segunda questão pública da homologação" },
];

async function closeGuide(page) {
  const close = page.getByRole("button", { name: "Fechar guia", exact: true });
  if (await close.waitFor({ timeout: 2000 }).then(() => true, () => false)) await close.click();
}

async function login(browser, email) {
  const context = await browser.newContext({ viewport: { width: 1330, height: 1000 }, timezoneId: "America/Sao_Paulo" });
  await context.route("**/*", route => {
    const origin = new URL(route.request().url()).origin;
    return origin === site || origin === api ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  await page.goto(site + "/", { waitUntil: "domcontentloaded", timeout: 100000 });
  const emailBox = page.getByPlaceholder("E-mail", { exact: true });
  await emailBox.waitFor({ timeout: 90000 });
  await emailBox.fill(email);
  await page.getByPlaceholder(/Senha/).fill(password);
  const loginResponse = page.waitForResponse(res => res.url().includes("/auth/v1/token?grant_type=password"));
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  assert.equal((await loginResponse).status(), 200);
  await emailBox.waitFor({ state: "hidden", timeout: 35000 });
  await closeGuide(page);
  return { context, page };
}

async function openBank(page, bank) {
  await page.goto(site + bank.path, { waitUntil: "domcontentloaded", timeout: 90000 });
  const first = page.locator("article").filter({ hasText: bank.first }).first();
  await first.waitFor({ timeout: 45000 });
  await closeGuide(page);
  return first;
}

async function siteStats(page, expected) {
  await page.goto(site + "/painel", { waitUntil: "domcontentloaded", timeout: 90000 });
  const section = page.locator('section[aria-labelledby="dashboard-performance-heading"]');
  await section.waitFor({ timeout: 45000 });
  await closeGuide(page);
  await section.locator("button").filter({ hasText: /^7 dias$/ }).click({ timeout: 15000 }).catch(async error => {
    console.error("Painel visível:", (await section.innerText()).slice(0, 700));
    throw error;
  });
  for (const bank of banks) {
    await page.getByRole("button", { name: bank.name, exact: true }).first().click();
    if (!expected) {
      await section.getByText("Nenhuma resposta registrada neste período e banco.", { exact: true }).waitFor({ timeout: 30000 });
      continue;
    }
    await section.locator("dt").filter({ hasText: /^Respostas$/ }).waitFor({ timeout: 35000 });
    const actual = {};
    for (const label of ["Respostas", "Acertos", "Erros", "Aproveitamento"]) {
      actual[label] = (await section.locator("dt").filter({ hasText: new RegExp("^" + label + "$") })
        .locator("xpath=following-sibling::dd").innerText()).trim();
    }
    assert.deepEqual(actual, expected, bank.name);
    console.log("Site, 7 dias, " + bank.name + ": " + JSON.stringify(actual));
  }
}

async function apiFor(email) {
  const login = await fetch(api + "/auth/v1/token?grant_type=password", {
    method: "POST", headers: { apikey, "content-type": "application/json" }, body: JSON.stringify({ email, password }),
  });
  assert.equal(login.status, 200);
  const tokens = await login.json();
  return async (table, query = "") => {
    const response = await fetch(api + "/rest/v1/" + table + "?" + query,
      { headers: { apikey, authorization: "Bearer " + tokens.access_token } });
    assert.equal(response.status, 200);
    return response.json();
  };
}

async function answerOnSite(page, article, choice) {
  const save = page.waitForResponse(res => res.url().includes("/rest/v1/user_answers") &&
    res.request().method() === "POST", { timeout: 30000 });
  await article.getByRole("button", { name: choice }).click();
  assert((await save).ok(), "A questão deve ser gravada pelo site");
}

async function verifyPublicRedo(browser, authorPage, queryA) {
  const bank = banks[1];
  const first = await openBank(authorPage, bank);
  const next = authorPage.locator("article").filter({ hasText: bank.next }).first();
  await answerOnSite(authorPage, first, /Opção alfa/);
  await answerOnSite(authorPage, next, /Opção beta/);

  const readerUser = await login(browser, reader);
  const readerQuestion = await openBank(readerUser.page, bank);
  await answerOnSite(readerUser.page, readerQuestion, /Opção beta/);
  const queryB = await apiFor(reader);
  const filter = "select=question_id,selected&bank=eq.public&order=question_id";
  const readerBefore = await queryB("user_answers", filter);
  const authorBefore = await queryA("user_answers", filter);
  assert.deepEqual(authorBefore.map(a => a.selected), ["A", "B"]);
  assert.deepEqual(readerBefore.map(a => a.selected), ["B"]);

  const deleted = authorPage.waitForResponse(res => res.url().includes("/rest/v1/user_answers") &&
    res.request().method() === "DELETE", { timeout: 30000 });
  await first.getByRole("button", { name: "Refazer", exact: true }).click();
  assert.equal((await deleted).status(), 204);
  await first.getByRole("status").waitFor({ state: "hidden", timeout: 25000 });
  assert.deepEqual(await queryA("user_answers", filter), [authorBefore[1]]);
  assert.deepEqual(await queryB("user_answers", filter), readerBefore);

  await answerOnSite(authorPage, first, /Opção beta/);
  await first.getByRole("status").filter({ hasText: /Resposta correta: A/ }).waitFor({ timeout: 25000 });
  assert.deepEqual((await queryA("user_answers", filter)).map(a => a.selected), ["B", "B"]);
  assert.deepEqual(await queryB("user_answers", filter), readerBefore);
  console.log("Refazer no Banco Público: a questão reabriu, aceitou a nova resposta e preservou a outra questão e a outra conta");
}

async function verify() {
  const browser = await chromium.launch({
    executablePath: process.env.CADERNO_CHROMIUM || "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe",
    headless: true,
    args: ["--disable-background-networking", "--disable-component-update", "--no-first-run"],
  });
  try {
    const user = await login(browser, author);
    const queryA = await apiFor(author);
    if (process.argv[2] === "refazer") {
      await verifyPublicRedo(browser, user.page, queryA);
      return;
    }
    if (process.argv[2] === "empty") {
      for (const bank of banks) await openBank(user.page, bank);
      await siteStats(user.page, null);
      assert.deepEqual(await queryA("user_answers", "select=bank"), []);
      console.log("Site isolado: login e dois bancos disponíveis; histórico inicial vazio");
      return;
    }
    for (const bank of banks) {
      const article = await openBank(user.page, bank);
      await article.getByRole("status").filter({ hasText: /Você acertou!/ }).waitFor({ timeout: 30000 });
    }
    const receipts = await queryA("beta_question_receipts", "select=bank,event_id");
    assert.equal(receipts.length, 2);
    assert.deepEqual(receipts.map(r => r.bank).sort(), ["private", "public"]);
    const before = await queryA("user_answers", "select=bank,correct,detail");
    assert.equal(before.length, 2);
    assert.equal(before.find(row => row.bank === "public").detail.hist.length, 1);
    const privateRows = await queryA("questions", "select=statement,attempt");
    assert.equal(privateRows.find(q => q.statement === banks[0].first).attempt.hist.length, 1);
    console.log("Android → site visível nos dois bancos, uma tentativa após reenvio em cada banco");
    await siteStats(user.page, { Respostas: "1", Acertos: "1", Erros: "0", Aproveitamento: "100%" });

    for (const bank of banks) {
      await openBank(user.page, bank);
      const second = user.page.locator("article").filter({ hasText: bank.next }).first();
      await second.waitFor({ timeout: 30000 });
      const save = user.page.waitForResponse(res =>
        res.url().includes("/rest/v1/user_answers") && res.request().method() === "POST", { timeout: 30000 });
      await second.getByRole("button", { name: /Opção beta/ }).click();
      assert((await save).ok(), bank.name + ": gravação via site ");
      await second.getByText(/Resposta correta: A/).waitFor({ timeout: 25000 });
    }
    await siteStats(user.page, { Respostas: "2", Acertos: "1", Erros: "1", Aproveitamento: "50%" });
    await user.context.close();

    const secondUser = await login(browser, reader);
    const other = await apiFor(reader);
    const otherBank = await other("questions", "select=statement");
    assert.deepEqual(otherBank, [{ statement: "Questão Privada B da homologação" }]);
    assert.deepEqual(await other("questions", "select=attempt&user_id=eq." + authorId), []);
    assert.deepEqual(await other("user_answers", "select=*&user_id=eq." + authorId), []);
    assert.deepEqual(await other("beta_question_receipts", "select=*"), []);
    await secondUser.page.getByText("Questão Privada B da homologação", { exact: true }).waitFor({ timeout: 30000 });
    assert.equal(await secondUser.page.getByText(banks[0].first, { exact: true }).count(), 0);
    await siteStats(secondUser.page, null);
    console.log("Conta B: Meu Banco próprio, sem tentativas ou desempenho da conta A");
  } finally {
    await browser.close();
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
