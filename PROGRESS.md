# Projektin tilanne

Päivitetty: 3.12.2026 · Päivittäjä: Claude Code

## Yhteenveto

| Osa-alue | Tila |
| --- | --- |
| Vaatimusmäärittely (A1–A11) | ✅ Valmis ja hyväksytty |
| Toteutussuunnitelma (B1–B10) | ✅ Valmis ja hyväksytty |
| Aliagenttimäärittelyt | ✅ Valmis |
| Ohjelmointi | ✅ Prototyyppi V0–V8 valmis; päätös 0011: paikallinen tunnistus luonnoksena |
| **Seuraava vaihe** | **S6 Viimeistely ja hyväksyntä** 🟡 testattu tietokoneella, odottaa lopputestiä iPhonella |

Merkinnät: ✅ valmis ja hyväksytty · 🔄 käynnissä · 🟡 toteutettu, odottaa testausta tai hyväksyntää · ⏳ ei aloitettu · ⏸️ siirretty myöhemmäksi · ❌ hylätty tai lopetettu

Testauksen tasot merkitään erikseen: **T** = testattu tietokoneella, **i** = testattu iPhonella kotinäytön PWA:na.

## Vaiheet

| Vaihe | Nimi | Tila | Hyväksytty |
| --- | --- | --- | --- |
| V0 | Pohja ja PWA-eristäminen | ✅ | 3.12.2026 |
| V1 | Laskentaydin | ✅ | 3.12.2026 |
| V2 | Testiaineisto ja mittaustyökalu | ✅ | 3.12.2026 |
| V3 | Jäsennin puhtaalla tekstillä (M5, M4) | ✅ | 3.12.2026 |
| V4 | Kuvantunnistus tietokoneella (M1, M2) | ✅ | 3.12.2026 |
| V5 | Esikäsittelykokeet | ✅ | 3.12.2026 |
| V6 | Testisovellus iPhonella | ✅ | 3.12.2026 |
| V7 | Selaimen kuva–kielimalli (M3), rajattu kokeilu | ✅ muistikoe tehty, M3 ei jatkoon | 3.12.2026 |
| V8 | Tulosraportti ja päätös | ✅ | 3.12.2026 |

Kuittilaskuri (`docs/APP_IMPLEMENTATION_PLAN.md`):

| Vaihe | Nimi | Tila | Hyväksytty |
| --- | --- | --- | --- |
| S0 | Pohja ja yhteinen tunnistus | ✅ | 3.12.2026 |
| S1 | Laskelman tila ja tallennus | ✅ | 3.12.2026 |
| S2 | Syöttö ja tunnistus | ✅ | 3.12.2026 |
| S3 | Tarkistus ja korjaus | ✅ | 3.12.2026 |
| S4 | Jako ja tulos | ✅ | 3.12.2026 |
| S5 | Käsin rajaus | ⏸️ siirretty käyttöönoton jälkeen | – |
| S6 | Viimeistely ja hyväksyntä | 🟡 | – |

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
- Ei vielä testattu iPhonella: toiminta ilman verkkoyhteyttä. WebAssembly CSP:n kanssa, moduulityösäikeet ja pdf.js toimivat (V6, **i**).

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

- [x] Oikeiden vastausten JSON-muoto: `tools/bench/answer.ts`; yhteiset tietorakenteet `shared/receipt-core/types.ts` (B3)
- [x] 16 kuittia `testdata/`-kansiossa (14 erillistä kuittia; 2 kuittia sekä kuvakaappauksena että valokuvana), kehitysjoukko 11 ja testijoukko 5
- [x] Vastausluonnokset tehty (test-engineer, 16 kpl), käyttäjä tarkistanut 16/16 (3.12.2026); käyttäjän korjaukset: r06 loppusumma 3,99 (kortti, 4,00 oli käteispyöristys), r09 alennukset rivikohtaisia, r12 bonuskuponki maksutapa
- [x] Mittaustyökalu tuottaa B5:n mittarit (lukumäärät ja 95 %:n luottamusvälit): `npm run bench`, tulkinnat päätöksessä 0004 — **T** (synteettiset testit ja truth-ajo: 0 korjausta, rivitarkkuus 77/77, loppusumman täsmäys 15/16)
- [x] Vastausten tarkistussivut: `npm run review` → `testdata/review/`
- [x] **Hyväksymiskriteeri (T):** ≥ 12 tarkistettua kuittia ja raportti toimii — 16 tarkistettua; `npm run bench -- --run truth --set all`: 0 korjausta, loppusumman täsmäys 16/16 (3.12.2026)
- [x] code-reviewer-katselmointi tehty ja havainnot käsitelty (ks. alla)
- [x] Käyttäjän hyväksyntä 3.12.2026

Testit 3.12.2026 (**T**): `npm test` 185/185, `npm run typecheck` ja `npm run build` onnistuvat.

Aineiston puutteet (B5): Prisma 1 ja K-Market 1 kuitti (tavoite 3–4 / ketju), lisäksi Lidl 4, K-Supermarket 3, K-Citymarket 2 ja 3 muuta kauppaa. Ei pullonpalautuksia eikä skannattuja PDF:iä; punnittava tuote vain yhdessä kuitissa. Kuvat ovat WhatsAppin pienentämiä (960 × 1280 – 1536 × 2048): alkuperäiset tarvitaan ennen kuvantunnistuksen mittauksia (V4).

Toteutuksen ja katselmoinnin havainnot:

- Käyttäjän päätökset: kaksoiskuvat (kuvakaappaus + valokuva) molemmat mukaan samaan joukkoon; usean rivin yhteinen alennus jaetaan ryhmän riveille (A5 täydennetty, laskenta laajennettu tarkoilla murtoluvuilla, päätös 0002).
- Katselmointi: laskenta oikein (2 omaa käsin laskettua tapausta), TS-06 kunnossa (tuotenimiä ei versionhallintaan menevissä tiedostoissa). Korjattu: ryhmäkorjausten epäjohdonmukainen laskenta, tarkistussivujen Markdown-suojaus (TS-02), nimen vakiointi (NFC, välilyönnit), vastausten tarkistus laskentaytimellä, päällekkäinen koodi, `.ts`-tuonnit sovelluksiin, puuttuva `group-discount`-merkintä, dokumentit (B3, B10, päätös 0004).
- Jätetty: `tools/bench/node-shim.d.ts` (Noden tyypit käsin, koska `@types/node` ei ole riippuvuus); globaali `process` näkyy myös selainkoodin tyyppitarkistukselle. Ratkaistaan, kun Noden rajapintoja tarvitaan enemmän (V3–V4).
- Testijoukon suoja: ocr-specialist ei lue testijoukon vastauksia, tarkistussivuja eikä raporttien testijoukon osia (päätös 0004).

### V3 Jäsennin puhtaalla tekstillä (M5, M4)

- [x] pdfjs-dist 6.5.438 lisätty (käyttäjän lupa 3.12.2026)
- [x] Mittaustyökaluun suodatin `--tag` (esim. `--tag pdf-text`), vain kehitysjoukolle — **T**
- [x] PDF-tekstikerros pdf.js:llä: `shared/receipt-core/engines/pdf-text.ts`, pdf.js annetaan parametrina (päätös 0005) — **T** (Node, legacy-build); selaimessa ajamatta (V6)
- [x] Rivien muodostus (`layout/`), yleinen jäsennin avainsanoineen JSON-datana (`parser/`), tarkistukset ja liput (`validate/`) — **T**
- [x] Ajotyökalu `npm run recognize -- --method M5|M4 --run <nimi> --set dev` → `testdata/runs/<nimi>/`; testijoukosta vain koostetut luvut — **T**
- [x] M4-sovitin liitetylle tekstille (`engines/pasted-text.ts`) — **T** vain keksityllä tekstillä
- [ ] Live Text -liitetyn tekstin kokeilu oikeilla teksteillä → siirretty V4:n alkuun (käyttäjän hyväksyntä 3.12.2026); ohje `testdata/livetext/README.md`, tekstit odottavat käyttäjää
- [x] **Hyväksymiskriteeri (T):** PDF-kuiteissa rivitarkkuus ≥ 95 % kehitysjoukossa — 10/10 (95 %:n luottamusväli 72–100 %), 3.12.2026
- [x] code-reviewer-katselmointi tehty ja havainnot käsitelty (ks. alla)
- [x] Käyttäjän hyväksyntä 3.12.2026

Testit 3.12.2026 (**T**): `npm test` 274/274, `npm run typecheck` ja `npm run build` onnistuvat.

Mittaus 3.12.2026 (**T**, `--set dev --tag pdf-text`, 2 kuittia, 10 riviä): rivitarkkuus 10/10, kuitit 0–1 korjauksella 2/2, kaikki kentät 10/10, loppusumman täsmäys 2/2. Merkintöjen kattavuus ja väärät hälytykset eivät ole määriteltyjä (ei virheitä eikä merkintöjä, 0/0). Aika: 0,3 s (sis. pdf.js:n kylmän latauksen) ja 24 ms.

**Näytön heikkous:** kehitysjoukossa on vain 2 PDF-kuittia ja 10 riviä, ja jäsennin on kehitetty niiden pohjalta. Raja täyttyy muodollisesti, mutta luottamusvälin alaraja on 72 %. Merkintöjen kattavuutta ei voitu mitata. Varsinainen jäsentimen koetus tapahtuu Live Text -teksteillä (V3) ja kuvantunnistuksella (V4). Lisää PDF-kuitteja tarvitaan, erityisesti testijoukkoon.

Toteutuksen ja katselmoinnin havainnot:

