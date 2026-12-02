# Projektin tilanne

Päivitetty: 3.12.2026 · Päivittäjä: Claude Code (V0)

## Yhteenveto

| Osa-alue | Tila |
| --- | --- |
| Vaatimusmäärittely (A1–A11) | ✅ Valmis ja hyväksytty |
| Toteutussuunnitelma (B1–B10) | ✅ Valmis ja hyväksytty |
| Aliagenttimäärittelyt | ✅ Valmis |
| Ohjelmointi | 🔄 V1 hyväksytty, V2 odottaa testikuitteja |
| **Seuraava vaihe** | **V2 Testiaineisto ja mittaustyökalu** – käyttäjä kerää kuitit kansioon `testdata/receipts/` |

Merkinnät: ✅ valmis ja hyväksytty · 🔄 käynnissä · 🟡 toteutettu, odottaa testausta tai hyväksyntää · ⏳ ei aloitettu · ❌ hylätty tai lopetettu

Testauksen tasot merkitään erikseen: **T** = testattu tietokoneella, **i** = testattu iPhonella kotinäytön PWA:na.

## Vaiheet

| Vaihe | Nimi | Tila | Hyväksytty |
| --- | --- | --- | --- |
| V0 | Pohja ja PWA-eristäminen | ✅ | 3.12.2026 |
| V1 | Laskentaydin | ✅ | 3.12.2026 |
| V2 | Testiaineisto ja mittaustyökalu | ⏳ | – |
| V3 | Jäsennin puhtaalla tekstillä (M5, M4) | ⏳ | – |
| V4 | Kuvantunnistus tietokoneella (M1, M2) | ⏳ | – |
| V5 | Esikäsittelykokeet | ⏳ | – |
| V6 | Testisovellus iPhonella | ⏳ | – |
| V7 | Selaimen kuva–kielimalli (M3), rajattu kokeilu | ⏳ | – |
| V8 | Tulosraportti ja päätös | ⏳ | – |

## Vaiheiden tarkistuslistat

Yksityiskohdat: `docs/IMPLEMENTATION_PLAN.md`, kohta B6.

### V0 Pohja ja PWA-eristäminen

- [x] Kehitysympäristö tarkistettu: Node.js 24.16.0, npm 11.13.0, Git 2.54.0
- [x] Repositorion pohja: `git init` (haara `main`, ei committeja), `.gitignore` (`testdata/`, `node_modules/`, `dist/`, `.env`), `package-lock.json`; Vite 8.4.1, Vitest 5.1.2, TypeScript 7.0.2 tarkkoina versioina — **T** (`git check-ignore` todennettu)
- [x] Vite-monisivukoonti, `base` = `/pwa-apps/` — **T** (koonti, `vite preview`: kaikki polut 200 oikeilla sisältötyypeillä)
- [x] Portaali (`/pwa-apps/`) ja asennusohje (PR-01, PR-05) — **T** (koonti; ei manifestia eikä service workeria, testattu)
- [x] `receipt-lab` ja `counter`: manifest, kuvakkeet, service worker, CSP (PR-02, PR-03, TS-01) — **T** yksikkötesteillä ja koonnilla; selaimessa ajamatta
- [x] GitHub Actions -julkaisu GitHub Pagesiin — toimii: https://viggum.github.io/pwa-apps/ (julkaisut 9bc4ca3 ja d4fe4be onnistuivat). Historia: toteutettu (`.github/workflows/deploy.yml`, actionit lukittu commit-tunnisteisiin), repositorio [Viggum/pwa-apps](https://github.com/Viggum/pwa-apps) luotu 3.12.2026; ensimmäisessä ajossa `npm ci`, `npm test` ja `npm run build` onnistuivat GitHubissa, julkaisu pysähtyi, koska Pages-lähdettä ei ole vielä asetettu (käyttäjä)
- [x] README: kehitys, testaus, julkaisu, päivitys, uuden sovelluksen lisäys (A11, PR-07)
- [x] GitHub Pagesin koko- ja tiedostorajat tarkistettu ja kirjattu (päätös 0001)
- [x] PWA/iOS-tarkistuslista käyty läpi koodin tasolla (code-reviewer); iPhone-kohdat avoinna
- [x] **Hyväksymiskriteeri (i):** molemmat sovellukset asentuvat iPhonen kotinäytölle erikseen — **i** 3.12.2026
- [x] **Hyväksymiskriteeri (i):** toisen sovelluksen päivitys ei muuta toista — **i** 3.12.2026 (menettely: README, "V0:n eristystesti")
- [x] code-reviewer-katselmointi tehty ja havainnot käsitelty (ks. alla)
- [x] Käyttäjän hyväksyntä 3.12.2026

