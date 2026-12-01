// =====================================================================
// v162 — lucro por cliente no Painel, funcionário ligado a clientes e
// pagamento/adiantamento. Navegador real + simulador do Firebase (nada de produção):
//   cd testes-concorrencia && npm install && npm run simulador
// O que é conferido:
//  1. a soma do lucro por cliente (+ despesas gerais) é EXATAMENTE o lucro da caixa;
//  2. o exemplo do Igor: Ronaldo pagou 2.000, Igor recebeu 700 → lucro do Ronaldo 1.300;
//  3. etiquetas recebido / a receber e pago / a pagar; cancelados e outros meses fora;
//  4. caixas Pagamentos e Adiantamentos abrem a lista "Igor · R$ 700,00 · dd/mm · Ronaldo · pago";
//  5. lançar despesa para um funcionário: tipo, cliente já marcado (1 cliente), escolha obrigatória
//     (2 clientes), "já adiantado no mês" só informa; o cliente fica gravado no lançamento;
//  6. ficha do funcionário: clientes que atende (adicionar e gravar como lista);
//  7. Administrativo não abre o lucro; celular 320 px sem rolar para o lado; sem erro de JavaScript.
// =====================================================================
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as A from './ambiente.mjs';

let SRV, BASE;
const T = 'tlucro';
const hojeLocal = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
const HOJE = hojeLocal(); const MES = HOJE.slice(0, 7);
const dia = (n) => `${MES}-${String(n).padStart(2, '0')}`;
const mesAnterior = (() => { const [a, m] = MES.split('-').map(Number); const d = new Date(a, m - 2, 10); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
const brl = (v) => 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let DIR, ADM;

const lanc = (id, o) => A.gravar(`tenants/${T}/fin_lancamentos/${id}`, Object.assign({ id, moeda: 'BRL', valorPago: 0, dataPagamento: null, observacoes: '', modulo: 'erp', origem: { tipo: 'manual' }, criadoEm: new Date().toISOString(), atualizadoEm: new Date().toISOString(), cliente: '', fornecedor: '', subtipo: '', categoriaId: '' }, o, { competencia: (o.vencimento || '').slice(0, 7) }));

before(async () => {
  ({ srv: SRV, base: BASE } = await A.subirServidor());
  await A.zerarTudo();
  await A.trocarRegras(A.regrasReais());
  await A.gravar(`tenants/${T}`, { nomeEmpresa: 'Empresa Lucro', plano: 'erp', ativo: true, limiteUsuarios: 50 });
  // empresa que já passou pelo assistente "Meu sistema" (senão ele abre por cima do Painel)
  await A.gravar(`tenants/${T}/dados/eagles_sistema_config_v1`, { valor: { versao: 'generico', pulado: true, puladoEm: new Date().toISOString() } });
  DIR = await A.criarPessoa(T, 'Diretora Lucro', 'Diretor');
  ADM = await A.criarPessoa(T, 'Adm Lucro', 'Administrativo');
  await A.gravar(`tenants/${T}/erp_funcionarios/fu-igor`, { id: 'fu-igor', nome: 'Igor', status: 'ativo', clientes: ['Ronaldo'], _pos: 1 });
  await A.gravar(`tenants/${T}/erp_funcionarios/fu-paula`, { id: 'fu-paula', nome: 'Paula', status: 'ativo', clientes: ['Ronaldo', 'Maria'], _pos: 2 });
  // receitas do mês
  await lanc('r-ronaldo', { tipo: 'receber', descricao: 'Gestão de redes', cliente: 'Ronaldo', valor: 2000, vencimento: dia(5), status: 'pago', valorPago: 2000, dataPagamento: dia(5), categoriaId: 'servicos' });
  await lanc('r-maria', { tipo: 'receber', descricao: 'Site', cliente: 'Maria', valor: 1500, vencimento: dia(10), status: 'pendente', categoriaId: 'servicos' });
  await lanc('r-lucas', { tipo: 'receber', descricao: 'Pedido de venda nº 12', cliente: 'lúcas ', valor: 900, vencimento: dia(8), status: 'pago', valorPago: 900, dataPagamento: dia(8), categoriaId: 'produtos', origem: { tipo: 'pedido' } });
  await lanc('r-sem', { tipo: 'receber', descricao: 'Venda balcão', cliente: '', valor: 100, vencimento: dia(3), status: 'pago', valorPago: 100, categoriaId: 'servicos' });
  await lanc('r-cancelada', { tipo: 'receber', descricao: 'Cancelada', cliente: 'Ronaldo', valor: 9999, vencimento: dia(6), status: 'cancelado' });
  await lanc('r-outro-mes', { tipo: 'receber', descricao: 'Mês passado', cliente: 'Ronaldo', valor: 5000, vencimento: `${mesAnterior}-10`, status: 'pago' });
  // saídas do mês
  await lanc('p-igor', { tipo: 'pagar', descricao: 'Pagamento Igor', fornecedor: 'Igor', valor: 700, vencimento: dia(20), status: 'pago', valorPago: 700, dataPagamento: dia(20), subtipo: 'pagamento', categoriaId: 'fix-pagamentos', clienteSaida: 'Ronaldo', funcionarioId: 'fu-igor' });
  await lanc('a-paula', { tipo: 'pagar', descricao: 'Adiantamento Paula', fornecedor: 'Paula', valor: 300, vencimento: dia(12), status: 'pendente', subtipo: 'adiantamento', categoriaId: 'fix-adiantamentos', clienteSaida: 'Maria', funcionarioId: 'fu-paula' });
  await lanc('g-aluguel', { tipo: 'pagar', descricao: 'Aluguel', fornecedor: 'Imobiliária', valor: 1000, vencimento: dia(1), status: 'pago', valorPago: 1000, subtipo: 'variavel', categoriaId: '' });
});
after(async () => { await A.fecharTudo(); if (SRV) SRV.close(); });

async function abrirPainel(pessoa, largura) {
  const p = await A.abrirPessoa(BASE, pessoa, { pagina: 'index.html' });
  if (largura) await p.page.setViewportSize({ width: largura, height: 800 });
  // o lembrete de backup do Diretor cobre a tela: aqui ele já foi "visto", como faria quem o fechou
  await p.page.evaluate(() => { try { sessionStorage.setItem('eagles_backup_lembrete_visto', '1'); } catch (e) {} });
  await p.page.waitForFunction(() => typeof FIN_CARREGADO !== 'undefined' && FIN_CARREGADO, null, { timeout: 60000 });
  await A.pausa(1500);
  await p.page.evaluate(() => { const b = document.getElementById('bkp-lembrete'); if (b) b.remove(); });
  return p;
}
// espera o texto de um elemento chegar ao valor; se não chegar, falha mostrando o que apareceu
async function esperarTexto(page, sel, valor, ms = 60000) {
  const fim = Date.now() + ms; let atual = '';
  while (Date.now() < fim) { atual = await page.evaluate((s) => (document.querySelector(s) || {}).textContent || '', sel); if (atual.replace(/\s/g, ' ') === valor.replace(/\s/g, ' ')) return; await A.pausa(300); } // o real usa espaço comum e o Node, espaço fixo
  throw new Error(`${sel}: esperado "${valor}", apareceu "${atual}"`);
}
const foto = (page, nome) => (process.env.CAPTURAS ? page.screenshot({ path: `${process.env.CAPTURAS}/${nome}.png` }) : Promise.resolve());
const textoModal = (page) => page.evaluate(() => { const m = document.querySelector('#modal-srv .modal'); return m ? m.innerText.replace(/\u00a0/g, ' ') : ''; });

test('Painel: lucro por cliente soma o lucro da caixa; exemplo do Ronaldo (2.000 − 700 = 1.300); detalhes e etiquetas', async () => {
  const p = await abrirPainel(DIR);
  await esperarTexto(p.page, '#fin-lucro', brl(2500));
  await p.page.click('#fin-balao-lucro');
  await p.page.waitForSelector('#modal-srv .lpc-lista');
  const linhas = await p.page.evaluate(() => [...document.querySelectorAll('#modal-srv .lpc-linha')].map((b) => ({ nome: b.querySelector('.lpc-nome').firstChild.textContent.trim(), valor: b.querySelector('.lpc-valor').textContent.trim() })));
  const num = (t) => (t.includes('−') ? -1 : 1) * Number(t.replace(/[^\d,]/g, '').replace(',', '.'));
  const mapa = Object.fromEntries(linhas.map((l) => [l.nome, num(l.valor)]));
  assert.equal(mapa.Ronaldo, 1300, JSON.stringify(linhas));
  assert.equal(mapa.Maria, 1200);
  assert.equal(mapa['lúcas'] ?? mapa['Lúcas'] ?? mapa.lucas, 900, 'nome com acento/espaço diferente entra junto: ' + JSON.stringify(linhas));
  assert.equal(mapa['Sem cliente'], 100);
  assert.equal(mapa['Despesas gerais da empresa'], -1000);
  const soma = Object.values(mapa).reduce((a, v) => a + v, 0);
  assert.equal(Math.round(soma * 100) / 100, 2500, 'a soma das linhas é o lucro da caixa');
  assert.match(await textoModal(p.page), /Resultado do mês\s+R\$\s?2\.500,00/);
  await foto(p.page, '1-lucro-por-cliente');
  // detalhe do Ronaldo
  await p.page.click('#modal-srv .lpc-linha >> text=Ronaldo');
  await p.page.waitForSelector('#modal-srv .lpc-sub');
  const t = await textoModal(p.page);
  assert.match(t, /Gestão de redes/); assert.match(t, /recebido/);
  assert.match(t, /Igor · Pagamento/); assert.match(t, /pago/); assert.match(t, /20\//);
  assert.match(t, /Lucro deste cliente\s+R\$\s?1\.300,00/);
  await foto(p.page, '2-detalhe-ronaldo');
  assert.doesNotMatch(t, /Cancelada|Mês passado|9\.999|5\.000/, 'cancelados e outros meses ficam fora');
  // Maria: a receber e adiantamento a pagar
  await p.page.click('#modal-srv .lpc-voltar');
  await p.page.click('#modal-srv .lpc-linha >> text=Maria');
  const tm = await textoModal(p.page);
  assert.match(tm, /a receber/); assert.match(tm, /Paula · Adiantamento/); assert.match(tm, /a pagar/);
  // despesas gerais
  await p.page.click('#modal-srv .lpc-voltar');
  await p.page.click('#modal-srv .lpc-gerais');
  assert.match(await textoModal(p.page), /Imobiliária/);
  assert.deepEqual(p.erros, []);
  await p.ctx.close();
});

test('Painel: caixas Pagamentos e Adiantamentos abrem a lista do mês com cliente e etiqueta', async () => {
  const p = await abrirPainel(DIR);
  await esperarTexto(p.page, '#fin-desp-pagamentos', brl(700));
  await p.page.click('#fin-card-pagamentos');
  await p.page.waitForSelector('#modal-srv .lpc-itens');
  const tp = await textoModal(p.page);
  assert.match(tp, new RegExp(`Igor · R\\$\\s?700,00 · 20/${MES.slice(5)} · Ronaldo`)); assert.match(tp, /pago/);
  await p.page.evaluate(() => srvFecharModal());
  await p.page.click('#fin-card-adiantamentos');
  const ta = await textoModal(p.page);
  assert.match(ta, new RegExp(`Paula · R\\$\\s?300,00 · 12/${MES.slice(5)} · Maria`)); assert.match(ta, /a pagar/);
  // teclado: Enter abre
  await p.page.evaluate(() => srvFecharModal());
  await p.page.focus('#fin-balao-lucro'); await p.page.keyboard.press('Enter');
  await p.page.waitForSelector('#modal-srv .lpc-lista');
  assert.deepEqual(p.erros, []);
  await p.ctx.close();
});

test('Lançar despesa para funcionário: tipo, cliente já marcado, escolha obrigatória com 2 clientes, "já adiantado" só informa', async () => {
  const p = await A.abrirPessoa(BASE, DIR, { pagina: 'financeiro.html' });
  await p.page.waitForFunction(() => typeof FIN_CARREGADO !== 'undefined' && FIN_CARREGADO, null, { timeout: 60000 });
  await p.page.evaluate(() => finAbrirForm('pagar'));
  await p.page.waitForFunction(() => Array.isArray(CADASTROS_DATA.funcionario) && CADASTROS_DATA.funcionario.length === 2, null, { timeout: 30000 });
  // Igor: 1 cliente → Ronaldo já marcado
  await p.page.evaluate(() => { FIN_FORM.quem = 'igor'; finRenderForm(); });
  assert.equal(await p.page.$eval('#fin-f-cliente-saida', (s) => s.value), 'Ronaldo');
  await p.page.click('.fin-func .fin-seg button >> text=Adiantamento');
  await p.page.evaluate(() => { FIN_FORM.descricao = 'Adiantamento Igor'; FIN_FORM.valor = '200'; FIN_FORM.status = 'pago'; finRenderForm(); });
  assert.match(await p.page.textContent('.cfg-modal-rodape'), /Lançar adiantamento/);
  await foto(p.page, '5-lancar-adiantamento-igor');
  await p.page.evaluate(() => finSalvarForm());
  await A.esperar(async () => (await A.listar(`tenants/${T}/fin_lancamentos`)).some((l) => l.descricao === 'Adiantamento Igor'));
  const novo = (await A.listar(`tenants/${T}/fin_lancamentos`)).find((l) => l.descricao === 'Adiantamento Igor');
  assert.equal(novo.clienteSaida, 'Ronaldo'); assert.equal(novo.subtipo, 'adiantamento'); assert.equal(novo.categoriaId, 'fix-adiantamentos'); assert.equal(novo.funcionarioId, 'fu-igor'); assert.equal(novo.valor, 200);
  // Paula: 2 clientes → precisa escolher; mostra o já adiantado (300) sem descontar
  await p.page.evaluate(() => finAbrirForm('pagar'));
  await p.page.evaluate(() => { FIN_FORM.quem = 'Paula'; FIN_FORM.descricao = 'Pagamento Paula'; FIN_FORM.valor = '1000'; finRenderForm(); });
  assert.match(await p.page.textContent('.fin-func'), /Já adiantado a Paula[\s\S]*R\$\s?300,00/);
  await foto(p.page, '6-lancar-paula-dois-clientes');
  assert.equal(await p.page.$eval('#fin-f-cliente-saida', (s) => s.value), '');
  await p.page.evaluate(() => finSalvarForm());
  await A.pausa(800);
  assert.ok(!(await A.listar(`tenants/${T}/fin_lancamentos`)).some((l) => l.descricao === 'Pagamento Paula'), 'sem escolher o cliente não grava');
  await p.page.selectOption('#fin-f-cliente-saida', 'Ronaldo');
  await p.page.evaluate(() => finSalvarForm());
  await A.esperar(async () => (await A.listar(`tenants/${T}/fin_lancamentos`)).some((l) => l.descricao === 'Pagamento Paula'));
  const pp = (await A.listar(`tenants/${T}/fin_lancamentos`)).find((l) => l.descricao === 'Pagamento Paula');
  assert.equal(pp.valor, 1000, 'nada é descontado sozinho'); assert.equal(pp.clienteSaida, 'Ronaldo'); assert.equal(pp.subtipo, 'pagamento');
  // editar uma despesa comum: ligar a um cliente
  await p.page.evaluate(() => finAbrirEditar('g-aluguel'));
  await p.page.fill('#fin-e-cliente-saida', 'Maria');
  await p.page.evaluate(() => finSalvarEdicao('g-aluguel'));
  await A.esperar(async () => (await A.ler(`tenants/${T}/fin_lancamentos/g-aluguel`)).clienteSaida === 'Maria');
  await A.gravar(`tenants/${T}/fin_lancamentos/g-aluguel`, Object.assign(await A.ler(`tenants/${T}/fin_lancamentos/g-aluguel`), { clienteSaida: '' })); // volta para os outros testes
  assert.deepEqual(p.erros, []);
  await p.ctx.close();
});

test('Ficha do funcionário: clientes que atende (adicionar e gravar como lista)', async () => {
  const p = await A.abrirPessoa(BASE, DIR, { pagina: 'funcionarios.html' });
  await p.page.waitForFunction(() => Array.isArray(CADASTROS_DATA.funcionario) && CADASTROS_DATA.funcionario.length >= 2, null, { timeout: 60000 });
  assert.match(await p.page.textContent('#tabela-funcionario-body'), /Ronaldo, Maria/);
  await p.page.evaluate(() => abrirCadastroModal('funcionario', 'fu-igor'));
  await p.page.fill('#funcionario-editar-campos .ficha-clientes-add input', 'Lucas');
  await p.page.click('#funcionario-editar-campos .ficha-clientes-add button');
  assert.match(await p.page.textContent('#funcionario-editar-campos .ficha-clientes-chips'), /Ronaldo[\s\S]*Lucas/);
  await foto(p.page, '7-ficha-funcionario');
  await p.page.click('#modal-editar-funcionario button[type=submit]');
  await A.esperar(async () => { const d = await A.ler(`tenants/${T}/erp_funcionarios/fu-igor`); return d && Array.isArray(d.clientes) && d.clientes.length === 2; });
  assert.deepEqual((await A.ler(`tenants/${T}/erp_funcionarios/fu-igor`)).clientes, ['Ronaldo', 'Lucas']);
  // novo funcionário com cliente
  await p.page.evaluate(() => openModal('modal-novo-funcionario'));
  await p.page.fill('#form-novo-funcionario [data-novo-key="nome"]', 'Bruno');
  await p.page.fill('#func-novo-clientes .ficha-clientes-add input', 'Maria');
  await p.page.click('#func-novo-clientes .ficha-clientes-add button');
  await p.page.click('#form-novo-funcionario button[type=submit]');
  await A.esperar(async () => (await A.listar(`tenants/${T}/erp_funcionarios`)).some((f) => f.nome === 'Bruno'));
  assert.deepEqual((await A.listar(`tenants/${T}/erp_funcionarios`)).find((f) => f.nome === 'Bruno').clientes, ['Maria']);
  assert.deepEqual(p.erros, []);
  await p.ctx.close();
});

test('Administrativo não abre o lucro; celular 320 px sem rolar para o lado', async () => {
  const a = await abrirPainel(ADM);
  await A.pausa(3000);
  await a.page.evaluate(() => lpcAbrirLucro());
  assert.equal(await a.page.$('#modal-srv .lpc-lista'), null, 'Administrativo não vê o lucro por cliente');
  await a.ctx.close();
  const p = await abrirPainel(DIR, 320);
  await p.page.waitForFunction(() => typeof FIN_CARREGADO !== 'undefined' && FIN_CARREGADO, null, { timeout: 60000 });
  await p.page.evaluate(() => lpcAbrirLucro());
  await p.page.waitForTimeout(400); await p.page.click('#modal-srv .lpc-linha >> text=Ronaldo');
  const larg = await p.page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(larg <= 321, 'rola para o lado: ' + larg);
  await foto(p.page, '8-celular-320');
  assert.deepEqual(p.erros, []);
  await p.ctx.close();
});
