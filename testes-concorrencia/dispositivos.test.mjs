// =====================================================================
// v165 — todas as telas abrem em iPad, iPhone e computador, uma depois da outra
// (como a pessoa navega), e a página que trava não gira para sempre.
// Navegador real + simulador do Firebase (nada de produção):
//   cd testes-concorrencia && npm install && npm run simulador
// O que é conferido:
//  1. iPad (retrato e paisagem, toque), iPhone 14 e computador: todas as páginas internas
//     dos planos ERP + CRM saem do "Carregando..." e não têm erro de JavaScript nem rolagem para o lado;
//  2. página que trava (o banco não responde): em 15 s recarrega UMA vez sem a cópia offline (o aparelho
//     fica marcado), e na 2ª vez mostra "Tentar de novo" / "Entrar de novo" em vez de girar para sempre;
//  3. com o aparelho marcado, a página abre normalmente (sem a cópia offline).
// =====================================================================
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as A from './ambiente.mjs';

let SRV, BASE, DIR;
const T = 'tdisp';
const PAGINAS = ['index.html', 'meu-negocio.html', 'produtos.html', 'clientes-fornecedores.html', 'vendedores.html', 'funcionarios.html', 'pedidos-venda.html', 'contratos.html', 'estoque.html', 'lancamentos-estoque.html', 'conferencia-estoque.html', 'pedido-compras.html', 'notas-fiscais-entrada.html', 'financeiro.html', 'crm.html', 'tarefas.html', 'configuracoes.html', 'usuarios.html', 'meu-perfil.html', 'central-ajuda.html', 'clientes-fornecedores.html?escala=1'];
const SAFARI_IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const APARELHOS = [
  { nome: 'iPad retrato', viewport: { width: 820, height: 1180 }, ua: SAFARI_IPAD, toque: true },
  { nome: 'iPad paisagem', viewport: { width: 1180, height: 820 }, ua: SAFARI_IPAD, toque: true },
  { nome: 'iPad Pro 12.9 paisagem', viewport: { width: 1366, height: 1024 }, ua: SAFARI_IPAD, toque: true },
  { nome: 'iPhone 14', viewport: { width: 390, height: 844 }, ua: SAFARI_IPHONE, toque: true, mobile: true },
  { nome: 'computador', viewport: { width: 1440, height: 900 } },
];

before(async () => {
  ({ srv: SRV, base: BASE } = await A.subirServidor());
  await A.zerarTudo();
  await A.trocarRegras(A.regrasReais());
  await A.gravar(`tenants/${T}`, { nomeEmpresa: 'Empresa Aparelhos', plano: 'ambos', ativo: true, limiteUsuarios: 50 });
  await A.gravar(`tenants/${T}/dados/eagles_sistema_config_v1`, { valor: { versao: 'generico', pulado: true, puladoEm: new Date().toISOString() } });
  await A.gravar(`tenants/${T}/erp_clientes_fornecedores/c1`, { id: 'c1', nome: 'Cliente Um', fantasia: 'Cliente Um', tipoCadastro: 'cliente', _pos: 1 });
  DIR = await A.criarPessoa(T, 'Diretora Aparelhos', 'Diretor');
});
after(async () => { await A.fecharTudo(); if (SRV) SRV.close(); });

// abre a pessoa já com o aparelho (tamanho, toque e Safari) desde o login
async function abrirNoAparelho(ap, pagina = 'index.html') {
  const p = await A.abrirPessoa(BASE, DIR, { pagina: '__vazio.html' });
  await p.page.close();
  const page = await p.ctx.newPage();
  await page.setViewportSize(ap.viewport);
  // (a identidade do Safari não é imitada: no Chromium ela faz o próprio login do Firebase travar, o que não
  //  acontece no Safari de verdade — o iPhone do Igor abre normalmente. Imitamos o tamanho da tela e o toque.)
  await page.addInitScript(({ toque }) => {
    if (toque) { Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }); window.ontouchstart = null; }
    try { sessionStorage.setItem('eagles_backup_lembrete_visto', '1'); } catch (e) {}
  }, { toque: !!ap.toque });
  const erros = [];
  page.on('pageerror', (e) => erros.push(String(e && e.message || e)));
  await page.goto(BASE + '/' + pagina);
  return { ctx: p.ctx, page, erros };
}
const carregou = (page, ms = 25000) => page.waitForFunction(() => { const el = document.getElementById('auth-loading'); return !el || el.style.display === 'none'; }, null, { timeout: ms });

