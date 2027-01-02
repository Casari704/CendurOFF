# CendurOFF

Web a aplikace pro sdílení offroad GPX tras: **Atlas** (mapa, navigace, záznam jízdy Stopař, jízda podle roadbooku),
**GPX planner** (plánování tras), **Roadbook editor**, profil jezdce s odznaky a administrace.
Provozuje skupina Petrol Machine Silesia.

Starší historie změn je v [CHANGELOG.md](CHANGELOG.md).

## Jak to běží

| Část | Kde |
|---|---|
| Web (statické soubory v kořeni a ve `public/`) | GitHub Pages, doména `cenduroff.cz` (soubor `CNAME`) |
| Backend (`server.js` + `*-api.js`) | Railway, adresa `api.cenduroff.cz` |
| Databáze | PostgreSQL na Railway (EU West, Amsterdam) |
| Android aplikace | `download/CendurOFF-<verze>.apk`, nejnovější verze a název souboru v `download/app-version.json` |

Web volá backend na adrese z `public/config.js` (`CENDUROFF_API_URL`). Přihlášení drží token v `localStorage`
(hlavička `Authorization: Bearer …`), cookie je záloha.

## Složky a soubory

```
index.html            Atlas (mapa, navigace, Stopař, jízda podle roadbooku)
planovac.html         GPX planner
roadbook-planner.html Roadbook editor
faq.html, merch.html, nastaveni.html, admin.html
roadbook-navi.html    jen přesměrování starých odkazů do Atlasu

public/               frontend: app.js (Atlas), planner.js, rb-*.js (roadbook), gps.js (poloha),
                      roadsnap.js (přichycení na cesty), basemaps.js, header.js (menu), errors.js …
sw.js, manifest.webmanifest   offline režim a instalace na plochu

server.js             Express: přihlášení, trasy, fotky, hodnocení, recenze
security.js           CORS, kontrola fotek, limit pro nepřihlášené
roadbook-api.js       roadbooky
admin-api.js          archiv smazaných tras, projetí, správa uživatelů
profile-api.js        profil jezdce, odznaky, hlášení chyb
chat-api.js           skupinový chat v Komunitě (jen přihlášení)
posts-api.js          články v Komunitě: Aktuality (admin) a Články (reporter a výš), komentáře pod články
events-api.js         Akce v Komunitě: přehled 5 nejbližších akcí, přidání akce, potvrzení účasti (až 3 fotky)
races-api.js          Závody (vlastní datum, místo a popis, na akcích nezávisí): body a trasa, otevření a ukončení, závodníci z tabulky, jednorázové kódy, přihlášení do závodu
race-ride-api.js      jízda v závodě: Start, příjem stopy, Hotovo, živá mapa se zpožděním 5 minut, výsledky, opravy s deníkem, tabulka; odstoupení bez záznamu a opakované pokusy (počítá se nejlepší, `races.allow_repeat`)
public/race-score.js  výpočet splněných bodů, trasy, km a pořadí (stejný soubor používá server i telefon, rozhoduje server)
public/race-ride.js   záznam jízdy v telefonu (GPS, ukládání bez signálu, odesílání), bez vzhledu
public/race-atlas.js  jízda závodu přímo v Atlasu (`index.html?zavod=ID`): jen trasa nebo body závodu, navigace a podklady z Atlasu
public/zavod.js       velké panely závodů v Komunitě (`komunita.html#zavody`, jeden závod `#zavody/ID`): přihlášení, start, výsledek, pořadí; `zavod.html` sem jen přesměruje
public/zavod-sprava.* správa závodu na stejném místě pro moderátora a admina (`#zavody/novy`, `#zavody/ID/upravit`); zrušit rozjetý závod a smazat výsledky smí jen admin
public/race-flags.js  cílové vlaječky závodů v Atlasu a detail závodu v panelu trasy (`index.html?zavod-info=ID`); poloha jen přibližná, na kilometr
vyhodnoceni.html      vyhodnocení závodu pro moderátora a admina: všechny stopy v jedné mapě, pořadí, mezičasy, přehrání, opravy, GPX (public/vyhodnoceni.js)
race-import.js        čtení tabulky závodníků (.xlsx, .csv) a tvorba kódů
places-api.js         Místa v Komunitě: zajímavá místa (POI) s fotkami, kategoriemi a komentáři
photo-util.js         společné ověření a úprava fotek (články, místa, akce)
backup-api.js         záloha a obnova databáze (jen admin)
osm-api.js, region-api.js, elevation.js   data z OpenStreetMap, benzínky/CHKO, výšky
export-zip.js         ZIP a XLSX pro zálohu

