/**
 * FORJA Service Worker - v29.2.1 PWA cache
 *
 * Estratégia:
 * - Cache-first: HTML, CSS/JS da página, fontes do Google, Chart.js de CDN
 *   (sobrevive offline; invalida por versão no HTML)
 * - Network-only: chamadas ao Apps Script (sempre fresco, nunca servir data antiga)
 * - Fallback: página offline se o shell estiver cacheado
 *
 * v28.9.1: BUGFIX - manifest.json volta a ser arquivo separado (a v28.9.0
 * tinha inlinado ele no HTML via <script type="application/manifest+json">,
 * mas essa tecnica nao e reconhecida pelo Chrome/Android para fins de
 * instalabilidade - o banner "instalar app" parava de aparecer).
 * v28.9.2: RECONFIGURAR URL agora exige chave admin (mudanca so no HTML,
 * bump de versao aqui so pra invalidar o cache antigo do shell).
 * v28.9.3: manifest.json ganhou icone 512x512 (Chrome Android e mais
 * rigoroso que o desktop pra liberar o banner de instalacao).
 * v28.9.4: BUGFIX CRITICO - este arquivo apontava pro nome de arquivo
 * versionado (forja28.9.X.html), que nao existe no servidor. O arquivo
 * real la e sempre "forja.html" (nome fixo). Corrigido - isso causava
 * 404 ao abrir o app pela tela inicial apos instalar.
 * v28.9.5: BUGFIX no HTML (mapa muscular/recuperacao usava parser de data
 * errado pra datas BR digitadas a mao) - bump aqui so pra invalidar o
 * cache antigo do shell.
 * v28.9.6: BUGFIX no HTML (dataLocalIso - raiz do bug de data BR, cobre
 * tambem data digitada na coluna timestamp, nao so data_treino) - bump
 * aqui so pra invalidar o cache antigo do shell.
 * v29.0.0: REDESIGN VISUAL COMPLETO no HTML (tema claro, accent brasa,
 * home nova com cena da forja) + manifest com theme/background claros e
 * icones novos. Bump aqui pra invalidar o shell antigo. Obs: no PWA ja
 * instalado no Android, theme_color/icone podem exigir reinstalar o app
 * (cache de manifest do Chrome).
 * v29.1.0: aliases de exercicio na EVOLUCAO (aba "exercicios" da planilha
 * unifica dropdown/grafico/meta; requer backend v3.6) - bump aqui so pra
 * invalidar o cache antigo do shell.
 * v29.2.0: FEED MOTIVACIONAL na tela de login (cards publicos de quem
 * treinou - streak, campeao do mes, marca semanal; requer backend v3.7
 * com a action feedMotivacional) - bump aqui so pra invalidar o cache
 * antigo do shell. A chamada da action e ao Apps Script, portanto ja e
 * network-only como as demais (nunca cacheada aqui).
 * v29.2.1: TREINAR ganhou a opcao ADICIONAR na trava de sessao existente
 * (mudanca so no HTML) - bump aqui so pra invalidar o cache antigo do shell.
 * v29.3.0: PERFORMANCE no HTML (login em 1 chamada via action "login" do
 * backend v3.8 + TTL 30s anti-double-fetch + stale-while-revalidate do
 * dashboard do aluno em localStorage) - bump aqui so pra invalidar o cache
 * antigo do shell. As chamadas novas continuam sendo ao Apps Script
 * (network-only aqui, nada muda neste arquivo alem da versao).
 * v30.7.0: BUMP DE VERSAO. As tres mudancas sao no HTML e no backend, nada
 * neste arquivo alem da versao: (1) detector de divergencia - a sugestao de
 * carga continua aparecendo, mas avisa citando a regra do plano que ela
 * contraria; (2) delete de registro por pk (o delete por timestamp apagava a
 * sessao inteira do mesmo instante); (3) codigo de login alfanumerico.
 * A PARTIR DAQUI o bump deste arquivo e conferido por script: o gate
 * forja/_pecas_v30/verificar_release.py reprova o deploy se CACHE_VERSION
 * divergir do FORJA_VERSION do HTML - que e a causa historica de "o celular
 * ficou preso na versao velha".
 * v30.6.0: A ENTRADA DO CDNJS SAIU DO ASSETS. O Chart.js nao existe mais
 * no app - o grafico da EVOLUCAO virou SVG gerado pelo proprio HTML
 * (evoSvgUnico/evoSvgComparar). Com isso morreu tambem o estado "grafico
 * indisponivel offline". Nao repor esta entrada sem repor a lib.
 * v29.4.0 (historico, ver acima o que mudou): PERFORMANCE 2 + BUGFIX neste
 * arquivo. (1) O HTML tirou o Chart.js do <head> e passou a carregar sob
 * demanda na EVOLUCAO, e a entrada do cdnjs ficava em ASSETS pro precache
 * fazer esse load ser instantaneo e funcionar offline. (2) BUGFIX: os catches do fetch handler
 * devolviam ./forja.html pra QUALQUER request que falhasse - um script ou
 * chamada de API offline recebia HTML com status 200 (onerror nao dispara,
 * erro silencioso). Agora so requests de NAVEGACAO caem pro shell; todo o
 * resto recebe 503, que o app trata como erro de verdade.
 * v29.4.1: PERFORMANCE 3 no HTML (ping do rodape atrasado ~2.5s pra nao
 * competir com o feedMotivacional no boot - medido ao vivo que chamadas
 * concorrentes ao Apps Script se atravessam) - bump aqui so pra invalidar
 * o cache antigo do shell. Nada muda neste arquivo alem da versao.
 * v29.5.0: BACKEND MIGRADO PARA SUPABASE. A regra network-only de API
 * agora cobre o host *.supabase.co (alem do script.google.com antigo,
 * mantido por seguranca durante a transicao) - chamadas de API nunca
 * passam pelo cache. Nota: a API nova e toda via POST, que o Cache API
 * nem aceita (cache.put de POST lanca TypeError); a regra evita o request
 * de sequer entrar no ramo cache-first.
 * v29.6.0: PROGRESSAO DE CARGA no HTML (sugestao automatica de carga no
 * TREINAR AGORA e no LANCAR SESSAO, a partir do ultimo registro - inspirado
 * nas progression rules do wger). Frontend-only; bump aqui so pra invalidar
 * o cache antigo do shell.
 * v29.7.0: BANCO DE EXERCICIOS RICO no HTML (ficha do exercicio com
 * musculos/instrucoes/imagem do wger.de + mapa muscular data-driven; requer
 * as migrations forja_exercicios_ricos_* no Supabase, ja aplicadas). As
 * imagens de wger.de caem no ramo cache-first generico deste arquivo — apos
 * a 1a visualizacao ficam disponiveis offline, de graca. Bump pra invalidar
 * o shell antigo.
 * v29.8.0: CARDIO como modalidade a parte no HTML (botao/modal de cardio,
 * cardio excluido das metricas de forca, dias azuis no calendario; requer a
 * migration forja_feed_exclui_cardio no Supabase, ja aplicada). Frontend +
 * feed; bump pra invalidar o shell antigo.
 * v29.8.1: FICHA DO EXERCICIO embutida no TREINAR AGORA (bloco COMO FAZER
 * com ilustracao/musculos/instrucoes sempre visivel). So HTML; as imagens
 * ja eram cache-first aqui. Bump pra invalidar o shell antigo.
 * v29.8.2: +11 imagens de ficha (50/55 com foto; hack squat = foto do usuario)
 * + credito wger so quando ha wger_id. Imagens self-hosted (cache-first aqui);
 * bump pra invalidar o shell antigo.
 * v29.8.3: manual.html novo (guia de uso do app, fora do forja.html) +
 * link discreto pra ele na tela de login e no rodape do painel do aluno.
 * manual.html entra em ASSETS pra abrir offline tambem. Bump pra invalidar
 * o shell antigo.
 * v30.7.1: BUGFIX no HTML (mapa de calor de frequencia nunca pintava dia
 * nenhum - especificidade CSS, ".frq-pack button" vencia as classes de cor
 * do calendario). Frontend-only; bump aqui so pra invalidar o cache antigo
 * do shell.
 * v30.9.0: LOGIN no HTML - a sessao do ALUNO agora sobrevive a fechar/reabrir
 * o app (localStorage em vez de sessionStorage; o TRAINER continua so na
 * sessao, de proposito) e o app pede ao Chrome/Android pra salvar o PIN no
 * gerenciador de senhas nativo (Credential Management API). PIN/chave
 * recusados pelo backend agora deslogam com aviso em vez de falhar calado.
 * Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.10.0: REFORCOS DE SEGURANCA achados pelo advisor ao revisar o plano de
 * "Entrar com Google" (backend corrigido direto no Supabase: PIN vazio nao
 * valida mais contra PIN vazio, e a acao publica listarIds foi removida).
 * No HTML, so faltava escapeHtml() em 2 lugares que renderizam nome/id de
 * aluno (card do trainer, status de validar import) pra fechar a mesma
 * classe de bug — nenhum dos dois era explorável hoje, mas iam virar risco
 * real assim que nome passasse a vir de fora (login Google, ainda nao
 * construído). Frontend-only; bump aqui so pra invalidar o cache antigo do
 * shell.
 * v30.10.1: COSMETICO no HTML - as 4 imagens de exercicio novas (gluteo 4
 * apoios, mesa flexora unilateral, graviton, antebraco excentrico) nao
 * estavam em IMG_FAMILIA e caiam em 'foto' (chapa bege); agora usam o mesmo
 * tratamento dos outros desenhos de linha / renders do tema escuro. Bump aqui
 * so pra invalidar o cache antigo do shell (as imagens em si sao runtime
 * cache-first e nao mudam).
 * v30.11.0: SO ESTE ARQUIVO MUDOU (o HTML so subiu a versao). O INSTALL ficou
 * a prova de shell velho: (1) o Pages manda Cache-Control: max-age=600, e
 * cache.add() respeita o cache HTTP — um deploy logo depois do outro gravava o
 * HTML ANTERIOR dentro do shell novo; agora o forja.html e buscado com
 * cache:'reload'. (2) o corpo buscado TEM que declarar o mesmo FORJA_VERSION
 * deste CACHE_VERSION (mesma regex do gate verificar_release.py); se nao
 * bater — borda de CDN atrasada, pagina de login de wifi de academia devolvida
 * com status 200 — o install FALHA e o SW antigo continua servindo, que e o
 * modo de falha benigno. (3) o forja.html e obrigatorio; manual, manifest e CSS
 * das fontes continuam opcionais. (4) './' e 'https://fonts.gstatic.com' sairam
 * do ASSETS: os dois davam 404 em todo install. Activate e fetch NAO mudaram.
 * ROLLBACK: reverter forja.html e sw.js JUNTOS (git revert do commit de deploy);
 * com este install, repetir um CACHE_VERSION ja visto e inofensivo. Preferir
 * roll-forward (versao nova com o conteudo antigo).
 * v30.12.0: VISUAL no HTML (fim dos estouros horizontais: login, EVOLUCAO e painel do
 * trainer; cabecalho do aluno de 141px para 63px; toast no topo sem cobrir SYNC/SAIR; some o
 * botao RECONFIGURAR URL; theme-color escuro). Frontend-only; bump aqui so pra invalidar o
 * cache antigo do shell (o install novo da v30.11.0 ja garante que o shell nao fica velho).
 * v30.12.1: ACABAMENTO no HTML (CSS: nome do aluno em 18px abaixo de 380px, toast com base opaca e
 * largura maxima, breakpoints fracionarios; aria-live no toast). Frontend-only; bump aqui so pra
 * invalidar o cache antigo do shell.
 * v30.15.0: TREINAR com acoes junto aos campos, ficha ampliavel e botoes acessiveis.
 * v30.16.0: IDENTIDADE INSTALADA. Manifest escuro (theme/background #0B0E13), 3 icones PNG em img/ e favicon
 * novo. Nada neste arquivo alem da versao: o bump e o que faz o celular trocar o manifest guardado no cache.
 * v30.17.0: SISTEMA VISUAL 1 no HTML (CSS): botoes com contraste >= 4,5:1, :active/:disabled/foco visivel e abas de 44px.
 * Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.18.0: SISTEMA VISUAL 2 no HTML (CSS/markup): campos com borda de 3:1 e 44px, cards em 2 niveis, alvos de toque de 44px,
 * movimento reduzido de verdade. Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.19.0: TREINAR com peso e series primeiro (regra e sugestao no fim da tela; REGISTRAR SERIE em destaque).
 * Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.20.0: TREINAR volta ao topo ao fechar (a section rola, nao a janela) e a tela inteira mostra fechado/faltei.
 * Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.21.0: TREINAR com REABRIR EXERCICIO (desfaz o FECHEI/FALTEI; apaga o registro do servidor por local_id/pk).
 * Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.22.0: letras cinza mais claras fora da home (escala de texto zinc-300..700 e tokens irmaos; contraste minimo 6:1).
 * Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.23.0: aviso "o FORJA mudou de endereco" (so no github.io; leva o aluno ao Worker da Cloudflare sem perder serie pendente).
 * Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.24.0: correcoes do aviso de endereco (ABRIR nao e mais bloqueado como pop-up, contagem separa pendentes de outro codigo, iPhone/Safari).
 * Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.25.0: TREINAR com veu de tela inteira ao fechar/faltar (verde/vermelho + nome do exercicio); sai o flash que ninguem via.
 * Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.26.0: link para a POLITICA DE PRIVACIDADE (privacidade.html, nova) no login e no rodape do aluno; entra em ASSETS pra abrir offline.
 * ATENCAO: o shell e cache-first — toda edicao futura de privacidade.html exige novo bump de CACHE_VERSION (igual ao manual.html).
 * v30.27.0: ENTRAR COM GOOGLE. O script do Google Identity Services (accounts.google.com) passa DIRETO pela rede (sem respondWith): o
 * cache-first congelaria uma versao velha dele. Politica de privacidade atualizada (contas Google comecam fora do painel publico).
 * v30.27.1: botao do Google sem a moldura branca (color-scheme light no slot). Frontend-only; bump so pra invalidar o cache do shell.
 * v30.28.0: TREINO LIVRE (conta sem plano treina com + EXERCICIO EXTRA); modal de extra fora do #view-treinar; obs do treino com maxlength.
 * Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.29.0: SEGURANCA + ACESSIBILIDADE no HTML. (1) XSS armazenado: 4 pontos renderizavam texto livre vindo do banco sem escapeHtml no painel do
 * trainer (dashboard: ULT dia e id do aluno no onclick; EVOLUCAO: rotulo do cardio e dia da sessao). A sessionStorage do trainer guarda a chave admin.
 * (2) rotulos associados e nomes acessiveis nos campos/botoes de TREINAR, modais e edicao do aluno; contraste do botao SIM (5,38:1).
 * (3) "FORJA Atualizado" so aparece quando havia versao anterior (nao mais na 1a abertura). Frontend-only; bump aqui so pra invalidar o cache antigo do shell.
 * v30.30.0: ABAS DO ALUNO + PLANO EM COLUNAS. O painel era uma rolagem de ~3000px (o plano so comecava em y=1448; PESO/EVOLUCAO/CONSOLE em ~2500). Agora 4 abas
 * fixas no pe da tela (TREINO · EVOLUCAO · CORPO · MAIS), cada bloco num painel (data-pane): so visibilidade, nenhum render mudou de lugar. O botao voltar do
 * Android leva de qualquer aba ao TREINO. Plano do dia em linhas compactas (SERIES/REPS/CARGA/RIR em 4 colunas alinhadas). EVOLUCAO do aluno abre com 12 sessoes
 * (+ CARREGAR MAIS). Seletor de dia dentro do LANCAR SESSAO (a acao foi pra aba MAIS). h1/h2 e marcos (axe sem violacoes). Manual atualizado nos textos.
 * Frontend-only; bump aqui so pra invalidar o cache antigo do shell (manual.html tambem esta em ASSETS).
 * v30.31.0: DIA SUGERIDO + EDITOR DO PLANO NO CELULAR. (1) O dia do TREINO abre no PROXIMO TREINO da rotacao (frcRotacao: "o dia mais atrasado vence", a regra
 * do CONSOLE) em vez de sempre no 1o dia do plano; pilula "PROXIMO: X" e ponto no segmento; a escolha manual vale ate o dado mudar ou o treino terminar.
 * (2) Editor do plano do trainer abaixo de 768px: 1 cartao por exercicio (mesmos inputs/handlers), cabecalho que nao estoura a pagina (486px -> 360px),
 * + EXERCICIO / SALVAR PLANO tambem no fim da lista, + EXERCICIO leva o cursor ao cartao novo. (3) BUGFIX DE DADOS: loadEditAluno nao carregava o meta (ALVO) e o
 * SALVAR PLANO zerava o alvo de TODOS os exercicios do aluno (f_salvar_plano apaga as linhas e reinsere com coalesce(meta,'')). Frontend-only; bump so pra
 * invalidar o cache antigo do shell.
 * v30.31.1: BUGFIX no historico (EVOLUCAO). O CARREGAR MAIS religava os botoes dos cards ja renderizados (2o listener): 1 toque na lixeira de um registro abria
 * 2 confirm() e mandava 2 remocoes, e o CARREGAR MAIS carregava em dobro. A v30.30.0 (aluno abre com 12 sessoes) tornou esse caminho comum. Frontend-only; bump
 * so pra invalidar o cache antigo do shell.
 * v30.32.0: EXPORTAR HISTORICO em EXCEL (.xlsx) e PDF, gerados no proprio app (sem biblioteca). Frontend-only; bump so pra invalidar o cache do shell.
 * v30.33.0: DIA F (plano PPL 6x) no app e no banco; obs do plano mostra so a parte atual (historico atras de um toque, regras velhas nao
 * disparam aviso); card ULTIMO TREINO sem o marcador interno de series; TROCA nao herda mais a carga do exercicio antigo; 'calibrar' nao vira carga.
 * v30.34.0: EDITAR REGISTRO ja feito (lapis no historico, aluno e trainer); banco: f_editar_registro_core + acoes editarRegistroAluno/editarRegistro.
 * v30.35.0: imagens de exercicio (10 novas do wger, 4 delas substituindo imagens erradas com nome -v2); so IMG_FAMILIA.
 * v30.36.0: FOTOS DE EVOLUCAO na aba CORPO (comparacao lado a lado por pose, legenda mes/ano, envio em lote);
 *   banco: tabela fotos + acoes listarFotos/getFoto/salvarFoto/removerFoto (migration 20261202190000_forja_fotos).
 */
