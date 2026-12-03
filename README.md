# pwa-apps

Henkilökohtainen PWA-sovellusportaali GitHub Pagesissa osoitteessa `https://viggum.github.io/pwa-apps/`. Jokainen sovellus asennetaan iPhonen kotinäytölle erikseen.

Pääsovellus: **Kuittilaskuri** (paikallinen tunnistus luonnoksena, jonka käyttäjä tarkistaa; päätös 0011). Tilanne: [PROGRESS.md](PROGRESS.md) · Vaatimukset: [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) · Suunnitelma: [docs/APP_IMPLEMENTATION_PLAN.md](docs/APP_IMPLEMENTATION_PLAN.md) (prototyyppi: [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md)) · Päätökset: [docs/decisions/](docs/decisions/)

| Sovellus | Osoite | Tarkoitus |
| --- | --- | --- |
| Portaali | `/pwa-apps/` | Linkit sovelluksiin ja asennusohje; ei asennettava |
| Kuittilaskuri | `/pwa-apps/receipt-calculator/` | Kuitin jako kahden kesken |
| Kuittitunnistuksen testi | `/pwa-apps/receipt-lab/` | Kehitystyökalu: tunnistuksen mittaus iPhonella |
| Laskuri | `/pwa-apps/counter/` | Pieni testisovellus PWA-eristämisen todentamiseen |

## Kuittilaskurin käyttö

Kuittilaskuri jakaa yhden kuitin ostokset sinun ja kaverin kesken. Kuitti luetaan puhelimessa; kuvaa tai PDF:ää ei lähetetä eikä tallenneta.

1. **Asenna:** avaa Safarissa `https://viggum.github.io/pwa-apps/receipt-calculator/` → Jaa → **Lisää Koti-valikkoon**.
2. **Lue kuitti:** "Kuvaa tai valitse kuitti" → ota kuva, valitse kuva tai valitse PDF Tiedostoista. Sähköisen kuitin PDF luetaan tarkimmin. Ensimmäinen kuvan luku lataa tunnistusmallit (noin 13 Mt, vain kerran). Lukemisen voi keskeyttää; virheen jälkeen voi yrittää uudelleen, vaihtaa kuvan tai syöttää kuitin käsin.
3. **Tarkista:** tarkistettavilla riveillä on oranssi merkki, ja niiden määrä näkyy otsikon vieressä. Napauta riviä muokataksesi sitä; muokkaus kertoo, miksi rivi on merkitty (summa kuten kuitissa, alennuksen ja pantin kanssa; summaa ei koskaan muuteta itsestään). Lisää puuttuvat rivit, korjaa alennukset ja kuitin loppusumma. Kun erotus on 0,00 €, rivit täsmäävät kuittiin. "Näytä kuitti" rivien alla avaa kuvan tai PDF:n vertailtavaksi niin kauan kuin sovellus on auki.
4. **Jaa:** oletuksena kaveri maksaa jokaisen rivin. Roskakori rivin vasemmalla: rivi ei kuulu kaverille (se jää kuittiin). ½ oikealla: rivi puoliksi. Uusi napautus perii valinnan. Pikatoiminnot ja Tyhjennä laskelma ovat oikean yläkulman ⋯-valikossa, ja vasemman yläkulman ‹ vie alkuun. Rivin poiston ja pikatoiminnon voi perua ilmoituksen Kumoa-painikkeesta.
5. **Tulos:** alareunassa "Kaveri maksaa X €" (tai "Maksat kaverille X €"). Kaverin osuus pyöristetään alaspäin sentteihin (A5).

Laskelma säilyy laitteella 24 tuntia kuitin lukemisesta ("Jatka edellistä"); uusi kuitti korvaa sen. Asetukset ja tiedot: mallien poisto ja uudelleenlataus, versio ja päivitys, loki ja lukutilasto.

## Rakenne

```text
index.html                portaali (/pwa-apps/), tyylit portal/
receipt-calculator/       sovelluksen sivu ja koodi
receipt-lab/              sovelluksen sivu ja koodi
counter/                  sovelluksen sivu ja koodi
public/<sovellus>/        sovelluksen kiinteät tiedostot: manifest, sw.js, kuvakkeet
public/models/            tunnistusmallit, yhteiset; kukin sovellus tallentaa ne omaan välimuistiinsa
shared/pwa/               service workerin rekisteröinti, tallennustilan diagnostiikka, PWA-testit
shared/ui/                yhteiset tyylit (vaalea ja tumma tila)
shared/receipt-core/      tunnistus- ja laskentaydin (selain ja Node)
shared/receipt-browser/   selainpuolen tunnistus: työsäie, PDF, mallivarasto, loki (receipt-lab, receipt-calculator)
tools/icons/              kuvakkeiden generointi
tools/bench/              mittaustyökalu ja vastausten tarkistussivut
testdata/                 oikeat kuitit, AINA versionhallinnan ulkopuolella
.github/workflows/        julkaisu GitHub Pagesiin
```

