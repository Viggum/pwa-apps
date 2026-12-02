# 0001 Repositorion rakenne, PWA-eristäminen ja julkaisu

- Päivä: 2026-12-03
- Tila: Ehdotettu (hyväksytään V0:n hyväksynnän yhteydessä)
- Vaihe: V0
- Vaatimukset: PR-01–PR-07, TS-01, TS-03, TS-04, TS-07, A10, A11

## Tilanne

Portaali ja useampi itsenäinen PWA-sovellus julkaistaan samaan alkuperään (`<käyttäjä>.github.io`) alihakemistoon `/pwa-apps/`. Rakenteen pitää eristää sovellukset toisistaan (manifest, service worker, välimuistit, tallennusavaimet), toimia iPhonen kotinäytöllä ja olla helppo kopioida uudeksi sovellukseksi.

## Päätös

Yksi Vite-monisivukoonti (`base: '/pwa-apps/'`), jossa portaali on juuren `index.html` ja jokainen sovellus oma hakemistonsa. Sovelluksen kiinteät tiedostot (manifest, service worker, kuvakkeet) ovat hakemistossa `public/<sovellus>/`. Service worker on käsin kirjoitettu, sovelluskohtaisesti versioitu JavaScript-tiedosto, joka tallentaa välimuistiin vain sallitut tiedostot. CSP annetaan jokaisella sivulla `<meta>`-tagina. Julkaisu GitHub Actionsilla.

## Vaihtoehdot

| Vaihtoehto | Hyödyt | Haitat |
| --- | --- | --- |
| **Valittu:** Vite-monisivukoonti, kiinteät tiedostot `public/<sovellus>/` | Yksi koonti ja yksi komento; kiinteät URL-osoitteet (`sw.js` sovelluksen hakemistossa, jolloin `scope` rajautuu siihen); ei lisäosia | Sovelluksen tiedostot kahdessa hakemistossa (`<sovellus>/` ja `public/<sovellus>/`) |
| Erillinen Vite-projekti jokaiselle sovellukselle | Täydellinen erillisyys | Monta koontia ja asennusta; yhteisen ytimen jakaminen hankalampaa |
| PWA-lisäosa (esim. vite-plugin-pwa / Workbox) | Valmis esivälimuistitus | Uusi riippuvuus; vaikeampi todentaa, ettei kuvia tai PDF:iä tallenneta (TS-03) |
| Service worker TypeScriptinä koonnin kautta | Tyyppitarkistus | Koonti voisi jakaa yhteistä koodia moduulipaloiksi, joita klassinen service worker ei voi tuoda; lisää konfiguraatiota |

## Perusteet ja yksityiskohdat

**Portaali juuressa.** Juuren `index.html` julkaistaan osoitteeseen `/pwa-apps/`. Portaalin tyylit ovat hakemistossa `portal/`. Portaalilla ei ole manifestia eikä service workeria (PR-01).

**Manifest.** `start_url` ja `scope` ovat `./` (tulkitaan manifestin hakemistoa vasten → `/pwa-apps/<sovellus>/`). `id` on absoluuttinen polku `/pwa-apps/<sovellus>/`, koska määrittelyn mukaan `id` tulkitaan `start_url`-osoitteen *alkuperää* vasten: `./` tuottaisi kaikille sovelluksille saman tunnisteen. Testi laskee tunnisteet määrittelyn mukaan. Sovellustunniste ei saa olla toisen tunniste + `-` (välimuistien etuliitteet eivät saa mennä päällekkäin); testi valvoo tätä.

**Jaettu koodi ja päivitys.** Sivu haetaan verkosta ensin, joten koodimuutos (myös `shared/`-koodin muutos, joka koskee kaikkia sitä käyttäviä sovelluksia) näkyy verkossa ollessa ilman päivityspainiketta. "Hallittu päivitys" koskee service workeria ja välimuistia: ne vaihtuvat vain sovelluksen oman `VERSION`-noston ja käyttäjän hyväksynnän kautta. Ilman versionnostoa uudet koontitiedostot kertyvät samaan välimuistiin, joten versionnosto kuuluu jokaiseen julkaisuun. GitHub Actions -työnkulun actionit on lukittu commit-tunnisteisiin.

**Service worker** (`public/<sovellus>/sw.js`):

- Rekisteröidään sovelluksen omasta hakemistosta, `scope` = sovelluksen hakemisto (PR-03).
- Sallittu välimuistiin: sovelluksen oma sivu (verkko ensin, välimuisti varalla) ja koonnin tiivistetunnisteelliset JS- ja CSS-tiedostot (`/pwa-apps/assets/*.js|css`, välimuisti ensin). Kaikki muu ohitetaan, joten kuvat, PDF:t, `blob:`- ja `data:`-osoitteet eivät koskaan päädy välimuistiin (TS-03).
- Välimuistin nimi `<sovellus>-shell-<VERSIO>`. `activate` poistaa vain saman sovelluksen vanhat `-shell-`-välimuistit; muiden sovellusten ja sovelluksen muut välimuistit (esim. mallit, V6) säilyvät (PR-04, TS-04).
- `VERSION`-vakion kasvattaminen julkaisee sovelluksen uuden version. Uusi versio odottaa, kunnes käyttäjä painaa päivityspainiketta (hallittu päivitys). Päivitystä tarkistetaan myös, kun kotinäytön sovellus palaa etualalle.
- Testataan Vitestillä vale-API:a vasten (`shared/pwa/service-worker.test.ts`).