- Testeissä oli aluksi kehitysjoukon kuittien rivejä (nimet, hinnat, painot, päivämäärä). **Korjattu:** kaikki arvot keksittyjä; pääagentin vertailuskripti tarkistaa nimet, hinnat, painot, päivämäärät ja kellonajat vastauksia ja PDF:iä vasten ennen committia.
- Maksutapasana tuoterivillä (esim. lahjakortti) lopetti tuotealueen → tuotealue päättyy vasta loppusummaan tai ALV-riviin; tällainen rivi merkitään `possible-payment`. **Korjattu.**
- Ryhmäalennuksen ryhmä jäi auki ilman lippua → sulkeutuu otsikon kappalemäärään; tarkistamaton ryhmä merkitään `group-unverified`/`group-mismatch`. **Korjattu.**
- Liitetyssä tekstissä tilavuus ("0,33 l") tulkittiin hinnaksi → ALV-koodit rajattu, yksiköt datana. **Korjattu.**
- `--tag` olisi voinut rajata testijoukon yhteen kuittiin, ja ajotyökalu tulosti testijoukon kuittikohtaisia lukuja → `--tag` vain kehitysjoukolle, testijoukosta vain koosteet (päätös 0004 täydennetty). **Korjattu.**
- Syötteen rajat (PDF 20 Mt / 20 sivua, 20 000 tekstilaatikkoa, 100 000 merkkiä) ja neliöllinen hintasarakkeen haku → rajat ja n log n. **Korjattu.**
- Tuhaterotin lyhensi hinnan hiljaa → luetaan oikein, välilyöntierotin merkitään. **Korjattu.** Toinen pantti samalle tuotteelle, `no-text-layer`-varoitus ytimeen, rikkinäinen PDF ei kaada ajoa. **Korjattu.**
- Päätös 0005: pdfjs-distin valinnainen natiivipaketti `@napi-rs/canvas` asentuu kehityskoneelle, ei sovellukseen. **Dokumentoitu.**
- Avoinna V6:een: pdf.js:n moderni build ja worker iOS 26:lla, CSP `worker-src` (päätös 0005). Kiertyneitä PDF-sivuja ei tueta.

### V4 Kuvantunnistus tietokoneella (M1, M2)

- [x] Live Text (M4) -mittaus oikeilla teksteillä (siirretty V3:sta) — **T**: valokuvat 13/30, kuvakaappaukset 0/15; rivien järjestys ei ratkea ilman sijainteja, ei jatketa pääreittinä
- [x] Riippuvuudet (käyttäjän lupa 3.12.2026): onnxruntime-web 1.31.1, tesseract.js 7.0.0, jpeg-js 0.4.4 (kehitys); `models/` versionhallinnan ulkopuolelle
- [x] M1:n toteutustapa: oma ohut esi- ja jälkikäsittely onnxruntime-webin päälle, ei valmista PaddleOCR-kirjastoa eikä OpenCV:tä (käyttäjän päätös 3.12.2026)
- [x] Alkuperäiset kuvat (13) ja Live Text -tekstit (13) käyttäjältä 3.12.2026; pääagentti tunnisti ja nimesi ne (kuvat vertaamalla WhatsApp-versioihin, tekstit sisällön ja tilarivin perusteella); vastaukset osoittavat alkuperäisiin kuviin
- [x] M1 ja M2 mittaustyökaluun, mitattu WhatsApp-kuvilla (päätös 0006) — **T**
- [x] code-reviewer-katselmointi tehty ja havainnot käsitelty (ks. alla)
- [x] **Hyväksymiskriteeri (T):** M1:n ja M2:n mittarit raportissa (WhatsApp- ja alkuperäiset kuvat), parempi valittu iPhone-testeihin: **M1 PaddleOCR** (päätös 0006)
- [x] tesseract.js siirretty kehitysriippuvuudeksi (vain vertailukohta)
- [x] Käyttäjän hyväksyntä 3.12.2026

Testit 3.12.2026 (**T**): `npm test` 332/332, `npm run typecheck` ja `npm run build` onnistuvat. M5 (PDF) edelleen 10/10.

Mittaus 3.12.2026 (**T**, kehitysjoukko; valokuvia 7 / 30 riviä, kuvakaappauksia 2 / 15 riviä; pääagentti toisti ajot):

| Ajo | Rivit valokuva | Rivit kaappaus | Kuitit 0–1 korj. valokuva | Merkintöjen kattavuus valokuva | Tunnistus/kuitti (mediaani) | Muistihuippu Node (alaraja) |
| --- | --- | --- | --- | --- | --- | --- |
| M1 WhatsApp-kuvat | 22/30 (56–86 %) | 15/15 | 4/7 | 5/9 | 3,1 s | 0,6 Gt |
| M1 alkuperäiset, 2400 px | 19/30 (46–78 %) | 15/15 | 3/7 | 5/16 | 4,9 s | 1,2 Gt |
| M2 WhatsApp-kuvat | 6/30 | 15/15 | 2/7 | 21/23 | 0,6 s | 0,3 Gt |
| M2 alkuperäiset | 3/30 | 10/15 | 2/7 | 23/24 | 0,9 s | 0,6 Gt |
| M4 Live Text | 13/30 | 0/15 | 1/7 | 36/36 | – | – |

Havainnot: alkuperäisillä kuvilla M1 ei löydä alennusten miinusmerkkiä 2400 px:n koolla; pidemmän sivun vertailussa (1280–3200 px) erot 1–3 riviä ilman suuntaa. M1:n virheet ovat pääosin tunnistusvirheitä (miinusmerkki, l/1 nimissä, haalistunut hinta), jäsennysvirheitä yhdessä kuitissa. Merkintöjen kattavuus jää M1:llä heikoksi, koska merkkivirheillä on korkea luottamus. Tulokset alustavia (7 valokuvaa).

Katselmoinnin havainnot ja käsittely (ei kriittisiä):

- Tesseractin keskeytys jumittui → tunnistus kilpailee AbortSignalin kanssa. **Korjattu.**
- PNG-purkupommi (rajaton inflate) → tarkka enimmäiskoko, Nodessa `maxOutputLength`; jpeg-js:n rajat. **Korjattu.**
- Tekstialueiden enimmäismäärä pudotti alaosan hiljaa → lasketaan vain hyväksytyt, varoitus `too-many-text-regions`. **Korjattu.**
- Mallien tarkistussumma vain latauksessa → myös jokaisella käyttökerralla (crypto.subtle). **Korjattu.**
- Tesseractin `corePath`/`workerPath` olisivat voineet osoittaa CDN:ään → pakollisia. **Korjattu.** DPI asetettu (300). **Korjattu.**
- Pystytekstisääntö → asetus, mitattu, oletus päällä. **Korjattu.**
- tesseract.js `dependencies`-osiossa → siirretty kehitysriippuvuudeksi. **Korjattu.**
- Muistihuippu on alaraja (näyte ei ehdi WebAssembly-ajon aikana). **Dokumentoitu.**
- Avoinna V5/V6: muisti iPhonella (pikselikatto tai suikalointi), mallien tarjoilu selaimeen, CSP ja WebAssembly.

### V5 Esikäsittelykokeet

- [x] Koko, pienennystapa, kontrasti, harmaasävy, kynnystys, terävöitys, suoristus, rajaus, pikselikatto ja suikalointi testattu yksi kerrallaan M1:llä — **T**
- [x] Merkintöjen kynnysten kalibrointi — **T**
- [x] **Hyväksymiskriteeri (T):** paras yhdistelmä valittu mittareiden perusteella ja käytössä oletuksena (päätös 0007)
- [x] code-reviewer-katselmointi tehty ja havainnot käsitelty (ks. alla)
- [x] Käyttäjän hyväksyntä 3.12.2026

Testit (**T**): `npm test` 363/363, `npm run typecheck` ja `npm run build` onnistuvat.

Mittaus (**T**, kehitysjoukko, alkuperäiset kuvat, M1; pääagentti toisti oletusajon):

| | V4-oletus | V5-oletus |
| --- | --- | --- |
| Rivit oikein, valokuvat (7 / 30 riviä) | 19/30 | 21/30 (52–83 %) |
| Rivit oikein, kuvakaappaukset (2 / 15 riviä) | 15/15 | 15/15 |
| Korjauksia, valokuvat | 22 | 13 |
| Alennusrivit oikein | 5/9 | 9/9 |
| Merkintöjen kattavuus, valokuvat | 5/16 | 10/10 |
| Väärät hälytykset (oikein olleita merkityistä), valokuvat | – | 9/19 |
| Tunnistus/kuitti, mediaani | 4,5 s | 2,5 s |
| WebAssembly-muisti | 899 Mt | 132 Mt |

M5 (PDF) 10/10 ja M4 (Live Text) 13/30 ennallaan. Valinta alustava: 7 valokuvaa, oletukset valittu samalla aineistolla (arvio testijoukolla V8:ssa).

Toteutuksen ja katselmoinnin havainnot:

- Tunnistusagentti ajoi vahingossa pääagentin vertailuskriptin, joka lukee myös testijoukon vastaukset; tulosteessa näkyi kaksi testijoukon hintaa tunnisteineen. Niitä ei käytetty mihinkään. **Korjattu:** skripti peittää testijoukon arvot ja tunnisteet, ja agentteja on kielletty ajamasta sitä.
- Suikaleiden saumassa rivi saattoi kadota tai tulla kahdesti → laatikot yhdistetään päällekkäisyyden perusteella, testi oletusreitillä. **Korjattu.**
- Alennussanasto ei tunnistanut yhdyssanoja (OSTOSALENNUS, BONUSETU) → korjattu, vääriä osumia testattu. **Korjattu.** Avoinna: loppusumman jälkeinen positiivinen ostosalennus näkyy vain summien erotuksena.
- 1 px korkea kuva kaatui → koko vähintään 1. **Korjattu.**
- Pitkä vierityskuvakaappaus pieneni liikaa → lyhyempi sivu vähintään 1080 px, kuva enintään 10 Mpx. **Korjattu.**
- Paikannuksen kiinteä leveys olettaa, että kuitti täyttää kuvan; esikäsittelyä ei voi keskeyttää kesken; hylättyjen vaihtoehtojen asetukset ovat yhä koodissa. **Siirretty V6:een ja V8:aan** (päätös 0007).

### V6 Testisovellus iPhonella

