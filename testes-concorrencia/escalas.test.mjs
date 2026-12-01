// =====================================================================
// v163 — escalas: escala pelo cliente (vários funcionários, ciclo + ajuste por dia),
// PDF no modelo de calendário e mensagem nova do WhatsApp.
// Navegador real + simulador do Firebase (nada de produção):
//   cd testes-concorrencia && npm install && npm run simulador
// O que é conferido:
//  1. "Escala" no cliente Ronaldo mostra os 3 funcionários ligados a ele; definir o plantão (24x48) de um
//     deles pela tela do cliente grava no cadastro DO FUNCIONÁRIO (mesmo lugar da escala feita pelo funcionário);
//  2. clique no dia: tirar (folga no ciclo), trocar (tira um e põe outro no mesmo horário) e colocar alguém só
//     naquele dia; o calendário e o banco mudam juntos; "voltar a escalar" desfaz;
//  3. PDF do cliente: A4 deitado, um cartão "ESCALA REFERENTE AO MÊS" por plantão de trabalho (folga fora);
//  4. escala do funcionário: mensagem nova do WhatsApp (sem o dia de folga) e PDF em calendário com o cliente;
//  5. Financeiro só vê (sem botões de ajuste); celular 320 px sem rolar para o lado; sem erro de JavaScript.
// =====================================================================
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as A from './ambiente.mjs';

let SRV, BASE;
const T = 'tescala';
const hojeLocal = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
const MES = hojeLocal().slice(0, 7);
const [ANO, M] = MES.split('-').map(Number);
const DIAS = new Date(ANO, M, 0).getDate();
const dia = (n) => `${MES}-${String(n).padStart(2, '0')}`;
const br = (n) => `${String(n).padStart(2, '0')}/${String(M).padStart(2, '0')}`;
let DIR, FIN;

before(async () => {
  ({ srv: SRV, base: BASE } = await A.subirServidor());
  await A.zerarTudo();
  await A.trocarRegras(A.regrasReais());
  await A.gravar(`tenants/${T}`, { nomeEmpresa: 'Empresa Escala', plano: 'erp', ativo: true, limiteUsuarios: 50 });
  await A.gravar(`tenants/${T}/dados/eagles_sistema_config_v1`, { valor: { versao: 'generico', pulado: true, puladoEm: new Date().toISOString() } });
  DIR = await A.criarPessoa(T, 'Diretora Escala', 'Diretor');
  FIN = await A.criarPessoa(T, 'Fin Escala', 'Financeiro');
  await A.gravar(`tenants/${T}/erp_clientes_fornecedores/cl-ronaldo`, { id: 'cl-ronaldo', nome: 'Ronaldo Silva', fantasia: 'Ronaldo', tipoCadastro: 'cliente', tipoPessoa: 'PF', _pos: 1 });
  await A.gravar(`tenants/${T}/erp_clientes_fornecedores/cl-maria`, { id: 'cl-maria', nome: 'Maria', fantasia: 'Maria', tipoCadastro: 'cliente', tipoPessoa: 'PF', _pos: 2 });
  // Igor já tem escala 12x36 no Ronaldo (feita pela tela do funcionário): dias 1, 3, 5... às 09:00
  await A.gravar(`tenants/${T}/erp_funcionarios/fu-igor`, { id: 'fu-igor', nome: 'Igor Tavares', status: 'ativo', telefone: '(11) 98888-7777', clientes: ['Ronaldo'], _pos: 1,
    escalas: [{ id: 'esc-igor', cliente: 'Ronaldo', posto: '', funcao: '', tipo: '12x36', horasTrab: 12, horasFolga: 36, inicio: `${dia(1)}T09:00`, fim: '', ativo: true, obs: '', excecoes: {} }] });
  // Anderson e Eduardo só estão ligados na ficha (sem escala ainda); nomes com acento/maiúscula diferentes
  await A.gravar(`tenants/${T}/erp_funcionarios/fu-anderson`, { id: 'fu-anderson', nome: 'Anderson De Oliveira Santos', status: 'ativo', clientes: ['ronaldo '], _pos: 2 });
  await A.gravar(`tenants/${T}/erp_funcionarios/fu-eduardo`, { id: 'fu-eduardo', nome: 'Eduardo', status: 'ativo', clientes: ['Rônaldo'], _pos: 3 });
  await A.gravar(`tenants/${T}/erp_funcionarios/fu-outro`, { id: 'fu-outro', nome: 'Outro Cliente', status: 'ativo', clientes: ['Maria'], _pos: 4 });
  // v164: cliente Seven Homecare com plantões de 48h alternados (Rogério 48x48 desde o dia 1; Ronaldo — o funcionário — pela tela)
  await A.gravar(`tenants/${T}/erp_clientes_fornecedores/cl-seven`, { id: 'cl-seven', nome: 'Seven Homecare Ltda', fantasia: 'Seven Homecare', tipoCadastro: 'cliente', tipoPessoa: 'PJ', _pos: 3 });
  await A.gravar(`tenants/${T}/erp_funcionarios/fu-rogerio`, { id: 'fu-rogerio', nome: 'Rogério', status: 'ativo', clientes: ['Seven Homecare'], _pos: 5,
    escalas: [{ id: 'esc-rog', cliente: 'Seven Homecare', posto: '', funcao: '', tipo: 'personalizado', horasTrab: 48, horasFolga: 48, inicio: `${dia(1)}T07:00`, fim: '', ativo: true, obs: '', excecoes: {} }] });
  await A.gravar(`tenants/${T}/erp_funcionarios/fu-ronaldo`, { id: 'fu-ronaldo', nome: 'Ronaldo', status: 'ativo', clientes: ['Seven Homecare'], _pos: 6 });
});
after(async () => { await A.fecharTudo(); if (SRV) SRV.close(); });

