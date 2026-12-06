(function () {
  'use strict';

  const reduzido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

  const WHATS_TATTOO = '5562991757945';

  // ---------- Menu mobile ----------
  const btnMenu = $('#btnMenu');
  const menu = $('#menuMobile');
  const alternarMenu = (fechar) => {
    const abrir = fechar ? false : !menu.classList.contains('aberto');
    menu.classList.toggle('aberto', abrir);
    menu.setAttribute('aria-hidden', String(!abrir));
    btnMenu.setAttribute('aria-expanded', String(abrir));
    btnMenu.setAttribute('aria-label', abrir ? 'Fechar menu' : 'Abrir menu');
    document.body.classList.toggle('travado', abrir);
  };
  btnMenu.addEventListener('click', () => alternarMenu());
  $$('a', menu).forEach((a) => a.addEventListener('click', () => alternarMenu(true)));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') alternarMenu(true); });

  // ---------- Medidas da página ----------
  // As medidas (alturas e posições) são lidas todas de uma vez só quando algo
  // muda de tamanho. Durante a rolagem só se lê a posição do scroll.
  // Cada bloco registra: ler() (só lê), escrever() (só altera), depois() (lê posições finais).
  const M = { vh: window.innerHeight, y: 0, max: 0 };
  const medicoes = [];
  const aoRolarLista = [];
  let rolarAgendado = false;
  const rolar = () => {
    rolarAgendado = false;
    M.y = window.scrollY;
    aoRolarLista.forEach((f) => f(M.y));
  };
  const agendarRolar = () => {
    if (!rolarAgendado) { rolarAgendado = true; requestAnimationFrame(rolar); }
  };
  let medido = false;
  const remedir = () => {
    medido = true;
    M.vh = window.innerHeight;
    medicoes.forEach((m) => m.ler && m.ler());
    medicoes.forEach((m) => m.escrever && m.escrever());
    medicoes.forEach((m) => m.depois && m.depois());
    rolar();
  };
  let remedirAgendado = false;
  const agendarRemedir = () => {
    if (remedirAgendado) return;
    remedirAgendado = true;
    requestAnimationFrame(() => { remedirAgendado = false; remedir(); });
  };
  window.addEventListener('scroll', () => { if (medido) agendarRolar(); }, { passive: true });
  window.addEventListener('resize', agendarRemedir, { passive: true });

  // ---------- Barra de progresso, topo que some, botão flutuante ----------
  const barra = $('#barraProgresso');
  const topo = $('#topo');
  const zap = $('.zap');
  let ultimoY = 0;
  medicoes.push({ depois() { M.max = document.documentElement.scrollHeight - M.vh; } });
  aoRolarLista.push((y) => {
    barra.style.transform = `scaleX(${M.max > 0 ? y / M.max : 0})`;
    if (!menu.classList.contains('aberto')) {
      topo.classList.toggle('escondido', y > ultimoY && y > 400);
    }
    ultimoY = y;
    zap.classList.toggle('visivel', y > M.vh * 0.6);
  });

  // =========================================================
  // HERO · vídeo em quadros controlado pela rolagem
  // Descendo, o vídeo avança; subindo, ele volta.
  // O conteúdo entra quando o vídeo passa de 70% e sai se voltar antes disso.
  // =========================================================
  (() => {
    const hero = $('#inicio');
    const canvas = $('#videoHero');
    if (!hero || !canvas) return;
    const ctx = canvas.getContext('2d');
    const total = Number(canvas.dataset.total);
    const pasta = canvas.dataset.pasta;
    const PONTO_REVELA = 0.70;
    const FUNDO = '#0a0a0a';
    const endereco = (i) => `${pasta}/frame_${String(i + 1).padStart(4, '0')}.jpg`;

    // atraso em cascata de cada bloco do conteúdo
    const blocos = [$('.kicker', hero), ...$$('.hero__titulo .linha > span', hero), $('.hero__sub', hero), $('.hero__acoes', hero), $('.hero__numeros', hero)];
    blocos.forEach((el, i) => el && el.style.setProperty('--d', (i * 0.08).toFixed(2) + 's'));

    // quadros: o primeiro já vem do preload; o resto baixa espalhado
    // (de 16 em 16, depois 8, 4, 2, 1) para já dar para rolar enquanto chega
    const quadros = new Array(total);
    const pronto = (i) => quadros[i] && quadros[i].pronto;
    let precisa = true;
    const pedir = (i) => {
      if (quadros[i]) return Promise.resolve();
      const img = new Image();
      img.decoding = 'async';
      quadros[i] = img;
      return new Promise((ok) => {
        img.onload = () => {
          const fim = () => { img.pronto = true; if (Math.abs(i - atual) < 2 || i === 0) precisa = true; ok(); };
          (img.decode ? img.decode() : Promise.resolve()).then(fim, fim);
        };
        img.onerror = () => ok();
        img.src = endereco(i);
      });
    };
    const carregarTudo = () => {
      const ordem = [], visto = new Set();
      [16, 8, 4, 2, 1].forEach((p) => {
        for (let i = 0; i < total; i += p) if (!visto.has(i)) { visto.add(i); ordem.push(i); }
        if (!visto.has(total - 1)) { visto.add(total - 1); ordem.push(total - 1); }
      });
      let k = 0;
      const proximo = () => { if (k < ordem.length) pedir(ordem[k++]).then(proximo); };
      for (let n = 0; n < 6; n++) proximo();
    };
    pedir(0).then(carregarTudo);

    const maisPerto = (i) => {
      for (let d = 0; d < total; d++) {
        if (i - d >= 0 && pronto(i - d)) return quadros[i - d];
        if (i + d < total && pronto(i + d)) return quadros[i + d];
      }
      return null;
    };

    let L = 0, A = 0, heroTopo = 0, heroH = 0;
    let alvo = 0, atual = 0, progresso = 0, raf = null, ultimo = -1, ultimoP = -1;
    const suave = (t) => t * t * (3 - 2 * t);

    // Tela em pé (celular): o vídeo cobre tudo.
    // Tela deitada (PC): o vídeo vertical vira um painel; começa no centro e
    // desliza para a direita enquanto o texto entra pela esquerda.
    const desenhar = (img) => {
      const iw = img.naturalWidth, ih = img.naturalHeight;
      ctx.fillStyle = FUNDO;
      ctx.fillRect(0, 0, L, A);
      if (L / A < 0.9) {
        const s = Math.max(L / iw, A / ih);
        const w = iw * s, h = ih * s;
        ctx.drawImage(img, (L - w) / 2, (A - h) / 2, w, h);
        return;
      }
      const h = A, w = iw * (A / ih);
      const desliza = suave(clamp((progresso - 0.5) / (PONTO_REVELA + 0.08 - 0.5), 0, 1));
      const x = L * (0.5 + 0.2 * desliza) - w / 2;
      ctx.drawImage(img, x, 0, w, h);
      // bordas do painel se dissolvem no preto
      const borda = w * 0.32;
      let g = ctx.createLinearGradient(x, 0, x + borda, 0);
      g.addColorStop(0, FUNDO); g.addColorStop(1, 'rgba(10,10,10,0)');
      ctx.fillStyle = g; ctx.fillRect(x - 1, 0, borda + 1, A);
      g = ctx.createLinearGradient(x + w, 0, x + w - borda, 0);
      g.addColorStop(0, FUNDO); g.addColorStop(1, 'rgba(10,10,10,0)');
      ctx.fillStyle = g; ctx.fillRect(x + w - borda, 0, borda + 1, A);
    };

    const animar = () => {
      raf = null;
      atual += (alvo - atual) * 0.2;
      if (Math.abs(alvo - atual) < 0.01) atual = alvo;
      const i = Math.round(atual);
      if (precisa || i !== ultimo || progresso !== ultimoP) {
        const img = pronto(i) ? quadros[i] : maisPerto(i);
        if (img) { desenhar(img); ultimo = i; ultimoP = progresso; precisa = !pronto(i); }
      }
      if (atual !== alvo || precisa) raf = requestAnimationFrame(animar);
    };
    const agendar = () => { if (raf === null) raf = requestAnimationFrame(animar); };

    medicoes.push({
      ler() { L = canvas.clientWidth; A = canvas.clientHeight; },
      escrever() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(L * dpr); canvas.height = Math.round(A * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingQuality = 'high';
        precisa = true;
      },
      depois() { heroTopo = hero.getBoundingClientRect().top + window.scrollY; heroH = hero.offsetHeight; }
    });
    aoRolarLista.push((y) => {
      progresso = clamp((y - heroTopo) / Math.max(1, heroH - M.vh), 0, 1);
      alvo = progresso * (total - 1);
      hero.classList.toggle('mostrar', reduzido || progresso >= PONTO_REVELA);
      hero.classList.toggle('rolando', progresso > 0.02);
      agendar();
    });
    // pedaços do vídeo que chegam depois também precisam redesenhar
    setInterval(() => { if (precisa) agendar(); }, 150);
  })();

  // =========================================================
  // SOBRE NÓS · tour do estúdio controlado pela rolagem
  // Dois conjuntos de quadros: "d" (PC, faixa do meio recortada na horizontal)
  // e "m" (celular, vídeo em pé inteiro). Só baixa o conjunto da tela em uso,
  // e só quando a seção está chegando. Cada texto entra no seu cenário
  // (data-em = fração da rolagem) e sai de novo se você voltar.
  // =========================================================
  (() => {
    const secao = $('#sobre');
    const canvas = $('#videoSobre');
    if (!secao || !canvas) return;
    const ctx = canvas.getContext('2d');
    const total = Number(canvas.dataset.total);
    const pasta = canvas.dataset.pasta;
    const itens = $$('.sobre-item', secao);
    const baloes = $$('.sobre__textos li', secao);
    const limiares = itens.map((el) => Number(el.dataset.em || 0));
    const deitada = () => window.innerWidth / window.innerHeight >= 0.8;

    let conjunto = deitada() ? 'd' : 'm';
    let quadros = [], geracao = 0, comecou = false;
    let L = 0, A = 0, secTopo = 0, secH = 0;
    let alvo = 0, atual = 0, raf = null, ultimo = -1, precisa = true;

    const endereco = (i) => `${pasta}/${conjunto}/frame_${String(i + 1).padStart(4, '0')}.jpg`;
    const pronto = (i) => quadros[i] && quadros[i].pronto;
    const maisPerto = (i) => {
      for (let d = 0; d < total; d++) {
        if (i - d >= 0 && pronto(i - d)) return quadros[i - d];
        if (i + d < total && pronto(i + d)) return quadros[i + d];
      }
      return null;
    };
    const pedir = (i) => {
      if (quadros[i]) return Promise.resolve();
      const img = new Image();
      img.decoding = 'async';
      quadros[i] = img;
      const g = geracao;
      return new Promise((ok) => {
        img.onload = () => {
          const fim = () => { if (g === geracao) { img.pronto = true; if (Math.abs(i - atual) < 3 || ultimo < 0) { precisa = true; agendar(); } } ok(); };
          (img.decode ? img.decode() : Promise.resolve()).then(fim, fim);
        };
        img.onerror = () => ok();
        img.src = endereco(i);
      });
    };
    const carregarTudo = () => {
      comecou = true;
      const ordem = [], visto = new Set();
      [16, 8, 4, 2, 1].forEach((p) => {
        for (let i = 0; i < total; i += p) if (!visto.has(i)) { visto.add(i); ordem.push(i); }
        if (!visto.has(total - 1)) { visto.add(total - 1); ordem.push(total - 1); }
      });
      const g = geracao;
      let k = 0;
      const proximo = () => { if (g === geracao && k < ordem.length) pedir(ordem[k++]).then(proximo); };
      for (let n = 0; n < 6; n++) proximo();
    };
    if ('IntersectionObserver' in window) {
      const obs = new IntersectionObserver((ents) => {
        if (ents.some((e) => e.isIntersecting)) { obs.disconnect(); carregarTudo(); }
      }, { rootMargin: '150% 0px' });
      obs.observe(secao);
    } else carregarTudo();

    const desenhar = (img) => {
      const s = Math.max(L / img.naturalWidth, A / img.naturalHeight);
      const w = img.naturalWidth * s, h = img.naturalHeight * s;
      ctx.drawImage(img, (L - w) / 2, (A - h) / 2, w, h);
    };
    const animar = () => {
      raf = null;
      atual += (alvo - atual) * 0.2;
      if (Math.abs(alvo - atual) < 0.01) atual = alvo;
      const i = Math.round(atual);
      if (precisa || i !== ultimo) {
        const img = pronto(i) ? quadros[i] : maisPerto(i);
        if (img) { desenhar(img); ultimo = i; precisa = !pronto(i); }
      }
      if (atual !== alvo) raf = requestAnimationFrame(animar);
    };
    const agendar = () => { if (raf === null) raf = requestAnimationFrame(animar); };

    medicoes.push({
      ler() { L = canvas.clientWidth; A = canvas.clientHeight; },
      escrever() {
        const novo = deitada() ? 'd' : 'm';
        if (novo !== conjunto) {           // girou a tela: troca de conjunto
          conjunto = novo; geracao++; quadros = []; ultimo = -1;
          if (comecou) carregarTudo();
        }
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(L * dpr); canvas.height = Math.round(A * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingQuality = 'high';
        precisa = true;
      },
      depois() { secTopo = secao.getBoundingClientRect().top + window.scrollY; secH = secao.offsetHeight; }
    });
    aoRolarLista.push((y) => {
      const p = clamp((y - secTopo) / Math.max(1, secH - M.vh), 0, 1);
      alvo = p * (total - 1);
      itens.forEach((el, i) => el.classList.toggle('on', reduzido || p >= limiares[i]));
      // balão do cenário atual: o último que já apareceu
      const ligados = baloes.filter((b) => b.classList.contains('on'));
      const atualB = ligados[ligados.length - 1] || null;
      baloes.forEach((b) => {
        const era = b.classList.contains('atual');
        b.classList.toggle('atual', b === atualB);
        if ((era && b !== atualB) || !b.classList.contains('on')) b.classList.toggle('aberto', false);
      });
      agendar();
    });

    // balões: inclinam e acendem seguindo o mouse; no celular, toque abre os anteriores
    const mouseFino = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    baloes.forEach((b) => {
      b.insertAdjacentHTML('afterbegin', '<span class="sobre__luz" aria-hidden="true"></span>');
      if (mouseFino && !reduzido) {
        b.addEventListener('pointermove', (e) => {
          if (!b.classList.contains('on')) return;
          const r = b.getBoundingClientRect();
          const x = (e.clientX - r.left) / r.width, yy = (e.clientY - r.top) / r.height;
          b.classList.add('mexendo');
          b.style.setProperty('--ry', ((x - 0.5) * 10).toFixed(2) + 'deg');
          b.style.setProperty('--rx', ((0.5 - yy) * 8).toFixed(2) + 'deg');
          b.style.setProperty('--lx', (x * 100).toFixed(1) + '%');
          b.style.setProperty('--ly', (yy * 100).toFixed(1) + '%');
        });
        b.addEventListener('pointerleave', () => {
          b.classList.toggle('mexendo', false);
          b.style.setProperty('--rx', '0deg');
          b.style.setProperty('--ry', '0deg');
        });
      }
      b.addEventListener('click', (e) => {
        if (e.target.closest('a') || !b.classList.contains('on') || b.classList.contains('atual')) return;
        const abrir = !b.classList.contains('aberto');
        baloes.forEach((o) => o.classList.toggle('aberto', false));
        b.classList.toggle('aberto', abrir);
      });
    });
  })();

  // =========================================================
  // ORÇAMENTO: vídeo da tatuadora desenhando, ligado à rolagem.
  // Até 60% do vídeo só o título aparece; dali em diante o formulário
  // e cada balão vão surgindo um a um conforme a página desce (e somem ao subir).
  // =========================================================
  (() => {
    const secao = $('#orcamento');
    const canvas = $('#videoOrc');
    const palco = $('.orc__palco');
    if (!secao || !canvas || !palco) return;
    const ctx = canvas.getContext('2d');
    const total = Number(canvas.dataset.total);
    const pasta = canvas.dataset.pasta;
    const INICIO = 0.6, FIM = 0.94;
    const estreita = window.matchMedia('(max-width: 1000px)');
    const form = $('#formOrc', secao);
    // ordem de entrada: cartão, progresso, e em cada campo o título e depois os balões
    const fila = [form, $('.orc__progresso', form)];
    $$('fieldset', form).forEach((f) => { fila.push($('legend', f)); $$('.chip, .corpo3d-abrir', f).forEach((c) => fila.push(c)); });
    fila.push($('.orc__preview', form), $('#btnEnviarOrc', form), $('.orc__nota', form));
    const itens = fila.filter(Boolean);
    itens.forEach((el, i) => { el.classList.add('orc-item'); el.dataset.em = (INICIO + (FIM - INICIO) * (i / Math.max(1, itens.length - 1))).toFixed(4); });
    const todos = [$('.cabeca', secao), ...itens].filter(Boolean);
    const limiares = todos.map((el) => Number(el.dataset.em || 0));

    const deitada = () => window.innerWidth / window.innerHeight >= 0.8;
    let conjunto = deitada() ? 'd' : 'm';
    let quadros = [], geracao = 0, comecou = false;
    let L = 0, A = 0, secTopo = 0, secH = 0, palcoH = 0;
    let alvo = 0, atual = 0, raf = null, ultimo = -1, precisa = true, montado = false;
    let minTopo = 0, topoPalco = -1e6, yAntes = window.scrollY;

    const endereco = (i) => `${pasta}/${conjunto}/frame_${String(i + 1).padStart(4, '0')}.jpg`;
    const pronto = (i) => quadros[i] && quadros[i].pronto;
    const maisPerto = (i) => {
      for (let d = 0; d < total; d++) {
        if (i - d >= 0 && pronto(i - d)) return quadros[i - d];
        if (i + d < total && pronto(i + d)) return quadros[i + d];
      }
      return null;
    };
    const pedir = (i) => {
      if (quadros[i]) return Promise.resolve();
      const img = new Image();
      img.decoding = 'async';
      quadros[i] = img;
      const g = geracao;
      return new Promise((ok) => {
        img.onload = () => {
          const fim = () => { if (g === geracao) { img.pronto = true; if (Math.abs(i - atual) < 3 || ultimo < 0) { precisa = true; agendar(); } } ok(); };
          (img.decode ? img.decode() : Promise.resolve()).then(fim, fim);
        };
        img.onerror = () => ok();
        img.src = endereco(i);
      });
    };
    const carregarTudo = () => {
      comecou = true;
      const ordem = [], visto = new Set();
      [16, 8, 4, 2, 1].forEach((p) => {
        for (let i = 0; i < total; i += p) if (!visto.has(i)) { visto.add(i); ordem.push(i); }
        if (!visto.has(total - 1)) { visto.add(total - 1); ordem.push(total - 1); }
      });
      const g = geracao;
      let k = 0;
      const proximo = () => { if (g === geracao && k < ordem.length) pedir(ordem[k++]).then(proximo); };
      for (let n = 0; n < 6; n++) proximo();
    };
    if ('IntersectionObserver' in window) {
      const obs = new IntersectionObserver((ents) => {
        if (ents.some((e) => e.isIntersecting)) { obs.disconnect(); carregarTudo(); }
      }, { rootMargin: '150% 0px' });
      obs.observe(secao);
    } else carregarTudo();

    const desenhar = (img) => {
      const s = Math.max(L / img.naturalWidth, A / img.naturalHeight);
      const w = img.naturalWidth * s, h = img.naturalHeight * s;
      ctx.drawImage(img, (L - w) / 2, (A - h) / 2, w, h);
    };
    const animar = () => {
      raf = null;
      atual += (alvo - atual) * 0.2;
      if (Math.abs(alvo - atual) < 0.01) atual = alvo;
      const i = Math.round(atual);
      if (precisa || i !== ultimo) {
        const img = pronto(i) ? quadros[i] : maisPerto(i);
        if (img) { desenhar(img); ultimo = i; precisa = !pronto(i); }
      }
      if (atual !== alvo) raf = requestAnimationFrame(animar);
    };
    const agendar = () => { if (raf === null) raf = requestAnimationFrame(animar); };

    medicoes.push({
      ler() { L = canvas.clientWidth; A = canvas.clientHeight; palcoH = palco.offsetHeight; },
      escrever() {
        const novo = deitada() ? 'd' : 'm';
        if (novo !== conjunto) {
          conjunto = novo; geracao++; quadros = []; ultimo = -1;
          if (comecou) carregarTudo();
        }
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(L * dpr); canvas.height = Math.round(A * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingQuality = 'high';
        precisa = true;
        // palco mais alto que a tela (celular): descendo, fixa mostrando o fim dele; subindo, volta a mostrar o começo
        minTopo = Math.min(0, M.vh - palcoH);
        topoPalco = clamp(topoPalco, minTopo, 0);
        palco.style.top = topoPalco + 'px';
      },
      depois() { secTopo = secao.getBoundingClientRect().top + window.scrollY; secH = secao.offsetHeight; }
    });
    aoRolarLista.push((y) => {
      const p = clamp((y - secTopo) / Math.max(1, secH - M.vh), 0, 1);
      alvo = p * (total - 1);
      if (minTopo < 0) {
        const novo = clamp(topoPalco - (y - yAntes), minTopo, 0);
        if (novo !== topoPalco) { topoPalco = novo; palco.style.top = novo + 'px'; }
      }
      yAntes = y;
      // depois de montado, o formulário fica inteiro ao voltar a página; só desmonta quando sai pelo topo da seção
      if (p >= FIM) montado = true;
      else if (p <= 0) montado = false;
      todos.forEach((el, i) => el.classList.toggle('on', reduzido || montado || p >= limiares[i]));
      // tela estreita: título e formulário dividem o mesmo lugar; o título sai quando os balões chegam
      if (estreita.matches && !reduzido) todos[0].classList.toggle('on', !montado && p < INICIO - 0.01);
      agendar();
    });
    // botões "Orçar tattoo" e menu: param já com o formulário montado, não no começo do vídeo
    $$('a[href="#orcamento"]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      const destino = secTopo + (FIM + 0.03) * (secH - M.vh);
      window.scrollTo({ top: destino, behavior: reduzido ? 'auto' : 'smooth' });
      if (history.replaceState) history.replaceState(null, '', '#orcamento');
    }));
  })();

  // ---------- Revelar no scroll (vai e volta) ----------
  // Descendo: os elementos surgem com fade e desfoque.
  // Subindo: quando um elemento volta para baixo da tela, some de novo.
  const extrasRevelar = [
    '.estilo', '.estilos__palco', '.sobre__conteudo', '.depo__faixa', '.orc__grid',
    '.rodape__grid > div', '.rodape__base'
  ];
  extrasRevelar.forEach((sel) => {
    $$(sel).forEach((el, i) => {
      if (el.closest('.revelar')) return;
      el.classList.add('revelar');
      el.style.setProperty('--d', (i % 6) * 0.07 + 's');
    });
  });
  $$('.viras .vira').forEach((el, i) => el.style.setProperty('--d', i * 0.08 + 's'));
  $$('.equipe__grid .pessoa').forEach((el, i) => el.style.setProperty('--d', i * 0.1 + 's'));

  // ---------- Artistas: passa o mouse e a grade vira painel ----------
  // As três vão para a esquerda, no meio descem as especialidades e à direita
  // os trabalhos dela. Tirou o mouse da área, a grade volta ao normal.
  (() => {
    const grade = $('.equipe__grid');
    const painel = $('.equipe__detalhe');
    if (!grade || !painel) return;
    const pessoas = $$('.pessoa', grade);
    const detalhes = $$('.detalhe', painel);
    const pc = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1001px)');
    let aberto = -1, emTransicao = false, timer = null;

    pessoas.forEach((p, i) => {
      $('.pessoa__foto', p).style.viewTransitionName = `foto-artista-${i}`;
      // a bio do card também aparece no painel, entre as especialidades e os botões
      const bio = $('.pessoa__info > p:not(.pessoa__cargo)', p);
      const botoes = detalhes[i] && $('.detalhe__botoes', detalhes[i]);
      if (bio && botoes) {
        const copia = document.createElement('p');
        copia.className = 'detalhe__bio';
        copia.textContent = bio.textContent;
        botoes.before(copia);
      }
    });

    // posição real do mouse (o :hover do navegador fica desatualizado logo após a transição)
    let mx = -1, my = -1;
    document.addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; }, { passive: true });
    const mouseNaGrade = () => {
      if (mx < 0) return false;
      const r = grade.getBoundingClientRect();
      return mx >= r.left && mx <= r.right && my >= r.top && my <= r.bottom;
    };
    const comTransicao = (mudar) => {
      if (!document.startViewTransition || reduzido) { mudar(); return; }
      emTransicao = true;
      const t = document.startViewTransition(mudar);
      t.finished.finally(() => {
        emTransicao = false;
        // se o mouse saiu durante a animação, fecha agora
        if (aberto >= 0 && !mouseNaGrade() && !grade.contains(document.activeElement)) fechar();
      });
    };
    const marcar = (i) => {
      aberto = i;
      grade.classList.toggle('aberta', i >= 0);
      pessoas.forEach((p, k) => p.classList.toggle('ativa', k === i));
      detalhes.forEach((d, k) => d.classList.toggle('ativa', k === i));
    };
    const abrir = (i) => {
      clearTimeout(timer);
      if (!pc.matches || aberto === i) return;
      if (aberto < 0) {
        grade.style.minHeight = grade.offsetHeight + 'px';   // mantém a altura: nada pula na página
        comTransicao(() => marcar(i));
      } else marcar(i);
    };
    function fechar() {
      clearTimeout(timer);
      if (aberto < 0) return;
      comTransicao(() => { marcar(-1); grade.style.minHeight = ''; });
    }

    pessoas.forEach((p, i) => {
      p.addEventListener('mouseenter', () => abrir(i));
      p.addEventListener('focusin', () => abrir(i));
    });
    grade.addEventListener('mouseenter', () => clearTimeout(timer));
    grade.addEventListener('mouseleave', () => {
      if (emTransicao) return;
      clearTimeout(timer);
      timer = setTimeout(() => { if (!mouseNaGrade()) fechar(); }, 180);
    });
    grade.addEventListener('focusout', (e) => { if (!grade.contains(e.relatedTarget) && !mouseNaGrade()) fechar(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fechar(); });
    // ----- Celular e tablet: cada card ganha uma gaveta que abre no toque -----
    // O mesmo conteúdo do painel do PC é movido para dentro do card da artista.
    const gavetas = pessoas.map((p, i) => {
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'pessoa__abrir';
      botao.setAttribute('aria-expanded', 'false');
      botao.innerHTML = '<span>Ver trabalhos e especialidades</span><i aria-hidden="true"></i>';
      const gaveta = document.createElement('div');
      gaveta.className = 'pessoa__gaveta';
      gaveta.id = `gaveta-artista-${i}`;
      gaveta.innerHTML = '<div></div>';
      gaveta.inert = true;
      botao.setAttribute('aria-controls', gaveta.id);
      p.append(botao, gaveta);
      return { p, botao, gaveta, miolo: gaveta.firstChild };
    });
    detalhes.forEach((d) => {
      const fotos = $('.detalhe__fotos', d);
      if (fotos) fotos.insertAdjacentHTML('afterend', '<p class="detalhe__deslize" aria-hidden="true">Deslize para ver mais →</p>');
    });
    const expandir = (alvo) => {
      // posição final do card: desconta as gavetas acima dele que vão fechar
      const g0 = gavetas[alvo];
      let encolhe = 0;
      gavetas.forEach((g, k) => { if (k < alvo && g.p.classList.contains('expandida')) encolhe += g.gaveta.offsetHeight; });
      const topoFinal = g0.p.getBoundingClientRect().top + window.scrollY - encolhe - 84;
      gavetas.forEach((g, k) => {
        const abrirEste = k === alvo && !g.p.classList.contains('expandida');
        g.p.classList.toggle('expandida', abrirEste);
        g.botao.setAttribute('aria-expanded', String(abrirEste));
        $('span', g.botao).textContent = abrirEste ? 'Fechar' : 'Ver trabalhos e especialidades';
        g.gaveta.inert = !abrirEste;
        $$('a', g.gaveta).forEach((a) => (abrirEste ? a.removeAttribute('tabindex') : a.setAttribute('tabindex', '-1')));
        if (abrirEste) {
          const fotos = $('.detalhe__fotos', g.gaveta);
          if (fotos) fotos.scrollLeft = 0;
          // leva o card para o topo da tela
          window.scrollTo({ top: topoFinal, behavior: reduzido ? 'auto' : 'smooth' });
        }
      });
    };
    gavetas.forEach((g, i) => {
      g.botao.addEventListener('click', () => expandir(i));
      $('.pessoa__foto', g.p).addEventListener('click', () => { if (!pc.matches) expandir(i); });
    });
    const aplicarModo = () => {
      if (pc.matches) {
        grade.classList.remove('toque');
        gavetas.forEach((g) => { g.p.classList.remove('expandida'); g.gaveta.inert = true; g.botao.setAttribute('aria-expanded', 'false'); });
        detalhes.forEach((d) => { painel.appendChild(d); $$('a', d).forEach((a) => a.setAttribute('tabindex', '-1')); });
      } else {
        marcar(-1); grade.style.minHeight = '';
        grade.classList.add('toque');
        detalhes.forEach((d, i) => gavetas[i] && gavetas[i].miolo.appendChild(d));
      }
    };
    aplicarModo();
    pc.addEventListener('change', aplicarModo);
  })();
  const faqLista = $('.faq__lista.revelar');
  if (faqLista) {
    faqLista.classList.remove('revelar');
    $$('details', faqLista).forEach((d, i) => { d.classList.add('revelar'); d.style.setProperty('--d', i * 0.07 + 's'); });
  }
  const itensRevelar = $$('.revelar');
  if ('IntersectionObserver' in window && !reduzido) {
    const obs = new IntersectionObserver((entradas) => {
      entradas.forEach((e) => {
        const el = e.target;
        if (e.isIntersecting) { el.classList.add('visivel'); return; }
        // saiu da tela: some (fade + desfoque) para o lado por onde saiu
        el.classList.remove('visivel');
        el.classList.toggle('acima', e.boundingClientRect.top < (e.rootBounds ? e.rootBounds.top : 0));
      });
    }, { threshold: 0, rootMargin: '-7% 0px -9% 0px' });
    itensRevelar.forEach((el) => obs.observe(el));
  } else {
    itensRevelar.forEach((el) => el.classList.add('visivel'));
  }

  // ---------- Estilos ----------
  // PC e celular: a lista fica presa na tela e cada trecho da rolagem abre um
  // estilo e fecha o anterior. No PC a foto ao lado troca junto.
  // Clicar no nome de um estilo leva até o trecho dele.
  const estilos = $$('.estilo');
  const palco = $('#palcoEstilos');
  const imgsPalco = $$('img', palco);
  const mouseFino = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 761px)');

  const ativarEstilo = (item) => {
    estilos.forEach((el) => {
      const on = el === item;
      el.classList.toggle('ativo', on);
      $('.estilo__btn', el).setAttribute('aria-expanded', String(on));
    });
    palco.classList.toggle('parado', !item);
    if (item) {
      const i = Number(item.dataset.img);
      imgsPalco.forEach((img, j) => img.classList.toggle('ativo', j === i));
    }
  };
  const blocoEstilos = $('.estilos');
  const TRECHO = 0.55;            // quanto de tela rolar para cada estilo
  const listaEstilos = $('#listaEstilos');
  // fixoH: altura do que fica preso (no PC, a lista ou a foto, a mais alta)
  // topoLista: distância do topo da tela em que a lista prende (vem do CSS)
  let idxRolagem = -2, fixoH = 0, blocoH = 0, blocoTopo = 0, topoLista = 0;

  estilos.forEach((item) => {
    $('.estilo__btn', item).addEventListener('click', () => irParaEstilo(estilos.indexOf(item)));
  });

  medicoes.push({
    ler() {
      fixoH = Math.max(listaEstilos.offsetHeight, palco.offsetHeight);
      topoLista = parseFloat(getComputedStyle(listaEstilos).top) || 0;
    },
    escrever() {
      idxRolagem = -2;
      blocoH = Math.round(fixoH + estilos.length * TRECHO * M.vh);
      blocoEstilos.style.height = blocoH + 'px';
    },
    depois() { blocoTopo = blocoEstilos.getBoundingClientRect().top + window.scrollY; }
  });
  const progressoEstilos = (y) => (topoLista - (blocoTopo - y)) / Math.max(1, blocoH - fixoH);
  aoRolarLista.push((y) => {
    const p = progressoEstilos(y);
    const idx = p < -0.02 ? -1 : clamp(Math.floor(p * estilos.length), 0, estilos.length - 1);
    if (idx === idxRolagem) return;
    idxRolagem = idx;
    ativarEstilo(idx < 0 ? null : estilos[idx]);
  });
  const irParaEstilo = (i) => {
    const alvo = blocoTopo - topoLista + ((i + 0.5) / estilos.length) * (blocoH - fixoH);
    window.scrollTo({ top: alvo, behavior: reduzido ? 'auto' : 'smooth' });
  };
  ativarEstilo(null);
  blocoEstilos.classList.add('modo-rolagem');

  // ---------- Cards que viram ----------
  $$('.vira').forEach((card) => {
    card.addEventListener('click', () => {
      const virado = card.classList.toggle('virado');
      card.setAttribute('aria-pressed', String(virado));
    });
  });

  // ---------- Montador de orçamento ----------
  const escolha = { estilo: '', local: '', tamanho: '', piercing: '' };
  const ondePiercing = { 'Orelha': 'na orelha', 'Nariz': 'no nariz', 'Lábio': 'no lábio', 'Umbigo': 'no umbigo' };
  const textoPiercing = (v) => 'um piercing' + (ondePiercing[v] ? ' ' + ondePiercing[v] : '');
  const preview = $('#previewMsg');
  const btnEnviar = $('#btnEnviarOrc');
  const montarMensagem = () => {
    let msg = 'Olá, TattooDoll! Quero orçar uma tattoo';
    if (escolha.estilo) msg += escolha.estilo === 'Ainda não sei' ? ' (ainda não sei o estilo)' : ` no estilo ${escolha.estilo.toLowerCase()}`;
    if (escolha.local) msg += ` ${escolha.local}`; // o local já vem pronto com "no/na" (balões ou corpo 3D)
    msg += '.';
    if (escolha.tamanho) {
      const m = escolha.tamanho.match(/^(\S+) \((.+)\)$/);
      msg += m ? ` Tamanho: ${m[1].toLowerCase()} (${m[2]}).` : ` Tamanho: ${escolha.tamanho.toLowerCase()}.`;
    }
    // campo opcional: só acrescenta uma frase no fim
    if (escolha.piercing) msg += ` Também quero fazer ${textoPiercing(escolha.piercing)}.`;
    return msg;
  };
  const atualizarOrc = (novo = '') => {
    const msg = montarMensagem();
    btnEnviar.href = `https://wa.me/${WHATS_TATTOO}?text=` + encodeURIComponent(msg);
    // destaca no texto o que a pessoa escolheu
    const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const termos = Object.entries(escolha).filter(([, v]) => v).map(([campo, v]) => {
      let t;
      if (campo === 'piercing') t = textoPiercing(v);
      else if (v === 'Ainda não sei') t = 'ainda não sei o estilo';
      else {
        const m = v.match(/^(\S+) \((.+)\)$/);
        t = m ? `${m[1].toLowerCase()} (${m[2]})` : v.toLowerCase();
      }
      return { t, novo: novo !== '' && v === novo };
    });
    let html = esc(msg);
    termos.forEach(({ t, novo: eNovo }) => {
      const alvo = esc(t);
      html = html.replace(alvo, `<mark${eNovo ? ' class="novo"' : ''}>${alvo}</mark>`);
    });
    preview.innerHTML = html;
    // progresso (o piercing é opcional e não conta nos 3 passos)
    const feitos = ['estilo', 'local', 'tamanho'].filter((c) => escolha[c]).length;
    const barra = $('#orcBarra');
    const passo = $('#orcPasso');
    if (barra) barra.style.transform = `scaleX(${feitos / 3})`;
    if (passo) {
      passo.innerHTML = feitos === 3 ? 'Pronto! É só enviar' : `<b>${feitos}</b> de 3 escolhidos`;
      const b = $('b', passo);
      if (b && novo) { b.classList.remove('pulou'); void b.offsetWidth; b.classList.add('pulou'); }
    }
    $('#formOrc').classList.toggle('completo', feitos === 3);
  };
  const semMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tirar = (el) => el.parentNode && el.parentNode.removeChild(el);
  const soltarFaiscas = (grupo, x, y) => {
    if (semMovimento) return;
    const g = grupo.getBoundingClientRect();
    for (let i = 0; i < 10; i++) {
      const f = document.createElement('span');
      f.className = 'faisca';
      const ang = (Math.PI * 2 * i) / 10 + Math.random() * 0.5;
      const dist = 26 + Math.random() * 30;
      f.style.left = x - g.left + 'px';
      f.style.top = y - g.top + 'px';
      f.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
      f.style.setProperty('--dy', Math.sin(ang) * dist + 'px');
      grupo.appendChild(f);
      f.addEventListener('animationend', () => tirar(f));
    }
  };
  const onda = (chip, x, y) => {
    if (semMovimento) return;
    const r = chip.getBoundingClientRect();
    const i = document.createElement('i');
    i.style.left = x - r.left + 'px';
    i.style.top = y - r.top + 'px';
    i.style.setProperty('--s', Math.ceil((Math.hypot(r.width, r.height) * 2) / 10));
    $('.chip__onda', chip).appendChild(i);
    i.addEventListener('animationend', () => tirar(i));
  };
  // ---------- Corpo 3D (abre numa janela; o código só baixa quando a pessoa clica) ----------
  const btnCorpo = $('#abrirCorpo3d');
  let locais3D = [];
  const textoBtnCorpo = () => {
    const t = btnCorpo && $('.corpo3d-abrir__txt', btnCorpo);
    if (!t) return;
    t.textContent = locais3D.length
      ? (locais3D.length === 1 ? locais3D[0] : `${locais3D.length} locais no corpo`) + ' · editar'
      : 'Marcar no corpo 3D';
    btnCorpo.classList.toggle('marcado', locais3D.length > 0);
  };
  function limparCorpo3D() {
    if (!locais3D.length) return;
    locais3D = [];
    textoBtnCorpo();
  }
  if (btnCorpo) {
    const scriptMain = document.querySelector('script[src*="main.js"]');
    const urlCorpo = new URL('corpo3d.js', scriptMain ? scriptMain.src : location.href).href;
    btnCorpo.addEventListener('click', () => {
      btnCorpo.classList.add('carregando');
      import(urlCorpo).then(({ abrirCorpo3D, fraseLocais }) => {
        btnCorpo.classList.remove('carregando');
        abrirCorpo3D({
          selecionados: locais3D,
          aoConfirmar: (lista) => {
            const grupo = btnCorpo.closest('.chips');
            $$('.chip', grupo).forEach((c) => c.setAttribute('aria-pressed', 'false'));
            locaisChips = [];
            locais3D = lista;
            escolha.local = lista.length ? fraseLocais(lista) : '';
            grupo.classList.toggle('tem-escolha', lista.length > 0);
            grupo.closest('fieldset').classList.toggle('feito', lista.length > 0);
            textoBtnCorpo();
            atualizarOrc(escolha.local);
          },
        });
      }).catch(() => {
        // sem internet ou navegador antigo: as opções em balão continuam funcionando
        btnCorpo.classList.remove('carregando');
        btnCorpo.classList.add('falhou');
        $('.corpo3d-abrir__txt', btnCorpo).textContent = 'Corpo 3D indisponível, use as opções';
      });
    });
  }

  // locais pelos balões: dá para marcar vários; viram uma frase só ("no braço, na perna e nas costas")
  const ARTIGO_LOCAL = { 'Braço': 'no', 'Antebraço': 'no', 'Perna': 'na', 'Costas': 'nas', 'Costela': 'na', 'Mão': 'na' };
  const fraseChips = (lista) => {
    const partes = lista.map((v) => (ARTIGO_LOCAL[v] ? `${ARTIGO_LOCAL[v]} ${v.toLowerCase()}` : 'em outro local'));
    return partes.length > 1 ? partes.slice(0, -1).join(', ') + ' e ' + partes[partes.length - 1] : partes[0] || '';
  };
  let locaisChips = [];

  const marcaSvg ='<span class="chip__marca" aria-hidden="true"><svg viewBox="0 0 10 10"><path class="mais" d="M5 0v10M0 5h10"/><path class="certo" d="M0.5 5.3l3 3L9.5 1.8"/></svg></span>';
  let ordem = 0;
  $$('.chips').forEach((grupo) => {
    const campo = grupo.dataset.campo;
    const chips = $$('.chip', grupo);
    chips.forEach((chip) => {
      const valor = chip.textContent.trim();
      chip.setAttribute('aria-pressed', 'false');
      chip.insertAdjacentHTML('afterbegin', marcaSvg);
      chip.insertAdjacentHTML('beforeend', '<span class="chip__onda" aria-hidden="true"></span>');
      chip.style.setProperty('--i', ordem++);
      chip.addEventListener('click', (e) => {
        const jaAtivo = chip.getAttribute('aria-pressed') === 'true';
        if (campo === 'local') {
          // vários de uma vez: cada clique liga ou desliga só esse balão
          if (locais3D.length) { limparCorpo3D(); locaisChips = []; }
          locaisChips = jaAtivo ? locaisChips.filter((v) => v !== valor) : [...locaisChips, valor];
          chip.setAttribute('aria-pressed', String(!jaAtivo));
          escolha.local = fraseChips(locaisChips);
        } else {
          chips.forEach((c) => c.setAttribute('aria-pressed', 'false'));
          chip.setAttribute('aria-pressed', String(!jaAtivo));
          escolha[campo] = jaAtivo ? '' : valor;
        }
        const temAlgo = Boolean(escolha[campo]);
        grupo.classList.toggle('tem-escolha', temAlgo);
        grupo.closest('fieldset').classList.toggle('feito', temAlgo);
        const r = chip.getBoundingClientRect();
        const x = e.clientX || r.left + r.width / 2;
        const y = e.clientY || r.top + r.height / 2;
        onda(chip, x, y);
        if (!jaAtivo) {
          soltarFaiscas(grupo, x, y);
          if (!semMovimento) chip.animate(
            [{ transform: 'scale(.9)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }],
            { duration: 420, easing: 'cubic-bezier(.34,1.6,.64,1)' }
          );
        }
        atualizarOrc(jaAtivo ? '' : escolha[campo]);
      });
    });
  });
  atualizarOrc();

  // ---------- Aberto agora (horário de Brasília) ----------
  // Terça a sábado, 13h30 às 18h30. Domingo e segunda fechado.
  const status = $('#statusAberto');
  if (status) {
    const partes = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false
    }).formatToParts(new Date());
    const pegar = (t) => partes.find((p) => p.type === t).value;
    const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(pegar('weekday'));
    const minutos = (Number(pegar('hour')) % 24) * 60 + Number(pegar('minute'));
    const diaUtil = dia >= 2 && dia <= 6;
    const aberto = diaUtil && minutos >= 13 * 60 + 30 && minutos < 18 * 60 + 30;
    const texto = $('span:last-child', status);
    if (aberto) {
      texto.textContent = 'Aberto agora · fecha às 18h30';
    } else {
      status.classList.add('fechado');
      texto.textContent = 'Fechado agora · mande mensagem mesmo assim';
    }
    const linhas = $$('.horarios li');
    const linhaHoje = diaUtil ? 0 : 1;
    if (linhas[linhaHoje]) linhas[linhaHoje].classList.add('hoje');
  }

  // ---------- Link ativo no menu ----------
  const links = $$('.topo__nav a');
  const secoes = links.map((a) => $(a.getAttribute('href'))).filter(Boolean);
  if (secoes.length) {
    const obsNav = new IntersectionObserver((entradas) => {
      entradas.forEach((e) => {
        if (e.isIntersecting) links.forEach((a) => a.classList.toggle('atual', a.getAttribute('href') === '#' + e.target.id));
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    secoes.forEach((s) => obsNav.observe(s));
  }

  // ---------- Botões magnéticos ----------
  if (mouseFino.matches && !reduzido) {
    $$('.botao--magnetico').forEach((b) => {
      b.addEventListener('mousemove', (e) => {
        const r = b.getBoundingClientRect();
        const x = (e.clientX - r.left - r.width / 2) * 0.25;
        const y = (e.clientY - r.top - r.height / 2) * 0.35;
        b.style.transform = `translate(${x}px, ${y}px)`;
      });
      b.addEventListener('mouseleave', () => { b.style.transform = ''; });
    });
  }

  // ---------- Avaliações: duplica os cards para a faixa rolar sem emenda ----------
  // (cada fileira tem avaliações diferentes; a cópia só entra no fim, fora da tela)
  const trilhas = $$('.depo__trilha');
  if (trilhas.length) {
    trilhas.forEach((t) => {
      $$('.depo__card', t).forEach((card) => {
        const copia = card.cloneNode(true);
        copia.setAttribute('aria-hidden', 'true');
        t.appendChild(copia);
      });
    });
  }
  // ---------- Números sobem de 1 até o valor quando aparecem (e recomeçam ao sair) ----------
  (() => {
    const numeros = $$('[data-conta]');
    if (!numeros.length || !('IntersectionObserver' in window) || reduzido) return;

    // só conta quando o número está de fato visível (o hero e os balões do "Sobre" entram depois)
    const liberado = (el) => {
      const hero = el.closest('.hero');
      if (hero && !hero.classList.contains('mostrar')) return false;
      const balao = el.closest('.sobre-item');
      if (balao && !balao.classList.contains('on')) return false;
      return true;
    };

    const estado = numeros.map((el) => {
      const txt = el.dataset.conta;
      const casas = (txt.split(',')[1] || '').length;
      const final = Number(txt.replace(',', '.'));
      el.style.fontVariantNumeric = 'tabular-nums';
      return { el, final, casas, naTela: false, contou: false, raf: 0 };
    });
    const escreve = (s, v) => { s.el.textContent = v.toFixed(s.casas).replace('.', ','); };
    estado.forEach((s) => escreve(s, 1));

    const conta = (s) => {
      s.contou = true;
      cancelAnimationFrame(s.raf);
      const dur = s.final > 50 ? 1800 : 1300;
      const inicio = performance.now();
      const passo = (agora) => {
        const t = Math.min(1, (agora - inicio) / dur);
        const e = 1 - Math.pow(1 - t, 3);
        const v = 1 + (s.final - 1) * e;
        escreve(s, s.casas ? Math.round(v * 10 ** s.casas) / 10 ** s.casas : Math.round(v));
        if (t < 1) s.raf = requestAnimationFrame(passo);
      };
      s.raf = requestAnimationFrame(passo);
    };
    const zera = (s) => { s.contou = false; cancelAnimationFrame(s.raf); escreve(s, 1); };

    const confere = () => {
      estado.forEach((s) => {
        const pode = s.naTela && liberado(s.el);
        if (pode && !s.contou) conta(s);
        else if (!pode && s.contou) zera(s);
      });
    };

    const obs = new IntersectionObserver((ents) => {
      ents.forEach((e) => {
        const s = estado.find((x) => x.el === e.target);
        if (s) s.naTela = e.isIntersecting;
      });
      confere();
    }, { threshold: 0.6 });
    estado.forEach((s) => obs.observe(s.el));

    // o hero e os balões mudam de classe com a rolagem: confere de novo quando isso acontece
    const mudou = new MutationObserver(confere);
    $$('.hero, .sobre-item').forEach((el) => mudou.observe(el, { attributes: true, attributeFilter: ['class'] }));
  })();

  // ---------- Partículas subindo pela página ----------
  (() => {
    const tela = $('.particulas');
    if (!tela || reduzido) return;
    const ctx = tela.getContext('2d');
    let L = 0, A = 0, dpr = 1, lista = [], ultimoY = window.scrollY, empurra = 0, raf = 0;

    const nova = (embaixo) => ({
      x: Math.random() * L,
      y: embaixo ? A + Math.random() * 40 : Math.random() * A,
      r: 0.9 + Math.random() * 2.2,
      vy: 0.25 + Math.random() * 0.7,
      fase: Math.random() * Math.PI * 2,
      onda: 0.3 + Math.random() * 0.8,
      vida: 0.55 + Math.random() * 0.45,
      cor: Math.random() < 0.7 ? '230,57,38' : '255,150,70',
    });

    const ajusta = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      L = window.innerWidth; A = window.innerHeight;
      tela.width = L * dpr; tela.height = A * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const qtd = L < 760 ? 10 : 20;
      while (lista.length < qtd) lista.push(nova(false));
      lista.length = qtd;
    };

    const quadro = (agora) => {
      // rolar a página dá um leve empurrão nas brasas
      const y = window.scrollY;
      empurra += (clamp(y - ultimoY, -60, 60) * 0.08 - empurra) * 0.1;
      ultimoY = y;

      ctx.clearRect(0, 0, L, A);
      for (const p of lista) {
        p.y -= p.vy + Math.max(0, empurra);
        p.x += Math.sin(agora / 1000 * p.onda + p.fase) * 0.3;
        if (p.y < -10) Object.assign(p, nova(true));
        // some suavemente perto do topo e pisca de leve
        const topo = clamp(p.y / (A * 0.35), 0, 1);
        const brilho = p.vida * topo * (0.7 + 0.3 * Math.sin(agora / 300 + p.fase));
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4);
        g.addColorStop(0.25, `rgba(${p.cor},${brilho * 0.6})`);
        g.addColorStop(0, `rgba(${p.cor},${brilho})`);
        g.addColorStop(1, `rgba(${p.cor},0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 4, 0, Math.PI * 2); ctx.fill();
      }
      raf = requestAnimationFrame(quadro);
    };

    ajusta();
    window.addEventListener('resize', ajusta);
    raf = requestAnimationFrame(quadro);
    // pausa quando a aba não está visível
    document.addEventListener('visibilitychange', () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) { ultimoY = window.scrollY; raf = requestAnimationFrame(quadro); }
    });
  })();

  // ---------- Ponteiro personalizado e luz ----------
  const cursor = $('.cursor');
  const mousePC = window.matchMedia('(hover: hover) and (pointer: fine)');
  if (cursor && mousePC.matches && !reduzido) {
    document.documentElement.classList.add('cursor-ativo');
    let mx = -100, my = -100, ax = -100, ay = -100, rafCursor = null;
    const luz = $('.luz');
    document.documentElement.classList.add('luz-ativa');
    const alvoIlumina = '.pessoa, .depo__card, .vira__frente, .orc__form, .estilos__palco, .estilo, .faq details, .botao, .chip, .rodape__grid > div';
    $$(alvoIlumina).forEach((el) => el.classList.add('iluminavel'));
    let iluminado = null;
    const seguir = () => {
      ax += (mx - ax) * 0.18;
      ay += (my - ay) * 0.18;
      cursor.style.setProperty('--x', ax + 'px');
      cursor.style.setProperty('--y', ay + 'px');
      luz.style.setProperty('--lx', ax + 'px');
      luz.style.setProperty('--ly', ay + 'px');
      rafCursor = Math.abs(mx - ax) + Math.abs(my - ay) > 0.2 ? requestAnimationFrame(seguir) : null;
    };
    const textoCursor = $('.cursor__texto', cursor);
    const alvoLink = 'a, button, summary, .chip, label, .estilo, .pessoa, .depo__card, .sobre__textos li, .vira';
    const alvoFoto = '.estilos__palco, .pessoa__foto, .estilo__det img';
    const alvoTexto = 'input, textarea, select';

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      mx = e.clientX; my = e.clientY;
      cursor.style.setProperty('--px', mx + 'px');
      cursor.style.setProperty('--py', my + 'px');
      cursor.classList.remove('fora');
      const el = e.target;
      const foto = el.closest && el.closest(alvoFoto);
      cursor.classList.toggle('foto', !!foto);
      cursor.classList.toggle('link', !foto && !!(el.closest && el.closest(alvoLink)));
      cursor.classList.toggle('texto', !!(el.closest && el.closest(alvoTexto)));
      if (foto) textoCursor.textContent = 'ver';
      const bloco = el.closest && el.closest('.iluminavel');
      if (bloco !== iluminado) {
        if (iluminado) iluminado.classList.remove('iluminado');
        iluminado = bloco;
        if (bloco) bloco.classList.add('iluminado');
      }
      if (bloco) {
        const r = bloco.getBoundingClientRect();
        bloco.style.setProperty('--mx', (mx - r.left) + 'px');
        bloco.style.setProperty('--my', (my - r.top) + 'px');
      }
      luz.classList.remove('apagada');
      if (rafCursor === null) rafCursor = requestAnimationFrame(seguir);
    }, { passive: true });
    document.addEventListener('mouseleave', () => {
      cursor.classList.add('fora');
      luz.classList.add('apagada');
      if (iluminado) { iluminado.classList.remove('iluminado'); iluminado = null; }
    });
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      cursor.classList.add('apertando');
      // gota de tinta: um ponto, um anel e alguns respingos
      const criar = (classe, extra) => {
        const g = document.createElement('span');
        g.className = 'gota ' + classe;
        g.style.left = e.clientX + 'px';
        g.style.top = e.clientY + 'px';
        if (extra) extra(g);
        document.body.appendChild(g);
        g.addEventListener('animationend', () => g.remove());
      };
      criar('');
      criar('gota--anel');
      for (let i = 0; i < 5; i++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = 18 + Math.random() * 22;
        criar('gota--respingo', (g) => {
          g.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
          g.style.setProperty('--dy', Math.sin(ang) * dist + 'px');
        });
      }
    });
    window.addEventListener('pointerup', () => cursor.classList.remove('apertando'));
  }

  const ano = $('#ano');
  if (ano) ano.textContent = new Date().getFullYear();

  // Primeira medição logo depois da primeira pintura; mede de novo quando tudo
  // termina de carregar e quando as fontes chegam (mudam a altura dos textos).
  requestAnimationFrame(() => setTimeout(remedir, 0));
  window.addEventListener('load', agendarRemedir);
  if (document.fonts) document.fonts.ready.then(agendarRemedir);
})();