- [x] Tunnistus työsäikeessä (uusi säie ajoa kohden), edistyminen vaiheittain, keskeytys lopettaa säikeen heti, jumiutumisvahti 120 s: `receipt-lab/src/recognition/` — **T** yksikkötesteillä (viestien tarkistus, asetukset, vaiheajat, ajo valemoottorilla, säikeen lopetus kaikilla poluilla valetyösäikeellä) ja koonnilla; selaimessa ajamatta
- [x] PDF-kuitit (M5) selaimessa: pdf.js:n moderni koonti ja sen worker omasta koonnista, ladataan vasta PDF:lle (päätös 0005:n avoin kohta) — **T** koonnilla; selaimessa ajamatta
- [x] Ajanotot: mallien lataus (`modelDownloadMs`), luku välimuistista (`modelReadMs`), mallien käynnistys (`loadMs`) ja tunnistuksen vaiheet erikseen; WebAssembly-muisti — toteutettu; selaimessa ajamatta
- [x] Lokinäkymä (localStorage, ei kuittisisältöä) ja kaatumisen tunnistus (ajomerkintä, kaatunut ajo kirjataan virheeksi) — **T** yksikkötesteillä
- [x] Mallit omalta sivustolta (`public/receipt-lab/models/`, lisenssi ja lähdetiedot), tila ja koko, poisto ja uudelleenlataus, SHA-256 joka käytöllä — **T** yksikkötesteillä oikeilla mallitiedostoilla
- [x] Tulosten vienti JSON-tiedostona (jakovalikko tai lataus) ja `npm run import-lab` → mittaustyökalu; ajot säilyvät laitteella enintään 24 h — **T** yksikkötesteillä
- [x] CSP `'wasm-unsafe-eval'` vain receipt-labiin, service worker 0.2.0 tallentaa `.wasm`/`.mjs`:n, ei malleja eikä kuvia — **T** yksikkötesteillä
- [x] Kolmannen osapuolen ilmoitukset (`public/receipt-lab/THIRD-PARTY-NOTICES.txt`), päätös 0008, README:n testiohje
- [x] Selaintesti: ohitettu tietokoneella, testattu suoraan iPhonella (mallien lataus, kuva- ja PDF-tunnistus, vienti jakovalikolla) — **i**. Peruutusta, mallien poistoa ja kaatumisilmoitusta ei raportoitu erikseen testatuiksi
- [x] **Hyväksymiskriteeri (i):** jokainen kuitti ajettu ≥ 3 kertaa, tulokset vastaavat tietokoneen tuloksia — **i** 3.12.2026: kaikki 16 kuittia × 3 (13 kuvaa, 3 PDF:ää), 48 ajoa, 0 virhettä; ks. alla
- [x] code-reviewer-katselmointi tehty ja havainnot käsitelty (ks. alla)
- [x] Käyttäjän hyväksyntä 3.12.2026

Testit 3.12.2026 (**T**): `npm test` 434/434 läpi (1 vain receipt-labia koskeva testi ohitetaan counterissa), `npm run typecheck` ja `npm run build` onnistuvat. Koonnissa ei ole ulkoisia ajonaikaisia osoitteita eikä evalia; ONNX Runtimen WebAssembly 14,8 Mt (pakattuna 3,9 Mt), tunnistuksen työsäie 115 kt, pdf.js 444 kt + worker 1,3 Mt (ladataan vain PDF:lle). Kehitysjoukon M1-tulokset ennallaan muistimittauksen siirron jälkeen (valokuvat 21/30, WASM 132 Mt).

Katselmoinnin havainnot ja käsittely (hyväksytty huomautuksin, ei kriittisiä):

- 24 h laskettiin viimeisestä tallennuksesta, ei ajon alusta → ajokohtainen raja latauksessa, tallennuksessa ja ennen vientiä, testit. **Korjattu.**
- Service worker: epäonnistunut välimuistiin kirjoitus (tila täynnä) kaatoi myös vastauksen (15 Mt:n WASM) → vastaus palautetaan aina, testi. **Korjattu.**
- Kaatumisen tunnistus: päivityspainike ajon aikana ja iOS:n taustasulku näkyivät kaatumisina → päivitys estetty ajon ajaksi, taustalla olo kirjataan ja erotetaan kaatumisesta, testi. **Korjattu.**
- Säikeen lopetus ilman testejä, ei aikakatkaisua → valetyösäietestit kaikille poluille, jumiutumisvahti 120 s ilman viestiä. **Korjattu** (ocr-specialist). Avoinna (i): taustalla olo voi laukaista vahdin turhaan.
- Epäonnistuneet ajot kuluttivat ajokertanumeroita, tuonti korvasi aiemman ajon → vain onnistuneet numeroidaan, tuonti ei korvaa, README. **Korjattu.**
- `'wasm-unsafe-eval'` luultavasti tarpeeton, koska meta-CSP ei koske työsäiettä → kirjattu päätökseen 0008, säilytetään, kokeillaan myöhemmin. **Dokumentoitu.**
- ONNX Runtimen WebAssemblyyn käännettyjen kirjastojen ilmoitusliite puuttuu (GitHub ei ole tavoitettavissa kehitysympäristöstä) → **avoinna**, lisätään ennen lopullista sovellusta.
- Kommentit (`sw.js`, `protocol.ts`). **Korjattu.**

iPhone-testi 3.12.2026 (**i**, iPhone 11 Pro Max, kotinäytön PWA, versio 0.2.0; selaimen tunniste kertoo Safari 27.2:n): 13 kuvakuittia × 3 = 39 ajoa, 0 epäonnistumista, 0 kaatumista. Tunnistus kokonaisuudessaan mediaani 4,1 s ja enintään 9,0 s (enimmäisaika ensimmäisellä ajolla, kun mallit käynnistyivät kylmiltään 4,0 s; muuten mallien käynnistys 0,4 s). WebAssembly-muisti enintään 126 Mt. Käyttäjän arvio: nopeus hyvä, saa olla hitaampikin, jos tarkkuus paranee.

PDF-kuitit (**i**, sama päivä): 3 × 3 ajoa, 0 virhettä, PDF:n luku mediaani 0,1 s (ensimmäisellä kerralla pdf.js:n lataus 0,7 s, yhteensä 1,4 s). Kaikki 9 ajoa täsmälleen samat kuin tietokoneella (ajo `pc-v6-m5`); kehitysjoukon PDF:t 10/10 riviä.

Vertailu tietokoneeseen (sama koodi, ajo `pc-v6`):

- Saman kuitin kolme iPhone-ajoa olivat keskenään täsmälleen samat kaikissa 13 kuitissa (deterministinen).
- PNG-kuvat (kuvakaappaukset) täsmäsivät tietokoneeseen tavulleen. JPEG-valokuvista osa poikkesi muutaman rivin osalta (kehitysjoukko: 12/27 ajoa täsmälleen samat; testijoukko vain koostetusti: 0/12 täsmälleen samat, rivejä samat 84/114). Todennäköinen syy on JPEG-purku: selain (Safari) ja tietokoneen jpeg-js tuottavat hieman eri pikselit.
- Tarkkuus on sama: kehitysjoukon valokuvat iPhone 21/30 riviä (kaikki kolme ajoa) ja tietokone 21/30, kuitit 0–1 korjauksella 3/7 molemmissa, merkintöjen kattavuus 11/11 ja 10/10, väärät hälytykset 8/19 ja 9/19; kuvakaappaukset 15/15 molemmissa.

Avoinna: hylättyjen esikäsittelyvaihtoehtojen asetukset ovat yhä ydinkoodissa (mittaustyökalu käyttää niitä); karsinta V8:ssa, jos ratkaisu valitaan.

### Tarkkuusanalyysi V6:n jälkeen (käyttäjän pyyntö 3.12.2026, ennen V7:ää)

Kehitysjoukon valokuvat (7 kuittia, 30 riviä, ajo `pc-v6`; iPhonen tarkkuus sama). Virheellisiä vastausrivejä 9; kaikki oli merkitty tarkistettaviksi.

| Syy | Rivejä | Vaikuttaa summaan | Esimerkki virhetyypistä |
| --- | --- | --- | --- |
| Tekstin paikannus ei löytänyt riviä | 0 | – | kaikki teksti löytyi tekstilaatikoista |
| Jäsennin: hinnan perässä luettu ALV-koodi esti hinnan tunnistuksen | 1 | kyllä (hinta puuttui) | ALV-kirjain luettiin numeroksi |
| Jäsennin: nimi omalla rivillään, määrä ja hinta seuraavalla rivillä (`1 @ hinta`), loppusumman arvo eri rivillä kuin otsikko | 1 (+1 ylimääräinen rivi) | kyllä (maksurivi tulkittiin tuotteeksi) | toinen kauppaketju kuin aiemmissa |
| Merkkien luku: l ↔ 1 yksiköissä (ml, l, rl) | 3 | ei | |
| Merkkien luku: suomen kirjain luettu vieraaksi merkiksi (ä → ã) | 1 | ei | |
| Merkkien luku: yksittäinen merkki väärin tai alku puuttuu (rypistynyt kuitti) | 2 | ei | |
| Haalistunut rivi: nimi lukukelvoton myös vastauksessa, hinta luettiin väärin | 1 | kyllä (hinta puuttui) | |

Johtopäätökset: paikannus ei ole pullonkaula, joten isompi paikannusmalli ei ole perusteltu. 7/9 virhettä on nimissä ja hinta on oikein; 3/9 vaikuttaa summaan. Ehdotetut korjaukset (odottavat käyttäjän päätöstä): jäsentimen yleiset rivirakenteet, tunnistuksen merkistön rajaus suomen/ruotsin/englannin merkkeihin, yksikkösanojen korjaus numeron perässä, epävarmojen rivien toinen lukukerta vaihtoehtoisella rajauksella.

Toteutus 3.12.2026 (päätös 0009, hyväksytty 3.12.2026): korjaukset 1–3 oletuksiksi, toinen lukukerta hylätty ja poistettu. Kehitysjoukko (**T**, ajo `pc-acc2`): valokuvat 26/30 riviä (oli 21/30), korjauksia 5 (oli 13), kuitit 0–1 korjauksella 6/7 (oli 3/7), merkintöjen kattavuus 4/4, väärät hälytykset 13/17, loppusumma täsmää 5/7; kuvakaappaukset 15/15; PDF 10/10. Aika ennallaan (mediaani 2,6 s tietokoneella), WebAssembly-muisti 132 Mt. Testit 467/467 (1 ohitettu), typecheck ja build läpi. Sovellusversio 0.3.0. iPhonella ajamatta.

iPhone-tarkistus 3.12.2026 (**i**, versio 0.3.0, 16 kuittia × 1, ajo `iphone-v03-1`): 0 virhettä, 0 kaatumista; kuvat mediaani 4,1 s, enintään 7,9 s; WebAssembly-muisti 126 Mt. Kehitysjoukko iPhonella: valokuvat 24/30 riviä (ennen korjauksia 21/30; tietokoneella nyt 26/30), kuitit 0–1 korjauksella 4/7 (ennen 3/7; tietokone 6/7), merkintöjen kattavuus 7/7, väärät hälytykset 11/18, loppusumma täsmää 3/7; kuvakaappaukset 15/15; PDF 10/10 (täsmälleen samat kuin tietokoneella).

