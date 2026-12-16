// ---------------------------------------------------------------
// CendurOFF – společné pomůcky pro trasy (v5.176): čtení GPX, zmenšení fotky před nahráním a výpočet stoupání
// Používá je Atlas (app.js) i detail trasy v Komunitě (trasy-edit.js), aby kód nebyl dvakrát.
// ---------------------------------------------------------------
(function(){
function haversine(a,b){
  const R=6371000, toRad=d=>d*Math.PI/180;
  const dLat=toRad(b[0]-a[0]), dLon=toRad(b[1]-a[1]);
  const x=Math.sin(dLat/2)**2 + Math.cos(toRad(a[0]))*Math.cos(toRad(b[0]))*Math.sin(dLon/2)**2;
  return 2*R*Math.asin(Math.sqrt(x));
}
function parseGPX(text){
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if(doc.querySelector('parsererror')) throw new Error('Soubor se nepodařilo přečíst jako GPX.');
  let pts = Array.from(doc.getElementsByTagName('trkpt'));
  if(pts.length===0) pts = Array.from(doc.getElementsByTagName('rtept'));
  if(pts.length===0) throw new Error('V souboru nebyly nalezeny žádné body trasy.');
  const points = pts.map(p=>{
    const lat = parseFloat(p.getAttribute('lat'));
    const lon = parseFloat(p.getAttribute('lon'));
    const eleEl = p.getElementsByTagName('ele')[0];
    const ele = eleEl ? parseFloat(eleEl.textContent) : null;
    return [lat, lon, ele];
  }).filter(p=>!isNaN(p[0]) && !isNaN(p[1]));
  const nameEl = doc.getElementsByTagName('name')[0];
  return { points, suggestedName: nameEl ? nameEl.textContent.trim() : '' };
}
function loadImageFromFile(file){
  return new Promise((resolve, reject)=>{
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = ()=>{ URL.revokeObjectURL(url); resolve(img); };
    img.onerror = ()=>{ URL.revokeObjectURL(url); reject(new Error('Obrázek se nepodařilo načíst.')); };
    img.src = url;
  });
}
async function compressImage(file, opts){
  const o = Object.assign({ maxDim:1920, maxBytes:1024*1024, startQuality:0.85, minQuality:0.4 }, opts);
  if(!/^image\//.test(file.type)) return file; // ne-obrázek (nemělo by nastat) - necháme beze změny
  let img;
  try{ img = await loadImageFromFile(file); }
  catch(e){ return file; } // např. formát, co prohlížeč neumí dekódovat - zkusíme nahrát originál
  let { width, height } = img;
  if(width > o.maxDim || height > o.maxDim){
    const scale = o.maxDim / Math.max(width, height);
    width = Math.round(width*scale);
    height = Math.round(height*scale);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);
  let quality = o.startQuality;
  let blob = await new Promise(res=>canvas.toBlob(res, 'image/jpeg', quality));
  while(blob && blob.size > o.maxBytes && quality > o.minQuality){
    quality -= 0.1;
    blob = await new Promise(res=>canvas.toBlob(res, 'image/jpeg', quality));
  }
  if(!blob || blob.size >= file.size) return file; // komprese nepomohla - raději originál
  const newName = (file.name||'foto').replace(/\.\w+$/, '') + '.jpg';
  return new File([blob], newName, { type:'image/jpeg' });
}
function computeClimbs(points){
  const d = [], e = [];
  let dist = 0;
  for(let i=0;i<points.length;i++){
    if(i) dist += haversine(points[i-1], points[i]);
    const ele = points[i][2];
    if(ele != null && !isNaN(ele)){ d.push(dist); e.push(+ele); }
  }
  if(d.length < 5 || dist < 200) return null;
  const STEP = 10, n = Math.floor(d[d.length-1] / STEP) + 1;
  const raw = new Float64Array(n);
  let j = 0;
  for(let k=0;k<n;k++){
    const x = k * STEP;
    while(j < d.length - 2 && d[j+1] < x) j++;
    const span = d[j+1] - d[j];
    const t = span > 0 ? Math.max(0, Math.min(1, (x - d[j]) / span)) : 0;
    raw[k] = e[j] + (e[j+1] - e[j]) * t;
  }
  const W = 4, sm = new Float64Array(n);           // klouzavý průměr ±40 m
  let acc = 0, cnt = 0;
  for(let k=0;k<Math.min(n, W);k++){ acc += raw[k]; cnt++; }
  for(let k=0;k<n;k++){
    if(k + W < n){ acc += raw[k+W]; cnt++; }
    if(k - W - 1 >= 0){ acc -= raw[k-W-1]; cnt--; }
    sm[k] = acc / cnt;
  }
  const climbs = [];
  let low = 0, top = 0;
  // úsek od nejnižšího bodu k nejvyššímu; rovinky na začátku a konci se uříznou (6 % převýšení, min. 3 m)
  const close = () => {
    if(top <= low) return;
    const tol = Math.max(3, (sm[top] - sm[low]) * 0.06);
    let b = low; while(b < top && sm[b] < sm[top] - tol) b++;    // první místo, kde je skoro nahoře
    let a = b;   while(a > low && sm[a] > sm[low] + tol) a--;     // poslední místo před ním, kde je ještě skoro dole
    const gain = sm[top] - sm[low], len = (b - a) * STEP, g = len > 0 ? (sm[b] - sm[a]) / len : 0;
    if(gain >= 25 && g >= 0.03) climbs.push({ from: a*STEP, to: b*STEP, gain, len, grade: g * 100 });
  };
  for(let k=1;k<n;k++){
    if(sm[k] < sm[low] && top === low){ low = k; top = k; continue; }   // ještě klesá – začátek se posouvá
    if(sm[k] > sm[top]) top = k;
    if(sm[top] - sm[k] > 10){ close(); low = k; top = k; }
  }
  close();
  // nejprudší úsek: nejvyšší sklon na 100 m
  let maxGrade = 0;
  for(let k=10;k<n;k++){ const g = (sm[k] - sm[k-10]) / 100 * 100; if(g > maxGrade) maxGrade = g; }
  const totGain = climbs.reduce((a,c)=>a+c.grade*c.len, 0) / 100, totLen = climbs.reduce((a,c)=>a+c.len, 0);
  const biggest = climbs.reduce((b,c)=> !b || c.gain > b.gain ? c : b, null);
  return { climbs, biggest, avgGrade: totLen ? totGain / totLen * 100 : 0, maxGrade, total: dist };
}
window.CendurRoute = { parseGPX, compressImage, computeClimbs };
})();
