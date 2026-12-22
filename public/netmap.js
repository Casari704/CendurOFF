// ---------------------------------------------------------------
// CendurOFF – kreslení sítě tras se štítky na plátno (v5.292, vyčleněno z prehled.js)
// Používá Přehled tras (public/prehled.js) i mapa na úvodní stránce (public/uvod-mapa.js), aby obě vypadaly stejně.
//   CendurNet.create(map, { routes(), prefixes(), only(), numbers(), hidden(typ) }) → { render, typeOf, labelOf, prefixes }
// ---------------------------------------------------------------
window.CendurNet = (function(){
  'use strict';
  const COLORS = { transport:'#00C853', cenduro:'#FF8800', offroad:'#FF1744' };
  const COLOR_HOVER = '#7EB6FF';   // stejná jako při najetí myší v Atlasu
  const ORDER = ['offroad', 'cenduro', 'transport'];   // transportní nahoře, jako v Atlasu
  const typeOf = r => COLORS[r.route_type] ? r.route_type : 'offroad';
  const PREFIXES = 'TCT, TET, TPT, TST, T, C, S, O';

  function create(map, opt){
  // ---------- kód z názvu ----------
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function prefixes(){
    const l = opt.prefixes().split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
    ['S', 'O'].forEach(x => { if(!l.some(y => y.toUpperCase() === x)) l.push(x); });   // v5.263: spojnice a okruhy jsou vždy rozpoznané
    return l.sort((a, b) => b.length - a.length);
  }
  function labelOf(name, pres){
    const n = String(name || '').trim();
    for(const p of pres){
      const re = new RegExp('^' + esc(p) + '(?![A-Za-zÀ-žÁ-Ž])\\s*[-–]?\\s*(PL\\b\\s*)?(?:trasa\\s*)?(?:(\\d+(?:\\s*\\/\\s*\\d+)?(?:\\s*[-–]\\s*\\d+)?)(?:\\s*([A-C])(?![A-Za-zÀ-žÁ-Ž0-9]))?)?', 'i');
      const m = re.exec(n);
      if(!m) continue;
      let t = p.toUpperCase();
      if(m[1]) t += ' PL';
      if(m[2]){
        const num = m[2].replace(/\s+/g, '').replace('–', '-');   // v5.263: „11/4-1“ (buňka sítě + pořadí) i „7-1“
        t += (p.length === 1 && !m[1] ? '' : ' ') + num + (m[3] ? m[3].toUpperCase() : '');   // v5.271: varianta A/B/C hned za číslem
      }
      return t;
    }
    return '';
  }

  // ---------- barvy podle čísla (v5.286) ----------
  // Stejné číslo = stejná barva bez ohledu na řadu a variantu (T04A = T04B = TCT 04 = S04). Okruhy s číslem buňky (O4/11) se barví podle celé buňky.
  const NUM_COLORS = ['#212121', '#9E9D24', '#E53935', '#F4B400', '#1565C0', '#FB8C00', '#8E24AA', '#3949AB', '#00A5B5', '#D81B9A', '#F06292', '#2E7D32', '#455A64', '#6D4C41'];   // index = číslo 0–13
  const CELL_COLORS = ['#FF7043', '#AFB42B', '#5D4037', '#F4C20D', '#F48FB1', '#26A69A', '#7986CB', '#B71C1C'];
  const NO_NUM = '#9AA09A';
  function numOf(label){
    const m = /(\d+)(?:\/(\d+))?/.exec(label || '');
    return m ? Number(m[1]) + (m[2] ? '/' + Number(m[2]) : '') : '';
  }
  function numPalette(pres){   // ze všech tras (i skrytých), ať se barvy při filtrování nemění
    const cells = [...new Set(opt.routes().map(r => numOf(labelOf(r.name, pres))).filter(n => n.includes('/')))].sort((a, b) => a.localeCompare(b, 'cs', { numeric:true }));
    const extra = i => 'hsl(' + Math.round(i * 137.5 % 360) + ',65%,42%)';
    return label => {
      const n = numOf(label); if(!n) return NO_NUM;
      if(n.includes('/')){ const i = cells.indexOf(n); return CELL_COLORS[i] || extra(i); }
      return NUM_COLORS[n] || extra(Number(n));
    };
  }

  // ---------- kreslení ----------
  function project(r, W){   // body trasy v pixelech mapy, bez zbytečných (bližších než ~1 px)
    const out = []; let lx = -1e9, ly = -1e9;
    for(const p of r.points){
      const q = map.latLngToContainerPoint([p[0], p[1]]);
      if(Math.abs(q.x - lx) + Math.abs(q.y - ly) < 1.2) continue;
      out.push(q.x, q.y); lx = q.x; ly = q.y;
    }
    return out;
  }
  function pathOn(ctx, pts, k){
    ctx.beginPath();
    for(let i = 0; i < pts.length; i += 2){ if(i === 0) ctx.moveTo(pts[i] * k, pts[i + 1] * k); else ctx.lineTo(pts[i] * k, pts[i + 1] * k); }
  }
  function pointAt(pts, frac){   // bod a směr ve vzdálenosti frac z délky čáry
    let total = 0; const seg = [];
    for(let i = 2; i < pts.length; i += 2){ const d = Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]); seg.push(d); total += d; }
    let want = total * frac, acc = 0;
    for(let i = 0; i < seg.length; i++){
      if(acc + seg[i] >= want){ const t = seg[i] ? (want - acc) / seg[i] : 0; return { x: pts[2 * i] + (pts[2 * i + 2] - pts[2 * i]) * t, y: pts[2 * i + 1] + (pts[2 * i + 3] - pts[2 * i + 1]) * t }; }
      acc += seg[i];
    }
    return { x: pts[pts.length - 2], y: pts[pts.length - 1] };
  }
  const overlap = (a, b, pad) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

  function render(ctx, W, H, k, hot){   // k = násobek pro ostřejší export, hot = trasa pod myší (do PNG se nezvýrazňuje)
    ctx.clearRect(0, 0, W * k, H * k);
    const pres = prefixes(), only = opt.only(), numCol = opt.numbers() ? numPalette(pres) : null;
    const list = opt.routes().filter(r => !opt.hidden(typeOf(r))).map(r => ({ r, label: labelOf(r.name, pres) })).filter(x => !only || x.label);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const drawn = [];
    ORDER.forEach(type => {
      list.filter(x => typeOf(x.r) === type).forEach(x => {
        const pts = project(x.r, W); if(pts.length < 4) return;
        drawn.push({ x, pts });
        pathOn(ctx, pts, k); ctx.strokeStyle = 'rgba(16,24,16,.30)'; ctx.lineWidth = 6.2 * k; ctx.stroke();
        pathOn(ctx, pts, k); ctx.strokeStyle = numCol ? numCol(x.label) : (COLORS[type] || COLORS.offroad); ctx.lineWidth = 4 * k; ctx.stroke();
      });
    });
    const hd = hot && drawn.find(d => d.x.r === hot);   // v5.285: trasa pod myší světle modře a nad ostatními (barva a tloušťka jako v Atlasu)
    if(hd){
      pathOn(ctx, hd.pts, k); ctx.strokeStyle = 'rgba(16,24,16,.30)'; ctx.lineWidth = 8.2 * k; ctx.stroke();
      pathOn(ctx, hd.pts, k); ctx.strokeStyle = COLOR_HOVER; ctx.lineWidth = 6 * k; ctx.stroke();
    }
    // v5.273: začátek a konec každé trasy – malá černá tečka o šířce čáry (poznat, kde trasa končí a kde navazuje jiná)
    ctx.fillStyle = '#000';
    drawn.forEach(d => { const n = d.pts.length; [[0, 1], [n - 2, n - 1]].forEach(i => { ctx.beginPath(); ctx.arc(d.pts[i[0]] * k, d.pts[i[1]] * k, 2.3 * k, 0, 6.2832); ctx.fill(); }); });
    // štítky: nejdřív delší trasy, každý na nejbližším volném místě podél čáry
    const placed = [], fs = 12 * k;
    ctx.font = '700 ' + fs + 'px "Exo 2", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const labeled = drawn.filter(d => d.x.label).sort((a, b) => b.pts.length - a.pts.length); let hidden = 0;
    labeled.forEach(d => {
      const tw = ctx.measureText(d.x.label).width, w = tw + 10 * k, h = 18 * k;
      // kandidáti: body podél trasy od středu ke krajům, pak totéž s posunem kolmo na čáru; co se nevejde, se skryje
      const fr = []; for(let i = 0; i <= 18; i++){ const o = ((i + 1) >> 1) * .05 * (i % 2 ? 1 : -1); fr.push(.5 + o); }
      const tryBox = (c, dx, dy) => { const box = { x: c.x * k + dx - w / 2, y: c.y * k + dy - h / 2, w, h };
        if(box.x < 0 || box.y < 0 || box.x + w > W * k || box.y + h > H * k) return null;
        return placed.some(p => overlap(box, p, 3 * k)) ? null : { c, box }; };
      let pick = null;
      for(const f of fr){ pick = tryBox(pointAt(d.pts, f), 0, 0); if(pick) break; }
      if(!pick){ const off = [[0, -h * 1.15], [0, h * 1.15], [w * .9, 0], [-w * .9, 0]];
        outer: for(const f of fr){ const c = pointAt(d.pts, f); for(const o of off){ pick = tryBox(c, o[0], o[1]); if(pick) break outer; } } }
      if(!pick){ hidden++; return; }
      pick.box.r = d.x.r; placed.push(pick.box);
      const b = pick.box, rad = 4 * k;
      ctx.beginPath(); ctx.moveTo(b.x + rad, b.y); ctx.arcTo(b.x + b.w, b.y, b.x + b.w, b.y + b.h, rad); ctx.arcTo(b.x + b.w, b.y + b.h, b.x, b.y + b.h, rad); ctx.arcTo(b.x, b.y + b.h, b.x, b.y, rad); ctx.arcTo(b.x, b.y, b.x + b.w, b.y, rad); ctx.closePath();
      ctx.fillStyle = '#FFFFFF'; ctx.fill();
      ctx.lineWidth = (numCol ? 2.2 : 1.6) * k; ctx.strokeStyle = numCol ? numCol(d.x.label) : '#1E2A1E'; ctx.stroke();
      ctx.fillStyle = '#1E2A1E'; ctx.fillText(d.x.label, b.x + b.w / 2, b.y + b.h / 2 + .5 * k);
    });
    return { routes: drawn.length, labels: labeled.length - hidden, hidden, drawn, placed };
  }
  return { render, typeOf, labelOf, prefixes };
  }
  return { create, PREFIXES };
})();
