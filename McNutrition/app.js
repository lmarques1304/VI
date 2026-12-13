/* Mc Nutrition — Projeto 2 · Visualização de Informação (MDM 2026/27)
   */
(function () {
  'use strict';

  /* =====================================================================
     1. Configuração e utilitários
     ===================================================================== */
  const INK = '#1c1b19';
  const RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dur = (ms) => (RM ? 0 : ms);

  // Categorias do gráfico de dispersão. A cor segue a entidade (ordem fixa da paleta validada).
  const GROUPS = [
    { id: 'Bebidas', color: '#257de0' },
    { id: 'Pequeno-almoço', color: '#f47230' },
    { id: 'Batidos e gelados', color: '#00b894' },
    { id: 'Frango e peixe', color: '#f2a600' },
    { id: 'Sobremesas', color: '#ee7fac' },
    { id: 'Saladas', color: '#008a17' },
    { id: 'Snacks e acompanhamentos', color: '#6a4ce2' },
    { id: 'Carne (vaca e porco)', color: '#ec4647' },
  ];
  const GROUP_COLOR = Object.fromEntries(GROUPS.map((g) => [g.id, g.color]));
  const GROUP_OF = {
    'Breakfast': 'Pequeno-almoço',
    'Beef & Pork': 'Carne (vaca e porco)',
    'Chicken & Fish': 'Frango e peixe',
    'Salads': 'Saladas',
    'Snacks & Sides': 'Snacks e acompanhamentos',
    'Desserts': 'Sobremesas',
    'Smoothies & Shakes': 'Batidos e gelados',
    'Beverages': 'Bebidas',
    'Coffee & Tea': 'Bebidas',
  };

  // Grupos do gráfico de ramos (só bebidas)
  const DRINK_GROUPS = [
    { id: 'cafe', label: 'Café e chá', color: '#f47230', test: (r) => r.cat === 'Coffee & Tea' },
    { id: 'batidos', label: 'Batidos e smoothies', color: '#00b894', test: (r) => r.cat === 'Smoothies & Shakes' },
    { id: 'refri', label: 'Refrigerantes, leite e sumos', color: '#257de0', test: (r) => r.cat === 'Beverages' },
  ];
  const SIZE_LABEL = { Small: 'Pequeno', Medium: 'Médio', Large: 'Grande' };

  const nf = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 });
  const nf0 = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 0 });
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const signed = (v, unit = '') => `${v > 0 ? '+' : v < 0 ? '−' : ''}${nf.format(Math.abs(v))}${unit}`;
  const isVisible = (el) => el && el.offsetParent !== null;

  /* =====================================================================
     2. Dados: leitura e parsing do CSV limpo
     ===================================================================== */
  // O CSV já foi limpo e as porções foram normalizadas em Dataset.ipynb.
  function parseRow(d) {
    const name = d.Item;
    const unit = d['Serving Unit'];
    const amount = unit === 'g' ? +d['Serving Size (g)'] : unit === 'ml' ? +d['Serving Size (ml)'] : null;
    const sz = name.match(/^(.*) \((Small|Medium|Large|Child|Snack)\)$/);
    const n = (k) => +d[k] || 0;
    return {
      id: name,
      name,
      cat: d.Category,
      group: GROUP_OF[d.Category],
      serving: `${amount} ${unit}`,
      amount,
      unit,
      family: sz ? sz[1] : name,
      size: sz ? sz[2] : null,
      cal: n('Calories'),
      satFat: n('Saturated Fat'),
      sodium: n('Sodium'),
      sugars: n('Sugars'),
      protein: n('Protein'),
      dv: {
        fat: n('Total Fat (% Daily Value)'),
        sat: n('Saturated Fat (% Daily Value)'),
        chol: n('Cholesterol (% Daily Value)'),
        sodium: n('Sodium (% Daily Value)'),
        carbs: n('Carbohydrates (% Daily Value)'),
      },
    };
  }

  async function loadCSV() {
    try {
      const res = await fetch('McDonaldsMenu_clean.csv');
      if (!res.ok) throw new Error(res.statusText);
      return d3.csvParse(await res.text());
    } catch (err) {
      if (window.MENU_CSV) { // abrir via file://
        const rows = d3.csvParse(window.MENU_CSV);
        if (rows.columns.includes('Serving Unit') && rows.columns.includes('Serving Size (g)') && rows.columns.includes('Serving Size (ml)')) return rows;
      }
      throw err;
    }
  }

  let DATA = [];
  let DRINKS = [];
  const isDrink = (r) => r.cat === 'Beverages' || r.cat === 'Coffee & Tea' || (r.cat === 'Smoothies & Shakes' && !/^McFlurry/.test(r.name));

  // valor por porção ou por 100 g/ml
  const metric = (r, k, mode) => (mode === 'serving' ? r[k] : (r[k] * 100) / r.amount);

  /* =====================================================================
     3. Estado partilhado: produtos A e B
     ===================================================================== */
  const picked = { A: null, B: null };
  const subs = [];
  const emit = () => subs.forEach((f) => f());

  function pick(r) {
    if (picked.A === r) picked.A = null;
    else if (picked.B === r) picked.B = null;
    else if (!picked.A) picked.A = r;
    else if (!picked.B) picked.B = r;
    else picked.B = r;
    emit();
  }
  const hintFor = (r) =>
      picked.A === r || picked.B === r ? 'Clique para remover da comparação'
          : !picked.A ? 'Clique para escolher como A'
              : !picked.B ? 'Clique para escolher como B' : 'Clique para substituir o B';

  /* =====================================================================
     4. Tooltip
     ===================================================================== */
  const tip = $('#tooltip');
  function servingText(r) {
    return `${nf.format(r.amount)} ${r.unit}`;
  }
  function tipHTML(r, mode = 'serving', color = GROUP_COLOR[r.group], groupLabel = r.group) {
    const v = (k) => nf.format(Math.round(metric(r, k, mode) * 10) / 10);
    return `<div class="tt-title"><span class="dot" style="background:${color}"></span>${esc(r.name)}</div>
      <div class="tt-sub">${esc(groupLabel)} · ${mode === 'serving' ? esc(servingText(r)) : 'por 100 g/ml'}</div>
      <dl><dt>Calorias</dt><dd>${v('cal')} kcal</dd><dt>Proteína</dt><dd>${v('protein')} g</dd>
      <dt>Sódio</dt><dd>${v('sodium')} mg</dd><dt>Açúcares</dt><dd>${v('sugars')} g</dd></dl>
      <div class="tt-hint">${hintFor(r)}</div>`;
  }
  function showTip(html, ev) {
    tip.innerHTML = html;
    tip.hidden = false;
    moveTip(ev);
  }
  function moveTip(ev) {
    const pad = 16;
    const r = tip.getBoundingClientRect();
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
    if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
    tip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
  }
  const hideTip = () => { tip.hidden = true; };

  /* =====================================================================
     5. Bandeja A / B (aparece nas três vistas)
     ===================================================================== */
  function mountTray(el, mode) {
    const slot = (key) => {
      const r = picked[key];
      const b = `<span class="badge badge-${key.toLowerCase()}">${key}</span>`;
      if (mode === 'dock') {
        return r ? `<div class="slot filled">${b}<span class="slot-name">${esc(r.name)}</span><button type="button" class="x" data-clear="${key}" aria-label="Remover produto ${key}">×</button></div>` : '';
      }
      // Vista de comparação: lista pendente com todos os produtos (agrupados por categoria)
      const other = picked[key === 'A' ? 'B' : 'A'];
      const opts = GROUPS.map((g) => {
        const items = DATA.filter((x) => x.group === g.id).sort((p, q) => p.name.localeCompare(q.name));
        if (!items.length) return '';
        return `<optgroup label="${esc(g.id)}">${items.map((x) => `<option value="${esc(x.id)}"${x === r ? ' selected' : ''}${x === other ? ' disabled' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`;
      }).join('');
      return `<div class="slot ${r ? 'filled' : 'empty'}">${b}<select class="slot-select" data-pick="${key}" aria-label="Escolher produto ${key}"><option value=""${r ? '' : ' selected'}>Escolher produto ${key} (ou clica num círculo)</option>${opts}</select>${r ? `<button type="button" class="x" data-clear="${key}" aria-label="Remover produto ${key}">×</button>` : ''}</div>`;
    };
    const render = () => {
      const both = picked.A && picked.B;
      if (mode === 'dock') {
        el.hidden = !(picked.A || picked.B);
        el.innerHTML = `<div class="tray">${slot('A')}${slot('B')}${both
            ? '<a class="btn" href="#/comparar" data-go="comparar">Comparar</a>'
            : '<span class="hint">Escolha mais um produto para comparar.</span>'}</div>`;
      } else {
        el.innerHTML = `<div class="tray">${slot('A')}${slot('B')}
          <div class="tray-actions">
            <button type="button" class="btn ghost small" data-swap ${both ? '' : 'disabled'}>Trocar A e B</button>
            <button type="button" class="btn ghost small" data-example>Escolhe por mim</button>
          </div></div>`;
      }
    };
    el.addEventListener('change', (e) => {
      const s = e.target.closest('[data-pick]');
      if (!s) return;
      const key = s.dataset.pick;
      picked[key] = DATA.find((x) => x.id === s.value) || null;
      emit();
      const again = el.querySelector(`[data-pick="${key}"]`); // o render recria o select: devolve o foco
      if (again) again.focus();
    });
    el.addEventListener('click', (e) => {
      const c = e.target.closest('[data-clear]');
      if (c) { picked[c.dataset.clear] = null; emit(); return; }
      if (e.target.closest('[data-swap]')) { [picked.A, picked.B] = [picked.B, picked.A]; emit(); return; }
      if (e.target.closest('[data-example]')) {
        picked.A = DATA.find((r) => r.name === 'Big Mac') || null;
        picked.B = DATA.find((r) => r.name === 'Iced Mocha (Large)') || null;
        emit();
      }
    });
    subs.push(render);
    render();
  }

  /* =====================================================================
     6. Vista 2 · Bebidas: ramos de calorias por porção
     ===================================================================== */
  const dState = {
    size: 'Small',
    groups: new Set(DRINK_GROUPS.map((g) => g.id)),
    search: '',
  };
  let drinksSelUpdate = () => {};

  function drawDrinks(animate = true) {
    const host = $('#drinks-chart');
    if (!isVisible(host)) return;

    hideTip();

    const W = Math.max(host.clientWidth, 520);
    host.textContent = '';

    // Filtros de tamanho e pesquisa
    const visible = DRINKS.filter((r) =>
        (r.size === dState.size || r.size === null) &&
        (!dState.search || norm(r.name).includes(norm(dState.search)))
    );

    const groups = DRINK_GROUPS.filter((g) => dState.groups.has(g.id))
        .map((g) => ({
          ...g,
          leaves: visible.filter(g.test)
              .sort((a, b) => a.cal - b.cal || a.name.localeCompare(b.name)),
        }))
        .filter((g) => g.leaves.length);

    const total = d3.sum(groups, (g) => g.leaves.length);
    $('#drinks-count').textContent = `(${total})`;

    // Nota do tamanho (volumes reais do CSV)
    const ml = DRINKS
        .filter((r) => r.size === dState.size && r.unit === 'ml')
        .map((r) => r.amount);

    $('#size-note').textContent = ml.length
        ? `${SIZE_LABEL[dState.size]}: ${nf0.format(d3.min(ml))}–${nf0.format(d3.max(ml))} ml conforme a bebida`
        : '';

    // Mensagem quando não existem resultados
    if (!total) {
      host.innerHTML = dState.search
          ? '<p class="empty">Nenhuma bebida encontrada. Experimenta outro nome ou altera os filtros.</p>'
          : '<p class="empty">Nenhuma bebida selecionada. Ativa pelo menos um tipo.</p>';

      $('#drinks-summary').textContent = '';
      drinksSelUpdate = () => {};
      return;
    }

    // Dimensões do gráfico
    const narrow = W < 720;
    const leftBlock = narrow ? 150 : 300;
    const rootX = narrow ? 14 : 24;
    const gx = narrow ? 95 : 210;
    const rightM = narrow ? 140 : 240;

    const rowH = 21;
    const gap = 24;
    const top = 30;
    const bottom = 54;

    const chars = Math.floor((rightM - 24) / 6.4);
    const trunc = (s) => (s.length > chars ? s.slice(0, chars - 1) + '…' : s);

    // Escala de calorias fixa para todos os tamanhos
    const maxCal = d3.max(DRINKS, (r) => r.cal) || 1;
    const xMax = Math.ceil(maxCal / 100) * 100;

    const x = d3.scaleLinear()
        .domain([0, xMax])
        .range([leftBlock, W - rightM]);

    // Transparência proporcional às calorias
    const opacityScale = d3.scaleLinear()
        .domain([0, maxCal])
        .range([0.25, 1])
        .clamp(true);

    // Posições verticais
    let cursor = top;

    groups.forEach((g) => {
      const start = cursor;

      g.leaves.forEach((r, i) => {
        r._y = start + i * rowH + rowH / 2;
      });

      g.y = d3.mean(g.leaves, (r) => r._y);

      cursor = start + g.leaves.length * rowH + gap;
    });

    const axisY = cursor - gap + 10;
    const H = axisY + bottom;
    const rootY = d3.mean(groups, (g) => g.y);

    const svg = d3.select(host)
        .append('svg')
        .attr('viewBox', `0 0 ${W} ${H}`)
        .attr('width', '100%')
        .attr('role', 'img')
        .attr('aria-label', `Calorias por porção de ${total} bebidas, agrupadas por tipo. A opacidade aumenta com as calorias.`);

    // Grelha e eixo
    const grid = svg.append('g')
        .attr('class', 'axis')
        .attr('transform', `translate(0,${axisY})`)
        .call(
            d3.axisBottom(x)
                .ticks(Math.max(4, (W - leftBlock - rightM) / 90))
                .tickSize(-(axisY - top + 8))
                .tickPadding(10)
        );

    grid.select('.domain').remove();

    svg.append('text')
        .attr('class', 'axis-title')
        .attr('x', (x.range()[0] + x.range()[1]) / 2)
        .attr('y', axisY + 44)
        .attr('text-anchor', 'middle')
        .text('Calorias por porção (kcal)');

    const branches = [];

    const link = (x0, y0, x1, y1) => {
      const c = (x1 - x0) * 0.55;
      return `M${x0},${y0}C${x0 + c},${y0} ${x1 - c},${y1} ${x1},${y1}`;
    };

    // Raiz -> grupos
    groups.forEach((g) => {
      branches.push(
          svg.append('path')
              .attr('d', link(rootX, rootY, gx, g.y))
              .attr('fill', 'none')
              .attr('stroke', INK)
              .attr('stroke-opacity', 0.55)
              .attr('stroke-linecap', 'round')
              .attr('stroke-width', Math.min(9, 2 + g.leaves.length / 4))
              .node()
      );
    });

    // Círculo principal
    svg.append('circle')
        .attr('cx', rootX)
        .attr('cy', rootY)
        .attr('r', 8)
        .attr('fill', INK);

    // Ramos de cada categoria
    groups.forEach((g) => {

      const leaves = svg.selectAll(null)
          .data(g.leaves)
          .enter()
          .append('g')
          .attr('class', 'leaf')
          .on('pointermove', (ev, r) => showTip(tipHTML(r, 'serving', g.color), ev))
          .on('pointerleave', hideTip)
          .on('click', (ev, r) => pick(r));

      // Área de interação
      leaves.append('rect')
          .attr('class', 'hit')
          .attr('x', leftBlock - 6)
          .attr('y', (r) => r._y - rowH / 2)
          .attr('width', W - leftBlock + 6)
          .attr('height', rowH);

      leaves.each(function (r) {
        const sel = d3.select(this);
        const lx = x(r.cal);

        // Ramo com opacidade proporcional às calorias
        branches.push(
            sel.append('path')
                .attr('class', 'drink-branch')
                .attr('d', link(gx, g.y, leftBlock, r._y) + `L${lx},${r._y}`)
                .attr('fill', 'none')
                .attr('stroke', g.color)
                .attr('stroke-opacity', opacityScale(r.cal))
                .attr('stroke-width', 2.4)
                .attr('stroke-linecap', 'round')
                .node()
        );

        // Círculo da bebida
        sel.append('circle')
            .attr('class', 'dot')
            .attr('cx', lx)
            .attr('cy', r._y)
            .attr('r', 5.5)
            .attr('fill', g.color)
            .attr('fill-opacity', opacityScale(r.cal))
            .attr('stroke', '#fff')
            .attr('stroke-width', 1.5);

        sel.append('text')
            .attr('class', 'badge-svg')
            .attr('x', lx)
            .attr('y', r._y);

        // Os nomes e valores mantêm-se totalmente legíveis
        const label = sel.append('text')
            .attr('x', lx + 12)
            .attr('y', r._y)
            .attr('dominant-baseline', 'central');

        label.append('tspan')
            .text(trunc(r.family));

        label.append('tspan')
            .attr('class', 'val')
            .attr('dx', 6)
            .text(r.cal);

        if (r.size === null) {
          label.append('tspan')
              .attr('class', 'sub')
              .attr('dx', 5)
              .text('· único');
        }
      });
    });

    // Círculos de origem e nomes das categorias
    // Substituem os títulos repetidos no topo de cada grupo
    groups.forEach((g) => {
      const groupNode = svg.append('g')
          .attr('class', 'drink-group-node');

      groupNode.append('circle')
          .attr('cx', gx)
          .attr('cy', g.y)
          .attr('r', 8)
          .attr('fill', g.color)
          .attr('stroke', INK)
          .attr('stroke-width', 2);

      groupNode.append('title')
          .text(`${g.label}: ${g.leaves.length} bebidas`);

      const lines = g.id === 'refri'
          ? ['Refrigerantes,', 'leite e sumos']
          : g.id === 'batidos'
              ? ['Batidos e', 'smoothies']
              : ['Café e chá'];

      const text = groupNode.append('text')
          .attr('class', 'group-head')
          .attr('x', gx - 12)
          .attr('y', g.y - 20 - (lines.length - 1) * 15)
          .attr('text-anchor', 'end')
          .attr('fill', INK);

      lines.forEach((line, i) => {
        text.append('tspan')
            .attr('x', gx - 12)
            .attr('dy', i === 0 ? 0 : 15)
            .text(line);
      });

      text.append('tspan')
          .attr('x', gx - 12)
          .attr('dy', 15)
          .attr('font-size', 11.5)
          .attr('font-weight', 500)
          .text(`${g.leaves.length} ${g.leaves.length === 1 ? 'bebida' : 'bebidas'}`);
    });

    // Seleção A/B nas folhas
    drinksSelUpdate = () => {
      svg.selectAll('.leaf').each(function (r) {
        const key = picked.A === r ? 'A' : picked.B === r ? 'B' : null;
        const sel = d3.select(this);
        const g = DRINK_GROUPS.find((d) => d.test(r));

        sel.select('.dot')
            .attr('r', key ? 10 : 5.5)
            .attr('fill', key === 'A' ? INK : key === 'B' ? '#fff' : g.color)
            .attr('fill-opacity', key ? 1 : opacityScale(r.cal))
            .attr('stroke', key ? INK : '#fff')
            .attr('stroke-width', key ? 2.5 : 1.5);

        sel.select('.badge-svg')
            .text(key || '')
            .attr('fill', key === 'A' ? '#fff' : INK);
      });
    };

    drinksSelUpdate();

    // Resumo dos resultados apresentados
    const shown = groups.flatMap((g) => g.leaves);
    const mx = d3.greatest(shown, (r) => r.cal);
    const zero = shown.filter((r) => r.cal === 0).length;

    $('#drinks-summary').textContent =
        `${total} ${total === 1 ? 'bebida apresentada' : 'bebidas apresentadas'} · ` +
        `Máximo: ${mx.name} (${mx.cal} kcal) · ` +
        `${zero} com 0 kcal.`;

    // Entrada: os ramos crescem a partir da raiz
    if (animate && !RM) {
      branches.forEach((p, i) => {
        const len = p.getTotalLength();

        d3.select(p)
            .attr('stroke-dasharray', len)
            .attr('stroke-dashoffset', len)
            .transition()
            .delay(Math.min(i * 10, 600))
            .duration(700)
            .ease(d3.easeCubicOut)
            .attr('stroke-dashoffset', 0)
            .on('end', function () {
              d3.select(this).attr('stroke-dasharray', null);
            });
      });

      svg.selectAll('.leaf .dot, .leaf text')
          .attr('opacity', 0)
          .transition()
          .delay((d, i) => 250 + Math.min(i * 8, 500))
          .duration(350)
          .attr('opacity', 1);
    }
  }

  function initDrinks() {
    const seg = $('#size-seg');

    // Seleção do tamanho
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;

      dState.size = b.dataset.size;

      $$('button', seg).forEach((x) =>
          x.setAttribute('aria-pressed', String(x === b))
      );

      drawDrinks(true);
    });

    // Filtros das categorias
    const chips = $('#group-chips');

    chips.innerHTML = DRINK_GROUPS.map((g) =>
        `<button type="button" class="chip" data-g="${g.id}" aria-pressed="true" style="--c:${g.color}"><i></i>${esc(g.label)}</button>`
    ).join('');

    chips.addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;

      const on = b.getAttribute('aria-pressed') !== 'true';

      b.setAttribute('aria-pressed', String(on));

      on
          ? dState.groups.add(b.dataset.g)
          : dState.groups.delete(b.dataset.g);

      drawDrinks(true);
    });

    // Pesquisa de bebidas em tempo real
    const search = $('#drinks-search');
    const clear = $('#drinks-clear');

    if (search) {
      search.addEventListener('input', () => {
        dState.search = search.value.trim();

        // Sem animação para tornar a pesquisa mais rápida
        drawDrinks(false);
      });

      search.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          search.value = '';
          dState.search = '';
          drawDrinks(false);
        }
      });
    }

    // Botão para limpar a pesquisa
    if (clear && search) {
      clear.addEventListener('click', () => {
        search.value = '';
        dState.search = '';
        drawDrinks(false);
        search.focus();
      });
    }

    subs.push(() => drinksSelUpdate());
  }

  /* =====================================================================
     7. Vistas 3 e 4 · Dispersão calorias vs proteína (zoom, filtros, A/B)
     ===================================================================== */
  const LIMITS = [
    { k: 'cal', label: 'Calorias máx.', unit: 'kcal', max: true },
    { k: 'sodium', label: 'Sódio máx.', unit: 'mg', max: true },
    { k: 'sugars', label: 'Açúcares máx.', unit: 'g', max: true },
    { k: 'protein', label: 'Proteína mín.', unit: 'g', max: false },
  ];
  let scUid = 0;

  function createScatter(host, opts = {}) {
    const uid = 'sc' + (++scUid);

    // Excluir bebidas apenas na vista de calorias vs proteína.
    // Na comparação de produtos continua a ser utilizado o dataset completo.
    const scatterData = opts.excludeDrinks
        ? DATA.filter((r) => !isDrink(r))
        : DATA;

    // Categorias disponíveis nesta visualização.
    const scatterGroups = GROUPS
        .filter((g) => scatterData.some((r) => r.group === g.id))
        .map((g) => ({
          ...g,
          label: opts.excludeDrinks && g.id === 'Batidos e gelados'
              ? 'Gelados'
              : g.id,
        }));

    // Manter a designação dos gelados coerente com a legenda.
    const scatterGroupLabel = (r) =>
        opts.excludeDrinks && r.group === 'Batidos e gelados'
            ? 'Gelados'
            : r.group;

    host.innerHTML = `
      <div class="sc-main">
        <div class="sc-plot">
          <div class="sc-tools"><span class="sc-hint">Scroll para aproximar · arrastar para mover · duplo clique repõe</span>
            <button type="button" class="btn ghost small" data-reset-zoom>Repor zoom</button></div>
        </div>
        <aside class="sc-side">
          <h3>Categorias</h3>
          <div class="quick"><button type="button" class="btn ghost small" data-all>Todas</button><button type="button" class="btn ghost small" data-none>Nenhuma</button></div>
          <ul class="sc-legend"></ul>
          <h3>Tamanho = sódio</h3>
          <div class="sc-size"></div>
        </aside>
      </div>
      <details class="panel sc-filters" ${opts.filtersOpen ? 'open' : ''}>
        <summary>Filtros</summary>
        <div class="filters-grid">
          <div>
            <div class="sc-search"><input type="search" placeholder="Pesquisar um produto…" aria-label="Pesquisar um produto" autocomplete="off"><ul class="sc-suggest" hidden></ul></div>
            <div class="seg" role="group" aria-label="Base de comparação">
              <button type="button" data-mode="serving" aria-pressed="true">Por porção</button>
              <button type="button" data-mode="per100" aria-pressed="false">${opts.excludeDrinks ? 'Por 100 g' : 'Por 100 g/ml'}</button>
            </div>
          </div>
          <div class="limits"></div>
        </div>
        <div class="filters-foot"><button type="button" class="btn" data-reset>Repor filtros</button><p class="count" aria-live="polite"></p></div>
      </details>`;

    const q = (s) => host.querySelector(s);
    const qa = (s) => [...host.querySelectorAll(s)];

    const st = {
      mode: 'serving',
      search: '',
      cats: new Set(scatterGroups.map((g) => g.id)),
      limits: {},
      hoverCat: null,
    };

    const M = { top: 14, right: 18, bottom: 54, left: 62 };
    const HT = opts.compact ? 430 : 540;
    let W = 0, H = 0, xB, yB, rB, tf = d3.zoomIdentity, intro = true;
    let svg, plot, gxA, gyA, ptsG, ovG, refPath, refLabel, emptyMsg, xTitle, yTitle, zoomBeh;

    const m = (r, k) => metric(r, k, st.mode);

    const passBase = (r) =>
        LIMITS.every((l) => (l.max ? m(r, l.k) <= st.limits[l.k] + 1e-9 : m(r, l.k) >= st.limits[l.k] - 1e-9)) &&
        (!st.search || norm(r.name).includes(norm(st.search)));

    const pass = (r) => st.cats.has(r.group) && passBase(r);

    /* --- controlos --- */
    function buildLimits() {
      const step = st.mode === 'serving'
          ? { cal: 10, sodium: 10, sugars: 1, protein: 1 }
          : { cal: 5, sodium: 10, sugars: 1, protein: 0.5 };

      q('.limits').innerHTML = LIMITS.map((l) => {
        const mx = Math.ceil(d3.max(scatterData, (r) => m(r, l.k)) / step[l.k]) * step[l.k];

        st.limits[l.k] = l.max ? mx : 0;

        return `<label class="lim"><span>${l.label}</span><input type="range" data-k="${l.k}" min="0" max="${mx}" step="${step[l.k]}" value="${l.max ? mx : 0}" aria-label="${l.label}"><output data-out="${l.k}"></output></label>`;
      }).join('');

      qa('.limits input').forEach((inp) => inp.addEventListener('input', () => {
        st.limits[inp.dataset.k] = +inp.value;
        refreshOut();
        draw();
      }));

      refreshOut();
    }

    function refreshOut() {
      LIMITS.forEach((l) => {
        q(`[data-out="${l.k}"]`).textContent = `${l.max ? '≤' : '≥'} ${nf.format(st.limits[l.k])} ${l.unit}`;
      });
    }

    // Legenda ajustada aos produtos disponíveis na visualização.
    const legend = q('.sc-legend');

    legend.innerHTML = scatterGroups.map((g) =>
        `<li data-g="${g.id}"><label><input type="checkbox" checked><span class="sw" style="--c:${g.color}"></span><span>${esc(g.label)}</span><span class="cnt"></span></label></li>`
    ).join('');

    qa('.sc-legend li').forEach((li) => {
      const id = li.dataset.g;

      li.querySelector('input').addEventListener('change', (e) => {
        e.target.checked ? st.cats.add(id) : st.cats.delete(id);
        draw();
      });

      li.addEventListener('pointerenter', () => {
        st.hoverCat = id;
        draw();
      });

      li.addEventListener('pointerleave', () => {
        st.hoverCat = null;
        draw();
      });
    });

    const setAllCats = (on) => {
      st.cats = new Set(on ? scatterGroups.map((g) => g.id) : []);
      qa('.sc-legend input').forEach((i) => { i.checked = on; });
      draw();
    };

    q('[data-all]').addEventListener('click', () => setAllCats(true));
    q('[data-none]').addEventListener('click', () => setAllCats(false));

    qa('[data-mode]').forEach((b) => b.addEventListener('click', () => {
      st.mode = b.dataset.mode;
      qa('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      buildLimits();
      setupScales();
      resetZoom(false);
      intro = true;
      draw();
    }));

    q('[data-reset]').addEventListener('click', () => {
      st.mode = 'serving';
      st.search = '';
      q('.sc-search input').value = '';
      q('.sc-suggest').hidden = true;
      qa('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.mode === 'serving')));
      setAllCatsSilent();
      buildLimits();
      setupScales();
      resetZoom(false);
      draw();
    });

    function setAllCatsSilent() {
      st.cats = new Set(scatterGroups.map((g) => g.id));
      qa('.sc-legend input').forEach((i) => { i.checked = true; });
    }

    q('[data-reset-zoom]').addEventListener('click', () => resetZoom(true));

    // Pesquisa com sugestões.
    // Na vista de calorias vs proteína não são sugeridas bebidas.
    const input = q('.sc-search input');
    const sugg = q('.sc-suggest');
    let suggRows = [];

    input.addEventListener('input', () => {
      st.search = input.value.trim();

      draw();

      if (st.search.length < 2) {
        sugg.hidden = true;
        return;
      }

      suggRows = scatterData.filter((r) => norm(r.name).includes(norm(st.search))).slice(0, 6);

      sugg.innerHTML = suggRows.map((r, i) =>
          `<li><button type="button" data-i="${i}"><span class="dot" style="background:${GROUP_COLOR[r.group]}"></span>${esc(r.name)}</button></li>`
      ).join('');

      sugg.hidden = !suggRows.length;
    });

    sugg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;

      const r = suggRows[+b.dataset.i];

      sugg.hidden = true;

      if (r !== picked.A && r !== picked.B) pick(r);

      focusOn(r);
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.sc-search')) sugg.hidden = true;
    });

    /* --- escalas e estrutura --- */
    function setupScales() {
      xB = d3.scaleLinear()
          .domain([0, d3.max(scatterData, (r) => m(r, 'cal')) * 1.06])
          .range([0, W]);

      yB = d3.scaleLinear()
          .domain([0, d3.max(scatterData, (r) => m(r, 'protein')) * 1.1])
          .range([H, 0]);

      const maxNa = d3.max(scatterData, (r) => m(r, 'sodium'));

      rB = d3.scaleSqrt()
          .domain([0, maxNa])
          .range([3, 18]);

      // legenda de tamanho
      const vals = d3.ticks(0, maxNa, 3).filter((v) => v > 0).slice(-3);

      const lg = d3.select(q('.sc-size'))
          .html('')
          .append('svg')
          .attr('width', 196)
          .attr('height', 60);

      vals.forEach((v, i) => {
        const cx = 33 + i * 65;

        lg.append('circle')
            .attr('cx', cx)
            .attr('cy', 22)
            .attr('r', rB(v));

        lg.append('text')
            .attr('x', cx)
            .attr('y', 54)
            .text(`${nf0.format(v)} mg`);
      });
    }

    function build() {
      const wrap = q('.sc-plot');
      const w = wrap.clientWidth || 800;

      W = Math.max(300, w - 8) - M.left - M.right;
      H = HT - M.top - M.bottom;

      d3.select(wrap).select('svg').remove();

      svg = d3.select(wrap)
          .append('svg')
          .attr('viewBox', `0 0 ${W + M.left + M.right} ${HT}`)
          .attr('width', '100%')
          .attr('role', 'img')
          .attr('aria-label', opts.excludeDrinks
              ? 'Dispersão: calorias e proteína dos produtos alimentares, excluindo bebidas. O tamanho do círculo representa o sódio.'
              : 'Dispersão: calorias (horizontal) e proteína (vertical) de cada produto; o tamanho do círculo é o sódio.');

      const root = svg.append('g')
          .attr('transform', `translate(${M.left},${M.top})`);

      root.append('clipPath')
          .attr('id', `clip-${uid}`)
          .append('rect')
          .attr('width', W)
          .attr('height', H);

      gxA = root.append('g')
          .attr('class', 'axis')
          .attr('transform', `translate(0,${H})`);

      gyA = root.append('g')
          .attr('class', 'axis');

      plot = root.append('g');

      plot.append('rect')
          .attr('width', W)
          .attr('height', H)
          .attr('fill', 'transparent');

      const clipped = plot.append('g')
          .attr('clip-path', `url(#clip-${uid})`);

      refPath = clipped.append('path')
          .attr('class', 'ref-line');

      refLabel = clipped.append('text')
          .attr('class', 'ref-label')
          .attr('text-anchor', 'end');

      ptsG = clipped.append('g');
      ovG = clipped.append('g');

      emptyMsg = clipped.append('text')
          .attr('class', 'empty-msg')
          .attr('x', W / 2)
          .attr('y', H / 2)
          .attr('display', 'none')
          .text('Nenhum produto cumpre estes filtros. Usa “Repor filtros”.');

      xTitle = root.append('text')
          .attr('class', 'axis-title')
          .attr('x', W / 2)
          .attr('y', H + 44)
          .attr('text-anchor', 'middle');

      yTitle = root.append('text')
          .attr('class', 'axis-title')
          .attr('transform', `translate(-46,${H / 2}) rotate(-90)`)
          .attr('text-anchor', 'middle');

      zoomBeh = d3.zoom()
          .scaleExtent([1, 20])
          .extent([[0, 0], [W, H]])
          .translateExtent([[0, 0], [W, H]])
          .on('zoom', (e) => {
            tf = e.transform;
            draw();
          });

      plot.call(zoomBeh)
          .on('dblclick.zoom', null)
          .on('dblclick', () => resetZoom(true));

      tf = d3.zoomIdentity;
    }

    function resetZoom(animated) {
      if (!plot) return;

      if (animated && !RM) {
        plot.transition()
            .duration(400)
            .call(zoomBeh.transform, d3.zoomIdentity);
      } else {
        plot.call(zoomBeh.transform, d3.zoomIdentity);
      }
    }

    function focusOn(r) {
      if (!plot || !scatterData.includes(r) || !pass(r)) return;

      const k = 4;
      const px = xB(m(r, 'cal'));
      const py = yB(m(r, 'protein'));

      const t = d3.zoomIdentity
          .translate(W / 2 - k * px, H / 2 - k * py)
          .scale(k);

      if (RM) {
        plot.call(zoomBeh.transform, t);
      } else {
        plot.transition()
            .duration(600)
            .call(zoomBeh.transform, t);
      }
    }

    /* --- desenho --- */
    function draw() {
      if (!svg) return;

      const xz = tf.rescaleX(xB);
      const yz = tf.rescaleY(yB);

      gxA.call(
          d3.axisBottom(xz)
              .ticks(Math.max(4, W / 90))
              .tickSize(-H)
              .tickPadding(8)
      ).select('.domain').remove();

      gyA.call(
          d3.axisLeft(yz)
              .ticks(Math.max(4, H / 60))
              .tickSize(-W)
              .tickPadding(8)
      ).select('.domain').remove();

      const per = st.mode === 'serving'
          ? 'por porção'
          : opts.excludeDrinks ? 'por 100 g' : 'por 100 g/ml';

      xTitle.text(`Calorias ${per} (kcal)`);
      yTitle.text(`Proteína ${per} (g)`);

      // linha de referência: 10 g de proteína por 100 kcal
      const [x0, x1] = xz.domain();
      const [, y1] = yz.domain();

      refPath.attr(
          'd',
          `M${xz(x0)},${yz(0.1 * x0)}L${xz(x1)},${yz(0.1 * x1)}`
      );

      const xl = Math.max(x0, Math.min(x1 * 0.97, (y1 * 0.92) / 0.1));

      refLabel
          .attr('x', xz(xl) - 8)
          .attr('y', yz(0.1 * xl) - 8)
          .text('10 g de proteína por 100 kcal');

      // Apenas os produtos disponíveis nesta visualização.
      // Na vista de comparação (opts.onlyPicked): com A e B escolhidos, só esses dois ficam no gráfico;
      // ao remover um deles, todos os produtos voltam a aparecer.
      const hideOthers = opts.onlyPicked && picked.A && picked.B;

      const data = scatterData
          .filter((r) => (hideOthers ? r === picked.A || r === picked.B : pass(r)))
          .sort((a, b) => m(b, 'sodium') - m(a, 'sodium'));

      emptyMsg.attr('display', data.length ? 'none' : null);

      const pts = ptsG.selectAll('circle')
          .data(data, (d) => d.id)
          .join(
              (enter) => enter.append('circle')
                  .attr('class', 'pt')
                  .attr('r', 0)
                  .on('pointermove', (ev, d) => showTip(
                      tipHTML(d, st.mode, GROUP_COLOR[d.group], scatterGroupLabel(d)),
                      ev
                  ))
                  .on('pointerleave', hideTip)
                  .on('click', (ev, d) => pick(d)),
              (update) => update,
              (exit) => exit.remove(),
          )
          .order()
          .attr('cx', (d) => xz(m(d, 'cal')))
          .attr('cy', (d) => yz(m(d, 'protein')))
          .attr('fill', (d) => GROUP_COLOR[d.group])
          .attr('opacity', (d) => (st.hoverCat && st.hoverCat !== d.group ? 0.1 : 0.85));

      if (intro) {
        intro = false;

        pts.transition()
            .delay((d, i) => (RM ? 0 : i * 2))
            .duration(dur(650))
            .ease(d3.easeBackOut.overshoot(1.6))
            .attr('r', (d) => rB(m(d, 'sodium')));
      } else {
        pts.filter(function () {
          return !d3.active(this);
        }).attr('r', (d) => rB(m(d, 'sodium')));
      }

      // anéis A / B
      const ovData = ['A', 'B']
          .map((k) => [k, picked[k]])
          .filter(([, r]) => r && data.includes(r));

      ovG.selectAll('g.mark')
          .data(ovData, (d) => d[0])
          .join(
              (enter) => {
                const g = enter.append('g')
                    .attr('class', 'mark')
                    .attr('pointer-events', 'none');

                g.append('circle');
                g.append('text');

                return g;
              },
          )
          .attr('transform', (d) => `translate(${xz(m(d[1], 'cal'))},${yz(m(d[1], 'protein'))})`)
          .each(function (d) {
            const rr = rB(m(d[1], 'sodium')) + 5;
            const g = d3.select(this);

            g.select('circle')
                .attr('r', rr)
                .attr('class', `ring ring-${d[0]}`);

            g.select('text')
                .attr('class', 'ring-label')
                .attr('y', -rr - 5)
                .style('text-anchor', xz(m(d[1], 'cal')) < 110 ? 'start' : xz(m(d[1], 'cal')) > W - 110 ? 'end' : 'middle')
                .text(d[1].name);
          });

      // Contagens e legenda baseadas nos produtos desta visualização.
      const base = scatterData.filter(passBase);

      qa('.sc-legend li').forEach((li) => {
        const id = li.dataset.g;

        li.querySelector('.cnt').textContent =
            base.filter((r) => r.group === id).length;
      });

      q('.count').textContent =
          `A mostrar ${data.length} de ${scatterData.length} produtos`;
    }

    function render() {
      build();

      if (!st.limits.cal) buildLimits();

      setupScales();

      intro = true;

      draw();
    }

    subs.push(() => {
      if (isVisible(host)) draw();
    });

    return { render };
  }

  /* =====================================================================
     8. Vista 4 · Valor diário, diferenças e alternativas
     ===================================================================== */
  const DV_ROWS = [['fat', 'Gordura total'], ['sat', 'Gordura saturada'], ['chol', 'Colesterol'], ['sodium', 'Sódio'], ['carbs', 'Hidratos de carbono']];

  const DIFF_ROWS = [
    { k: 'cal', label: 'Calorias', unit: ' kcal', up: false },
    { k: 'protein', label: 'Proteína', unit: ' g', up: true },
    { k: 'satFat', label: 'Gordura saturada', unit: ' g', up: false },
    { k: 'sodium', label: 'Sódio', unit: ' mg', up: false },
    { k: 'sugars', label: 'Açúcares', unit: ' g', up: false },
  ];

  function drawDV() {
    const host = $('#dv-chart');
    if (!isVisible(host)) return;
    const W = Math.max(host.clientWidth, 420);
    host.textContent = '';
    const keys = ['A', 'B'].filter((k) => picked[k]);
    $('#dv-legend').innerHTML = keys.map((k) => `<span class="key"><i class="sw-box sw-${k.toLowerCase()}"></i>${esc(picked[k].name)}</span>`).join('');
    if (!keys.length) { host.innerHTML = '<p class="empty">Escolhe um produto no gráfico acima para ver a % do valor diário.</p>'; return; }

    const mg = { top: 34, right: 56, bottom: 14, left: W < 560 ? 110 : 160 };
    const bandH = keys.length * 20 + 26;
    const H = mg.top + DV_ROWS.length * bandH + mg.bottom;
    const maxV = d3.max(keys.flatMap((k) => DV_ROWS.map(([f]) => picked[k].dv[f])));
    const xMax = Math.max(50, Math.ceil(maxV / 10) * 10);
    const x = d3.scaleLinear().domain([0, xMax]).range([0, W - mg.left - mg.right]);

    const svg = d3.select(host).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', '100%').attr('role', 'img')
        .attr('aria-label', 'Percentagem do valor diário por nutriente, por porção, para os produtos escolhidos.');
    const g = svg.append('g').attr('transform', `translate(${mg.left},0)`);

    [5, 20].forEach((p) => {
      g.append('line').attr('x1', x(p)).attr('x2', x(p)).attr('y1', mg.top - 8).attr('y2', H - mg.bottom).attr('stroke', INK).attr('stroke-opacity', 0.45).attr('stroke-dasharray', '4 4');
      g.append('text').attr('x', x(p)).attr('y', mg.top - 14).attr('text-anchor', 'middle').attr('font-size', 12).attr('font-weight', 600).text(`${p} %`);
    });
    g.append('line').attr('x1', 0).attr('x2', 0).attr('y1', mg.top - 8).attr('y2', H - mg.bottom).attr('stroke', INK).attr('stroke-width', 1.5);

    DV_ROWS.forEach(([f, label], i) => {
      const y0 = mg.top + i * bandH;
      g.append('text').attr('x', -12).attr('y', y0 + bandH / 2 - 2).attr('text-anchor', 'end').attr('dominant-baseline', 'central').attr('font-size', 14).attr('font-weight', 600).text(label);
      keys.forEach((k, j) => {
        const v = picked[k].dv[f];
        const by = y0 + 8 + j * 20;
        const bar = g.append('rect').attr('x', 0).attr('y', by).attr('height', 16).attr('rx', 3).attr('width', 0)
            .attr('fill', k === 'A' ? INK : '#fff').attr('stroke', INK).attr('stroke-width', 2);
        bar.transition().duration(dur(600)).delay(i * 50).ease(d3.easeCubicOut).attr('width', Math.max(x(v), v ? 3 : 0));
        g.append('text').attr('x', x(v) + 8).attr('y', by + 8).attr('dominant-baseline', 'central').attr('font-size', 12.5).attr('font-weight', 700).text(`${v} %`);
      });
    });
  }

  function drawDiff() {
    const host = $('#diff-chart');
    if (!isVisible(host)) return;
    const W = Math.max(host.clientWidth, 420);
    host.textContent = '';
    const leg = $('#diff-legend');
    const A = picked.A, B = picked.B;
    $('#diff-title').textContent = A && B ? `Diferença de ${A.name} para ${B.name} (por porção)` : 'Diferença entre os produtos (por porção)';
    if (!(A && B)) {
      leg.innerHTML = '';
      host.innerHTML = '<p class="empty">Escolhe dois produtos para ver a diferença entre eles.</p>';
      return;
    }
    leg.innerHTML = '<span class="key"><i class="sw-box"></i>mais ligeiro (menos kcal, gordura, sódio e açúcares; mais proteína)</span><span class="key"><i class="sw-box sw-worse"></i>mais energético</span><span class="key">Barras limitadas a ±100 %; o triângulo marca uma diferença maior.</span>';

    const rows = DIFF_ROWS.map((r) => {
      const a = A[r.k], b = B[r.k], d = b - a;
      return { ...r, a, b, d, pct: a === 0 ? null : (d / a) * 100, better: d === 0 ? null : (r.up ? d > 0 : d < 0) };
    });
    const mg = { top: 62, right: W < 640 ? 150 : 210, bottom: 12, left: W < 560 ? 100 : 160 };
    const rowH = 50;
    const H = mg.top + rows.length * rowH + mg.bottom;
    const pw = W - mg.left - mg.right, half = pw / 2;

    const svg = d3.select(host).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', '100%').attr('role', 'img')
        .attr('aria-label', `Diferença de ${B.name} face a ${A.name} em calorias, proteína, gordura saturada, sódio e açúcares.`);
    const pid = `hatch-${Math.random().toString(36).slice(2, 7)}`;
    const pat = svg.append('defs').append('pattern').attr('id', pid).attr('patternUnits', 'userSpaceOnUse').attr('width', 7).attr('height', 7).attr('patternTransform', 'rotate(45)');
    pat.append('rect').attr('width', 7).attr('height', 7).attr('fill', '#fff');
    pat.append('line').attr('x1', 0).attr('y1', 0).attr('x2', 0).attr('y2', 7).attr('stroke', INK).attr('stroke-width', 2.4);

    const g = svg.append('g').attr('transform', `translate(${mg.left},0)`);
    const head = (x, anchor, l1, l2) => {
      const t = g.append('text').attr('x', x).attr('text-anchor', anchor).attr('font-size', 12.5).attr('fill', '#5f5c55');
      t.append('tspan').attr('x', x).attr('y', mg.top - 38).attr('font-weight', 700).attr('fill', INK).text(l1);
      t.append('tspan').attr('x', x).attr('y', mg.top - 21).text(l2);
    };
    head(half - 8, 'end', `← ${B.name}`, `tem menos que ${A.name}`);
    head(half + 8, 'start', `${B.name} →`, `tem mais que ${A.name}`);

    rows.forEach((r, i) => {
      const y0 = mg.top + i * rowH;
      const cy = y0 + rowH / 2;
      g.append('text').attr('x', -12).attr('y', cy - 8).attr('text-anchor', 'end').attr('font-size', 14).attr('font-weight', 600).text(r.label);
      g.append('text').attr('x', -12).attr('y', cy + 9).attr('text-anchor', 'end').attr('font-size', 12).attr('fill', '#5f5c55').text(`${nf.format(r.a)} → ${nf.format(r.b)}${r.unit}`);

      if (r.d !== 0) {
        const dir = r.d > 0 ? 1 : -1;
        const len = r.pct === null ? half : Math.min(Math.abs(r.pct), 100) / 100 * half;
        const over = r.pct === null || Math.abs(r.pct) > 100;
        const rect = g.append('rect').attr('y', cy - 12).attr('height', 24).attr('rx', 3).attr('stroke', INK).attr('stroke-width', 2)
            .attr('fill', r.better === false ? `url(#${pid})` : '#fff')
            .attr('x', half).attr('width', 0);
        rect.transition().duration(dur(650)).delay(i * 60).ease(d3.easeCubicOut)
            .attr('x', dir > 0 ? half : half - len).attr('width', len);
        if (over) {
          const ex = half + dir * half;
          g.append('path').attr('d', `M${ex},${cy - 12}L${ex + dir * 9},${cy}L${ex},${cy + 12}Z`).attr('fill', INK).attr('opacity', 0)
              .transition().delay(dur(650) + i * 60).duration(dur(200)).attr('opacity', 1);
        }
      }
      const lx = pw + 22;
      const l1 = g.append('text').attr('x', lx).attr('y', cy - 3).attr('font-size', 14).attr('font-weight', 800);
      l1.text(r.d === 0 ? `0${r.unit}` : `${signed(r.d)}${r.unit}`);
      const verdict = r.better === null ? 'igual' : r.better ? 'mais ligeiro' : 'mais energético';
      const pctTxt = r.d === 0 ? '' : r.pct === null ? 'partindo de 0 · ' : `${signed(Math.round(r.pct))} % · `;
      g.append('text').attr('x', lx).attr('y', cy + 14).attr('font-size', 12.5).attr('fill', '#5f5c55').text(`${pctTxt}${verdict}`);
    });
    g.append('line').attr('x1', half).attr('x2', half).attr('y1', mg.top - 8).attr('y2', H - mg.bottom).attr('stroke', INK).attr('stroke-width', 1.8);
  }

  function drawAlts() {
    const list = $('#alts-list');
    const A = picked.A;
    if (!A) { list.innerHTML = '<li class="empty">Escolhe o produto A para ver alternativas mais leves.</li>'; return; }
    const alts = DATA.filter((r) => r.group === A.group && r !== A && r.cal < A.cal && r.protein >= 0.8 * A.protein)
        .sort((a, b) => a.cal - b.cal).slice(0, 5);
    if (!alts.length) { list.innerHTML = `<li class="empty">Não há alternativas mais leves que ${esc(A.name)} com proteína semelhante nesta categoria.</li>`; return; }
    list.innerHTML = alts.map((r, i) => `<li><button type="button" data-i="${i}"><span>${esc(r.name)}${r === picked.B ? ' · B atual' : ''}</span><span class="alt-d">${signed(r.cal - A.cal)} kcal</span><span class="alt-meta">${r.cal} kcal · ${nf.format(r.protein)} g de proteína · ${nf0.format(r.sodium)} mg de sódio</span></button></li>`).join('');
    list._alts = alts;
  }

  $('#alts-list').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    picked.B = $('#alts-list')._alts[+b.dataset.i];
    emit();
  });

  const drawCompare = () => { drawDV(); drawDiff(); drawAlts(); };

  /* =====================================================================
     9. Navegação, animações de entrada e arranque
     ===================================================================== */
  const VIEWS = ['home', 'bebidas', 'scatter', 'comparar'];

  const TITLES = {
    home: 'Mc Nutrition',
    bebidas: 'Bebidas',
    scatter: 'Calorias vs proteína',
    comparar: 'Comparar produtos'
  };

  let scMain, scCmp, ready = false, leaving = false;

  function currentView() {
    const h = location.hash.replace(/^#\/?/, '');
    return VIEWS.includes(h) ? h : 'home';
  }

  function route() {
    const v = currentView();
    VIEWS.forEach((n) => { $('#view-' + n).hidden = n !== v; });
    document.body.dataset.view = v;
    document.title = v === 'home' ? 'Mc Nutrition' : `${TITLES[v]} · Mc Nutrition`;
    $$('.mini-menu a').forEach((a) => (a.dataset.go === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    closeMenu();
    hideTip();
    window.scrollTo(0, 0);
    const home = $('#view-home');
    home.classList.remove('leaving');
    $$('.door-wrap', home).forEach((d) => d.classList.remove('chosen'));
    leaving = false;
    if (!ready) return;
    if (v === 'bebidas') drawDrinks(true);
    if (v === 'scatter') scMain.render();
    if (v === 'comparar') { scCmp.render(); drawCompare(); }
  }

  // da página inicial: o objeto escolhido cresce e os outros afastam-se antes de abrir o gráfico
  function go(view, trigger) {
    if (leaving) return;
    if (currentView() === 'home' && !RM) {
      const home = $('#view-home');
      const wrap = $$('.door-wrap', home).find((w) => w.querySelector(`[data-go="${view}"]`));
      leaving = true;
      home.classList.add('leaving');
      if (wrap) wrap.classList.add('chosen');
      setTimeout(() => { location.hash = '#/' + view; }, 560);
    } else {
      location.hash = '#/' + view;
    }
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-go]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    go(a.dataset.go, a);
  });

  window.addEventListener('hashchange', route);

  // mini-menu em ecrãs estreitos
  const menu = $('#mini-menu'), menuBtn = $('#menu-btn');

  function closeMenu() {
    menu.classList.remove('open');
    menuBtn.setAttribute('aria-expanded', 'false');
  }

  menuBtn.addEventListener('click', () => {
    const open = !menu.classList.contains('open');
    menu.classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
  });

  let rz;

  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      if (!ready) return;
      const v = currentView();
      if (v === 'bebidas') drawDrinks(false);
      if (v === 'scatter') scMain.render();
      if (v === 'comparar') { scCmp.render(); drawCompare(); }
    }, 180);
  });

  // factos reais do CSV nos objetos da página inicial
  function homeFacts() {
    const range = (rows) => `${nf0.format(d3.min(rows, (r) => r.cal))}–${nf0.format(d3.max(rows, (r) => r.cal))} kcal`;

    const fams = new Set(DRINKS.map((r) => r.family)).size;

    $('[data-fact="drinks"]').textContent = `${fams} bebidas · ${range(DRINKS)}`;

    const burgers = DATA.filter((r) => r.cat === 'Beef & Pork');

    $('[data-fact="burgers"]').textContent = `${burgers.length} sanduíches de vaca e porco · ${range(burgers)}`;

    const fries = DATA.filter((r) => /French Fries/.test(r.name));

    $('[data-fact="fries"]').textContent = `${fries.length} tamanhos · ${range(fries)}`;

    $$('[data-n="products"]').forEach((el) => {
      el.textContent = DATA.length;
    });
  }

  // Indicadores nutricionais introdutórios da página inicial
  function drawHomeStats() {
    const stats = [
      { id: 'stat-sodium', rows: DATA, test: (r) => r.dv.sodium >= 20, label: 'Produtos com 20% ou mais do valor diário de sódio',
        text: (c, n) => `${c} de ${n} produtos têm 20% ou mais do valor diário de sódio por porção` },
      { id: 'stat-fat', rows: DATA, test: (r) => r.dv.sat >= 20, label: 'Produtos com 20% ou mais do valor diário de gordura saturada',
        text: (c, n) => `${c} de ${n} produtos têm 20% ou mais do valor diário de gordura saturada por porção` },
      { id: 'stat-drinks', rows: DRINKS, test: (r) => r.cal === 0, label: 'Bebidas com 0 kcal por porção',
        text: (c, n) => `${c} de ${n} bebidas (contando cada tamanho) têm 0 kcal por porção` },
    ];

    // Anel mais grosso e com trilho visível sobre o cartão claro
    const arc = d3.arc()
        .innerRadius(32)
        .outerRadius(46)
        .startAngle(0)
        .cornerRadius(4);

    stats.forEach(({ id, rows, test, label, text }) => {
      const host = $('#' + id);

      if (!host) return;

      const count = rows.filter(test).length;

      const textEl = $('#' + id + '-text');
      if (textEl) textEl.textContent = text(count, rows.length);

      const ratio = rows.length ? count / rows.length : 0;

      const value = rows.length ? `${nf.format(ratio * 100)}%` : '—';

      const svg = d3.select(host)
          .html('')
          .append('svg')
          .attr('viewBox', '0 0 100 100')
          .attr('role', 'img')
          .attr('aria-label', `${label}: ${value} (${count} de ${rows.length})`);

      svg.append('title')
          .text(`${count} de ${rows.length} · ${value}`);

      const g = svg.append('g')
          .attr('transform', 'translate(50,50)');

      g.append('path')
          .attr('d', arc({ endAngle: 2 * Math.PI }))
          .attr('fill', '#fff')
          .attr('opacity', 0.5);

      if (ratio > 0) {
        g.append('path')
            .attr('d', arc({ endAngle: ratio * 2 * Math.PI }))
            .attr('fill', INK);
      }

      g.append('text')
          .attr('class', 'stat-value')
          .text(value);
    });
  }

  // Mascote: mostra factos calculados a partir do próprio CSV (nenhum valor inventado)
  function initMascot() {
    const btn = $('#mascot-btn');
    const bubble = $('#mascot-bubble');
    const text = $('#mascot-text');
    const closeBtn = $('#mascot-close');
    if (!btn || !bubble || !text) return;

    const foods = DATA.filter((r) => !isDrink(r));
    const maxNa = d3.greatest(DATA, (r) => r.sodium);
    const meat = DATA.filter((r) => r.cat === 'Beef & Pork');
    const maxProtMeat = d3.greatest(meat, (r) => r.protein);
    const minFood = d3.least(foods.filter((r) => r.cal > 0), (r) => r.cal);
    const zero = DRINKS.filter((r) => r.cal === 0).length;
    const kids = DATA.find((r) => r.name === 'Kids French Fries');
    const large = DATA.find((r) => r.name === 'Large French Fries');
    const maxDrink = d3.greatest(DRINKS, (r) => r.cal);

    const facts = [
      maxNa && `O ${maxNa.name} tem ${nf0.format(maxNa.sodium)} mg de sódio por porção, o valor mais alto do menu.`,
      maxProtMeat && `Entre os sanduíches de vaca e porco, o ${maxProtMeat.name} tem mais proteína: ${nf0.format(maxProtMeat.protein)} g.`,
      minFood && `O produto não-bebida com menos kcal é ${minFood.name}: ${nf0.format(minFood.cal)} kcal.`,
      zero && `${zero} bebidas do menu têm 0 kcal por porção.`,
      kids && large && `As batatas vão de ${nf0.format(kids.cal)} kcal (kids) a ${nf0.format(large.cal)} kcal (grandes).`,
      maxDrink && `A bebida com mais kcal é ${maxDrink.name}: ${nf0.format(maxDrink.cal)} kcal.`,
    ].filter(Boolean);

    let i = -1;
    btn.addEventListener('click', () => {
      i = (i + 1) % facts.length;
      text.textContent = facts[i];
      bubble.hidden = false; // se estava fechado, volta a abrir com o novo facto
    });

    // Botão X: fecha o balão para não tapar o conteúdo
    if (closeBtn) {
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        bubble.hidden = true;
      });
    }
  }

  async function init() {
    try {
      const raw = await loadCSV();

      DATA = raw.map(parseRow).filter((r) => r.amount && r.group);

      DRINKS = DATA.filter(isDrink);

    } catch (err) {
      $('#main').innerHTML = `<div class="panel"><h2>Não foi possível carregar os dados</h2><p>Abre o projeto através do servidor do PhpStorm (Open in Browser) ou corre <code>python -m http.server</code> na pasta e abre <code>localhost:8000</code>.</p></div>`;

      console.error(err);

      return;
    }

    homeFacts();

    drawHomeStats();

    initMascot();

    initDrinks();

    // Calorias vs proteína: excluir as bebidas.
    scMain = createScatter($('#scatter-host'), {
      filtersOpen: true,
      excludeDrinks: true,
    });

    // Comparação: manter todos os produtos, incluindo bebidas.
    scCmp = createScatter($('#compare-scatter-host'), {
      compact: true,
      filtersOpen: false,
      excludeDrinks: false,
      onlyPicked: true, // só na comparação: esconde os outros quando A e B estão escolhidos
    });

    $$('[data-tray]').forEach((el) => mountTray(el, el.dataset.tray));

    subs.push(() => {
      if (isVisible($('#dv-chart'))) drawCompare();
    });

    ready = true;

    route();
  }

  init();
})();