Rakenteen perustelut: [docs/decisions/0001-repository-and-pwa-structure.md](docs/decisions/0001-repository-and-pwa-structure.md).

## Komennot

| Komento | Tekee |
| --- | --- |
| `npm ci` | Asentaa riippuvuudet lukkotiedoston mukaan |
| `npm run dev` | Kehityspalvelin: <http://localhost:5173/pwa-apps/> (service worker ei käytössä) |
| `npm test` | Yksikkötestit (Vitest) |
| `npm run typecheck` | TypeScript-tarkistus |
| `npm run build` | Tyyppitarkistus ja tuotantokoonti hakemistoon `dist/` |
| `npm run preview` | Tuotantokoonnin esikatselu: <http://localhost:4173/pwa-apps/> (service worker käytössä) |
| `npm run icons` | Generoi sovellusten kuvakkeet uudelleen |
| `npm run models` | Lataa tunnistusmallit ja kielidatan kansioon `models/` ja tarkistaa niiden SHA-256-summat |
| `npm run recognize -- --method M1 --run <ajo>` | Ajaa tunnistuksen (M1 PaddleOCR, M2 Tesseract, M4 liitetty teksti, M5 PDF) kuitteihin ja tallentaa tulokset kansioon `testdata/runs/<ajo>/` (ks. alla) |
| `npm run bench -- --run <ajo>` | Mittaa ajon tulokset oikeita vastauksia vasten (ks. alla) |
| `npm run review` | Tekee vastausten tarkistussivut kansioon `testdata/review/` |
| `npm run import-lab -- --file <vienti.json> --run <nimi>` | Purkaa Kuittitestin (iPhone) viennin ajoiksi `testdata/runs/<nimi>-1/`, `-2/`… mittausta varten (ks. "Testaus iPhonella") |

## Paikallinen kehitys

Vaatimukset: Node.js 24 LTS (`.nvmrc`), npm, Git.

```sh
npm ci
npm run dev
```

Avaa <http://localhost:5173/pwa-apps/>. Kehityspalvelimella CSP sallii lisäksi sisäiset tyylit, koska Vite syöttää CSS:n niin; tuotantokoonnissa CSP on täsmälleen sivun mukainen.

## Testaus tietokoneella

```sh
npm test
npm run build
npm run preview
```

Service workerin, päivitysilmoituksen ja välimuistien toimintaa voi kokeilla vain esikatselussa (`npm run preview`), ei kehityspalvelimella. Selaimen kehitystyökaluissa (Application → Service workers / Cache storage) näkyy, että kummallakin sovelluksella on oma service worker ja omat välimuistinsa.

### Testiaineisto ja mittaus

Kaikki kuitteihin liittyvä on paikallisessa kansiossa `testdata/`, joka ei koskaan mene GitHubiin (TS-06):

```text
testdata/receipts/        kuittien kuvat ja PDF:t
testdata/answers/<id>.json  oikeat vastaukset (muoto: tools/bench/answer.ts)
testdata/runs/<ajo>/      tunnistusajon tulokset, yksi <id>.json kuittia kohden
testdata/reports/         mittausraportit
testdata/livetext/        Live Text -tekstit kuvakuiteista, <id>.txt (M4; ohje kansion README:ssä)
testdata/review/          vastausten tarkistussivut
```

**Vastausten tarkistus:** `npm run review` ja avaa `testdata/review/README.md` VS Codessa esikatseluna (Ctrl+Shift+V). Jokaisella sivulla on kuitti ja luetut rivit rinnakkain sekä tarkistettavat kohdat. Kun vastaus täsmää kuittiin, muuta sen JSON-tiedostossa `"verified": false` → `true`. Vain tarkistettuja vastauksia käytetään mittauksissa.

**Tunnistusajo:** `npm run recognize -- --method M1 --run <ajo> [--set dev|test|all]`. M1 (PaddleOCR) ja M2 (Tesseract) tunnistavat kuvakuitit ja vaativat ensin mallit (`npm run models`, noin 25 Mt, ei versionhallintaan). M5 lukee PDF-kuittien tekstikerroksen, M4 kansion `testdata/livetext/` tekstit. Esikäsittelyn ja M1:n kokeiluvalitsimet (oletukset: päätös 0007), esimerkiksi `--max-side <px>`, `--min-short-side <px>`, `--max-pixels <n>`, `--contrast`, `--gray`, `--binarize`, `--deskew`, `--auto-crop`, `--det-max-width`, `--strip-height`; M2:lle `--dpi <n>`. Valitsimet ja käytetyt asetukset tallentuvat ajon tiedostoon `_timings.json`; luettelo: `tools/bench/recognize-cli.ts`. Konsoliin ei tulosteta tuotenimiä, ja testijoukosta tulostetaan vain koostetut luvut. Yksittäisen kuitin virhe ei keskeytä ajoa.

