# CLAUDE.md – apps / Kuittilaskuri

Henkilökohtainen PWA-sovellusportaali GitHub Pagesissa (`/pwa-apps/`). Ensimmäinen sovellus on kuittilaskuri, joka jakaa yhden kuitin ostokset minun ja kaverin kesken. Tunnistusprototyyppi (V0–V8) on valmis (päätös 0011: paikallinen tunnistus luonnoksena, jonka käyttäjä tarkistaa). **Nyt työn alla on varsinainen sovellus `receipt-calculator` (vaiheet S0–S6).** Kuittitesti (`receipt-lab`) jää kehitystyökaluksi.

## Dokumentit

| Tiedosto | Sisältö | Lue |
| --- | --- | --- |
| `docs/REQUIREMENTS.md` | Hyväksytyt vaatimukset A1–A11 (VR, TV, EV, PR, TS), laskentasäännöt A5 | Ennen jokaista vaihetta niiltä osin kuin vaihe koskee |
| `docs/APP_IMPLEMENTATION_PLAN.md` | Sovelluksen suunnitelma C1–C9, vaiheet S0–S6 | Aina ennen toteutusta |
| `docs/IMPLEMENTATION_PLAN.md` | Prototyypin suunnitelma B1–B10, PWA/iOS-tarkistuslista (liite) | Tarkistuslista ja mittaustyö |
| `PROGRESS.md` | Tilanne, vaiheiden tarkistuslistat, avoimet kysymykset | Jokaisen istunnon alussa |
| `docs/decisions/` | Tekniset päätösdokumentit | Ennen päätöstä, joka voi kumota aiemman |

## Tavoitteet tärkeysjärjestyksessä

1. Luotettava kuitintunnistus 2. Virheetön laskenta 3. Täydellinen maksuttomuus 4. Sujuva käyttökokemus 5. Vähäinen ylläpitotarve 6. Yksinkertainen arkkitehtuuri

## Ehdottomat vaatimukset

- **0 €.** Ei palveluja, jotka voivat laskuttaa. Ei maksullisia tasoja.
- **Paikallinen tunnistus ensin.** Ulkoisia tunnistuspalveluita (myös Workers AI, Gemini) ei oteta käyttöön ilman käyttäjän erillistä hyväksyntää.
- **Rahat kokonaislukusentteinä.** Laskenta A5:n mukaan: tarkka murtoluku, yksi pyöristys lopussa kohti −∞ (kaverin osuus alaspäin). Ei liukulukuja, ei tekoälyä laskentaan.
- **Hintoja ei koskaan muuteta automaattisesti** vastaamaan loppusummaa; erotus näytetään.
- **Kuittikuvia ja PDF:iä ei tallenneta** service workerin välimuistiin, pysyvään tallennukseen eikä palvelimelle. Keskeneräinen laskelma (vain tiedot) enintään 24 h.
- **Ei oikeita kuitteja, henkilötietoja tai salaisuuksia GitHubiin.** `testdata/` on aina versionhallinnan ulkopuolella. Repositorio on julkinen.
- **Hyväksymisalusta on iPhone 11 Pro Max (4 Gt, iOS 26) kotinäytön PWA:na.** Tietokoneella toimiminen ei riitä.
- **Sovellukset ovat eristettyjä:** oma manifest, `id`, `scope`, service worker ja sovelluksen tunnisteella alkavat välimuisti- ja tallennusavaimet.

## Arkkitehtuuriperiaatteet

- Kaikki tunnistusmenetelmät tuottavat saman välimuodon (`TextBox[]`); jäsennin, tarkistukset ja laskenta ovat yhteisiä (`shared/receipt-core/`). Moottori on vaihdettava.
- Yleinen jäsennin ensin; ketjukohtaiset säännöt vain datana (JSON) ja vain kun testiaineisto sen osoittaa.
- Raskas laskenta Web Workerissa; keskeytys ja edistyminen aina tuettuja. Yksi malli kerrallaan muistissa.
- Sama ydinkoodi ajetaan selaimessa ja Nodessa (mittaustyökalu `tools/bench/`).
- TypeScript, Vite, Vitest. Ei UI-kehystä prototyyppiin. Uusi riippuvuus vain perustellusta syystä ja käyttäjän luvalla.
- Koodissa johdonmukainen englanninkielinen nimeäminen; kommunikointi käyttäjän kanssa suomeksi.

## Työskentelysäännöt