**CSP.** GitHub Pages ei salli omia HTTP-otsakkeita, joten CSP on `<meta>`-tagina jokaisella sivulla: `default-src 'self'; script-src 'self'; style-src 'self'; …; object-src 'none'; base-uri 'none'; form-action 'none'`. Meta-CSP ei tue `frame-ancestors`-direktiiviä. Kehityspalvelin syöttää CSS:n `<style>`-elementteinä, joten vain kehityspalvelimella `style-src` saa lisäksi `'unsafe-inline'` (Viten lisäosa `apply: 'serve'`); tuotantokoonti on täsmälleen HTML:n mukainen. WebAssemblyn vaatima `'wasm-unsafe-eval'` sekä `blob:`-kuvat ja työsäikeet lisätään `receipt-lab`-sovellukseen vasta, kun niitä tarvitaan (V3–V6), ja testataan iPhonella.

**Tallennusavaimet.** Välimuistit `<sovellus>-…`, `localStorage`/IndexedDB-avaimet `<sovellus>:…` (TS-04). Sovelluksissa on diagnostiikkalista, joka näyttää sivun näkemät välimuistit ja avaimet ja merkitsee muiden sovellusten tiedot.

**Kuvakkeet.** Läpinäkymättömät PNG:t (180, 192, 512 px) tuotetaan riippuvuuksettomalla skriptillä `tools/icons/generate-icons.mjs` (`npm run icons`) ja tallennetaan versionhallintaan.

**Riippuvuudet.** Vain suunnitelman hyväksymät kehitystyökalut tarkkoina versioina: Vite 8.4.1, Vitest 5.1.2, TypeScript 7.0.2. Lukkotiedosto `package-lock.json` (TS-07).

**Windows-huomio.** Vitest latautui kahdesti, kun juuripolun ja moduulipolkujen asemakirjaimen kirjainkoko erosi (`C:` / `c:`). Korjattu asetuksella `root: '.'` tiedostossa `vite.config.ts`.

### GitHub Pagesin rajat (tarkistettu 2026-12-03)

Lähteet: [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), [actions/upload-pages-artifact](https://github.com/actions/upload-pages-artifact).

| Raja | Arvo | Merkitys |
| --- | --- | --- |
| Julkaistun sivuston koko | enintään 1 Gt | Kaikki sovellukset ja omat mallitiedostot yhteensä |
| Lähderepositorio | suositus enintään 1 Gt | |
| Yksittäinen tiedosto repositoriossa | Git hylkää yli 100 Mt tiedostot (varoitus 50 Mt:stä) | Pages-dokumentaatio ei mainitse erillistä tiedostorajaa Actions-julkaisulle; isot mallit eivät kuitenkaan kuulu repositorioon |
| Julkaisuartefakti (Actions) | alle 10 Gt, suositus alle 1 Gt; ei symbolisia eikä kovia linkkejä | |
| Kaistanleveys | pehmeä raja 100 Gt / kk | Riittää henkilökohtaiseen käyttöön |
| Koontikerrat | pehmeä 10 / h, ei koske omaa Actions-työnkulkua | |
| Julkaisun aikakatkaisu | 10 min | |
| Ylikuormitus | HTTP 429 | |

Johtopäätös malleille (V4–V7): alle noin 50 Mt:n mallit voi tarvittaessa tarjoilla omasta sivustosta; isommat ladataan lukittuina versioina Hugging Facesta tarkistussummalla (B8, TS-01). Päätös tehdään mallikohtaisesti myöhemmissä vaiheissa.

## Seuraukset

- Uusi sovellus = hakemistot `<sovellus>/` ja `public/<sovellus>/` + rivi `vite.config.ts`:ään ja portaalin listaan (ohje README:ssä, PR-07).
- Sovelluksen versio on `public/<sovellus>/sw.js`:n `VERSION`; se kasvatetaan käsin jokaisessa sovelluksen julkaisussa, jossa käyttäjän halutaan saavan päivitysilmoitus.
- Yhteinen koodi (`shared/`) tuottaa jaettuja koontitiedostoja; sen muutos päivittää kaikki sitä käyttävät sovellukset. Se on tarkoituksellista.
- Kertaluonteiset GitHub-asetukset tekee käyttäjä: Pages-lähde "GitHub Actions" sekä Dependabot-tietoturvahälytykset (TS-07).
