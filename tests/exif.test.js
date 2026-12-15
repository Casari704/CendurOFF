const test = require('node:test');
const assert = require('node:assert');
const ex = require('../public/exif-gps.js');

// složí minimální JPEG s EXIF GPS (little endian)
function jpeg(lat, latRef, lon, lonRef){
  const b = [];
  const u16 = n => b.push(n & 255, n >> 8 & 255), u32 = n => b.push(n & 255, n >> 8 & 255, n >> 16 & 255, n >> 24 & 255);
  const tiffStart = 0;
  b.push(0x49, 0x49); u16(42); u32(8);
  u16(1); u16(0x8825); u16(4); u32(1); u32(26);           // IFD0 s ukazatelem na GPS IFD (offset 26)
  u32(0);
  u16(4);                                                  // GPS IFD, 4 položky (od offsetu 26)
  const rats = 26 + 2 + 4 * 12 + 4;
  u16(1); u16(2); u32(2); b.push(latRef.charCodeAt(0), 0, 0, 0);
  u16(2); u16(5); u32(3); u32(rats);
  u16(3); u16(2); u32(2); b.push(lonRef.charCodeAt(0), 0, 0, 0);
  u16(4); u16(5); u32(3); u32(rats + 24);
  u32(0);
  for(const d of [lat, lon]){ const deg = Math.floor(d), m = Math.floor((d - deg) * 60), s = Math.round(((d - deg) * 60 - m) * 60 * 100); u32(deg); u32(1); u32(m); u32(1); u32(s); u32(100); }
  const body = Buffer.from(b), hdr = Buffer.from('Exif\0\0');
  const app1 = Buffer.concat([Buffer.from([0xFF, 0xE1, (2 + hdr.length + body.length) >> 8, (2 + hdr.length + body.length) & 255]), hdr, body]);
  const all = Buffer.concat([Buffer.from([0xFF, 0xD8]), app1, Buffer.from([0xFF, 0xDA, 0, 2])]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength);
}

test('EXIF GPS: sever/východ a jih/západ', () => {
  const a = ex.parse(jpeg(49.5, 'N', 17.25, 'E'));
  assert.ok(Math.abs(a.lat - 49.5) < 0.001 && Math.abs(a.lon - 17.25) < 0.001);
  const b = ex.parse(jpeg(33.75, 'S', 70.5, 'W'));
  assert.ok(b.lat < 0 && b.lon < 0);
});
test('EXIF GPS: bez EXIF vrací null', () => {
  assert.strictEqual(ex.parse(new Uint8Array([0xFF, 0xD8, 0xFF, 0xDA, 0, 2, 0, 0, 0, 0, 0, 0]).buffer), null);
  assert.strictEqual(ex.parse(new ArrayBuffer(4)), null);
});
test('shoda s trasou: do 200 m ano, 2 km ne', () => {
  const route = [[49.5, 17.2], [49.5, 17.3]];
  assert.ok(ex.nearRoute({ lat:49.5008, lon:17.25 }, route));
  assert.ok(!ex.nearRoute({ lat:49.52, lon:17.25 }, route));
});
