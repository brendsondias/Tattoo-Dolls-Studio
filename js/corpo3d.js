// =========================================================
// Corpo 3D do orçamento: a pessoa gira o corpo e toca nos locais da tattoo.
// Usa corpos 3D de verdade (Human Base Meshes da Blender Studio, CC0, em assets/corpo3d/),
// e cada vértice sabe qual local do corpo ele é pelo osso do esqueleto.
// Só é carregado quando a pessoa abre o corpo 3D.
// =========================================================
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
// índice espacial (BVH): acha o ponto tocado no corpo em ~1 ms, sem testar todos os triângulos
import { MeshBVH } from 'https://cdn.jsdelivr.net/npm/three-mesh-bvh@0.8.3/build/index.module.js';

// gênero de cada parte, para escrever "direito/direita" e "no/na" certo
const FEMININO = new Set(['Costela', 'Mão', 'Nádega', 'Virilha', 'Coxa', 'Canela', 'Panturrilha', 'Nuca', 'Barriga', 'Lombar', 'Cabeça', 'Clavícula', 'Escápula', 'Coluna']);
const PLURAL = new Set(['Costas', 'Costelas', 'Dedos']);
const artigo = (nome) => {
  const base = nome.split(' ')[0];
  if (PLURAL.has(base)) return base === 'Dedos' ? 'nos' : 'nas';
  return FEMININO.has(base) ? 'na' : 'no';
};

// monta a frase da mensagem: "no braço direito, na coxa esquerda e nas costas"
export const fraseLocais = (lista) => {
  const partes = lista.map((n) => `${artigo(n)} ${n.toLowerCase()}`);
  if (partes.length <= 1) return partes.join('');
  return partes.slice(0, -1).join(', ') + ' e ' + partes[partes.length - 1];
};

let aberto = null; // só existe um corpo 3D por página

export function abrirCorpo3D({ selecionados = [], aoConfirmar } = {}) {
  if (!aberto) aberto = criar();
  aberto.abrir(selecionados, aoConfirmar);
}