const foto = (page, nome) => (process.env.CAPTURAS ? page.screenshot({ path: `${process.env.CAPTURAS}/${nome}.png` }) : Promise.resolve());
const textoModal = (page) => page.evaluate(() => { const m = document.querySelector('#modal-srv .modal'); return m ? m.innerText.replace(/ /g, ' ') : ''; });
const funcDoc = (id) => A.ler(`tenants/${T}/erp_funcionarios/${id}`);

async function abrirEscalaRonaldo(pessoa, largura) {
  const p = await A.abrirPessoa(BASE, pessoa, { pagina: 'clientes-fornecedores.html' });
  if (largura) await p.page.setViewportSize({ width: largura, height: 800 });
  await p.page.evaluate(() => { try { sessionStorage.setItem('eagles_backup_lembrete_visto', '1'); } catch (e) {} });
  await p.page.waitForFunction(() => [...document.querySelectorAll('#tabela-clientes-forn tbody tr')].some((tr) => tr.textContent.includes('Ronaldo')), null, { timeout: 60000 });
  await p.page.evaluate(() => { const b = document.getElementById('bkp-lembrete'); if (b) b.remove(); });
  await p.page.locator('#tabela-clientes-forn tbody tr', { hasText: 'Ronaldo' }).getByRole('button', { name: /Escala/ }).click();
  await p.page.waitForSelector('#escc-tela .escc-grade');
  // os funcionários chegam da nuvem depois (nesta página eles não são carregados pelo cadastro)
  await p.page.waitForFunction(() => document.querySelectorAll('#escc-tela .escc-func').length === 3, null, { timeout: 60000 });
  return p;
}
const cartoesDoDia = (page, d) => page.evaluate((d) => [...document.querySelectorAll(`#escc-tela .escc-dia-btn[data-dia="${d}"] .escc-card`)].map((c) => c.innerText.replace(/ /g, ' ').replace(/\s+/g, ' ').trim()), d);
const totalCartoes = (page) => page.evaluate(() => document.querySelectorAll('#escc-tela .escc-card').length);