**Mittaus:** `npm run bench -- --run <ajo> [--set dev|test|all] [--include-unverified] [--tag <merkintä>]`. `--tag` rajaa mittauksen merkinnän mukaan (esim. `--tag pdf-text`), ja se on sallittu vain kehitysjoukolle. Oletuksena kehitysjoukko (`dev`). Testijoukosta raportoidaan vain koostetut luvut, jotta tunnistusta ei viritetä sen mukaan. `--run truth` vertaa vastauksia itseensä ja todentaa, että työkalu toimii: rivi- ja kenttämittareiden pitää olla 100 %, ja loppusumman täsmäys näyttää, kuinka moni vastaus summautuu kuittiin tulostettuun loppusummaan. Mittarit ja niiden määritelmät: suunnitelman kohta B5; tulokset lukumäärinä ja 95 %:n luottamusvälein (Wilson).

## Testaus iPhonella

Testaus tehdään aina julkaistusta versiosta kotinäytöltä avattuna. Kotinäytön sovelluksella on omat, Safarista erilliset tietonsa.

1. Julkaise (ks. alla) ja odota, että Actions-ajo on valmis.
2. Avaa Safarissa `https://viggum.github.io/pwa-apps/` ja siirry sovelluksen omalle sivulle.
3. Jaa → **Lisää Koti-valikkoon** sovelluksen omalla sivulla (ei portaalissa). Toista kummallekin sovellukselle.

**Kuittilaskurin lopputesti (S6, EV-04):**

1. Päivitä Kuittilaskuri uusimpaan versioon: Asetukset ja tiedot → Versio → päivitä (tarvittaessa sulje sovellus ja avaa uudelleen) ja tarkista versionumero. Paina Loki-kohdassa **Tyhjennä loki**, jotta lukutilasto alkaa alusta.
2. Lue vähintään 10 eri kuittia koko polku läpi: lue, tarkista ja korjaa, jaa. Mukaan PDF, kuvakaappaus ja valokuvia. Älä siirry toiseen sovellukseen luvun aikana; jos jouduit sulkemaan sovelluksen, kerro se.
3. Syötä lisäksi yksi A5:n esimerkki käsin ("Syötä kuitti käsin"): 3,49 € kokonaan ja 1,99 € puoliksi → "Kaveri maksaa 4,48 €".
4. Avaa Asetukset ja tiedot → Loki ja lähetä lukutilaston teksti. "Luettu N kertaa" sisältää myös uudelleenyritykset. Hyväksymisehto: "Kaatumisia: 0". Taustalla suljetut ja virheet käydään läpi erikseen.

**V0:n eristystesti:**

1. Avaa kotinäytöltä Laskuri ja paina + muutaman kerran.
2. Avaa kotinäytöltä Kuittitesti. Tallennustila-listassa ei saa näkyä rivejä "MUU SOVELLUS" (eli ei `counter`-tietoja).
3. Kasvata tiedostossa `public/counter/sw.js` vakiota `VERSION` (esim. `0.1.0` → `0.1.1`) ja julkaise.
4. Avaa Laskuri: päivitysilmoitus tulee (tarvittaessa sulje ja avaa sovellus uudelleen) → päivitä → versio on uusi ja laskurin arvo säilyy.
5. Avaa Kuittitesti: versio on ennallaan eikä päivitysilmoitusta tule.

Safarissa (ei kotinäytöllä) molemmat sovellukset näkevät toistensa tiedot, koska alkuperä on sama; diagnostiikkalista merkitsee ne. Tämä on odotettua.

**V6:n tunnistustesti (Kuittitesti):** Safarin etävianetsintä vaatii Macin, joten sovelluksessa on oma loki, kaatumisen tunnistus ja tulosten vienti (päätös 0008).

1. Siirrä kuittitiedostot puhelimen Tiedostot-sovellukseen sellaisinaan (esim. iCloud Drive tai USB). Käytä samoja tiedostoja kuin tietokoneella (`testdata/receipts/original/rNN.*` ja PDF:t), jotta tavut ovat samat. Kuvakirjastosta valittu kuva voi muuttua (HEIC → JPEG, pienennys).
2. Avaa Kuittitesti kotinäytöltä. Ensimmäinen tunnistus lataa mallit (noin 13 Mt); voit ladata ne myös etukäteen.
3. Kirjoita kuitin tunniste (esim. `r05`), valitse tiedosto ja paina **Tunnista**. Aja jokainen kuitti vähintään kolme kertaa. Vain onnistuneet ajot saavat ajokertanumeron (1, 2, 3…). "Tyhjennä ajot" aloittaa numeroinnin alusta, joten vie tulokset ennen tyhjennystä.
4. **Vie tulokset (JSON)** → jaa tiedosto tietokoneelle (esim. iCloud Drive tai sähköposti itselle). Tulokset säilyvät puhelimessa enintään 24 tuntia. Vientitiedosto sisältää kuittien rivit: tallenna se kansioon `testdata/`, ei repositorioon.
5. Tietokoneella: `npm run import-lab -- --file testdata/<vienti>.json --run iphone` (uusi vienti uudella nimellä, olemassa olevaa ajoa ei korvata) ja sen jälkeen `npm run bench -- --run iphone-1 --set dev` (sekä `-2` ja `-3`). Ajat ja muisti: `testdata/runs/iphone-timings.json`.