const CACHE_VERSION = 'forja-v30.36.0';
const SHELL_CACHE = CACHE_VERSION + '-shell';
const SHELL_URL = './forja.html';
// Opcionais: se falharem, o app continua (so perde o offline desse item).
const ASSETS = [
  './manual.html',
  './privacidade.html',
  './manifest.json',
  'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=DM+Sans:wght@400;500;700&family=JetBrains+Mono:wght@400;600;800&display=swap'
];

// Mesma regex do gate (forja/_pecas_v30/verificar_release.py) e do app
// (`const FORJA_VERSION = '...'` numa linha so no forja.html — nao reformatar).
function versaoDoHtml(corpo) {
  const m = /const FORJA_VERSION\s*=\s*'([^']+)'/.exec(corpo);
  return m ? m[1].trim() : null;
}

async function instalarShell() {
  // So abre o cache DEPOIS de validar: install que falha nao deixa cache vazio.
  const res = await fetch(new Request(SHELL_URL, { cache: 'reload' }));
  if (!res.ok) throw new Error('shell: HTTP ' + res.status);
  const versao = versaoDoHtml(await res.clone().text());
  if (!versao || 'forja-' + versao !== CACHE_VERSION) {
    throw new Error('shell: o forja.html declara ' + versao + ' e este sw e ' + CACHE_VERSION);
  }
  const cache = await caches.open(SHELL_CACHE);
  await cache.put(SHELL_URL, res);
  await Promise.allSettled(ASSETS.map(url => {
    const mesmaOrigem = new URL(url, self.location.href).origin === self.location.origin;
    return cache.add(mesmaOrigem ? new Request(url, { cache: 'reload' }) : url)
      .catch(() => console.log('Skip cache:', url));
  }));
}