Ero tietokoneeseen johtuu JPEG-purun pikselieroista: kahdessa valokuvassa iPhone luki yksittäisen merkin toisin (alennuksen miinusmerkki puuttui → väärä rivisumma ja ylimääräinen rivi; hinta luettiin väärin → hinta puuttuu). Kaikki virheet olivat merkittyjä. Johtopäätös: korjaukset siirtyvät iPhonelle osittain (+3 riviä, tietokoneella +5), ja rajatapausten valokuvat ovat herkkiä pienille pikselieroille. Koska B7:n kriteerit koskevat iPhonea, V8:n testijoukko mitataan iPhonen ajoista, ei tietokoneen.

Katselmointi (code-reviewer, hyväksytty huomautuksin) ja käsittely:

- Tärkeä: merkistön rajaus muutti à:n ä:ksi ja rikkoi määrärivit (`2 KPL à 1,04`) → à ja muut kuittimerkit sallittu, testi purusta jäsentimeen. **Korjattu.**
- Yläosasta yhdistetty nimi ilman merkintää → uusi merkintä `name-from-header`. **Korjattu.**
- ALV-koodisääntö liian laaja → `^[48]$`. **Korjattu.**
- Toisen lukukerran vikoja ja ylläpitokuorma → poistettu kokonaan. **Korjattu.**
- Työsäie hyväksyi tuntemattoman merkistöasetuksen → vain tunnetut arvot, testi. **Korjattu.**
- Testeissä oli kehitysjoukon kuittien arvoja (pääagentin vuototarkistus) → korvattu keksityillä. **Korjattu.**
- Jo ennestään ollut: ensimmäinen tuoterivi saattoi kadota hiljaa, jos hinta oli vähän sarakkeen vieressä (pääagentin löytö) → hinta hyväksytään merkinnällä `price-off-column`, testit. **Korjattu.**

### V7 Selaimen kuva–kielimalli (M3), rajattu kokeilu

- [x] Selvitys (ocr-specialist, lähteineen): pienin realistinen ehdokas Florence-2-base-ft (0,23 B, int8 noin 275 Mt, MIT, koulutettu englanniksi). Muut ehdokkaat (Granite-Docling, GLM-OCR, PaddleOCR-VL, Florence-2-large) liian suuria tai eivät tue suomea. ORT:n WebGPU-polulla tunnettuja kaatumisia iOS 26:lla. Selainprosessin muistiraja 4 Gt:n iPhonella arviolta 1,4–2 Gt (ei varmistettu lähteestä).
- [x] Käyttäjän päätös 3.12.2026: pelkkä muistikoe, malli Hugging Facesta (päätös 0010)
- [x] Muistikoe toteutettu: koesivu `receipt-lab/vlm.html` (oma CSP, ainoa ulkoinen yhteys), oma ohut toteutus ORT 1.31.1:n päälle (WASM, 1 säie), mallit omassa välimuistissa SHA-256-tarkistuksin, työsäie ajoa kohden, kaatumisen tunnistus. Ei uusia npm-paketteja — **T** yksikkötesteillä ja koonnilla
- [x] Mittaus tietokoneella (**T**, kehitysjoukon kuvat r04, r05, r15): WebAssembly-muistin huippu 508 Mt (kuvaenkooderi), prosessin RSS enintään 1,0 Gt; kuvaenkooderi 12,6–13,7 s, dekooderi 25–28 ms/token, ajo yhteensä 18,5–23,5 s. Tekstin laatu heikko: 768 × 768 -venytys tekee kuitin pienestä tekstistä lukukelvotonta. Arvio iPhonelle 35–60 s kuvaa kohden
- [x] Katselmointi (code-reviewer, tietoturva): hyväksytty huomautuksin, ei kriittisiä. Korjattu (**T** testeillä ja koonnilla):
  - Koe vaatii valmiiksi ladatun mallin, ja ohje kehottaa käynnistämään sovelluksen uudelleen latauksen jälkeen, jotta latauksen muisti ei sekoitu mittaukseen.
  - Ajo, jonka aikana sivu oli taustalla, kirjataan taustakeskeytykseksi (`background`) eikä virheeksi.
  - `huggingface.co` rajattu lukitun revision polkuun. Uusi testi varmistaa, ettei kokeen työsäikeen koodi lataa mitään verkosta (työsäie ei saa sivun CSP:tä).
  - Lopetusehto lasketaan viimeisistä viidestä loppuun asti kulkeneesta ajosta; perutut ja taustakeskeytykset eivät lasketa.
  - Mallin poisto lukitsee sivun poiston ajaksi.
  - Ei korjattu: roolien yleinen tyypitys (pieni) ja yhteinen loki pääsivun kanssa (tarkoituksellinen).
- [x] Muistikoe iPhonella (**i**, versio 0.4.0, 5 ajoa):
  - Neljä ajoa onnistui, ja yksi (ajo 4) kaatui: sivu latautui uudelleen kesken ajon samalla kuvalla, jonka kolme aiempaa ajoa olivat kestäneet.
  - WebAssembly-muistin huippu oli joka ajossa 508 Mt, sama kuin tietokoneella.
  - Ajo kesti yhteensä 24,6–28,7 s. Siitä kuvaenkooderi vei 17,9–18,3 s, tekstienkooderi 2,2 s ja 64 tokenin tuotto 2,0 s (31 ms/token). Ensimmäinen ajo on hitaampi, koska istuntojen luonti vie silloin 3,6 s.
  - Viides ajo tehtiin eri kuvalla. Muisti ja ajat eivät muuttuneet, koska malli skaalaa jokaisen kuvan kokoon 768 × 768.
- [x] Tarkkuusmittaus: **ei tehdä** (käyttäjän päätös 3.12.2026). Syyt ovat kaatumisriski B7:n 20 ajon ehtoa vasten, hitaus ja heikko tekstin laatu (päätös 0010, "Tulos ja jatkopäätös").
- [x] **Lopetusehto:** kaatuminen tai uudelleenkäynnistys ≥ 2/5 ajossa. **Ei täyttynyt (1/5).** B7:n pakollinen ehto (0 kaatumista 20 peräkkäisessä ajossa) ei kuitenkaan todennäköisesti täyttyisi: jos kaatumisen todennäköisyys on noin 1/5, 20 ajoa ilman kaatumista onnistuu noin 1 %:n todennäköisyydellä.
- [x] Tulos kirjattu (Mittaustulokset)
- [x] Käyttäjän hyväksyntä 3.12.2026: V7 päätetään muistikokeeseen

### V8 Tulosraportti ja päätös

- [x] V7:n koesivu poistettu (versio 0.5.0, **T** testeillä ja koonnilla). Poistettiin koesivu, työsäie, `vlm-probe`-työkalu, Florence-2 mallilistalta ja CSP-poikkeus. Uusi testi varmistaa, ettei millään sivulla ole ulkoista `connect-src`:tä. Pääsivu poistaa käynnistyessään puhelimeen jääneen V7-mallin (noin 275 Mt) ja kokeen tallennetut ajot. Pääsivun tunnistuskoodi on palautettu iPhonella testattuun 0.3.0:n tilaan, joten testijoukko mitataan jo testatulla polulla. Katselmointi (code-reviewer): hyväksytty huomautuksin. Korjattu: välimuisti poistetaan ennen avaimia. Siivouskoodi (`legacy-cleanup.ts`) poistetaan, kun iPhone on ajanut 0.5.0:n ja tallennustilan näkymä on vahvistanut, että malli on poistettu.
- [x] Mittarit testijoukolla tietokoneella (**T**, ajo `pc-v8-app`: valokuvat M1:llä ja PDF M5:llä, kuten sovelluksessa):
  - Kuitit 0–1 korjauksella 1/5 (20 %).
  - Rivitarkkuus 10/22 (45 %, 95 %:n luottamusväli 27–65 %).
  - Merkintöjen kattavuus 20/21 (95 %).
  - Loppusumma täsmää 1/5:ssä.
  - 14 ylimääräistä ja 5 puuttuvaa riviä.
  - Kehitysjoukossa tulos oli 26/30 riviä, joten jäsennin ei yleisty kehitysjoukon ulkopuolisiin kuitteihin.
- [x] Mittarit testijoukolla iPhonella: **ei ajettu** (käyttäjän päätös 3.12.2026, koska tulos ei voinut muuttaa johtopäätöstä). Poikkeama kirjattu päätökseen 0011.
- [x] Vertailu B7:n kriteereihin. Pakolliset ehdot kuitit 0–1 korjauksella (20 %) ja rivitarkkuus (45 %) eivät täyty. Laskenta, merkinnät (95 %), kaatumattomuus (kehitysjoukko 0/64) ja aika (4,1 s) täyttyvät. PDF-kuitit ovat oikein myös testijoukossa.
- [x] Käyttäjän päätös 3.12.2026: pilvitunnistusta (B9) ei oteta käyttöön, joten A9:n kirjautumisvaatimusta ei tarvitse muuttaa.
- [x] Suositus ja päätösdokumentti: `docs/decisions/0011` (ehdotus). Suositus A: kuittilaskuri paikallisella tunnistuksella niin, että tunnistus on luonnos ja käyttäjä tarkistaa merkityt rivit ja summien erotuksen. EV-01 ja EV-02 muuttuvat tavoitteiksi (vaatii luvan).
- [x] **Käyttäjän päätös 3.12.2026: vaihtoehto A.** Kuittilaskuri tehdään paikallisella tunnistuksella, ja tunnistus on luonnos, jonka käyttäjä tarkistaa. EV-01 ja EV-02 ovat nyt tavoitteita (päätös 0011).

### S0 Pohja ja yhteinen tunnistus

- [x] Selainpuolen tunnistus siirretty yhteiseksi (`shared/receipt-browser/`). Mallivarasto saa sovellustunnisteen parametrina (välimuisti `<sovellus>-models-pp-ocrv5-mobile-2`), ja mallit ovat yhteisessä hakemistossa `public/models/`. Loki ja ajomerkintä tallennetaan sovelluksen etuliitteellä (`appStorage`). Kuittitestin avaimet pysyvät ennallaan. — **T**
- [x] Kuittitesti käyttää siirrettyä koodia, versio 0.6.0. Mallit ladataan kerran uudelleen uudesta osoitteesta (13 Mt), ja vanha välimuisti (`receipt-lab-models-pp-ocrv5-mobile`) poistuu, kun lataus onnistuu. — **T** yksikkötesteillä (myös tarkalla vanhalla nimellä) ja koonnilla; selaimessa ajamatta
- [x] Kuittilaskurin pohja: `receipt-calculator` (manifest, service worker 0.1.0, kuvakkeet, CSP, lisenssit, linkki portaalissa) ja PWA-testit kolmelle sovellukselle. CSP:ssä ei vielä ole `'wasm-unsafe-eval'`:ta; se lisätään S2:ssa, kun tunnistus otetaan käyttöön (samalla päivitetään `pwa-structure.test.ts`). — **T** (499 testiä, tyyppitarkistus, koonti)
- [x] Katselmointi (code-reviewer): hyväksytty huomautuksin, ei kriittisiä. Korjattu:
  - T-merkinnän tarkennus.
  - Testi vanhan välimuistin tarkalla nimellä.
  - Lokifunktiot hyväksyvät vain `appStorage`n tekemän säilön (tyyppi `AppStore`), joten etuliitteetöntä avainta ei voi tallentaa vahingossa.
  - Päätökseen 0008 merkintä siirrosta.
  - CSP-poikkeama kirjattu.