function criar() {
  const reduzido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- janela ----------
  const raiz = document.createElement('div');
  raiz.className = 'c3d';
  raiz.setAttribute('role', 'dialog');
  raiz.setAttribute('aria-modal', 'true');
  raiz.setAttribute('aria-labelledby', 'c3dTitulo');
  raiz.innerHTML = `
    <div class="c3d__fundo" data-fechar></div>
    <div class="c3d__caixa">
      <header class="c3d__topo">
        <div>
          <p class="c3d__kicker">Local do corpo</p>
          <h3 id="c3dTitulo">Onde vai ser a <span class="vermelho">tattoo?</span></h3>
        </div>
        <button type="button" class="c3d__x" data-fechar aria-label="Fechar">
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>
        </button>
      </header>
      <div class="c3d__palco">
        <canvas></canvas>
        <div class="c3d__modelo" role="group" aria-label="Tipo de corpo">
          <button type="button" data-acao="modelo" data-modelo="feminino" aria-pressed="true">Feminino</button>
          <button type="button" data-acao="modelo" data-modelo="masculino" aria-pressed="false">Masculino</button>
        </div>
        <p class="c3d__vista" aria-live="polite">Frente</p>
        <div class="c3d__ctrl">
          <button type="button" data-acao="virar">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg>
            Virar
          </button>
          <span class="c3d__zoom">
            <button type="button" data-acao="menos" aria-label="Afastar">−</button>
            <button type="button" data-acao="mais" aria-label="Aproximar">+</button>
          </span>
        </div>
        <span class="c3d__rotulo" aria-hidden="true"></span>
        <p class="c3d__dica">${window.matchMedia("(pointer: coarse)").matches ? "Arraste para girar · pinça para zoom · toque para marcar" : "Arraste para girar · roda do mouse para zoom · clique para marcar"}</p>
        <p class="c3d__status">Carregando o corpo 3D…</p>
      </div>
      <div class="c3d__lado">
        <p class="c3d__rotulo-lista">Locais marcados</p>
        <ul class="c3d__lista"></ul>
        <p class="c3d__vazio">Toque em um ou mais lugares do corpo. Pode marcar mais de um.</p>
        <div class="c3d__acoes">
          <button type="button" class="c3d__limpar" data-acao="limpar">Limpar</button>
          <button type="button" class="botao botao--cheio c3d__ok" data-acao="ok">Usar esses locais</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(raiz);

  const $ = (s) => raiz.querySelector(s);
  const canvas = $('canvas');
  const palco = $('.c3d__palco');
  const rotulo = $('.c3d__rotulo');
  const lista = $('.c3d__lista');
  const vazio = $('.c3d__vazio');
  const btnOk = $('.c3d__ok');
  const status = $('.c3d__status');
  const vista = $('.c3d__vista');

  let selecao = [];
  let callback = null;
  let ultimoFoco = null;

  // ---------- cena ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // a sombra só é refeita quando o corpo gira (a respiração quase não mexe nela)
  renderer.shadowMap.autoUpdate = false;

  const cena = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);

  // luz de estúdio: um ambiente suave refletindo na pele (gerado no próprio navegador, sem baixar imagem)
  const pmrem = new THREE.PMREMGenerator(renderer);
  cena.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  cena.environmentIntensity = 0.2;

  cena.add(new THREE.HemisphereLight(0xfff1e6, 0x24140f, 0.3));
  const chave = new THREE.DirectionalLight(0xfff3e8, 2.7);
  // de lado e de cima, para a luz raspar na pele e mostrar o relevo dos músculos
  chave.position.set(2.4, 4.0, 1.6);
  // a luz principal faz a sombra do corpo no chão
  chave.castShadow = true;
  chave.shadow.mapSize.set(1024, 1024);
  chave.shadow.camera.left = -1.1; chave.shadow.camera.right = 1.1;
  chave.shadow.camera.top = 2.1; chave.shadow.camera.bottom = -0.3;
  chave.shadow.camera.near = 0.5; chave.shadow.camera.far = 8;
  chave.shadow.radius = 5;
  chave.shadow.bias = -0.0004;
  chave.shadow.normalBias = 0.02;
  cena.add(chave);
  const contra = new THREE.DirectionalLight(0xff3b2e, 3.2); // contorno vermelho, a cor do site
  contra.position.set(-2.5, 2, -3);
  cena.add(contra);
  const preenche = new THREE.DirectionalLight(0xffd9c4, 0.6);
  preenche.position.set(-3, 1, 2);
  cena.add(preenche);

  // brilho no chão
  const tex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,59,46,.55)');
    r.addColorStop(1, 'rgba(255,59,46,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const chao = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  chao.rotation.x = -Math.PI / 2;
  chao.position.y = 0.002;
  cena.add(chao);
  // chão invisível que só recebe a sombra
  const sombra = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.ShadowMaterial({ opacity: 0.45 }));
  sombra.rotation.x = -Math.PI / 2;
  sombra.position.y = 0.001;
  sombra.receiveShadow = true;
  cena.add(sombra);

  // ---------- corpo (modelo 3D de verdade, base CC0 da Quaternius) ----------
  // Cada vértice do modelo é ligado a um osso do esqueleto (braço, antebraço, coxa...):
  // é esse osso que diz qual local do corpo foi tocado.
  const corpo = new THREE.Group();
  cena.add(corpo);
  // pele cinza de manequim, fosca (material padrão: bem mais leve que o físico com sheen e verniz)
  const material = new THREE.MeshStandardMaterial({ color: '#acacae', roughness: 0.55, metalness: 0 });
  // destaque desenhado no próprio material: a borda é a linha onde a "margem" do local passa por zero
  const destaque = (sh) => {
    sh.uniforms.corPassa = { value: new THREE.Color('#ff5b43') };
    sh.uniforms.corMarca = { value: new THREE.Color('#d4190f') };
    const VERT = [
      'attribute float marca;', 'attribute float passa;', 'varying float vMarca;', 'varying float vPassa;',
    ].join('\n');
    const FRAG = [
      'uniform vec3 corPassa;', 'uniform vec3 corMarca;', 'varying float vMarca;', 'varying float vPassa;',
      'float borda(float v) { return clamp(v / max(fwidth(v), 1e-5) + 0.5, 0.0, 1.0); }',
    ].join('\n');
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMarca = marca;\nvPassa = passa;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG)
      // o vermelho tinge a pele e a roupa, mantendo o claro e escuro da textura por baixo
      .replace('#include <color_fragment>', '#include <color_fragment>\n' +
        'float luz = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));\n' +
        'diffuseColor.rgb = mix(diffuseColor.rgb, corPassa * (0.5 + 0.9 * luz), borda(vPassa) * 0.9);\n' +
        'diffuseColor.rgb = mix(diffuseColor.rgb, corMarca * (0.55 + 0.9 * luz), borda(vMarca) * 0.92);');
  };
  material.onBeforeCompile = destaque;
  const pecas = []; // a malha do corpo que está na tela
  const pastaModelos = new URL('../assets/corpo3d/', import.meta.url).href;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const modelos = {};
  let tipo = 'feminino';

  // gira um osso em torno de um eixo do mundo (usado para baixar os braços da pose em "T")
  const girarOsso = (osso, eixo, ang) => {
    const pq = new THREE.Quaternion();
    osso.parent.getWorldQuaternion(pq);
    const q = new THREE.Quaternion().setFromAxisAngle(eixo, ang);
    const local = pq.clone().invert().multiply(q).multiply(pq);
    osso.quaternion.premultiply(local);
    osso.updateMatrixWorld(true);
  };

  // "direito/direita" e "esquerdo/esquerda"
  const ld = (direito, fem) => (direito ? (fem ? 'direita' : 'direito') : (fem ? 'esquerda' : 'esquerdo'));
  const nomeLado = (base, direito, extra) => `${base} ${ld(direito, FEMININO.has(base))}${extra ? ` (${extra})` : ''}`;

  // ---------- mapa dos locais ----------
  // Cada local é uma área desenhada sobre o corpo (como um molde de tattoo), não um pedaço de triângulos:
  // braços e pernas usam "onde ao longo do membro" (u) e "de que lado em volta dele" (ângulo);
  // o tronco usa a altura entre quadril e ombro (t) e o ângulo em volta do corpo.
  // Para cada vértice guardamos o quanto ele está dentro de cada local (em metros, mais ou menos):
  // positivo = dentro, negativo = fora. A borda do destaque é onde isso passa por zero, então ela sai lisa.
  const GRAU = Math.PI / 180;
  const faixa = (v, lo, hi, escala) => Math.min(v - lo, hi - v) * escala;
  const difAng = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  const arco = (a, centro, meia, raio) => (meia * GRAU - Math.abs(difAng(a, centro * GRAU))) * raio;

  const mapearLocais = (malha, xDireito) => {
    const ossos = malha.skeleton.bones;
    const geo = malha.geometry;
    const N = geo.attributes.position.count;
    const ji = geo.attributes.skinIndex;
    const jw = geo.attributes.skinWeight;
    const ondeEsta = (nome) => ossos.find((b) => b.name === nome)?.getWorldPosition(new THREE.Vector3());

    // grupos de ossos
    const grupoDe = ossos.map((b) => {
      const n = b.name;
      const s = n.endsWith('_r') ? 'r' : n.endsWith('_l') ? 'l' : '';
      if (/^(upperarm|lowerarm|hand|index|middle|pinky|ring|thumb)/.test(n)) return 'B' + s;
      if (/^(thigh|calf|foot|ball)/.test(n)) return 'P' + s;
      if (/^(Head|head)/.test(n)) return 'C';
      if (n === 'neck_01') return 'N';
      return 'T';
    });

    // linhas de cada membro, já na pose final: ombro, cotovelo, pulso, ponta dos dedos (idem perna)
    // quando não há osso na ponta dos dedos/pé, a ponta é estimada seguindo a direção do último osso
    const cadeia = (nomes, reserva) => {
      const pts = nomes.map(ondeEsta);
      const r = reserva && ondeEsta(reserva);
      if (!pts[3] && r) pts[3] = r.clone().add(r.clone().sub(pts[2]).multiplyScalar(0.6));
      if (!pts[3] && pts[2] && pts[1]) pts[3] = pts[2].clone().add(pts[2].clone().sub(pts[1]).multiplyScalar(0.75));
      return pts;
    };
    const linhas = {
      Bl: cadeia(['upperarm_l', 'lowerarm_l', 'hand_l', 'middle_04_leaf_l']),
      Br: cadeia(['upperarm_r', 'lowerarm_r', 'hand_r', 'middle_04_leaf_r']),
      Pl: cadeia(['thigh_l', 'calf_l', 'foot_l', 'ball_leaf_l'], 'ball_l'),
      Pr: cadeia(['thigh_r', 'calf_r', 'foot_r', 'ball_leaf_r'], 'ball_r'),
    };
    const yOmbro = linhas.Bl[0].y;
    const yQuadril = linhas.Pl[0].y;
    const hT = yOmbro - yQuadril;
    const xOmbro = Math.abs(linhas.Bl[0].x);
    const compB = linhas.Bl[0].distanceTo(linhas.Bl[1]);
    const compP = linhas.Pl[0].distanceTo(linhas.Pl[1]);

    // parâmetros de cada vértice
    const wB = new Float32Array(N), uB = new Float32Array(N), aB = new Float32Array(N), dB = new Int8Array(N);
    const wP = new Float32Array(N), uP = new Float32Array(N), aP = new Float32Array(N), dP = new Int8Array(N);
    const wC = new Float32Array(N), wN = new Float32Array(N), wT = new Float32Array(N);
    const PX = new Float32Array(N), PY = new Float32Array(N), PZ = new Float32Array(N);
    const p = new THREE.Vector3(), c = new THREE.Vector3(), ab = new THREE.Vector3();
    const r = new THREE.Vector3(), fr = new THREE.Vector3(), fo = new THREE.Vector3();

    // posição de um ponto ao longo da linha do membro (0 = ombro/quadril, 1 = cotovelo/joelho...) e ângulo em volta dela
    // ângulo 0 = de frente, +90° = para fora do corpo, ±180° = atrás, -90° = para dentro
    const medir = (linha, ladoX) => {
      let melhor = Infinity, u = 0, eixo = null;
      for (let k = 0; k < 3; k++) {
        ab.subVectors(linha[k + 1], linha[k]);
        const s = Math.min(1, Math.max(0, c.subVectors(p, linha[k]).dot(ab) / ab.lengthSq()));
        c.copy(linha[k]).addScaledVector(ab, s);
        const d = c.distanceToSquared(p);
        if (d < melhor) {
          melhor = d;
          // além das pontas a conta continua (ex.: alto do ombro fica com u < 0)
          const sLivre = r.subVectors(p, linha[k]).dot(ab) / ab.lengthSq();
          u = k + (k === 0 ? Math.min(1, sLivre) : k === 2 ? Math.max(0, sLivre) : s);
          eixo = ab.clone().normalize();
          r.subVectors(p, c);
        }
      }
      fr.set(0, 0, 1).addScaledVector(eixo, -eixo.z);
      fo.set(ladoX, 0, 0).addScaledVector(eixo, -eixo.x * ladoX);
      if (fr.lengthSq() < 1e-4) fr.copy(fo).cross(eixo);
      fr.normalize();
      fo.addScaledVector(fr, -fo.dot(fr)).normalize();
      return [u, Math.atan2(r.dot(fo), r.dot(fr))];
    };

    for (let i = 0; i < N; i++) {
      const soma = { Bl: 0, Br: 0, Pl: 0, Pr: 0, C: 0, N: 0, T: 0 };
      for (let k = 0; k < 4; k++) soma[grupoDe[ji.getComponent(i, k)]] += jw.getComponent(i, k);
      malha.getVertexPosition(i, p);
      p.applyMatrix4(malha.matrixWorld);
      PX[i] = p.x; PY[i] = p.y; PZ[i] = p.z;
      const bD = soma.Br >= soma.Bl, pD = soma.Pr >= soma.Pl;
      wB[i] = bD ? soma.Br : soma.Bl; dB[i] = bD ? 1 : 0;
      wP[i] = pD ? soma.Pr : soma.Pl; dP[i] = pD ? 1 : 0;
      wC[i] = soma.C; wN[i] = soma.N; wT[i] = soma.T;
      const ladoXb = Math.sign((bD ? linhas.Br : linhas.Bl)[0].x);
      const ladoXp = Math.sign((pD ? linhas.Pr : linhas.Pl)[0].x);
      if (wB[i] > 0.05) [uB[i], aB[i]] = medir(bD ? linhas.Br : linhas.Bl, ladoXb);
      if (wP[i] > 0.05) [uP[i], aP[i]] = medir(pD ? linhas.Pr : linhas.Pl, ladoXp);
    }

    // centro do tronco (frente/trás) em cada altura, para medir o ângulo em volta do corpo
    const FAIXAS = 24;
    const yMin = yQuadril - hT * 0.6, yMax = yOmbro + hT * 0.3;
    const zMin = new Float32Array(FAIXAS).fill(Infinity), zMax = new Float32Array(FAIXAS).fill(-Infinity);
    const faixaDe = (y) => Math.min(FAIXAS - 1, Math.max(0, Math.floor((y - yMin) / (yMax - yMin) * FAIXAS)));
    for (let i = 0; i < N; i++) {
      if (wT[i] < 0.5 || Math.abs(PX[i]) > 0.05) continue;
      const f = faixaDe(PY[i]);
      zMin[f] = Math.min(zMin[f], PZ[i]); zMax[f] = Math.max(zMax[f], PZ[i]);
    }
    let ultimo = 0;
    const zCentro = Array.from(zMin, (z, f) => (Number.isFinite(z) ? (ultimo = (z + zMax[f]) / 2) : ultimo));
    const tT = new Float32Array(N), fT = new Float32Array(N), xT = new Float32Array(N), dT = new Int8Array(N);
    for (let i = 0; i < N; i++) {
      tT[i] = (PY[i] - yQuadril) / hT;
      xT[i] = Math.abs(PX[i]);
      dT[i] = PX[i] * xDireito > 0 ? 1 : 0;
      fT[i] = Math.atan2(xT[i], PZ[i] - zCentro[faixaDe(PY[i])]); // 0 = frente, 180° = costas
    }

    // os locais
    const R_B = 0.045, R_P = 0.07, R_T = 0.13, PORTA = 0.06;
    const locais = new Map(); // nome -> função(i) => margem
    const add = (nome, f) => {
      const antes = locais.get(nome);
      locais.set(nome, antes ? (i) => Math.max(antes(i), f(i)) : f);
    };
    const doLado = (arr, d) => (i) => (arr[i] === d ? 1 : -1) * 0.05;
    const ladoTronco = (d) => (i) => (d ? 1 : -1) * PX[i] * xDireito;
    const min = Math.min;
    [1, 0].forEach((d) => {
      const lb = doLado(dB, d), lp = doLado(dP, d), lt = ladoTronco(d);
      const gB = (i) => min((wB[i] - 0.5) * PORTA, lb(i));
      const gP = (i) => min((wP[i] - 0.5) * PORTA, lp(i));
      const gT = (i) => (wT[i] - 0.5) * PORTA;
      const braco = (u0, u1, centro, meia) => (i) => min(gB(i), faixa(uB[i], u0, u1, compB), centro == null ? 1 : arco(aB[i], centro, meia, R_B));
      const perna = (u0, u1, centro, meia) => (i) => min(gP(i), faixa(uP[i], u0, u1, compP), centro == null ? 1 : arco(aP[i], centro, meia, R_P));
      const tronco = (t0, t1, f0, f1, extra) => (i) => min(gT(i), lt(i), faixa(tT[i], t0, t1, hT), faixa(fT[i], f0 * GRAU, f1 * GRAU, R_T), extra ? extra(i) : 1);

      // braço: em cima ombro, depois bíceps (frente) e tríceps (trás) até o cotovelo
      add(nomeLado('Ombro', d), braco(-2, 0.3));
      add(nomeLado('Ombro', d), tronco(0.9, 1.6, -90, 270, (i) => xT[i] - xOmbro * 0.62));
      add(nomeLado('Bíceps', d), braco(0.3, 1.0, -20, 90));
      add(nomeLado('Tríceps', d), braco(0.3, 1.0, 160, 90));
      // antebraço: parte da frente e parte de trás, do cotovelo até a mão
      // (com a palma virada para a coxa, a frente puxa para dentro)
      add(nomeLado('Antebraço', d, 'parte da frente'), braco(1.0, 2.06, -45, 90));
      add(nomeLado('Antebraço', d, 'parte de trás'), braco(1.0, 2.06, 135, 90));
      add(nomeLado('Mão', d), braco(2.06, 9));
      // perna: coxa até o joelho, joelho, panturrilha (frente e trás) até o pé
      // coxa em duas peças, cortada na diagonal:
      // interna = frente inteira + lado de dentro; externa = trás inteira + lado de fora
      add(nomeLado('Coxa', d, 'interna'), perna(-0.05, 0.88, -20, 100));
      add(nomeLado('Coxa', d, 'externa'), perna(0.3, 0.88, 160, 80));
      add(nomeLado('Coxa', d, 'externa'), perna(-0.15, 0.88, 100, 20)); // o lado de fora sobe até o quadril
      add(nomeLado('Joelho', d), perna(0.88, 1.12)); // anel inteiro: frente e atrás do joelho
      // a nádega desce até a dobra da coxa; ali a pele é dividida entre quadril e coxa, por isso o teste soma os dois
      add(nomeLado('Nádega', d), (i) => min((wP[i] + wT[i] - 0.5) * PORTA, lp(i), faixa(uP[i], -1, 0.3, compP), wP[i] > 0.05 ? arco(aP[i], 180, 60, R_P) : -1));
      add(nomeLado('Panturrilha', d, 'parte da frente'), perna(1.12, 2.0, 0, 90));
      add(nomeLado('Panturrilha', d, 'parte de trás'), perna(1.12, 2.0, 180, 90));
      add(nomeLado('Pé', d), perna(2.0, 9));
      // tronco, de cada lado
      add(nomeLado('Nádega', d), tronco(-1, 0.14, 100, 270));
    });
    // tronco, no meio
    const gT = (i) => (wT[i] - 0.5) * PORTA;
    const meio = (t0, t1, f0, f1, extra) => (i) => min(gT(i), faixa(tT[i], t0, t1, hT), faixa(fT[i], f0 * GRAU, f1 * GRAU, R_T), extra ? extra(i) : 1);
    // frente do tronco em faixas que dão a volta pelos lados até as costas
    // o peito vai até embaixo dos seios e, abaixo do ombro, até a lateral: o seio fica inteiro no Peito
    // (mas para antes da pele que já acompanha o braço, para não subir no bíceps perto da axila)
    add('Peito', meio(0.5, 1.6, -90, 110, (i) => min(Math.max(xOmbro * 0.62 - xT[i], (0.86 - tT[i]) * hT), (0.08 - wB[i]) * PORTA, xOmbro * 0.97 - xT[i])));
    add('Costelas', meio(0.3, 0.5, -90, 110));
    add('Abdômen', meio(0.0, 0.3, -90, 110));
    add('Virilha', meio(-1, 0.0, -90, 70));
    add('Costas (parte de cima)', meio(0.5, 1.6, 110, 270, (i) => xOmbro * 0.62 - xT[i] + 0.02));
    add('Costas (parte de baixo)', meio(0.14, 0.5, 110, 270));
    add('Pescoço', (i) => min((wN[i] - 0.5) * PORTA, faixa(fT[i], -90 * GRAU, 100 * GRAU, R_T)));
    add('Nuca', (i) => min((wN[i] - 0.5) * PORTA, faixa(fT[i], 100 * GRAU, 270 * GRAU, R_T)));
    add('Cabeça', (i) => (wC[i] - 0.5) * PORTA);

    const nomes = [...locais.keys()];
    const S = new Float32Array(nomes.length * N);
    nomes.forEach((nome, k) => {
      const f = locais.get(nome);
      for (let i = 0; i < N; i++) S[k * N + i] = f(i);
    });

    return { nomes, S, N };
  };

  // Deixa o corpo com cara de pessoa comum (o modelo base é de "super-herói"):
  // alisa os músculos marcados e afina braços, pernas e ombros.
  // Mexe na malha em repouso, antes do esqueleto posar, então tudo continua articulado.
  const suavizarCorpo = (malha, qual) => {
    const geo = malha.geometry;
    const pos = geo.attributes.position;
    const ji = geo.attributes.skinIndex;
    const jw = geo.attributes.skinWeight;
    const ossos = malha.skeleton.bones;
    const N = pos.count;

    // vértices repetidos na mesma posição (costuras) andam juntos
    const chave = new Map();
    const grupo = new Int32Array(N);
    for (let i = 0; i < N; i++) {
      const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
      if (!chave.has(k)) chave.set(k, chave.size);
      grupo[i] = chave.get(k);
    }
    const G = chave.size;
    const P = new Float32Array(G * 3);
    for (let i = 0; i < N; i++) { P[grupo[i] * 3] = pos.getX(i); P[grupo[i] * 3 + 1] = pos.getY(i); P[grupo[i] * 3 + 2] = pos.getZ(i); }

    // peso de cada osso em cada grupo
    const pesoDe = (i, teste) => {
      let w = 0;
      for (let k = 0; k < 4; k++) if (teste(ossos[ji.getComponent(i, k)].name)) w += jw.getComponent(i, k);
      return w;
    };
    // cabeça, mãos e pés ficam como estão (detalhe fino)
    const forca = new Float32Array(G);
    for (let i = 0; i < N; i++) forca[grupo[i]] = 1 - Math.min(1, pesoDe(i, (b) => /^(Head|hand|index|middle|pinky|ring|thumb|foot|ball)/.test(b)) * 1.4);

    // vizinhos
    const viz = Array.from({ length: G }, () => new Set());
    const idx = geo.index.array;
    for (let t = 0; t < idx.length; t += 3) {
      const a = grupo[idx[t]], b = grupo[idx[t + 1]], c = grupo[idx[t + 2]];
      viz[a].add(b).add(c); viz[b].add(a).add(c); viz[c].add(a).add(b);
    }
    const vizA = viz.map((s) => Int32Array.from(s));

    // alisamento de Taubin (não encolhe o corpo como o alisamento simples)
    const passo = (fator) => {
      const D = new Float32Array(G * 3);
      for (let g = 0; g < G; g++) {
        const v = vizA[g];
        if (!v.length || !forca[g]) continue;
        let x = 0, y = 0, z = 0;
        for (let k = 0; k < v.length; k++) { x += P[v[k] * 3]; y += P[v[k] * 3 + 1]; z += P[v[k] * 3 + 2]; }
        const f = fator * forca[g] / v.length;
        D[g * 3] = (x - v.length * P[g * 3]) * f;
        D[g * 3 + 1] = (y - v.length * P[g * 3 + 1]) * f;
        D[g * 3 + 2] = (z - v.length * P[g * 3 + 2]) * f;
      }
      for (let k = 0; k < P.length; k++) P[k] += D[k];
    };
    for (let it = 0; it < 10; it++) { passo(0.5); passo(-0.53); }

    // posição de cada osso na malha em repouso
    const emRepouso = ossos.map((b, j) => new THREE.Vector3()
      .setFromMatrixPosition(malha.skeleton.boneInverses[j].clone().invert())
      .applyMatrix4(malha.bindMatrixInverse));
    const iOsso = (nome) => ossos.findIndex((b) => b.name === nome);
    // quanto cada parte afina (1 = nada)
    const fem = qual === 'feminino';
    const afinar = {
      upperarm: fem ? 0.9 : 0.8, lowerarm: fem ? 0.94 : 0.86,
      thigh: fem ? 0.86 : 0.92, calf: fem ? 0.92 : 0.94,
      clavicle: fem ? 0.92 : 0.84, neck_01: fem ? 0.95 : 0.85,
    };
    const filho = { upperarm: 'lowerarm', lowerarm: 'hand', thigh: 'calf', calf: 'foot', clavicle: 'upperarm', neck_01: 'Head' };
    const regra = ossos.map((b) => {
      const base = Object.keys(afinar).find((k) => b.name.startsWith(k));
      if (!base) return null;
      const lado = b.name.match(/_(l|r)$/);
      const fim = iOsso(base === 'neck_01' ? 'Head' : filho[base] + (lado ? lado[0] : ''));
      if (fim < 0) return null;
      return { a: emRepouso[ossos.indexOf(b)], b: emRepouso[fim], f: afinar[base] };
    });
    const novo = new Float32Array(G * 3);
    novo.set(P);
    const v = new THREE.Vector3(), c = new THREE.Vector3(), ab = new THREE.Vector3();
    const feito = new Uint8Array(G);
    for (let i = 0; i < N; i++) {
      const g = grupo[i];
      if (feito[g]) continue;
      feito[g] = 1;
      v.set(P[g * 3], P[g * 3 + 1], P[g * 3 + 2]);
      for (let k = 0; k < 4; k++) {
        const r = regra[ji.getComponent(i, k)];
        const w = jw.getComponent(i, k);
        if (!r || !w) continue;
        ab.subVectors(r.b, r.a);
        const s = Math.min(1, Math.max(0, c.subVectors(v, r.a).dot(ab) / ab.lengthSq()));
        c.copy(r.a).addScaledVector(ab, s);
        // puxa a pele em direção ao osso
        novo[g * 3] += (c.x - v.x) * (1 - r.f) * w;
        novo[g * 3 + 1] += (c.y - v.y) * (1 - r.f) * w;
        novo[g * 3 + 2] += (c.z - v.z) * (1 - r.f) * w;
      }
    }
    // ombros mais estreitos: o braço inteiro chega um pouco para dentro (pele e esqueleto juntos)
    ['l', 'r'].forEach((s) => {
      const iBraco = iOsso('upperarm_' + s);
      if (iBraco < 0) return;
      const xOmbro = emRepouso[iBraco].x;
      const d = new THREE.Vector3(-xOmbro * (fem ? 0.06 : 0.14), 0, 0); // na malha em repouso
      const doBraco = new Set();
      ossos[iBraco].traverse((b) => doBraco.add(ossos.indexOf(b)));
      const iClav = iOsso('clavicle_' + s);
      const feito2 = new Uint8Array(G);
      for (let i = 0; i < N; i++) {
        const g = grupo[i];
        if (feito2[g]) continue;
        feito2[g] = 1;
        let w = 0;
        for (let k = 0; k < 4; k++) {
          const j = ji.getComponent(i, k);
          if (doBraco.has(j)) w += jw.getComponent(i, k);
          else if (j === iClav) w += jw.getComponent(i, k) * 0.5;
        }
        if (w) { novo[g * 3] += d.x * w; novo[g * 3 + 1] += d.y * w; novo[g * 3 + 2] += d.z * w; }
      }
      // o esqueleto acompanha: o osso do braço muda de lugar e o "molde" dele também
      const a = new THREE.Vector3().applyMatrix4(malha.bindMatrix);
      const dMundo = d.clone().applyMatrix4(malha.bindMatrix).sub(a);
      const volta = new THREE.Matrix4().makeTranslation(-dMundo.x, -dMundo.y, -dMundo.z);
      doBraco.forEach((j) => { if (j >= 0) malha.skeleton.boneInverses[j].multiply(volta); });
      const braco = ossos[iBraco];
      const pai = braco.parent.matrixWorld.clone().invert();
      const o0 = new THREE.Vector3().applyMatrix4(pai);
      braco.position.add(dMundo.clone().applyMatrix4(pai).sub(o0));
      braco.updateMatrixWorld(true);
    });

    for (let i = 0; i < N; i++) pos.setXYZ(i, novo[grupo[i] * 3], novo[grupo[i] * 3 + 1], novo[grupo[i] * 3 + 2]);
    pos.needsUpdate = true;

    // cabeça um pouco maior (o modelo base tem cabeça pequena de herói)
    const cabeca = ossos[iOsso('Head')];
    if (cabeca) { cabeca.scale.multiplyScalar(fem ? 1.04 : 1.1); cabeca.updateMatrixWorld(true); }

    // normais de novo, iguais dos dois lados de cada costura
    geo.computeVertexNormals();
    const nor = geo.attributes.normal;
    const S = new Float32Array(G * 3);
    for (let i = 0; i < N; i++) { S[grupo[i] * 3] += nor.getX(i); S[grupo[i] * 3 + 1] += nor.getY(i); S[grupo[i] * 3 + 2] += nor.getZ(i); }
    for (let i = 0; i < N; i++) {
      v.set(S[grupo[i] * 3], S[grupo[i] * 3 + 1], S[grupo[i] * 3 + 2]).normalize();
      nor.setXYZ(i, v.x, v.y, v.z);
    }
    nor.needsUpdate = true;
  };

  // o modelo realista (Grab3D) usa outros nomes de osso; aqui eles viram os nomes que o mapa entende
  const NOMES_REALISTA = {
    Hips: 'pelvis', Spine02: 'spine_01', Spine01: 'spine_02', Spine: 'spine_03', neck: 'neck_01',
    LeftShoulder: 'clavicle_l', LeftArm: 'upperarm_l', LeftForeArm: 'lowerarm_l', LeftHand: 'hand_l',
    RightShoulder: 'clavicle_r', RightArm: 'upperarm_r', RightForeArm: 'lowerarm_r', RightHand: 'hand_r',
    LeftUpLeg: 'thigh_l', LeftLeg: 'calf_l', LeftFoot: 'foot_l', LeftToeBase: 'ball_l',
    RightUpLeg: 'thigh_r', RightLeg: 'calf_r', RightFoot: 'foot_r', RightToeBase: 'ball_r',
  };

  const preparar = (gltf, qual) => {
    let malha = null;
    gltf.scene.traverse((o) => { if (o.isSkinnedMesh) malha = o; });
    // MakeHuman (osso "Root") e Grab3D (osso "LeftArm") já vêm em pose natural; o Quaternius não
    const realista = malha.skeleton.bones.some((b) => b.name === 'LeftArm' || b.name === 'Root');
    malha.skeleton.bones.forEach((b) => { if (NOMES_REALISTA[b.name]) b.name = NOMES_REALISTA[b.name]; });
    malha.material = material;
    malha.frustumCulled = false;
    malha.castShadow = true;
    gltf.scene.updateMatrixWorld(true);
    const osso = (nome) => malha.skeleton.bones.find((b) => b.name === nome);

    if (!realista) {
      // modelo antigo (Quaternius): alisa o corpo de herói e baixa os braços da pose em "T"
      suavizarCorpo(malha, qual);
      const Z = new THREE.Vector3(0, 0, 1);
      ['l', 'r'].forEach((s) => {
        const b = osso('upperarm_' + s);
        if (!b) return;
        const x = b.getWorldPosition(new THREE.Vector3()).x;
        girarOsso(b, Z, -Math.sign(x || 1) * 1.18);
      });
      malha.skeleton.update();
    }

    // altura de 1,75 com os pés no chão, no centro
    const caixa = new THREE.Box3().setFromObject(gltf.scene, true);
    const alt = caixa.max.y - caixa.min.y;
    const esc = 1.75 / alt;
    const meio = caixa.getCenter(new THREE.Vector3());
    const embrulho = new THREE.Group();
    gltf.scene.scale.setScalar(esc);
    gltf.scene.position.set(-meio.x * esc, -caixa.min.y * esc, -meio.z * esc);
    embrulho.add(gltf.scene);
    embrulho.updateMatrixWorld(true);

    // lado direito do corpo: onde está a mão direita
    const maoD = osso('hand_r');
    const xDireito = maoD ? Math.sign(maoD.getWorldPosition(new THREE.Vector3()).x) || -1 : -1;
    // onde fica cada local, vértice por vértice (serve para pintar e para o toque)
    const mapa = mapearLocais(malha, xDireito);
    malha.userData.mapa = mapa;
    const geo = malha.geometry;
    const N = geo.attributes.position.count;

    // os 4 locais mais fortes de cada ponto (o resto nunca decide nada): pintar fica ~10x mais rápido
    const { S, nomes } = mapa;
    const K = nomes.length;
    const topI = new Uint8Array(N * 4), topV = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      topV.fill(-Infinity, o, o + 4);
      for (let k = 0; k < K; k++) {
        const v = S[k * N + i];
        if (v <= topV[o + 3]) continue;
        let j = 3;
        while (j > 0 && v > topV[o + j - 1]) { topV[o + j] = topV[o + j - 1]; topI[o + j] = topI[o + j - 1]; j--; }
        topV[o + j] = v; topI[o + j] = k;
      }
    }
    mapa.topI = topI; mapa.topV = topV;

    // cópia parada do corpo, só para o toque: o raio não precisa recalcular o esqueleto a cada movimento
    const fixa = new Float32Array(N * 3);
    const p = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      malha.getVertexPosition(i, p).applyMatrix4(malha.matrixWorld);
      fixa[i * 3] = p.x; fixa[i * 3 + 1] = p.y; fixa[i * 3 + 2] = p.z;
    }
    const geoToque = new THREE.BufferGeometry();
    geoToque.setAttribute('position', new THREE.BufferAttribute(fixa, 3));
    geoToque.setIndex(geo.index.clone());
    mapa.bvh = new MeshBVH(geoToque);
    mapa.fixa = fixa;
    mapa.embrulho = embrulho;
    geo.setAttribute('marca', new THREE.BufferAttribute(new Float32Array(N).fill(-1), 1));
    geo.setAttribute('passa', new THREE.BufferAttribute(new Float32Array(N).fill(-1), 1));
    malha.computeBoundingBox();
    malha.computeBoundingSphere();
    return { embrulho, malha };
  };

  const carregar = (qual) => {
    if (!modelos[qual]) {
      modelos[qual] = loader.loadAsync(pastaModelos + qual + '.glb').then((g) => preparar(g, qual));
    }
    return modelos[qual];
  };

  const mostrar = (qual) => {
    tipo = qual;
    raiz.querySelectorAll('[data-modelo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.modelo === qual)));
    status.hidden = false;
    status.textContent = 'Carregando o corpo 3D…';
    return carregar(qual).then(({ embrulho, malha }) => {
      if (tipo !== qual) return;
      corpo.clear();
      corpo.add(embrulho);
      vivo = ['spine_02', 'spine_03', 'head'].map((n) => malha.skeleton.bones.find((b) => b.name.toLowerCase() === n));
      pecas.length = 0;
      pecas.push(malha);
      sombraVelha = true; // corpo novo: refaz a sombra no chão
      status.hidden = true;
      pintar();
    }).catch(() => {
      status.textContent = 'Não foi possível carregar o corpo 3D. Use as opções do formulário.';
    });
  };

  let passando = '';
  // Quebra-cabeça: cada ponto da pele é do local que "ganha" ali.
  // Valor = (melhor local do grupo) - (melhor local de fora do grupo): passa por zero exatamente
  // na divisa com o vizinho, então peças vizinhas se encaixam e, marcadas juntas, viram uma área só.
  // Só os 4 locais mais fortes de cada ponto entram na conta (os outros estão longe dali).
  const medir = (mapa, lista, saida) => {
    const { nomes, topI, topV, N } = mapa;
    const dentro = new Uint8Array(nomes.length);
    let algum = false;
    lista.forEach((nome) => { const k = nomes.indexOf(nome); if (k >= 0) { dentro[k] = 1; algum = true; } });
    if (!algum) { saida.fill(-1); return; }
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      let a = -Infinity, b = -Infinity;
      for (let j = 0; j < 4; j++) {
        const v = topV[o + j];
        if (dentro[topI[o + j]]) { if (v > a) a = v; } else if (v > b) b = v;
      }
      const piso = topV[o + 3] - 0.01; // quem ficou de fora dos 4 está abaixo disso
      saida[i] = (a === -Infinity ? piso : a) - (b === -Infinity ? piso : b);
    }
  };
  // marcados só mudam ao clicar; o "passando" muda com o mouse, então cada um é refeito separado
  let marcadosAntes = null;
  const pintar = () => {
    const chave = selecao.join('|');
    pecas.forEach((m) => {
      const mapa = m.userData.mapa;
      const at = m.geometry.attributes;
      if (chave !== marcadosAntes || m.userData.pintadoPara !== chave) {
        medir(mapa, selecao, at.marca.array);
        at.marca.needsUpdate = true;
        m.userData.pintadoPara = chave;
      }
      const alvoPassa = selecao.includes(passando) ? '' : passando;
      if (alvoPassa !== m.userData.passaPara) {
        medir(mapa, alvoPassa ? [alvoPassa] : [], at.passa.array);
        at.passa.needsUpdate = true;
        m.userData.passaPara = alvoPassa;
      }
    });
    marcadosAntes = chave;
    pedir();
  };

  // ---------- câmera, giro e zoom (suaves) ----------
  const DIST_MIN = 1.3, DIST_MAX = 4.4;
  let giro = 0.35, giroAlvo = 0;
  let dist = 3.9, distAlvo = 3.9;
  let altura = 0.9, alturaAlvo = 0.9;
  let raf = 0;
  let sombraVelha = true;
  // respiração bem sutil: o peito sobe e desce e a cabeça acompanha, para o corpo não parecer parado
  let vivo = [];
  let naTela = false;
  const respirar = (t) => {
    const [barriga, peito, cabeca] = vivo;
    if (!peito) return;
    const r = Math.sin(t / 4200 * Math.PI * 2); // uma respiração a cada ~4 s
    peito.scale.set(1 + 0.012 * r, 1 + 0.006 * r, 1 + 0.02 * r);
    if (barriga) barriga.scale.set(1, 1, 1 + 0.008 * r);
    if (cabeca) cabeca.rotation.x = (cabeca.userData.x0 ??= cabeca.rotation.x) - 0.012 * r;
  };
  const limitarAltura = () => {
    // quanto mais perto, mais dá para subir e descer pelo corpo
    const folga = (1 - (distAlvo - DIST_MIN) / (DIST_MAX - DIST_MIN)) * 0.75;
    alturaAlvo = Math.min(0.9 + folga, Math.max(0.9 - folga, alturaAlvo));
  };
  const posicionar = () => {
    corpo.rotation.y = giro;
    camera.position.set(0, altura + 0.08, dist);
    camera.lookAt(0, altura, 0);
    const frente = Math.cos(giro) >= 0;
    const txt = frente ? 'Frente' : 'Costas';
    if (vista.textContent !== txt) vista.textContent = txt;
  };
  const quadro = () => {
    raf = 0;
    const k = reduzido ? 1 : 0.16;
    giro += (giroAlvo - giro) * k;
    dist += (distAlvo - dist) * k;
    altura += (alturaAlvo - altura) * k;
    posicionar();
    const mexendo = Math.abs(giroAlvo - giro) > 0.0005;
    if (mexendo || sombraVelha) { renderer.shadowMap.needsUpdate = true; sombraVelha = mexendo; }
    if (naTela && !reduzido) respirar(performance.now());
    renderer.render(cena, camera);
    const longe = Math.abs(giroAlvo - giro) + Math.abs(distAlvo - dist) + Math.abs(alturaAlvo - altura);
    if (longe > 0.0005 || (naTela && !reduzido)) pedir();
  };
  function pedir() { if (!raf) raf = requestAnimationFrame(quadro); }

  const ajustar = () => {
    const r = palco.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    // em telas estreitas a câmera fica um pouco mais longe para o corpo caber inteiro
    camera.fov = r.width / r.height < 0.7 ? 36 : 30;
    camera.updateProjectionMatrix();
    pedir();
  };
  new ResizeObserver(ajustar).observe(palco);

  const zoom = (fator) => {
    distAlvo = Math.min(DIST_MAX, Math.max(DIST_MIN, distAlvo * fator));
    limitarAltura();
    pedir();
  };

  // ---------- toque e mouse ----------
  const ray = new THREE.Raycaster();
  const ponto = new THREE.Vector2();
  const raioLocal = new THREE.Ray();
  const inversa = new THREE.Matrix4();
  const acertar = (x, y) => {
    const r = canvas.getBoundingClientRect();
    ponto.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ponto, camera);
    const m = pecas[0];
    if (!m) return '';
    const { nomes, S, N, bvh, fixa, embrulho } = m.userData.mapa;
    // o raio vai para o espaço da cópia parada do corpo e o BVH acha o triângulo
    raioLocal.copy(ray.ray).applyMatrix4(inversa.copy(embrulho.matrixWorld).invert());
    const hit = bvh.raycastFirst(raioLocal, THREE.DoubleSide);
    if (!hit) return '';
    const vs = [hit.face.a, hit.face.b, hit.face.c];
    const tri = vs.map((i) => new THREE.Vector3(fixa[i * 3], fixa[i * 3 + 1], fixa[i * 3 + 2]));
    const bc = THREE.Triangle.getBarycoord(hit.point, tri[0], tri[1], tri[2], new THREE.Vector3());
    let melhor = '', maior = -Infinity;
    for (let k = 0; k < nomes.length; k++) {
      const v = S[k * N + vs[0]] * bc.x + S[k * N + vs[1]] * bc.y + S[k * N + vs[2]] * bc.z;
      if (v > maior) { maior = v; melhor = nomes[k]; }
    }
    return melhor;
  };

  const ponteiros = new Map();
  let arrastou = false, inicio = null, pinca = 0;
  let ultimoMouse = null, mouseAgendado = false;
  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ponteiro já saiu */ }
    ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ponteiros.size === 1) { arrastou = false; inicio = { x: e.clientX, y: e.clientY }; }
    if (ponteiros.size === 2) {
      const [a, b] = [...ponteiros.values()];
      pinca = Math.hypot(a.x - b.x, a.y - b.y);
      arrastou = true;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const antes = ponteiros.get(e.pointerId);
    if (!antes) {
      // só passando o mouse: destaca o local e mostra o nome
      if (e.pointerType !== 'mouse') return;
      // no máximo um teste por quadro, mesmo com o mouse mandando vários eventos
      ultimoMouse = e;
      if (!mouseAgendado) {
        mouseAgendado = true;
        requestAnimationFrame(() => {
          mouseAgendado = false;
          const ev = ultimoMouse;
          const reg = acertar(ev.clientX, ev.clientY);
          if (reg !== passando) { passando = reg; pintar(); }
          const r = palco.getBoundingClientRect();
          if (rotulo.textContent !== reg) rotulo.textContent = reg;
          rotulo.classList.toggle('on', !!reg);
          rotulo.style.transform = `translate(${ev.clientX - r.left + 14}px, ${ev.clientY - r.top + 14}px)`;
          if (!document.documentElement.classList.contains('cursor-ativo')) canvas.style.cursor = reg ? 'pointer' : 'grab';
        });
      }
      return;
    }
    ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ponteiros.size === 2) {
      const [a, b] = [...ponteiros.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinca) zoom(pinca / d);
      pinca = d;
      return;
    }
    const dx = e.clientX - antes.x;
    const dy = e.clientY - antes.y;
    if (!arrastou && Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) > 6) arrastou = true;
    if (!arrastou) return;
    giroAlvo += dx * 0.012;
    alturaAlvo += dy * 0.003 * (dist / 3);
    limitarAltura();
    rotulo.classList.remove('on');
    pedir();
  });
  const soltar = (e) => {
    const tinha = ponteiros.has(e.pointerId);
    ponteiros.delete(e.pointerId);
    if (ponteiros.size < 2) pinca = 0;
    if (!tinha || arrastou || e.type === 'pointercancel') return;
    const reg = acertar(e.clientX, e.clientY);
    if (!reg) return;
    selecao = selecao.includes(reg) ? selecao.filter((r) => r !== reg) : [...selecao, reg];
    atualizarLista(reg);
    pintar();
  };
  canvas.addEventListener('pointerup', soltar);
  canvas.addEventListener('pointercancel', soltar);
  canvas.addEventListener('pointerleave', () => {
    if (passando) { passando = ''; pintar(); }
    rotulo.classList.remove('on');
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });

  // ---------- lista dos locais marcados ----------
  const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function atualizarLista(novo = '') {
    lista.innerHTML = selecao.map((r) => `
      <li${r === novo ? ' class="novo"' : ''}><span>${esc(r)}</span>
        <button type="button" data-tirar="${esc(r)}" aria-label="Tirar ${esc(r)}">
          <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>
        </button></li>`).join('');
    vazio.hidden = selecao.length > 0;
    btnOk.disabled = selecao.length === 0;
    btnOk.textContent = selecao.length > 1 ? `Usar esses ${selecao.length} locais` : selecao.length ? 'Usar esse local' : 'Usar esses locais';
  }
  lista.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tirar]');
    if (!b) return;
    selecao = selecao.filter((r) => r !== b.dataset.tirar);
    atualizarLista();
    pintar();
  });

  // ---------- botões ----------
  const fechar = () => {
    naTela = false;
    raiz.classList.remove('aberto');
    document.body.classList.remove('travado');
    if (ultimoFoco) ultimoFoco.focus({ preventScroll: true });
  };
  raiz.addEventListener('click', (e) => {
    if (e.target.closest('[data-fechar]')) return fechar();
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    const acao = b.dataset.acao;
    if (acao === 'virar') { giroAlvo += Math.PI; pedir(); }
    if (b.dataset.modelo && b.dataset.modelo !== tipo) mostrar(b.dataset.modelo);
    if (acao === 'mais') zoom(0.8);
    if (acao === 'menos') zoom(1.25);
    if (acao === 'limpar') { selecao = []; atualizarLista(); pintar(); }
    if (acao === 'ok') {
      if (callback) callback(selecao.slice());
      fechar();
    }
  });
  raiz.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fechar();
    // mantém o foco dentro da janela
    if (e.key === 'Tab') {
      const focaveis = [...raiz.querySelectorAll('button:not([disabled])')];
      const i = focaveis.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); focaveis[focaveis.length - 1].focus(); }
      else if (!e.shiftKey && i === focaveis.length - 1) { e.preventDefault(); focaveis[0].focus(); }
    }
  });


  return {
    abrir(inicial, aoConfirmar) {
      selecao = inicial.slice();
      callback = aoConfirmar;
      ultimoFoco = document.activeElement;
      atualizarLista();
      pintar();
      // entra girando até ficar de frente
      giro = reduzido ? 0 : -0.9; giroAlvo = 0;
      distAlvo = 3.9; alturaAlvo = 0.9;
      raiz.classList.add('aberto');
      naTela = true;
      pedir();
      document.body.classList.add('travado');
      ajustar();
      if (!pecas.length) mostrar(tipo);
      $('.c3d__x').focus({ preventScroll: true });
    },
  };
}
