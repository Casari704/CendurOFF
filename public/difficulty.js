// ---------------------------------------------------------------
// CendurOFF – ikony obtížnosti trasy (v5.265)
// Transportní = easy (cestovní motorka s kufry), Cenduro = medium (rallye enduro), Offroad = hard (enduro na skále).
// CendurDiff.img(typ, výška) vrátí <img> ikonu; CendurDiff.pick(select) nahradí výběr typu trasy třemi dlaždicemi
// Transportní dlaždici vidí jen moderátor a admin (třída may-network z header.js), ostatní jen když ji trasa už má.
// (původní <select> zůstane skrytý a drží hodnotu, takže ostatní kód funguje beze změny).
// ---------------------------------------------------------------
(function(){
  const ORDER = ['transport', 'cenduro', 'offroad'];
  const FILE = { transport:'easy', cenduro:'medium', offroad:'hard' };
  const LABEL = { transport:'Transportní', cenduro:'Cenduro', offroad:'Offroad' };
  const v = () => encodeURIComponent(window.CENDUROFF_WEB_VERSION || '');
  const src = t => 'public/img/dif-' + (FILE[t] || 'hard') + '.png?v=' + v();
  function img(t, h){
    if(!FILE[t]) t = 'offroad';
    return '<img class="dif-ico" src="' + src(t) + '" alt="" decoding="async"' + (h ? ' style="height:' + h + 'px"' : '') + '>';
  }
  function pick(sel){
    if(!sel || sel._dif) return;
    sel._dif = true;
    const box = document.createElement('div');
    box.className = 'dif-pick'; box.setAttribute('role', 'radiogroup'); box.setAttribute('aria-label', 'Typ trasy');
    box.innerHTML = ORDER.map(t => '<button type="button" class="dif-tile" data-t="' + t + '" role="radio" aria-checked="false">' + img(t) + '<span>' + LABEL[t] + '</span></button>').join('');
    sel.style.display = 'none';
    sel.after(box);
    const sync = () => box.querySelectorAll('.dif-tile').forEach(b => { const on = b.dataset.t === sel.value; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    // hodnota se mění i kódem (sel.value = …), proto se obě vlastnosti obalí a dlaždice se přepnou s nimi
    ['value', 'selectedIndex'].forEach(k => {
      const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, k);
      if(!d) return;
      Object.defineProperty(sel, k, { configurable:true, get(){ return d.get.call(this); }, set(x){ d.set.call(this, x); sync(); } });
    });
    box.addEventListener('click', e => {
      const b = e.target.closest('.dif-tile'); if(!b) return;
      e.preventDefault();
      sel.value = b.dataset.t;
      sel.dispatchEvent(new Event('change', { bubbles:true }));
    });
    sel.addEventListener('change', sync);
    sync();
  }
  // výběry typu trasy v oknech nahrání / úprav (některá okna vznikají až za běhu)
  const SEL = '#route-type, #ride-type, #pl-type, #edit-route-type, .tr-e-type';
  function scan(){ document.querySelectorAll(SEL).forEach(pick); }
  let q = 0;
  const run = () => { if(!q){ q = 1; requestAnimationFrame(() => { q = 0; scan(); }); } };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan); else scan();
  new MutationObserver(run).observe(document.documentElement, { childList:true, subtree:true });
  window.CendurDiff = { img, pick, src, ORDER, LABEL };
})();