- [x] iPhone (**i**, käyttäjä 3.12.2026: toimii):
  - Kuittilaskuri asentuu kotinäytölle erikseen.
  - Kuittitesti päivittyy versioon 0.6.0, lataa mallit ja tunnistaa kuvan ja PDF:n.
  - Tallennustilassa ei näy vanhaa mallivälimuistia (`receipt-lab-models-pp-ocrv5-mobile`) eikä V7-mallia.
- [x] Käyttäjän hyväksyntä 3.12.2026

### S1 Laskelman tila ja tallennus

- [x] V7:n siivouskoodi poistettu Kuittitestistä, koska iPhone vahvisti mallin poistuneen (versio 0.6.1). — **T**
- [x] Laskelman tila (`receipt-calculator/src/state/`):
  - Rivit, korjaukset, lisäykset ja poistot, alennukset ja painettu summa sekä jakovalinnat ja pikatoiminnot (VR-06, VR-07, VR-09–VR-11).
  - Kumoaminen (VR-12).
  - Yhteenveto, joka laskee jaon aina laskentaytimellä: T, erotus ja tarkistettavat rivit (VR-08, VR-13).
  - Summia ei koskaan lasketa uudelleen. — **T**
- [x] Tallennus (`src/storage/`): yksi laskelma avaimella `receipt-calculator:calculation`, enintään 24 h lukemisesta. Vanha, virheellinen tai tulevaisuuteen päivätty tallennus poistetaan. Kuvaa ja tunnistuksen sisäistä dataa ei tallenneta (VR-15–VR-18). — **T**
- [x] Testit: A5:n esimerkit ja ominaisuudet tilan kautta (fast-check), muokkaus, rajat, kumoaminen, tallennus ja korruptoitunut data. Yhteensä 534 testiä läpi, tyyppitarkistus ja koonti onnistuvat.
- [x] Katselmointi (code-reviewer): hyväksytty huomautuksin, ei kriittisiä. Korjattu:
  - Tallennuksen jäsennin hylkää tunnisteet, jotka eivät ole `nextId`:tä pienempiä, päällekkäiset ryhmätunnisteet ja rivin, joka on kahdessa ryhmässä.
  - Vanhentuva tunnistuksen erotusvaroitus suodatetaan pois.
  - Jakovirhe palautetaan vakaana koodina (`splitProblem`).
  - T otetaan laskentaytimestä.
  - Ryhmäalennukset mukana ominaisuustesteissä, ja testi kohdistuksesta poiston jälkeen.
  - Kellon siirrolle 5 minuutin toleranssi.
  - Määrän yläraja 10 000, jotta tarkistuksen tulo pysyy turvallisena kokonaislukuna.
  - Avaimen nimi `calculation` päivitetty suunnitelmaan C5.
- [ ] Muistiin myöhempiin vaiheisiin (katselmointi):
  - S3: tarvitaanko ryhmäalennuksen lisäys ja sen rivien vaihto?
  - S4: Tyhjennä nollaa myös kumoamishistorian.
- [x] Käyttäjän päätös 3.12.2026: 24 tuntia lasketaan kuitin lukemisesta.
- [x] Käyttäjän hyväksyntä 3.12.2026

### S2 Syöttö ja tunnistus

- [x] Aloitusnäkymä: yksi "Kuvaa tai valitse kuitti" (kamera, kuva tai PDF), luku alkaa heti valinnasta, vihje sähköisestä kuitista ja "Jatka edellistä" (VR-01, VR-02, VR-15). — **T**
- [x] Lukeminen (`src/recognition/read-receipt.ts`): PDF tekstikerroksesta, kuva työsäikeessä; puuttuvat mallit ladataan ensin ja latauksen koko näytetään (EV-06). Edistyminen vaiheittain suomeksi, Keskeytä (VR-04, VR-19). — **T**
- [x] Virheet suomeksi (`read-messages.ts`): keskeytys, mallien lataus, tila täynnä, puuttuvat tai vioittuneet mallit, jumiutuminen, muisti, kuva, PDF, salasana-PDF, ei rivejä. "Yritä uudelleen" samalla tiedostolla vain, kun siitä voi olla apua; "Vaihda kuva" aina (VR-05). — **T**
- [x] Väliaikainen tulosnäkymä: rivit, tarkistettavat rivit, alennukset, yhteensä ja erotus loppusummaan (hintoja ei muuteta). Laskelma tallennetaan 24 tunniksi; kuvaa ei tallenneta (VR-15–VR-17, TS-03). Varsinainen tarkistus tulee S3:ssa. — **T**
- [x] Kaatumisen tunnistus (ajomerkki, taustalle siirtymisen erottelu) ja loki ilman kuitin sisältöä. Päivityspainike estää uuden luvun ennen uudelleenlatausta. — **T**
- [x] Asetukset ja tiedot: mallien tila, poisto ja uudelleenlataus (VR-20), versio 0.2.0 ja päivitys, tallennustila, loki. — **T**
- [x] CSP:hen `'wasm-unsafe-eval'` (tunnistus), `pwa-structure.test.ts` päivitetty. Muotoilu siirretty `shared/ui/format.ts`:ään (Kuittitesti käyttää samaa).
- [x] Testit: lukemisen kulku valeriippuvuuksilla (PDF, kuva, mallien lataus, keskeytys, virheet), virheluokittelu, tulostekstit, versio = sw.js. Yhteensä 571 testiä läpi, tyyppitarkistus ja koonti onnistuvat.
- [x] Savutesti tietokoneella (headless Chrome, koonnin esikatselu, paikalliset testikuitit): PDF 9 riviä; kuva mallien latauksella noin 5 s, 8 riviä; keskeytys ja uudelleenyritys; "Jatka edellistä" uudelleenlatauksen jälkeen; kaatumisilmoitus. Tallennusavaimet ja välimuistit vain sovelluksen etuliitteellä. — **T**
- [x] Katselmointi (code-reviewer): hyväksytty huomautuksin, ei vakavia. Korjattu:
  - Tiedoston viaksi luokitellaan PDF:ssä vain tiedoston rakennevirheet ja kokorajat; esim. pdf.js:n latausvirhe sallii uudelleenyrityksen.
  - Poistettu lupaus "toimii ilman verkkoa" (WebAssembly ja pdf.js tallentuvat välimuistiin vasta käytettäessä ja vaihtuvat päivityksessä; EV-09 sallii verkon).
  - Puuttuvat tai vioittuneet mallit omana virheenään ("yritä uudelleen, ladataan uudestaan").
  - `try` alkaa heti varatun tilan jälkeen; Keskeytä näyttää "Keskeytetään…"; päivityspainike asettaa varatun tilan; OOM tunnistetaan muistivirheeksi.
  - Tiedostonvalinnan painikkeet näyttävät estetyiltä varattuna; kosketusalue vähintään 44 px.
- [x] Muistiin S6:een (katselmointi): tiedostonvalinnan label-painikkeiden VoiceOver-roolit; edistymispalkki alkaa nollasta mallien latauksen jälkeen (oma vaiheensa). Käsitelty S6:ssa.
- [x] iPhone-tarkistus kotinäytön PWA:na 3.12.2026 (hyväksymisehto): päivitys 0.2.0:aan, kuva mallien latauksella, PDF, keskeytys ja uudelleenyritys sekä "Jatka edellistä" uudelleenavauksen jälkeen toimivat (käyttäjä: "Kaikki toimii"). — **i**
- [x] Käyttäjän hyväksyntä 3.12.2026

### S3 Tarkistus ja korjaus

- [x] Tarkistusnäkymä (`src/views/review.ts`) korvaa S2:n väliaikaisen tuloslistan:
  - Ylimpänä yhteenveto: yhteensä (rivit ja alennukset), kuitin loppusumma (muokattavissa, voi merkitä tuntemattomaksi) ja erotus selityksineen (VR-08). — **T**
  - Merkityt rivit korostettuina syineen; "Tarkista seuraava (N)" käy ne läpi kuitin järjestyksessä, kukin kerran. — **T**
  - Rivin muokkaus napauttamalla: tyyppi, nimi, määrä ja yksikkö, yksikköhinta, alennus, pantti, summa; poisto ja lisäys (VR-06, VR-07). Summaa ei lasketa itsestään; määrä × hinta -ristiriita ja hinta ilman alennusta ja panttia näytetään vihjeenä. — **T**
  - Koko ostoksen alennuksen lisäys, muokkaus ja poisto; ryhmäalennuksen summan muokkaus ja poisto (VR-06). — **T**
  - Kumoa-painike ja ilmoitus Kumoa-painikkeella poiston jälkeen; tallennus jokaisen muutoksen jälkeen (C5). — **T**
  - "Syötä kuitti käsin" aloitusnäkymässä ja virhenäkymässä; tyhjä laskelma korvaa edellisen vasta ensimmäisestä rivistä. — **T**