self.addEventListener('install', e => {
  e.waitUntil(instalarShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(names => {
      return Promise.all(
        names
          .filter(name => name.startsWith('forja-') && name !== SHELL_CACHE)
          .map(name => caches.delete(name))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const { request } = e;
  const url = new URL(request.url);

  // v30.27.0: Google Identity Services (login com Google): sempre rede, nunca cache. Sem respondWith o navegador trata sozinho.
  if (url.hostname === 'accounts.google.com') return;

  // v29.4.0: fallback pro shell SO em navegacao. Antes, qualquer request que
  // falhasse (script, fetch de API) recebia o forja.html com status 200 -
  // onerror nao disparava e o erro ficava silencioso/indecifravel no app.
  const offlineFallback = () => (request.mode === 'navigate'
    ? caches.match('./forja.html').then(r => r || new Response('Offline', { status: 503 }))
    : Promise.resolve(new Response('Offline', { status: 503 })));

  // API (nao cachear nunca — sempre fresco). v29.5.0: Supabase; o host do
  // Apps Script fica na regra por seguranca durante a transicao.
  if (url.hostname.endsWith('.supabase.co') ||
      url.hostname === 'script.google.com' || url.hostname.includes('script.google')) {
    return e.respondWith(fetch(request).catch(offlineFallback));
  }

  // Tudo o resto: cache-first (fontes, CDN, etc)
  e.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(res => {
      if (!res || res.status !== 200 || res.type === 'error') return res;
      const clone = res.clone();
      caches.open(SHELL_CACHE).then(cache => cache.put(request, clone));
      return res;
    })).catch(offlineFallback)
  );
});