Jos sivu kaatuu tai iOS lataa sen uudelleen kesken ajon, seuraava avaus näyttää ilmoituksen ja kirjaa ajon kaatuneeksi.

## Julkaisu ja päivitys

**Kertaluonteiset asetukset GitHubissa** (julkinen repositorio [Viggum/pwa-apps](https://github.com/Viggum/pwa-apps)):

1. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
2. Settings → Advanced Security: **Dependabot alerts** päälle (TS-07).

**Julkaisu:** push `main`-haaraan käynnistää työnkulun [.github/workflows/deploy.yml](.github/workflows/deploy.yml): `npm ci` → `npm test` → `npm run build` → julkaisu. Epäonnistunut testi estää julkaisun.

**Yhden sovelluksen päivitys:** muuta sovelluksen koodia ja kasvata sen `public/<sovellus>/sw.js`:n `VERSION` (Kuittitestissä ja Kuittilaskurissa myös `<sovellus>/src/app-version.ts`; testi pitää ne samoina). Käyttäjä saa päivitysilmoituksen vain siinä sovelluksessa. Sivu haetaan aina ensin verkosta, joten koodimuutokset näkyvät verkossa ollessa myös ilman versionnostoa; versionnosto kuitenkin tarvitaan, sillä vain se siivoaa sovelluksen välimuistin (ilman sitä vanhat koontitiedostot jäävät välimuistiin) ja näyttää uuden version numeron. GitHub Pagesin HTTP-välimuisti voi viivästää muutoksen näkymistä noin 10 minuuttia.

**Ennen jokaista committia:** `git status` – ei `testdata/`-sisältöä, oikeita kuitteja, henkilötietoja eikä salaisuuksia.

## Uuden sovelluksen lisääminen

Esimerkki: sovellus `notes`.

1. Kopioi `counter/` → `notes/` ja `public/counter/` → `public/notes/`.
2. Nimeä `notes/counter.css` → `notes/notes.css` ja päivitä tuonti `notes/main.ts`:ssä.
3. `notes/main.ts`: `APP_ID = 'notes'` (myös `appDir` johdetaan siitä); poista laskurin toiminnot.
4. `notes/index.html`: otsikot, `apple-mobile-web-app-title` sekä manifest- ja kuvakepolut `/notes/…`.
5. `public/notes/sw.js`: `APP_ID = 'notes'`, `VERSION = '0.1.0'`.
6. `public/notes/manifest.webmanifest`: `"id": "/pwa-apps/notes/"`, `name`, `short_name`, `description`. Jätä `start_url` ja `scope` arvoon `./`. Huom: `id` tulkitaan sivuston alkuperää vasten, joten `./` ei kelpaa siihen.
7. Kuvakkeet: lisää sovellus `tools/icons/generate-icons.mjs`:n `ICONS`-taulukkoon ja aja `npm run icons`.
8. Lisää `notes: 'notes/index.html'` `vite.config.ts`:n `pages`-listaan ja linkki portaaliin (`index.html`).
9. Lisää `'notes'` sovelluslistoihin testeissä `shared/pwa/*.test.ts` ja aja `npm test && npm run build`.

Säännöt: sovelluksen tunniste on hakemiston nimi, eikä se saa alkaa toisen sovelluksen tunnisteella ja viivalla (esim. `receipt` ja `receipt-lab` eivät käy yhdessä), koska välimuistien nimet alkavat `<tunniste>-` ja tallennusavaimet `<tunniste>:` (TS-04). Jokaisella sivulla on CSP; tunnistettu tai käyttäjän teksti näytetään `textContent`illa, ei `innerHTML`:llä (TS-02).

## GitHub Pagesin rajat

Sivusto enintään 1 Gt, kaista pehmeästi 100 Gt/kk, julkaisu enintään 10 min, Git hylkää yli 100 Mt tiedostot. Yksityiskohdat ja seuraukset malleille: [päätös 0001](docs/decisions/0001-repository-and-pwa-structure.md#github-pagesin-rajat-tarkistettu-2026-12-03).