- [x] Euromäärät sentteinä merkkijonoaritmetiikalla (`input-parse.ts`); alennus ja pullonpalautus aina ≤ 0, pantti ≥ 0 kirjoitetusta etumerkistä riippumatta (iPhonen desimaalinäppäimistössä ei ole miinusta), ei −0:aa. Rajoitus: negatiivista tuoteriviä (hyvitys) ei voi kirjoittaa iPhonen näppäimistöllä. — **T**
- [x] `extendedCents` vietiin ulos laskentaytimen tarkistuksista (vihjeen laskenta sama kuin merkinnässä).
- [x] Testit: jäsennys (myös fast-check: sentit → teksti → sentit), lomake, etumerkit, vihjeet, yhteenveto ja tarkistuskierros. Yhteensä 601 testiä läpi, tyyppitarkistus ja koonti onnistuvat. Versio 0.3.0; palautteen muutosten jälkeen 602 testiä, versio 0.4.0.
- [x] Savutesti tietokoneella (headless Chrome, koonnin esikatselu, paikallinen PDF-kuitti), 28 kohtaa: muokkaus ja erotus, vihje, peruutus, kumoaminen, poisto ja kumoaminen ilmoituksesta, lisäys ja validointi, pullonpalautus, loppusumma, ostoksen alennus, säilyminen uudelleenlatauksessa, peruttu käsin syöttö ei korvaa laskelmaa, käsin syöttö, tarkistuskierros, HTML-nimi tekstinä. Löysi ja korjattiin: tyhjästä alennuksesta −0, ja dialogin myöhässä tuleva `close`-tapahtuma katkaisi tarkistuskierroksen. — **T**
- [x] Katselmointi (code-reviewer): hyväksytty huomautuksin, ei kriittisiä. Korjattu:
  - Käsin syöttö ei poista tallessa olevaa laskelmaa ennen ensimmäistä riviä.
  - Summakentän nimi "Rivin summa € alennuksen ja pantin kanssa" ja vihje hinnasta ilman niitä (A5).
  - Kumoa-painike vain ilmoituksissa, joihin liittyy kumottava toiminto; ilmoitus myös, kun ryhmäalennus poistetaan nollalla tai rivi poistuu ryhmästä.
  - Ilmoitus kotipalkin yläpuolelle; otsikko "Yhteensä (rivit ja alennukset)"; käyttämätön tyyppi ja päällekkäinen sisennys poistettu.
- [x] Käyttäjän päätös 3.12.2026: uuden ryhmäalennuksen lisäystä ei tarvita nyt; puuttuvan ryhmäalennuksen voi kirjata ryhmän tuoterivin alennukseksi. Harkitaan käytön perusteella.
- [x] C4: jako samassa tarkistusnäkymässä (käyttäjän ohje S4:n alussa).
- [x] iPhone-tarkistus kotinäytön PWA:na 3.12.2026 (versio 0.3.0): korjaus, poisto ja kumoaminen, lisäys, loppusumma ja säilyminen toimivat (käyttäjä: "Kaikki vaikuttaa toimivan oikein"). — **i**
- [x] iPhone-palaute 3.12.2026 ja muutokset (versio 0.4.0):
  - Rivin avaaminen avasi heti Tyyppi-valikon (iOS avaa valikon, kun se saa kohdistuksen). Kohdistus nyt otsikossa. — **T**
  - Summat rivien ja alennusten alle (käyttäjän valinta). — **T**
  - "Näytä kuitti": kuva tai PDF muistissa sovelluksen ollessa auki, ei tallennusta (käyttäjän päätös; suunnitelma C2, C5 ja C9 kohta 5 päivitetty). Kuva blob-osoitteesta (CSP `img-src 'self' blob:`, testi), PDF piirretään pdf.js:llä kankaalle ilman fontteja; suurennus; muisti vapautetaan suljettaessa. Uudelleenavauksen jälkeen kuvaa ei tarjota. — **T** (savutesti: PDF piirtyy tekstinä, kuva näkyy, vapautus, ei tarjota uudelleenlatauksen jälkeen)
- [x] Katselmointi (code-reviewer, tietoturvaa koskeva muutos): hyväksytty huomautuksin, ei vakavia; kuva tai PDF ei päädy pysyvään tallennukseen ja CSP on rajattu. Korjattu: kankaiden muisti vapautetaan heti suljettaessa (leveys ja korkeus nollaan), piirtoleveys enintään 1600 px ja kaikki sivut yhteensä enintään 8 Mpx, käynnissä oleva piirto perutaan suljettaessa, tiedostoviite vapautetaan kun laskelma vaihtuu, otsikon kohdistusreunus pois. Ei korjattu: JPX/JBIG2-kuvia sisältävä PDF voi näkyä ilman kuvia (pdf.js:n wasm-purkajia ei ladata); sähköisissä kuiteissa teksti on tekstiä. — **T** (savutesti kahdella PDF:llä ja valokuvalla)
- [x] iPhone 3.12.2026, versio 0.4.0: "Toimii hyvin" (käyttäjä ei testannut kaikkia kohtia). — **i** (osittain)
- [x] Käyttäjän hyväksyntä 3.12.2026 (tulkittu viestistä "Toimii hyvin" ja S4:n aloituspyynnöstä)

### S4 Jako ja tulos

- [x] Käyttäjän ohje 3.12.2026: "poisto ja puolitus tuoteriveille helposti ja minimalistisesti: roskis-toggle vasempaan reunaan ja ½ on/off oikeaan". Ratkaisee C4:n avoimen kysymyksen: jako tehdään samassa tarkistusnäkymässä.
- [x] Jakovalinnat riveillä (VR-09): roskakori = "Poista" (rivi ei kuulu kaverille, jää kuittiin ja summiin, himmennetään), ½ = Puoliksi, kumpikin pois = Kokonaan (oletus). Valinnat poissulkevat; uusi painallus palauttaa Kokonaan. Myös pullonpalautuksille (A5). — **T**
- [x] Ilmoitus Kumoa-painikkeella poiston ja puolituksen jälkeen; myös Kumoa-painike (VR-12). — **T**
- [x] Pikatoiminnot (VR-10, VR-11): Kaikki kokonaan, Kaikki puoliksi, Palauta valinnat (korjaukset ja lisätyt rivit säilyvät), Tyhjennä laskelma (vahvistus, tallennus poistetaan, kumoamishistoria nollataan; VR-17 ja S1:n muistiinpano). — **T**
- [x] Kiinteä tulospalkki alareunassa (VR-13, VR-14): "Kaveri maksaa X €" suurimpana, alla kuitin summa ja oma osuus; negatiivinen muodossa "Maksat kaverille X €"; mahdoton jako selitetään eikä lukua näytetä. Tulos aina laskentaytimestä (A5). — **T**
- [x] Testit: tulospalkin tekstit kaikilla A5:n viidellä esimerkillä ja mahdoton jako; muuttumaton pikatoiminto palauttaa saman olion. Yhteensä 608 testiä läpi, tyyppitarkistus ja koonti onnistuvat. Versio 0.5.0.
- [x] Savutesti tietokoneella (headless Chrome, iPhone-kokoinen näyttö): A5:n viisi esimerkkiä käsin syötettyinä antavat laskentaytimen testien tulokset (hyväksymisehto, **T**); painikkeet, kumoaminen, pikatoiminnot, mahdoton jako, valinnan säilyminen muokkauksessa ja uudelleenlatauksessa, tyhjennys. S3:n savutesti edelleen läpi. — **T**
- [x] Katselmointi (code-reviewer): hyväksytty huomautuksin, ei vakavia. Korjattu: käsin aloitetussa, vielä tallentamattomassa laskelmassa pikatoiminto tai Tyhjennä ei enää korvaa eikä poista aiempaa tallennettua laskelmaa (muuttumaton pikatoiminto ei ole kumoamisaskel eikä tallennus; savutestissä); tulospalkki ei ole live-alue (VoiceOver ei lue sitä jokaisen muutoksen jälkeen); yliviivaus pois "ei kaverille" -riviltä (pelkkä himmennys); viides A5-esimerkki yksikkötesteihin. — **T**
- [ ] iPhone-tarkistus kotinäytön PWA:na: A5:n esimerkkejä käsin, painikkeet ja tulospalkki. (Ei erikseen; katetaan S6:n lopputestissä.)
- [x] Käyttäjän hyväksyntä 3.12.2026 (tulkittu viestistä "Siirrytään suoraan S6:een")

### S6 Viimeistely ja hyväksyntä

- [x] Käyttäjän päätös 3.12.2026: "Siirrytään suoraan S6:een". S4 hyväksytty, S5 (käsin rajaus) siirretty käyttöönoton jälkeiseksi (suunnitelma C6 sallii).
- [x] Lukutilasto asetuksissa (`src/diagnostics/read-log.ts`): luvut, kuvat ja PDF:t, onnistuneet, virheet, keskeytykset, kaatumiset (sovellus sulkeutui kesken luvun etualalla), taustalla suljetut, luvut ilman kirjattua lopputulosta sekä kuvan lukuajan mediaani ja pisin. Lasketaan lokista, joka ei sisällä kuitin sisältöä; lokiviestit ja niiden jäsennys samassa moduulissa. Lopputestin näyttö (EV-04, EV-05). — **T**
- [x] Saavutettavuus: tiedostonvalinnan painikkeet `role="button"` (S2:n muistiinpano), lukuvaihe `aria-live`, virheteksti `role="alert"`; 44 pt kosketusalueet, `aria-pressed` jakopainikkeissa (S4). — **T** (VoiceOver vaatii iPhonen)
- [x] Kevyet siirtymät (ilmoitus, ikkunat, painikkeet), vain kun `prefers-reduced-motion` ei pyydä vähennystä (A3). — **T**
- [x] Ei korjata: edistymispalkki alkaa nollasta mallien latauksen jälkeen (vaiheen nimi vaihtuu samalla; kertaluonteinen).
- [x] README: Kuittilaskurin käyttö, lopputesti iPhonella, päivitysohje (app-version.ts).
- [x] PWA- ja iOS-tarkistuslista (IMPLEMENTATION_PLAN, liite) Kuittilaskurille: base-polku, oma manifest (id, start_url, scope, standalone, kuvakkeet), apple-touch-icon ja otsikko, service worker omasta hakemistosta omalla scopella, välimuistit sovelluksen tunnisteella ja vain omien vanhojen poisto, ei kuvia/PDF:iä/blob:-osoitteita välimuistiin, mallien versioitu välimuisti koolla ja poistolla, localStorage-avaimet etuliitteellä (ei IndexedDB:tä), CSP ja WebAssembly testattu iPhonella (S2), textContent, portaalin asennusohje, kotinäytöltä testattu, päivityspolku testattu iPhonella (0.2.0 → 0.4.0). — **T**, osin **i**
- [x] Katselmointi (code-reviewer): ei vakavia havaintoja. Korjattu: lukuaika vain kuvista (PDF alle sekunnin vääristi mediaania) ja koko odotusaika ilman ensimmäistä mallien latausta (EV-05); kaatuminen ja taustalla sulkeutuminen erikseen, hyväksymisehto "Kaatumisia: 0"; luvut ilman lopputulosta näkyvät ("kesken tai tuntematon"); virheteksti asetetaan vasta näkymän avautuessa (VoiceOver lukee ilmoituksen); lukuvaiheen teksti päivittyy vain vaiheen vaihtuessa (ei jatkuvaa luentaa); piilotettu tiedostokenttä `aria-hidden`; lopputestin ohjeeseen versiotarkistus, A5-esimerkki käsin ja tilastotekstin lähetys. — **T** (VoiceOver-kohdat vaativat iPhonen)
- [x] Testit 611 läpi, tyyppitarkistus ja koonti onnistuvat; S3:n ja S4:n savutestit läpi katselmoinnin korjausten jälkeen (lukutilasto: "… onnistui 2. Kaatumisia: 0. Kuvan lukuaika …"). Versio 0.6.0. — **T**
- [x] Käyttäjän palaute iPhonelta ennen lopputestiä (3.12.2026, suunnitelma C9 kohta 6), versio 0.7.0:
  - "Tarkista: …" poistettu riviltä. Oranssi merkki ja otsikon vieressä "N tarkistettavaa"; syy näkyy rivin muokkauksessa.
  - "Tarkista seuraava", "Kumoa" ja "Näytä kuitti" poistettu yläreunasta. Kuitti avautuu rivien alle ("Näytä kuitti" / "Piilota kuitti"), ja kuva tai sivut vapautetaan, kun kuitti piilotetaan tai näkymästä poistutaan.
  - Jakopainikkeista ei enää näytetä ilmoitusta, koska uusi napautus perii valinnan (VR-12). Rivin poistosta ja pikatoiminnoista näytetään edelleen Kumoa-ilmoitus.
  - Merkityt ja merkitsemättömät rivit ovat nyt linjassa: merkki piirretään reunaan siirtämättä sisältöä.
  - Testit 612 läpi. Savutestit läpi iPhone-kokoisella näytöllä: rivit linjassa, kuitti rivien ja alennusten välissä, PDF piirtyy, kuvan blob-osoite vapautuu ja lukutilasto toimii. Kuvakaappaukset tarkistettu. — **T**