iPhone-testi 3.12.2026 (**i**, iPhone 11 Pro Max, kotinäytön PWA:t, käyttäjän raportoima):

- Molemmat sovellukset asentuivat kotinäytölle erikseen omilla kuvakkeillaan.
- Tietojen eristys: Kuittitestin tallennustilassa ei näkynyt Laskurin tietoja ("Ei tallennettuja tietoja.").
- Päivitysten eristys: Laskuri 0.1.0 → 0.1.1 julkaistiin yksinään. Laskuri tarjosi päivitystä, versio nousi 0.1.1:een, lukema säilyi ja vanha välimuisti `counter-shell-0.1.0` poistui. Kuittitesti pysyi versiossa 0.1.0 ilman päivitysilmoitusta.
- Ei vielä testattu iPhonella: toiminta ilman verkkoyhteyttä, WebAssemblyn CSP-asetukset (V3–V6).

Testit 3.12.2026 (**T**): `npm test` 50/50 läpi, `npm run typecheck` ja `npm run build` onnistuvat. Service workerin välimuistisäännöt ja manifestin tunnisteet todennettu myös mutaatiokokeella (testi kaatuu virheelliseen koodiin). Sivuja ei ole vielä ajettu oikeassa selaimessa (service workerin rekisteröinti, päivitysilmoitus).

Katselmoinnin havainnot ja käsittely:

- Kriittinen: manifestin `"id": "./"` tulkitaan alkuperää vasten → sama tunniste kaikille sovelluksille. **Korjattu:** `id` = `/pwa-apps/<sovellus>/`, testi laskee tunnisteen määrittelyn mukaan.
- `tsconfig.json` ei olisi tarkistanut uusia sovelluksia → `include: ["**/*.ts"]`. **Korjattu.**
- Välimuisti kasvaa ilman versionnostoa → README ja päätös 0001: versionnosto kuuluu jokaiseen julkaisuun. **Dokumentoitu.**
- Sivu ja `shared/`-koodi päivittyvät verkosta ilman päivityspainiketta; "hallittu päivitys" koskee service workeria ja välimuistia. **Dokumentoitu** (päätös 0001).
- Tunnisteiden etuliitetörmäys (`receipt` vs. `receipt-lab`) → nimeämissääntö README:hen ja testi. **Korjattu.**
- `isStorable`-testit puuttuivat (virhe-, uudelleenohjattu ja opaque-vastaus). **Lisätty.**
- `APP_ID` kolmessa paikassa → `appDir` johdetaan `APP_ID`:stä, testi `main.ts`:n tunnisteelle. **Korjattu.**
- Actionit versiotunnisteilla → lukittu commit-tunnisteisiin. **Korjattu.**
- `theme-color` poikkesi manifestista → yhtenäistetty. **Korjattu.**

### V1 Laskentaydin

- [x] A5:n säännöt puhtaina funktioina kokonaisluvuilla: `shared/receipt-core/calc/split.ts` (BigInt, tarkka murtoluku, yksi pyöristys kohti −∞) — **T**
- [x] Esimerkkitestit: A5:n viisi esimerkkiä + kaksi käsin laskettua alennus- ja puolitustapausta (`split.test.ts`) — **T**
- [x] Ominaisuustestit (fast-check 4.11.0, siemen 20261203, 500 ajoa/testi): summa = T, F − 1 < kaveri ≤ F, kaikki Poista = 0, kaikki Kokonaan = T, riippumaton vertailulaskenta, komplementtiominaisuus (`split.property.test.ts`) — **T**
- [x] Negatiiviset summat ja koko ostoksen alennus (jakoperuste bᵢ = aᵢ eli hinta tuotealennuksen jälkeen pantteineen, käyttäjän tarkennus 3.12.2026) — **T**
- [x] **Hyväksymiskriteeri (T):** kaikki testit läpi — `npm test` 99/99 (laskenta 52), `npm run typecheck` ja `npm run build` onnistuvat 3.12.2026
- [x] code-reviewer-katselmointi tehty ja havainnot käsitelty (ks. alla)
- [x] Käyttäjän hyväksyntä 3.12.2026