migrations/           databázové migrace 001_…, 002_… (jediné místo, kde se mění struktura databáze)
db/migrate.js         spouštěč migrací (běží při startu serveru, nebo npm run migrate)
db/schema.sql         vygenerovaný přehled struktury po všech migracích (needitovat ručně)
tests/                automatické testy (npm test)
download/             APK a číslo jeho verze
```

## Proměnné prostředí (Railway → Variables)

| Proměnná | Význam |
|---|---|
| `DATABASE_URL` | adresa databáze (Railway ji vytvoří s pluginem PostgreSQL) |
| `JWT_SECRET` | **povinné** – dlouhý náhodný text pro podpis přihlášení; bez něj server běží s veřejně známým tajemstvím |
| `CORS_ORIGINS` | další povolené adresy webu, oddělené čárkou (cenduroff.cz, www, GitHub Pages a localhost jsou povolené vždy) |
| `PORT` | nastaví Railway |
| `NODE_ENV=production` | nastavení SSL k databázi |
| `TEST_WEB=1` | **jen zkušební kopie, nikdy na ostrém serveru**: server dává i web, první registrovaný účet je admin (`test-web.js`) |
| `MIGRATE_ALLOW_RISKY` | jen dočasně: číslo rizikové migrace, kterou povoluješ spustit (viz Databáze a migrace) |

Vzor je v `.env.example`.

## Spuštění lokálně

```
npm install
cp .env.example .env     # doplň DATABASE_URL (běžící PostgreSQL)
npm start                # http://localhost:3000
npm test                 # automatické testy (bez databáze)
TEST_DATABASE_URL=postgres://… npm test   # navíc testy závodů proti prázdné zkušební databázi (nikdy ne ostré)
# TEST_DATABASE_URL_2 = druhá prázdná databáze pro testy jízdy a výsledků (tests/race-ride-db.test.js)
```

## Databáze a migrace

Strukturu databáze mění **jen** soubory ve složce `migrations/`. V kódu modulů (`server.js`, `*-api.js`)
žádné `CREATE TABLE` ani `ALTER TABLE` nejsou.

- Server při startu spustí čekající migrace (`db/migrate.js`) a teprve potom začne přijímat požadavky.
  Když migrace selže, server nenaběhne – v logu na Railway je napsané proč.
- Každá migrace běží celá v jedné transakci: buď proběhne celá, nebo se z ní neuloží nic.
- Tabulka `schema_migrations` eviduje, které migrace proběhly (číslo, název, kontrolní součet, čas).
  Dva servery naráz migrovat nemůžou (zámek v databázi).
- `001_baseline.sql` je výchozí struktura z doby před migracemi (v5.184). Na existující databázi nic nemění.

**Nová změna databáze:**

1. Vytvoř `migrations/00N_popis.sql` s dalším číslem v řadě (např. `002_routes_add_difficulty.sql`).
2. Piš ji tak, aby šla spustit i na prázdnou databázi (všechny předchozí migrace proběhnou před ní).
3. Riziková migrace (maže sloupec/tabulku, přepisuje data) má nahoře řádek `-- @risky`. Taková neproběhne,
   dokud neuděláš zálohu (admin → Záloha) a nenastavíš na Railway `MIGRATE_ALLOW_RISKY=<číslo migrace>`.
   Po nasazení proměnnou smaž.
4. Po nasazení přidej otisk migrace do `tests/migrate.test.js` (`DEPLOYED`) a přegeneruj `db/schema.sql`.

**Proběhlou migraci už nikdy neupravuj** – server pozná změnu podle kontrolního součtu a nenaběhne.
Oprava = další migrace. Stav zjistíš příkazem `npm run migrate:status` (s `DATABASE_URL`).

Záloha (admin → Záloha) tabulku `schema_migrations` neobsahuje a obnova ji nepřepíše – obnovují se jen data.

## Vydání nové verze

1. Zvyš číslo verze na všech třech místech: `public/config.js` (`CENDUROFF_WEB_VERSION`), `sw.js` (`VERSION`)
   a `?v=` u všech `<script>` a `<link>` v HTML souborech (telefony pak ukážou „Je dostupná nová verze“).
2. Nové APK ulož jako `download/CendurOFF-<verze>.apk` (starý soubor smaž), pushni ho a teprve potom uprav `download/app-version.json` (`version`, `apk`). Aplikace se starší verzí se pak zablokuje s tlačítkem Stáhnout.
3. Pushni na `main` – GitHub Pages nasadí web, Railway backend.

## Správa

- První registrovaný účet se schválí automaticky, další schvaluje admin v `admin.html`.
- Admina nastavíš v databázi: `UPDATE users SET role = 'admin' WHERE username = 'tvuj@email.cz';`
- Role (sloupec `users.role`): `user` (Uživatel), `reporter` (smí psát Články), `moderator` (+ maže cizí chat, články a recenze, schvaluje registrace, mění role Uživatel/Reporter), `admin` (vše). Nepřihlášený je host. Role se mění v Admin sekci.
- Zapomenuté heslo: člen klepne na „Zapomněl jsem heslo“ (žádost se ukáže v `admin.html`), admin u něj klikne na „Resetovat heslo“, předá mu vygenerované dočasné heslo a člen si po přihlášení musí zvolit nové.
- Dočasné heslo i jednorázový kód závodníka pustí server jen na změnu hesla. Po ní přestanou platit starší přihlášení k účtu.
- Nový jezdec se může zaregistrovat přímo ze závodu (`zavod.html?id=ID&kod=KÓD`). Když admin u kódu závodu zapne „Nový účet s tímhle kódem nečeká na schválení“ (`races.code_approves`), účet se schválí sám.
- Závodníci: Komunita → Závody → Spravovat závod → Jezdci → nahrát tabulku (e-mail, jméno, startovní číslo, motorka), zkontrolovat náhled, uložit, vytvořit a vytisknout kódy. Kódy se ukážou jen jednou.
- Celý modul Závody jde vypnout nahoře v záložce Závody (jen admin, `app_settings.races`). Vypnuté závody vidí jen správci, kdo je na trase, ten dojede.
- Smazané trasy zůstávají v archivu (jen admin je vidí, obnoví nebo smaže natrvalo).
- Záloha a obnova databáze: `admin.html` (ZIP s přehledem v Excelu, GPX, fotkami a daty pro obnovu).

## Bezpečnost (v4.58)

- Server přijímá požadavky jen z povolených adres webu (`security.js`); zápisy z cizích webů odmítne.
- Fotky se kontrolují podle obsahu souboru (JPEG, PNG, WebP, GIF), nic jiného se neuloží.
- Mapová data (OSM, benzínky, CHKO, povrch tras) smí nepřihlášený načíst omezeně (400 požadavků za hodinu
  na adresu), pak se mu ukáže přihlášení. Přihlášený člen limit nemá.
- Chyby z webu a telefonů se hlásí do administrace (`admin.html` → „Chyby z telefonů“).
