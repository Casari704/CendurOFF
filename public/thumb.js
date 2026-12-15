// CendurOFF – malé náhledy fotek (v5.142): CendurThumb.make(blob) -> data URL JPEG (max. 360 px, ~15–40 kB)
// Používá Atlas při nahrání fotky a admin při jednorázovém doplnění náhledů starých fotek.
(function(){
  function load(blob){
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob), img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Obrázek nejde načíst.')); };
      img.src = url;
    });
  }
  async function make(blob, o){
    o = Object.assign({ maxDim: 360, maxBytes: 40 * 1024, quality: 0.72, minQuality: 0.4 }, o);
    const img = await load(blob);
    const k = Math.min(1, o.maxDim / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    let q = o.quality, out = c.toDataURL('image/jpeg', q);
    while(out.length * 0.75 > o.maxBytes && q > o.minQuality){ q -= 0.1; out = c.toDataURL('image/jpeg', q); }
    return out;
  }
  window.CendurThumb = { make };
})();