- [x] Jatkopalaute (3.12.2026, suunnitelma C9 kohta 7), versio 0.8.0:
  - "Alkuun" alareunasta korvattu ‹-painikkeella vasemmassa yläkulmassa.
  - Jako-osio poistettu; pikatoiminnot (VR-10) ⋯-valikossa oikeassa yläkulmassa.
  - Erotus-rivi vain, kun summat eroavat; täsmätessä ✓ loppusumman perässä.
  - Testit 612 läpi. Savutestit läpi: ‹ vie alkuun ja piiloutuu; pikatoiminnot valikon kautta ja valikko sulkeutuu; Tyhjennä toimii; Erotus piilossa täsmätessä ja näkyvissä erotuksen kanssa. Kuvakaappaukset tarkistettu. — **T**
- [x] ⋯-valikko kevyemmäksi (3.12.2026, suunnitelma C9 kohta 8), versio 0.9.0: pieni ponnahduslista painikkeen alla, rivillä ikoni ja teksti, ulkopuolinen napautus sulkee (popover). "Palauta valinnat" yhdistetty "Kaikki kokonaan" -toimintoon käyttäjän luvalla (VR-10 ja VR-11 muutettu, REQUIREMENTS-muutoshistoria). Savutestit: valikko avautuu painikkeen alle kolmella rivillä ja sulkeutuu ulkopuoliseen napautukseen, pikatoiminnot ja kumoaminen toimivat, Tyhjennä toimii. Kuvakaappaus tarkistettu. — **T**
- [x] README muutettu projektin esittelyksi (käyttäjän palaute 4.12.2026); kehitys-, testaus- ja julkaisuohjeet siirretty tiedostoon `docs/DEVELOPMENT.md` sellaisinaan. Linkit tarkistettu.
- [ ] Lopputesti iPhonella (EV-04): vähintään 10 kuittia koko polku läpi ilman kesken luvun sulkeutumista; mukana PDF, kuvakaappaus ja valokuvia. Ohje: `docs/DEVELOPMENT.md`, "Kuittilaskurin lopputesti".
- [ ] Käyttäjän hyväksyntä käyttöön

## Mittaustulokset

Täytetään vaiheesta V3 alkaen. Vain koostetut luvut; ei kuittien sisältöä.

| Päivä | Vaihe | Menetelmä | Joukko | Kuitit 0–1 korj. | Rivitarkkuus | Merkintöjen kattavuus | Tunnistusaika iPhone | Kaatumiset |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 3.12.2026 | V8 | M1 valokuvat + M5 PDF tietokoneella (`pc-v8-app`), versio 0.5.0 | **test** (5) | 1/5 | 10/22 | 20/21 | – | – |
| 3.12.2026 | V7 | M3 Florence-2-base int8, muistikoe iPhonella (WASM-huippu 508 Mt, ei tekstiä) | dev, 2 kuvaa | – | – | – | 24,6–28,7 s (enkooderit ja 64 tokenia) | **1/5** |
| 3.12.2026 | V6+ | M1 iPhonella, versio 0.3.0 (päätös 0009) | dev, valokuvat (7) | 4/7 | 24/30 | 7/7 | mediaani 4,1 s, enintään 7,9 s | 0/16 |
| 3.12.2026 | V6+ | M1 tietokoneella, versio 0.3.0 (`pc-v03`) | dev, valokuvat (7) | 6/7 | 26/30 | 4/4 | – | – |
| 3.12.2026 | V6 | M5 PDF iPhonella (3 ajoa, kaikki samat) | dev, PDF (2) | 2/2 | 10/10 | – (0/0) | mediaani 0,1 s | 0/9 |
| 3.12.2026 | V6 | M1 PaddleOCR iPhonella (3 ajoa, kaikki samat) | dev, valokuvat (7) | 3/7 | 21/30 | 11/11 | mediaani 4,1 s, enintään 9,0 s | 0/39 |
| 3.12.2026 | V6 | M1 PaddleOCR tietokoneella (`pc-v6`) | dev, valokuvat (7) | 3/7 | 21/30 | 10/10 | – | – |
| 3.12.2026 | V5 | M1 PaddleOCR, V5-oletukset | dev, kuvat (9) | 5/9 | 36/45 | 10/10 | – | – |
| 3.12.2026 | V3 | M5 PDF | dev, PDF (2) | 2/2 | 10/10 | – (0/0) | – | – |
| 3.12.2026 | V4 | M1 PaddleOCR, alkuperäiset | dev, kuvat (9) | 5/9 | 34/45 | 5/16 | – | – |
| 3.12.2026 | V4 | M2 Tesseract, alkuperäiset | dev, kuvat (9) | 2/9 | 13/45 | 29/30 | – | – |
| 3.12.2026 | V4 | M4 Live Text | dev, kuvat (9) | 1/9 | 13/45 | 53/53 | – | – |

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
| 3.12.2026 | Keskeneräisen laskelman 24 tunnin säilytys lasketaan kuitin lukemisesta, ei viimeisestä muutoksesta | docs/APP_IMPLEMENTATION_PLAN.md C5 |
| 3.12.2026 | Sovelluksen suunnitelma: `receipt-calculator`, ei UI-kehystä, alennukset muokattavissa, Kuittitesti jää kehitystyökaluksi | docs/APP_IMPLEMENTATION_PLAN.md |
| 3.12.2026 | Prototyypin tulos: kuittilaskuri paikallisella tunnistuksella, tunnistus luonnoksena; EV-01 ja EV-02 tavoitteiksi | docs/decisions/0011, REQUIREMENTS A7 |
| 3.12.2026 | Pilvitunnistusta (B9) ei oteta käyttöön; V8:n testijoukkoa ei ajeta iPhonella | docs/decisions/0011 |
| 2.12.2026 | Paikallinen tunnistus ensisijainen; pilvi (Workers AI + Gemma 4) vain varasuunnitelma | IMPLEMENTATION_PLAN B9 |
| 2.12.2026 | Koko ostoksen alennus jaetaan rivien hintojen suhteessa pantteineen | REQUIREMENTS A5 |
| 2.12.2026 | Aliagentit: ocr-specialist, test-engineer, code-reviewer; PWA-työ pääagentissa | CLAUDE.md |
| 3.12.2026 | Repositorio `Viggum/pwa-apps`, polku `/pwa-apps/` | REQUIREMENTS A8 |
| 3.12.2026 | Repositorion rakenne, PWA-eristäminen, CSP ja julkaisu (hyväksytty V0:n mukana) | docs/decisions/0001 |
| 3.12.2026 | Koko ostoksen alennuksen jakoperuste bᵢ = rivin hinta tuotealennuksen jälkeen (= aᵢ) | REQUIREMENTS A5 |
| 3.12.2026 | Usean rivin yhteinen alennus jaetaan ryhmän riveille summien suhteessa | REQUIREMENTS A5, docs/decisions/0002 |
| 3.12.2026 | Kaksoiskuvat (kuvakaappaus ja valokuva samasta kuitista) molemmat testiaineistoon samaan joukkoon | – |
| 3.12.2026 | V7 päätetty muistikokeeseen: M3 ei jatkoon (1/5 kaatui, 25–29 s ilman koko kuittia) | docs/decisions/0010 |
| 3.12.2026 | V7 vain muistikoe: Florence-2-base int8 Hugging Facesta lukitulla revisiolla, erillinen koesivu, ei uusia riippuvuuksia | docs/decisions/0010 |
| 3.12.2026 | Tarkkuuskorjaukset: jäsentimen rivirakenteet, merkistön rajaus, yksikkökorjaus; toinen lukukerta hylätty | docs/decisions/0009 |
| 3.12.2026 | Testisovellus iPhonella: mallit omalta sivustolta, CSP `'wasm-unsafe-eval'`, työsäie ajoa kohden, ajot laitteella enintään 24 h (hyväksytty V6:n mukana) | docs/decisions/0008 |
| 3.12.2026 | Esikäsittely ja M1:n oletukset: kontrastin venytys, suikaloitu paikannus, heikoimman merkin luottamus ja kynnys 0,7 (hyväksytty V5:n mukana) | docs/decisions/0007 |
| 3.12.2026 | Kuvantunnistus: M1 PaddleOCR omalla putkella pääehdokkaaksi, M2 vertailukohta (hyväksytty V4:n mukana) | docs/decisions/0006 |
| 3.12.2026 | V4-riippuvuudet onnxruntime-web, tesseract.js, jpeg-js; M1 ilman valmista PaddleOCR-kirjastoa | IMPLEMENTATION_PLAN B2, B4 |
| 3.12.2026 | PDF-kuittien tekstikerros pdf.js:llä, moduuli parametrina (hyväksytty V3:n mukana) | docs/decisions/0005 |
| 3.12.2026 | Uusi riippuvuus pdfjs-dist 6.5.438 (M5, käyttäjän lupa) | IMPLEMENTATION_PLAN B3 |
| 3.12.2026 | Mittarien laskusäännöt (hyväksytty V2:n mukana) | docs/decisions/0004 |
| 3.12.2026 | Ydinkoodi ajetaan Nodessa suoraan: `.ts`-tuonnit, `erasableSyntaxOnly` (hyväksytty V2:n mukana) | docs/decisions/0003 |
| 3.12.2026 | Laskentaytimen toteutus BigIntillä ja virhesyötteiden säännöt (hyväksytty V1:n mukana) | docs/decisions/0002 |