V1:llä ei ole käyttöliittymää, joten iPhonella ei ole testattavaa; laskentaydin otetaan sovellukseen myöhemmin.

Mutaatiokoe: pyöristys kohti nollaa (6 testiä kaatui) ja Poista-painon muutos (9 kaatui) havaittiin.

Toteutuksen ja katselmoinnin havainnot:

- Test-engineerin testit paljastivat virheen pääagentin toteutuksessa (|D| > B -tarkistus laukesi myös ilman alennusta). **Korjattu.**
- Virhesyötteet (RangeError): ei-turvallinen kokonaisluku, tuntematon jakovalinta tai rivin laji, positiivinen pullonpalautus, D > 0, D ≠ 0 kun B ≤ 0, |D| > B, tuloksen ylivuoto. Perustelut: päätös 0002.
- Katselmointi: laskennasta ei virheitä (esimerkki 5 ja oma tapaus laskettu käsin). Vertailulaskenta oli sama kaava kuin toteutus → tehty riippumattomaksi riveittäisin murtoluvuin ja lisätty komplementtiominaisuus. **Korjattu.** Puuttuvat käsin lasketut alennus- ja puolitusesimerkit, tuntemattoman jakovalinnan ja lajin testit sekä positiivisen pullonpalautuksen käsittely. **Korjattu.** Dokumentaatio ja siistimiset. **Korjattu.**

### V2 Testiaineisto ja mittaustyökalu

- [ ] Oikeiden vastausten JSON-muoto
- [ ] 12–16 kuittia `testdata/`-kansiossa, kehitys- ja testijoukko eroteltu
- [ ] Vastausluonnokset tehty, käyttäjä tarkistanut
- [ ] Mittaustyökalu tuottaa B5:n mittarit (lukumäärät ja 95 %:n luottamusvälit)
- [ ] **Hyväksymiskriteeri (T):** ≥ 12 tarkistettua kuittia ja raportti toimii
- [ ] code-reviewer-katselmointi
- [ ] Käyttäjän hyväksyntä

### V3 Jäsennin puhtaalla tekstillä (M5, M4)

- [ ] PDF-tekstikerros pdf.js:llä
- [ ] Rivien muodostus, yleinen jäsennin, tarkistukset
- [ ] Live Text -liitetyn tekstin kokeilu
- [ ] **Hyväksymiskriteeri (T):** PDF-kuiteissa rivitarkkuus ≥ 95 % kehitysjoukossa
- [ ] code-reviewer-katselmointi
- [ ] Käyttäjän hyväksyntä

### V4 Kuvantunnistus tietokoneella (M1, M2)

- [ ] PaddleOCR (M1) mittaustyökaluun
- [ ] Tesseract.js (M2) mittaustyökaluun
- [ ] **Hyväksymiskriteeri (T):** molempien mittarit raportissa, parempi valittu iPhone-testeihin
- [ ] code-reviewer-katselmointi
- [ ] Käyttäjän hyväksyntä

### V5 Esikäsittelykokeet

- [ ] Koko, kontrasti, kynnystys, suoristus, rajaus, suikalointi testattu yksi kerrallaan
- [ ] **Hyväksymiskriteeri (T):** paras yhdistelmä valittu mittareiden perusteella
- [ ] code-reviewer-katselmointi
- [ ] Käyttäjän hyväksyntä

### V6 Testisovellus iPhonella

- [ ] Tunnistus työsäikeessä, edistyminen, keskeytys
- [ ] Ajanotot (mallin ensilataus ja tunnistus erikseen)
- [ ] Lokinäkymä ja kaatumisen tunnistus
- [ ] Mallien tallennustilan näkymä, poisto ja uudelleenlataus
- [ ] Tulosten vienti JSON-tiedostona
- [ ] **Hyväksymiskriteeri (i):** jokainen kuitti ajettu ≥ 3 kertaa, tulokset vastaavat tietokoneen tuloksia
- [ ] code-reviewer-katselmointi
- [ ] Käyttäjän hyväksyntä