1. Lue asiaankuuluvat projektidokumentit ennen toteutuksen aloittamista.
2. Etene `APP_IMPLEMENTATION_PLAN.md`:n mukaisesti yksi vaihe kerrallaan. **Älä siirry seuraavaan vaiheeseen ilman käyttäjän hyväksyntää.**
3. Tarkista jokaisen vaiheen hyväksymiskriteerit. Suorita tarvittavat testit ja korjaa havaitut virheet ennen kuin vaihe on valmis.
4. Älä merkitse testaamattomia toiminnallisuuksia toimiviksi. Erottele "toteutettu", "testattu tietokoneella" ja "testattu iPhonella".
5. Päivitä `PROGRESS.md` jokaisen merkittävän työvaiheen jälkeen.
6. Dokumentoi merkittävät tekniset päätökset `docs/decisions/`-hakemistoon.
7. Älä muuta hyväksyttyjä vaatimuksia ilman käyttäjän lupaa. Ristiriidasta kysy, älä tulkitse.
8. Suosi yksinkertaista, ylläpidettävää ja testattavaa koodia. Älä lisää tarpeettomia riippuvuuksia tai ominaisuuksia.
9. Noudata ehdotonta 0 euron kustannusrajaa.
10. Pyydä lupa ennen commitia, pushia tai muita merkittäviä versionhallintatoimenpiteitä. Tarkista ennen commitia, ettei mukana ole `testdata/`-sisältöä, henkilötietoja tai salaisuuksia.
11. Kommunikoi käyttäjän kanssa suomeksi.

## Aliagenttien koordinointi

Pääagentti vastaa kokonaisuudesta: vaiheiden etenemisestä, integraatiosta, `PROGRESS.md`:stä, päätösdokumenteista ja aliagenttien työn yhteensovittamisesta. PWA-, GitHub Pages- ja iOS-työ tehdään pääagentissa suunnitelman liitteen tarkistuslistalla.

| Agentti | Käytä kun | Omistaa (kirjoittaa) |
| --- | --- | --- |
| `ocr-specialist` | Laaja tunnistustyö V3–V7: esikäsittely, moottorit, rivit, jäsennin, muisti | `shared/receipt-core/{preprocess,engines,layout,parser,validate}/`, jäsentimen JSON-data, `shared/receipt-browser/recognition/` |
| `test-engineer` | V1:n laskentatestit, V2:n testiaineisto ja mittaustyökalu, mittausajot V3–V8 | Laskennan ja hyväksymisen testit, `tools/bench/`, `testdata/` (paikallinen) |
| `code-reviewer` | Kerran jokaisen vaiheen lopussa ennen valmiiksi raportointia; tietoturvaa koskevien muutosten jälkeen | Ei mitään (vain luku) |

Säännöt:

- **Käytä aliagenttia vain, kun siitä on todellista hyötyä:** laaja itsenäinen kokonaisuus, runsas tuloste (mittaukset, kuvien luku) tai riippumaton tarkistus. Pienet muutokset, kysymykset ja dokumenttipäivitykset tekee pääagentti.
- **Yksi kirjoittava agentti kerrallaan samalla alueella.** Ei rinnakkaisia muokkauksia samoihin tiedostoihin. Omistajuuden ulkopuoliset muutostarpeet raportoidaan pääagentille.
- **Delegointiviestissä aina:** vaihe, tehtävä, sallitut tiedostot, hyväksymiskriteerit, vaadittu raporttimuoto ja keskeiset rajoitteet (ei committeja, ei `testdata/`-julkaisua, ei uusia riippuvuuksia ilman lupaa). Viittaa dokumenttien kohtiin; älä kopioi vaatimuksia viestiin.
- **Aliagentit eivät** päivitä `PROGRESS.md`:tä, tee versionhallintatoimenpiteitä, muuta vaatimuksia, ota käyttöön ulkoisia palveluita eivätkä siirry seuraavaan vaiheeseen.
- Code-reviewerin havainnot: pääagentti päättää korjauksista ja antaa ne tiedoston omistajalle.
- Jatka keskeneräistä aliagenttityötä samalla agentilla sen sijaan, että aloitat uuden.

## Komennot

Node.js 24 LTS. Tarkemmin: `docs/DEVELOPMENT.md` (README on projektin esittely).

| Komento | Tekee |
| --- | --- |
| `npm ci` | Asennus lukkotiedoston mukaan |
| `npm run dev` | Kehityspalvelin `http://localhost:5173/pwa-apps/` (ei service workeria) |
| `npm test` | Vitest-testit |
| `npm run typecheck` | TypeScript-tarkistus |
| `npm run build` | Tyyppitarkistus + koonti `dist/` |
| `npm run preview` | Koonnin esikatselu `http://localhost:4173/pwa-apps/` (service worker käytössä) |
| `npm run icons` | Kuvakkeiden generointi |
| `npm run models` | Tunnistusmallit kansioon `models/` (SHA-256-tarkistus) |
| `npm run recognize -- --method M1 --run <ajo> --set dev` | Tunnistusajo → `testdata/runs/<ajo>/` |
| `npm run bench -- --run <ajo> --set dev [--tag pdf-text]` | Mittaus oikeita vastauksia vasten → `testdata/reports/` |
| `npm run review` | Vastausten tarkistussivut → `testdata/review/` |
| `npm run import-lab -- --file <vienti.json> --run <nimi>` | iPhonen vienti → `testdata/runs/<nimi>-<ajokerta>/` |

Mittaus ja testiaineisto: `docs/DEVELOPMENT.md`, "Testiaineisto ja mittaus". Uusi sovellus: `docs/DEVELOPMENT.md`, "Uuden sovelluksen lisääminen". Rakenne: `docs/decisions/0001-repository-and-pwa-structure.md`.
