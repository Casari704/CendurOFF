// ---------------------------------------------------------------
// Zkušební kopie webu. Zapne se jen proměnnou TEST_WEB=1, na ostrém serveru není nastavená a nic nedělá.
// Jeden server pak dává web i API, takže kopie nesáhne na cenduroff.cz ani na ostrou databázi:
//  - stránky a složky public, hra, starosta, download (kód serveru ven nejde)
//  - public/config.js míří na stejnou adresu a ukáže štítek „Zkušební kopie“
//  - první registrovaný účet je rovnou admin
// ---------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const express = require('express');

const enabled = env => (env || process.env).TEST_WEB === '1';
const DIRS = ['public', 'hra', 'starosta', 'download'];
const FILE_RE = /^\/([a-z-]+\.html|sw\.js|manifest\.webmanifest)$/;
const BADGE = `
// zkušební kopie: API na stejné adrese a viditelný štítek
window.CENDUROFF_API_URL = location.origin;
document.addEventListener('DOMContentLoaded', () => {
  const b = document.createElement('div'); b.textContent = 'Zkušební kopie';
  b.style.cssText = 'position:fixed;left:0;bottom:0;z-index:6000;pointer-events:none;background:#B3261E;color:#fff;font:700 11px system-ui,sans-serif;padding:2px 8px;border-radius:0 6px 0 0;';
  document.body.appendChild(b);
});
`;

function mount(app, env) {
  if (!enabled(env)) return false;
  app.use((req, res, next) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    // požadavek z vlastní adresy není cizí web, ať se kopie jmenuje jakkoli
    try { if (req.headers.origin && new URL(req.headers.origin).host === req.headers.host) delete req.headers.origin; } catch (e) { /* nesmyslný Origin posoudí kontrola za námi */ }
    next();
  });
  app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));
  app.get('/public/config.js', (req, res) => res.type('text/javascript').set('Cache-Control', 'no-cache').send(fs.readFileSync(path.join(__dirname, 'public/config.js'), 'utf8') + BADGE));
  DIRS.forEach(d => app.use('/' + d, express.static(path.join(__dirname, d))));
  app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
  app.get(FILE_RE, (req, res, next) => res.sendFile(path.join(__dirname, req.params[0]), err => { if (err) next(); }));
  return true;
}

module.exports = { enabled, mount };
