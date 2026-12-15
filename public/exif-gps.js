// CendurOFF – poloha z metadat fotky (v5.151): CendurExif.gps(file) -> { lat, lon } | null (jen JPEG s EXIF GPS), CendurExif.nearRoute(pt, points, maxM)
// Čte se jen začátek souboru (EXIF je na začátku). Po zmenšení fotky v prohlížeči se EXIF ztrácí, proto se čte z originálu.
(function(){
  function parse(buf){
    const v = new DataView(buf);
    if(v.byteLength < 12 || v.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while(o + 4 < v.byteLength){
      if(v.getUint8(o) !== 0xFF) return null;
      const mk = v.getUint8(o + 1), len = v.getUint16(o + 2);
      if(mk === 0xE1 && o + 10 < v.byteLength && v.getUint32(o + 4) === 0x45786966){   // "Exif"
        return tiff(v, o + 10);
      }
      if(mk === 0xDA) return null;
      o += 2 + len;
    }
    return null;
  }
  function tiff(v, t){
    const le = v.getUint16(t) === 0x4949;
    const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
    if(u16(t + 2) !== 42) return null;
    function ifd(off){
      const out = {}, p = t + off;
      if(p + 2 > v.byteLength) return out;
      const n = u16(p);
      for(let i = 0; i < n; i++){
        const e = p + 2 + i * 12; if(e + 12 > v.byteLength) break;
        out[u16(e)] = { type:u16(e + 2), count:u32(e + 4), at:e + 8 };
      }
      return out;
    }
    const i0 = ifd(u32(t + 4));
    if(!i0[0x8825]) return null;
    const g = ifd(u32(i0[0x8825].at));
    const ref = k => g[k] ? String.fromCharCode(v.getUint8(g[k].at)) : '';
    const rat = k => {
      const e = g[k]; if(!e || e.type !== 5 || e.count < 3) return null;
      const p = t + u32(e.at), r = [];
      if(p + 24 > v.byteLength) return null;
      for(let i = 0; i < 3; i++){ const d = u32(p + i * 8 + 4); r.push(d ? u32(p + i * 8) / d : 0); }
      return r[0] + r[1] / 60 + r[2] / 3600;
    };
    let lat = rat(2), lon = rat(4);
    if(lat == null || lon == null || !isFinite(lat) || !isFinite(lon)) return null;
    if(ref(1) === 'S') lat = -lat; if(ref(3) === 'W') lon = -lon;
    if(Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return null;
    return { lat:+lat.toFixed(6), lon:+lon.toFixed(6) };
  }
  async function gps(file){
    try{ return parse(await file.slice(0, 256 * 1024).arrayBuffer()); }catch(e){ return null; }
  }
  // vzdálenost bodu od trasy v metrech (nejbližší úsek); trasa [[lat, lon, …], …]
  function distToRoute(pt, pts){
    const R = 6371000, k = Math.cos(pt.lat * Math.PI / 180), rad = Math.PI / 180;
    const X = p => (p[1] - pt.lon) * rad * R * k, Y = p => (p[0] - pt.lat) * rad * R;
    let best = Infinity;
    for(let i = 0; i < pts.length; i++){
      const ax = X(pts[i]), ay = Y(pts[i]);
      if(i === pts.length - 1){ best = Math.min(best, Math.hypot(ax, ay)); break; }
      const bx = X(pts[i + 1]), by = Y(pts[i + 1]), dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  }
  const nearRoute = (pt, pts, maxM) => !!pt && Array.isArray(pts) && pts.length > 1 && distToRoute(pt, pts) <= (maxM || 200);
  const api = { parse, gps, distToRoute, nearRoute };
  if(typeof window !== 'undefined') window.CendurExif = api;
  if(typeof module !== 'undefined') module.exports = api;
})();