test('Escala do cliente: funcionários ligados; definir plantão pelo cliente grava no funcionário', async () => {
  const p = await abrirEscalaRonaldo(DIR);
  const t = await textoModal(p.page);
  assert.match(t, /Escala do cliente · Ronaldo/);
  for (const n of ['Igor Tavares', 'Anderson De Oliveira Santos', 'Eduardo']) assert.ok(t.includes(n), 'falta ' + n + ': ' + t.slice(0, 600));
  assert.ok(!t.includes('Outro Cliente'), 'funcionário de outro cliente não entra');
  const igor = Math.ceil(DIAS / 2);
  assert.equal(await totalCartoes(p.page), igor, 'só o ciclo do Igor (12x36 desde o dia 1)');
  assert.deepEqual(await cartoesDoDia(p.page, dia(1)), ['Igor Tavares 09:00 - 21:00']);
  // Anderson: definir plantão 24x48 a partir do dia 2 às 11:00
  await p.page.locator('#escc-tela .escc-func', { hasText: 'Anderson' }).getByRole('button', { name: /Definir plantão/ }).click();
  await p.page.waitForSelector('#modal-srv input[type="datetime-local"]');
  assert.equal(await p.page.inputValue('#modal-srv input[list="esc-clientes"]'), 'Ronaldo', 'o cliente já vem preenchido');
  await p.page.click('#modal-srv .atd-chips button:has-text("24x48")');
  await p.page.fill('#modal-srv input[type="datetime-local"]', `${dia(2)}T11:00`);
  await p.page.click('#modal-srv button:has-text("Salvar escala")');
  await p.page.waitForSelector('#escc-tela .escc-grade');
  const anderson = Array.from({ length: DIAS }, (_, i) => i + 1).filter((d) => d >= 2 && (d - 2) % 3 === 0).length;
  await A.esperar(async () => (await totalCartoes(p.page)) === igor + anderson);
  assert.deepEqual(await cartoesDoDia(p.page, dia(2)), ['Anderson De Oliveira Santos 11:00 - 11:00']);
  await A.esperar(async () => { const d = await funcDoc('fu-anderson'); return d && (d.escalas || []).length === 1; });
  const v = (await funcDoc('fu-anderson')).escalas[0];
  assert.equal(v.cliente, 'Ronaldo'); assert.equal(v.tipo, '24x48'); assert.equal(v.inicio, `${dia(2)}T11:00`);
  assert.deepEqual(p.erros, []);
  await foto(p.page, '1-escala-cliente');
  await p.ctx.close();
});

test('Escala do cliente: clique no dia — tirar, trocar, colocar e voltar a escalar', async () => {
  const p = await abrirEscalaRonaldo(DIR);
  // dia 1: tirar o Igor → vira folga no ciclo dele e some do calendário
  await p.page.click(`#escc-tela .escc-dia-btn[data-dia="${dia(1)}"]`);
  await p.page.waitForSelector('#escc-dia-painel');
  await p.page.click('#escc-dia-painel button:has-text("Tirar deste dia")');
  await A.esperar(async () => (await cartoesDoDia(p.page, dia(1))).length === 0);
  await A.esperar(async () => ((await funcDoc('fu-igor')).escalas[0].excecoes || {})[dia(1)] === 'folga');
  assert.match(await p.page.textContent('#escc-dia-painel'), /Fora deste dia[\s\S]*Igor Tavares \(Folga\)/);
  // dia 3: trocar o Igor pelo Eduardo, no mesmo horário
  await p.page.click(`#escc-tela .escc-dia-btn[data-dia="${dia(3)}"]`);
  await p.page.waitForSelector('#escc-dia-painel select[aria-label^="Trocar Igor"]');
  await p.page.selectOption('#escc-dia-painel select[aria-label^="Trocar Igor"]', 'fu-eduardo');
  await A.esperar(async () => JSON.stringify(await cartoesDoDia(p.page, dia(3))) === JSON.stringify(['Eduardo 09:00 - 21:00']));
  await A.esperar(async () => { const e = await funcDoc('fu-eduardo'); return e && (e.escalas || []).length === 1 && e.escalas[0].tipo === 'avulso' && e.escalas[0].extras && e.escalas[0].extras[dia(3)]; });
  assert.deepEqual((await funcDoc('fu-eduardo')).escalas[0].extras[dia(3)], { hora: '09:00', horas: 12 });
  assert.equal((await funcDoc('fu-igor')).escalas[0].excecoes[dia(3)], 'folga');
  // dia 4 (ninguém): colocar o Eduardo só nesse dia, 19:00 por 12 horas
  await p.page.click(`#escc-tela .escc-dia-btn[data-dia="${dia(4)}"]`);
  await p.page.waitForSelector('#escc-add-func');
  assert.match(await p.page.textContent('#escc-dia-painel'), /Ninguém trabalha neste dia/);
  await p.page.selectOption('#escc-add-func', 'fu-eduardo');
  await p.page.fill('#escc-add-hora', '19:00');
  await p.page.fill('#escc-add-horas', '12');
  await p.page.click('#escc-dia-painel button:has-text("Colocar")');
  await A.esperar(async () => JSON.stringify(await cartoesDoDia(p.page, dia(4))) === JSON.stringify(['Eduardo 19:00 - 07:00']));
  await A.esperar(async () => !!((await funcDoc('fu-eduardo')).escalas[0].extras || {})[dia(4)]);
  // colocar de novo no mesmo horário avisa e não duplica
  await p.page.selectOption('#escc-add-func', 'fu-eduardo');
  await p.page.fill('#escc-add-hora', '19:00');
  await p.page.click('#escc-dia-painel button:has-text("Colocar")');
  await A.esperar(() => p.page.evaluate(() => (window.__AVISOS || []).some((a) => /já está neste dia/.test(a))));
  assert.equal((await cartoesDoDia(p.page, dia(4))).length, 1);
  await p.page.evaluate(() => fecharAvisoSistema(false)); // fecha o aviso (como o "OK")
  // a escala do funcionário (aberta pela tela de Funcionários) enxerga o mesmo dado
  assert.ok(await p.page.evaluate(() => escDoProfissional(escFunc('fu-eduardo'), ESC.mes).length === 2));
  // voltar a escalar o Igor no dia 1
  await p.page.click(`#escc-tela .escc-dia-btn[data-dia="${dia(1)}"]`);
  await p.page.waitForSelector('#escc-dia-painel button:has-text("Voltar a escalar")');
  await p.page.click('#escc-dia-painel button:has-text("Voltar a escalar")');
  await A.esperar(async () => JSON.stringify(await cartoesDoDia(p.page, dia(1))) === JSON.stringify(['Igor Tavares 09:00 - 21:00']));
  await A.esperar(async () => !((await funcDoc('fu-igor')).escalas[0].excecoes || {})[dia(1)]);
  // e tira de novo (o PDF do próximo teste confere que a folga fica fora)
  await p.page.click('#escc-dia-painel button:has-text("Tirar deste dia")');
  await A.esperar(async () => ((await funcDoc('fu-igor')).escalas[0].excecoes || {})[dia(1)] === 'folga');
  await p.page.click(`#escc-tela .escc-dia-btn[data-dia="${dia(3)}"]`);
  await p.page.waitForSelector('#escc-dia-painel');
  await A.pausa(800); await foto(p.page, '2-ajuste-do-dia');
  assert.deepEqual(p.erros, []);
  await p.ctx.close();
});