for (const ap of APARELHOS) {
  test(`${ap.nome}: todas as telas abrem, uma depois da outra, sem erro e sem rolar para o lado`, async () => {
    const p = await abrirNoAparelho(ap);
    const problemas = [];
    for (const pg of PAGINAS) {
      const antes = p.erros.length;
      // como a pessoa navega: troca de página na mesma aba (a página anterior pode ficar guardada na memória)
      await p.page.evaluate((u) => { location.href = u; }, pg);
      await p.page.waitForURL('**/' + pg.split('?')[0] + '*', { timeout: 30000 });
      try { await carregou(p.page); } catch (e) { problemas.push(`${pg}: ficou em "Carregando..."`); continue; }
      await A.pausa(700);
      const larg = await p.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (larg > 1) problemas.push(`${pg}: rola ${larg}px para o lado`);
      if (p.erros.length > antes) problemas.push(`${pg}: erro de JavaScript: ${p.erros.slice(antes).join(' | ').slice(0, 300)}`);
    }
    // a escala abriu pelo atalho
    try { await p.page.waitForSelector('#escc-tela', { timeout: 20000 }); } catch (e) { problemas.push('atalho Escala não abriu a escala'); }
    // voltar (o Safari pode devolver a página guardada) e seguir navegando
    try { await p.page.goBack(); await carregou(p.page, 30000); await p.page.goForward(); await carregou(p.page, 30000); } catch (e) { problemas.push('voltar/avançar ficou em "Carregando..."'); }
    console.log(`# ${ap.nome}: ${problemas.length ? problemas.join(' || ') : 'ok'}`);
    assert.deepEqual(problemas, []);
    await p.ctx.close();
  });
}

test('página que trava: recarrega uma vez sem a cópia offline e depois mostra "Tentar de novo" (não gira para sempre)', async () => {
  const p = await abrirNoAparelho(APARELHOS[0], '__vazio.html');
  // o banco "não responde" (como a cópia offline presa no Safari): os pedidos ao Firestore ficam pendurados
  await p.ctx.route(/google\.firestore\.v1\.Firestore/, () => {});
  let recargas = 0;
  const urls = [];
  p.page.on('framenavigated', (f) => { if (f === p.page.mainFrame()) { urls.push(f.url().replace(BASE, '')); if (/^\/financeiro\.html/.test(f.url().replace(BASE, ''))) recargas++; } });
  await p.page.goto(BASE + '/financeiro.html');
  // 1ª vez: depois de 15 s recarrega sozinha e marca o aparelho
  await A.esperar(() => recargas >= 2, 40000, 500);
  assert.ok(!urls.some((u) => /login\.html/.test(u)), 'não saiu da conta nem foi para o login: ' + urls.join(' → '));
  assert.equal(await p.page.evaluate(() => localStorage.getItem('eagles_sem_cache_local_v1')), '1', 'navegações: ' + urls.join(' → '));
  // 2ª vez: aviso com os botões, sem recarregar de novo
  await p.page.waitForSelector('.auth-travada', { timeout: 40000 });
  assert.match(await p.page.textContent('#auth-loading'), /Está demorando mais que o normal/);
  assert.equal(await p.page.locator('.auth-travada button:has-text("Tentar de novo")').count(), 1);
  assert.equal(await p.page.locator('.auth-travada button:has-text("Entrar de novo")').count(), 1);
  await A.pausa(3000);
  assert.equal(recargas, 2, 'recarregou só uma vez: ' + urls.join(' → '));
  assert.ok(await p.page.evaluate(() => !!firebase.auth().currentUser), 'continua com a conta aberta');
  // o banco volta: "Tentar de novo" abre a página (agora sem a cópia offline)
  await p.ctx.unroute(/google\.firestore\.v1\.Firestore/);
  await p.page.click('.auth-travada button:has-text("Tentar de novo")');
  await carregou(p.page);
  assert.equal(await p.page.evaluate(() => semCacheLocalNoAparelho()), true);
  assert.deepEqual(p.erros, []);
  await p.ctx.close();
});