### V7 Selaimen kuva–kielimalli (M3), rajattu kokeilu

- [ ] Muistikoe pienimmällä mallilla iPhonella
- [ ] Tarkkuusmittaus (vain jos muistikoe läpäisty)
- [ ] **Lopetusehto:** kaatuminen tai uudelleenkäynnistys ≥ 2/5 ajossa
- [ ] Tulos kirjattu
- [ ] Käyttäjän hyväksyntä

### V8 Tulosraportti ja päätös

- [ ] Mittarit testijoukolla
- [ ] Vertailu B7:n kriteereihin
- [ ] Suositus ja päätösdokumentti `docs/decisions/`
- [ ] **Käyttäjän päätös:** paikallinen ratkaisu tai varasuunnitelma (B9)

## Mittaustulokset

Täytetään vaiheesta V3 alkaen. Vain koostetut luvut; ei kuittien sisältöä.

| Päivä | Vaihe | Menetelmä | Joukko | Kuitit 0–1 korj. | Rivitarkkuus | Merkintöjen kattavuus | Tunnistusaika iPhone | Kaatumiset |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |

## Avoimet kysymykset

- [x] GitHub-käyttäjänimi ja repositorion nimi: `Viggum`, `pwa-apps` → `https://viggum.github.io/pwa-apps/` (3.12.2026; A8 päivitetty)
- [x] Ensimmäinen commit ja push (käyttäjän lupa 3.12.2026)
- [x] GitHub Pages -lähde "GitHub Actions" asetettu (julkaisu toimii)
- [x] Dependabot alerts päällä (käyttäjä vahvistanut 3.12.2026)
- [ ] Ensimmäiset 12–16 testikuittia, myös PDF-kuitteja, jos saatavilla
- [ ] Merkintöjen kattavuuden raja 90 % on ehdotus (vahvistetaan viimeistään V2:ssa)

## Päätökset

| Päivä | Päätös | Viite |
| --- | --- | --- |
| 2.12.2026 | Paikallinen tunnistus ensisijainen; pilvi (Workers AI + Gemma 4) vain varasuunnitelma | IMPLEMENTATION_PLAN B9 |
| 2.12.2026 | Koko ostoksen alennus jaetaan rivien hintojen suhteessa pantteineen | REQUIREMENTS A5 |
| 2.12.2026 | Aliagentit: ocr-specialist, test-engineer, code-reviewer; PWA-työ pääagentissa | CLAUDE.md |
| 3.12.2026 | Repositorio `Viggum/pwa-apps`, polku `/pwa-apps/` | REQUIREMENTS A8 |
| 3.12.2026 | Repositorion rakenne, PWA-eristäminen, CSP ja julkaisu (hyväksytty V0:n mukana) | docs/decisions/0001 |
| 3.12.2026 | Koko ostoksen alennuksen jakoperuste bᵢ = rivin hinta tuotealennuksen jälkeen (= aᵢ) | REQUIREMENTS A5 |
| 3.12.2026 | Laskentaytimen toteutus BigIntillä ja virhesyötteiden säännöt (hyväksytty V1:n mukana) | docs/decisions/0002 |

## Muutosloki

| Päivä | Muutos |
| --- | --- |
| 2.12.2026 | Suunnittelu valmis: vaatimukset, toteutussuunnitelma, CLAUDE.md ja aliagentit luotu |
| 3.12.2026 | V1 hyväksytty; paikallinen kansio `testdata/receipts/` luotu testikuiteille |
| 3.12.2026 | V1 toteutettu ja testattu tietokoneella: laskentaydin, 52 laskentatestiä, päätös 0002, katselmointi käsitelty |
| 3.12.2026 | V0 hyväksytty; V1 aloitettu |
| 3.12.2026 | V0 testattu iPhonella: asennus, tietojen ja päivitysten eristys kunnossa |
| 3.12.2026 | V0 toteutettu ja testattu tietokoneella: pohja, portaali, receipt-lab ja counter, service workerit, CSP, testit, julkaisutyönkulku, README, päätös 0001; katselmointi käsitelty |