function pdfTexto(caminho) { return readFileSync(caminho).toString('latin1'); }
const contar = (s, t) => s.split(t).length - 1;

test('PDF do cliente: calendário A4 deitado, um cartão por plantão de trabalho (folga fora)', async () => {
  const p = await abrirEscalaRonaldo(DIR);
  const esperado = await totalCartoes(p.page);
  const [down] = await Promise.all([p.page.waitForEvent('download'), p.page.click('#escc-tela button:has-text("Baixar PDF")')]);
  assert.match(down.suggestedFilename(), /^Escala Ronaldo \d{4}-\d{2}\.pdf$/);
  const caminho = await down.path();
  const pdf = pdfTexto(caminho);
  const caixa = (pdf.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/) || []).slice(1).map(Number);
  assert.deepEqual(caixa.map((v) => Math.round(v)), [842, 595], 'A4 deitado: ' + caixa);
  assert.equal(contar(pdf, '(ESCALA REFERENTE AO M'), esperado, 'um cartão por plantão do calendário');
  for (const t of ['(Ronaldo)', '(Segunda)', '(Domingo)', '(Eduardo)', '(09:00 - 21:00)']) assert.ok(pdf.includes(t), 'falta ' + t);
  assert.ok(pdf.includes('(Anderson De Oliveira Santos)') || pdf.includes('(Anderson De Oliveira...)') || /\(Anderson[^)]*\.\.\.\)/.test(pdf), 'nome do Anderson (inteiro ou cortado com ...)');
  assert.ok(!/Folga|FOLGA/.test(pdf), 'folga não aparece no PDF');
  if (process.env.CAPTURAS) { const { execFileSync } = await import('node:child_process'); execFileSync('pdftoppm', ['-r', '110', '-png', '-singlefile', caminho, `${process.env.CAPTURAS}/3-pdf-cliente`]); }
  assert.deepEqual(p.erros, []);
  await p.ctx.close();
});