## Muutosloki

| Päivä | Muutos |
| --- | --- |
| 18.12.2026 | Portaaliin linkki Reseptikirjaan (oma repositorio `Viggum/cookbook`, osoite `/cookbook/`); PWA-testit ja koonti läpi tietokoneella |
| 4.12.2026 | README projektin esittelyksi; kehittäjän ohjeet `docs/DEVELOPMENT.md`:hen |
| 3.12.2026 | ⋯-valikko ponnahduslistaksi ikoneilla (0.9.0); VR-10 ja VR-11: Palauta valinnat yhdistetty Kaikki kokonaan -toimintoon; testattu tietokoneella |
| 3.12.2026 | S6:n jatkopalaute (0.8.0): ‹ yläkulmaan, Jako-osio ⋯-valikkoon, Erotus vain erotuksen kanssa; testattu tietokoneella |
| 3.12.2026 | S6:n käyttöliittymäpalaute (0.7.0): ei tarkistustekstejä riveillä, lukumäärä otsikon vieressä, yläreunan painikkeet pois, kuitti rivien alle; testattu tietokoneella |
| 3.12.2026 | S4 hyväksytty, S5 siirretty käyttöönoton jälkeen; S6 toteutettu ja testattu tietokoneella (lukutilasto, saavutettavuus, siirtymät, README, tarkistuslista); odottaa lopputestiä iPhonella |
| 3.12.2026 | S3 hyväksytty; S4 toteutettu ja testattu tietokoneella (jakopainikkeet riveillä, tulospalkki, pikatoiminnot); odottaa iPhone-tarkistusta |
| 3.12.2026 | S3 iPhonella toimiva; palautteesta: tyyppivalikko, summat alas, "Näytä kuitti" (C5 muutettu käyttäjän luvalla), versio 0.4.0 |
| 3.12.2026 | S3 toteutettu ja testattu tietokoneella (tarkistusnäkymä, muokkaus, alennukset, kumoaminen, käsin syöttö); odottaa iPhone-tarkistusta |
| 3.12.2026 | S2 testattu iPhonella ja hyväksytty; S3 aloitettu |
| 3.12.2026 | S2 toteutettu ja testattu tietokoneella (syöttö, tunnistus, keskeytys, virheet, kaatumisen tunnistus, asetukset); odottaa iPhone-tarkistusta |
| 3.12.2026 | S1 hyväksytty; 24 h lasketaan kuitin lukemisesta (käyttäjän päätös) |
| 3.12.2026 | S0 hyväksytty; S1 toteutettu tietokoneen tasolla (tila, kumoaminen, yhteenveto, 24 h tallennus, testit) |
| 3.12.2026 | S0 tarkistettu iPhonella: Kuittilaskuri asentuu, Kuittitesti 0.6.0 tunnistaa kuvan ja PDF:n, vanha mallivälimuisti ja V7-malli poistuneet |
| 3.12.2026 | S0 aloitettu: tunnistus yhteiseksi (`shared/receipt-browser/`, `public/models/`), Kuittilaskurin pohja 0.1.0, Kuittitesti 0.6.0 |
| 3.12.2026 | Kuittilaskurin toteutussuunnitelma (C1–C9, vaiheet S0–S6) hyväksytty; VR-06 laajennettu alennuksiin |
| 3.12.2026 | V8 hyväksytty (vaihtoehto A), prototyyppi päättyi; EV-01 ja EV-02 muutettu tavoitteiksi |
| 3.12.2026 | V8: iPhone-ajot jätetty pois ja pilvitunnistus hylätty (käyttäjän päätökset); raportti ja ehdotus päätöksenä 0011 |
| 3.12.2026 | V8 aloitettu: V7:n koesivu poistettu ja pääsivulle lisätty sen jäänteiden siivous (0.5.0); testijoukko tietokoneella: 1/5 kuittia, 10/22 riviä, kattavuus 20/21 |
| 3.12.2026 | V7 päätetty (käyttäjän päätös): M3 ei jatkoon, ei tarkkuusmittausta; päätös 0010 täydennetty |
| 3.12.2026 | V7 muistikoe iPhonella: 4/5 onnistui, 1 kaatuminen (lopetusehto ≥ 2/5 ei täyttynyt), WASM 508 Mt, ajo 25–29 s |
| 3.12.2026 | V7: selvitys, käyttäjän päätös (pelkkä muistikoe, malli Hugging Facesta), muistikoe toteutettu ja mitattu tietokoneella (WASM 508 Mt, 18–24 s); päätös 0010; versio 0.4.0 |
| 3.12.2026 | Päätös 0009 hyväksytty; V7 aloitettu |
| 3.12.2026 | Tarkkuuskorjausten iPhone-tarkistus (0.3.0): valokuvat 21/30 → 24/30 riviä, kuitit 0–1 korj. 3/7 → 4/7, kaikki virheet merkitty, ei kaatumisia; tietokoneella 26/30 (JPEG-purun ero) |
| 3.12.2026 | Tarkkuuskorjaukset toteutettu ja katselmoitu: valokuvat 21/30 → 26/30 riviä, kuitit 0–1 korj. 3/7 → 6/7, aika ennallaan; päätös 0009 (ehdotus); versio 0.3.0; iPhone-tarkistus odottaa |
| 3.12.2026 | Tarkkuustyö ennen V7:ää aloitettu (käyttäjän päätös): virheanalyysi tehty, korjaukset 1–4 delegoitu ocr-specialistille |
| 3.12.2026 | V6 hyväksytty; päätös 0008 hyväksytty |
| 3.12.2026 | V6 iPhone-testi valmis: 16 kuittia × 3 (48 ajoa), ei kaatumisia; kuvat mediaani 4,1 s ja tarkkuus sama kuin tietokoneella, PDF:t täsmälleen samat |
| 3.12.2026 | V6 iPhone-testi: 13 kuvakuittia × 3, ei kaatumisia, mediaani 4,1 s, tarkkuus sama kuin tietokoneella; PDF:t ajamatta |
| 3.12.2026 | V6 katselmointi käsitelty (24 h ajokohtaisesti, SW-tallennusvirhe, kaatumisen tunnistus, säikeen testit ja vahti, numerointi) |
| 3.12.2026 | V6 toteutettu tietokoneen tasolla: tunnistus työsäikeessä, PDF selaimessa, mallit omalta sivustolta, loki, kaatumisen tunnistus, vienti ja `import-lab`; päätös 0008 (ehdotus); iPhone-testit odottavat |
| 3.12.2026 | V6 aloitettu: CSP `'wasm-unsafe-eval'` ja mallien tarjoilu omalta sivustolta (käyttäjän hyväksyntä), työsäie delegoitu ocr-specialistille |
| 3.12.2026 | V5 hyväksytty; päätös 0007 hyväksytty |
| 3.12.2026 | V5 toteutettu: esikäsittelyn oletukset (kontrasti, suikaloitu paikannus), merkintöjen kalibrointi; valokuvat 21/30, kattavuus 10/10, WASM-muisti 132 Mt; katselmointi käsitelty; päätös 0007 |
| 3.12.2026 | V5 aloitettu: esikäsittelykokeet M1:llä delegoitu ocr-specialistille (muisti, koko ja pienennystapa, kontrasti, suoristus, rajaus, kynnysten kalibrointi) |
| 3.12.2026 | V4 hyväksytty; päätös 0006 hyväksytty |
| 3.12.2026 | V4 toteutettu: M1 PaddleOCR omalla putkella, M2 Tesseract, kuvan esikäsittelyn perusta, mallien lataus tarkistussummin; mitattu WhatsApp- ja alkuperäisillä kuvilla sekä Live Textillä; katselmointi käsitelty; päätös 0006 |
| 3.12.2026 | V4 aloitettu: riippuvuudet lisätty, M1 omana ohuena toteutuksena, toteutus delegoitu ocr-specialistille |
| 3.12.2026 | V3 hyväksytty; Live Text -mittaus siirretty V4:n alkuun; päätös 0005 ja päätöksen 0004 täydennys hyväksytty |
| 3.12.2026 | V3 toteutettu: PDF-tekstikerros (M5), liitetyn tekstin sovitin (M4), rivien muodostus, yleinen jäsennin, tarkistukset, ajotyökalu; PDF-rivitarkkuus 10/10; katselmointi käsitelty; päätös 0005 |
| 3.12.2026 | V3 aloitettu: pdfjs-dist lisätty, mittaustyökaluun `--tag`, jäsennin delegoitu ocr-specialistille |
| 2.12.2026 | Suunnittelu valmis: vaatimukset, toteutussuunnitelma, CLAUDE.md ja aliagentit luotu |
| 3.12.2026 | V2 hyväksytty: 16 tarkistettua vastausta, mittaustyökalu ja tarkistussivut |
| 3.12.2026 | V2 toteutettu: vastausmuoto, 16 vastausluonnosta, mittaustyökalu, tarkistussivut, ryhmäalennus laskentaan; katselmointi käsitelty |
| 3.12.2026 | V2 aloitettu: 16 kuittia (3 PDF, 13 WhatsAppin kautta pienennettyä kuvaa), vastausmuoto, Node-ajo .ts-tuonneilla (päätös 0003) |
| 3.12.2026 | V1 hyväksytty; paikallinen kansio `testdata/receipts/` luotu testikuiteille |
| 3.12.2026 | V1 toteutettu ja testattu tietokoneella: laskentaydin, 52 laskentatestiä, päätös 0002, katselmointi käsitelty |
| 3.12.2026 | V0 hyväksytty; V1 aloitettu |
| 3.12.2026 | V0 testattu iPhonella: asennus, tietojen ja päivitysten eristys kunnossa |
| 3.12.2026 | V0 toteutettu ja testattu tietokoneella: pohja, portaali, receipt-lab ja counter, service workerit, CSP, testit, julkaisutyönkulku, README, päätös 0001; katselmointi käsitelty |