test('Escala do funcionário: mensagem nova do WhatsApp (sem a folga) e PDF em calendário', async () => {
  const p = await A.abrirPessoa(BASE, DIR, { pagina: 'funcionarios.html' });
  await p.page.evaluate(() => { try { sessionStorage.setItem('eagles_backup_lembrete_visto', '1'); } catch (e) {} });
  await p.page.waitForFunction(() => (CADASTROS_DATA.funcionario || []).length === 6, null, { timeout: 60000 });
  await p.page.evaluate(() => { const b = document.getElementById('bkp-lembrete'); if (b) b.remove(); ESC.mes = ''; escAbrirProfissional('fu-igor'); });
  await p.page.waitForSelector('#esc-msg');
  const msg = await p.page.inputValue('#esc-msg');
  assert.match(msg, /^Olá, Igor! Aqui está sua escala para o mês de \S+ \d{4}\. Verifique e nos confirme se tem disponibilidade de fazer a cobertura nessas datas:/);
  assert.match(msg, /Qualquer dúvida, entre em contato com o responsável administrativo\.$/);
  assert.ok(!msg.includes(` ${br(1)} `), 'dia 1 é folga: fora da mensagem');
  assert.ok(!msg.includes(` ${br(3)} `), 'dia 3 foi trocado: fora da mensagem');
  assert.ok(msg.includes(` ${br(5)} · 09:00 às 21:00 · Ronaldo`), msg);
  const n = Math.ceil(DIAS / 2) - 2;
  assert.match(msg, new RegExp(`Total: ${n} plantão\\(ões\\)`));
  const link = await p.page.getAttribute('#modal-srv a.sis-whats-btn', 'href');
  assert.match(link, /^https:\/\/wa\.me\/5511988887777\?text=Ol%C3%A1%2C%20Igor/);
  const [down] = await Promise.all([p.page.waitForEvent('download'), p.page.click('#modal-srv button:has-text("Baixar PDF")')]);
  assert.match(down.suggestedFilename(), /^Escala Igor Tavares \d{4}-\d{2}\.pdf$/);
  const pdf = pdfTexto(await down.path());
  assert.equal(contar(pdf, '(ESCALA REFERENTE AO M'), n);
  assert.ok(pdf.includes('(Igor Tavares)') && pdf.includes('(Ronaldo)'), 'nome do funcionário no topo e o cliente no cartão');
  await foto(p.page, '4-whatsapp-funcionario');
  if (process.env.CAPTURAS) { const { execFileSync } = await import('node:child_process'); execFileSync('pdftoppm', ['-r', '110', '-png', '-singlefile', await down.path(), `${process.env.CAPTURAS}/5-pdf-funcionario`]); }
  assert.deepEqual(p.erros, []);
  await p.ctx.close();
});

test('Financeiro só vê; celular 320 px sem rolar para o lado', async () => {
  const p = await abrirEscalaRonaldo(FIN, 320);
  const t = await textoModal(p.page);
  assert.ok(!/Definir plantão|Editar plantão/.test(t), 'sem botões de plantão para quem não opera');
  await p.page.click(`#escc-tela .escc-dia-btn[data-dia="${dia(5)}"]`);
  await p.page.waitForSelector('#escc-dia-painel');
  assert.equal(await p.page.locator('#escc-dia-painel button:has-text("Tirar deste dia")').count(), 0);
  assert.equal(await p.page.locator('#escc-add-func').count(), 0);
  const larg = await p.page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(larg <= 321, 'rola para o lado: ' + larg);
  await A.pausa(800); await foto(p.page, '6-celular-320');
  assert.deepEqual(p.erros, []);
  await p.ctx.close();
});

test('v164: atalho Cadastros ▾ Escala; plantão de 48h aparece nos 2 dias (Rogério 1 e 2, Ronaldo 3 e 4...); "Editar dia" ao passar o mouse', async () => {
  const p = await A.abrirPessoa(BASE, DIR, { pagina: 'clientes-fornecedores.html?escala=1' });
  await p.page.evaluate(() => { try { sessionStorage.setItem('eagles_backup_lembrete_visto', '1'); } catch (e) {} });
  assert.ok(await p.page.evaluate(() => NAV_ITEMS.find((i) => i.key === 'cadastros').children.some((c) => c.label === 'Escala' && c.href === 'clientes-fornecedores.html?escala=1')), 'atalho no menu');
  await p.page.waitForSelector('#escc-tela #escc-cli', { timeout: 60000 }); // o atalho abre a escala sozinho
  await p.page.evaluate(() => { const b = document.getElementById('bkp-lembrete'); if (b) b.remove(); });
  await p.page.selectOption('#escc-cli', 'Seven Homecare');
  await p.page.waitForFunction(() => document.querySelectorAll('#escc-tela .escc-func').length === 2, null, { timeout: 60000 });
  // Ronaldo: personalizado 48 x 48 a partir do dia 3 às 07:00, pela tela do cliente
  await p.page.locator('#escc-tela .escc-func', { hasText: 'Ronaldo' }).getByRole('button', { name: /Definir plantão/ }).click();
  await p.page.click('#modal-srv .atd-chips button:has-text("Personalizado")');
  const nums = p.page.locator('#modal-srv input[type="number"]');
  await nums.nth(0).fill('48'); await nums.nth(1).fill('48');
  await p.page.fill('#modal-srv input[type="datetime-local"]', `${dia(3)}T07:00`);
  await p.page.click('#modal-srv button:has-text("Salvar escala")');
  await p.page.waitForSelector('#escc-tela .escc-grade');
  await A.esperar(async () => (await totalCartoes(p.page)) === DIAS, 30000);
  // um por dia, alternando de 2 em 2: 1-2 Rogério, 3-4 Ronaldo, 5-6 Rogério...
  for (let d = 1; d <= DIAS; d++) {
    const quem = Math.floor((d - 1) / 2) % 2 === 0 ? 'Rogério' : 'Ronaldo';
    assert.deepEqual(await cartoesDoDia(p.page, dia(d)), [`${quem} 07:00 - 07:00`], 'dia ' + d);
  }
  // "Editar dia" aparece ao passar o mouse
  const btn = p.page.locator(`#escc-tela .escc-dia-btn[data-dia="${dia(5)}"]`);
  assert.equal(await btn.locator('.escc-editar').isVisible(), false);
  await btn.hover();
  assert.equal(await btn.locator('.escc-editar').isVisible(), true);
  await foto(p.page, '7-seven-48x48');
  // tirar só o dia 2 do plantão de 48h do Rogério: o dia 1 continua
  await p.page.click(`#escc-tela .escc-dia-btn[data-dia="${dia(2)}"]`);
  await p.page.waitForSelector('#escc-dia-painel');
  assert.match(await p.page.textContent('#escc-dia-painel'), /dia 2 de 2 do plantão/);
  await p.page.click('#escc-dia-painel button:has-text("Tirar deste dia")');
  await A.esperar(async () => (await cartoesDoDia(p.page, dia(2))).length === 0);
  assert.deepEqual(await cartoesDoDia(p.page, dia(1)), ['Rogério 07:00 - 07:00']);
  await A.esperar(async () => ((await funcDoc('fu-rogerio')).escalas[0].excecoes || {})[dia(2)] === 'folga');
  // o Ronaldo cobre o dia 2 (troca de um dia só)
  await p.page.click('#escc-dia-painel button:has-text("Voltar a escalar")');
  await A.esperar(async () => (await cartoesDoDia(p.page, dia(2))).length === 1);
  await p.page.selectOption('#escc-dia-painel select[aria-label^="Trocar Rogério"]', 'fu-ronaldo');
  await A.esperar(async () => JSON.stringify(await cartoesDoDia(p.page, dia(2))) === JSON.stringify(['Ronaldo 07:00 - 07:00']));
  assert.deepEqual(await cartoesDoDia(p.page, dia(1)), ['Rogério 07:00 - 07:00']);
  assert.deepEqual(await cartoesDoDia(p.page, dia(3)), ['Ronaldo 07:00 - 07:00']);
  // PDF e WhatsApp contam por dia
  const [down] = await Promise.all([p.page.waitForEvent('download'), p.page.click('#escc-tela button:has-text("Baixar PDF")')]);
  assert.equal(contar(pdfTexto(await down.path()), '(ESCALA REFERENTE AO M'), DIAS);
  if (process.env.CAPTURAS) { const { execFileSync } = await import('node:child_process'); execFileSync('pdftoppm', ['-r', '110', '-png', '-singlefile', await down.path(), `${process.env.CAPTURAS}/8-pdf-seven`]); }
  const msg = await p.page.evaluate(() => escTextoWhats(escFunc('fu-rogerio'), ESC.mes));
  const diasRog = Array.from({ length: DIAS }, (_, i) => i + 1).filter((d) => Math.floor((d - 1) / 2) % 2 === 0 && d !== 2).length;
  assert.match(msg, new RegExp(`Total: ${diasRog} plantão\\(ões\\)`), msg);
  assert.ok(msg.includes(` ${br(1)} · 07:00 às 07:00 (${br(2)}) · Seven Homecare`), msg);
  assert.ok(!msg.includes(` ${br(2)} · `), 'dia 2 foi para o Ronaldo');
  assert.deepEqual(p.erros, []);
  await p.ctx.close();
});
