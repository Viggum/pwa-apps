# 0005 PDF-kuittien tekstikerros pdf.js:llä (M5)

- Päivä: 2026-12-03
- Tila: Hyväksytty 2026-12-03 (V3:n hyväksynnän yhteydessä)
- Vaihe: V3
- Vaatimukset: B2 (M5), B3, TV-10, TV-12, TS-02, TS-03, CLAUDE.md "Sama ydinkoodi ajetaan selaimessa ja Nodessa"

## Tilanne

Sähköisissä PDF-kuiteissa teksti on valmiina tekstikerroksessa sijainteineen, joten kuvantunnistusta ei tarvita. Tekstin järjestykseen ei voi luottaa: `pdftotext -layout` sijoitti kehitysvaiheessa hintoja väärille riveille. Siksi rivit muodostetaan sijainneista.

## Päätös

- PDF:n tekstikerros luetaan kirjastolla **pdfjs-dist 6.5.438** (Mozillan pdf.js, Apache-2.0). Riippuvuus lisättiin tarkalla versiolla käyttäjän luvalla 3.12.2026. Sillä ei ole pakollisia riippuvuuksia. Valinnainen natiivipaketti `@napi-rs/canvas` (sivujen piirtoon Nodessa) asentuu kehityskoneelle, mutta sitä ei käytetä tekstin poimintaan, eikä se päädy sovelluksen koontiin. Valinnaisia paketteja ei voi jättää pois koko projektista, koska Vite tarvitsee omat valinnaiset alustapakettinsa.
- `shared/receipt-core/engines/pdf-text.ts` saa pdf.js-moduulin **parametrina** (rakenteellinen tyyppi `PdfjsLike`). Siksi ydinkoodissa ei ole ympäristöriippuvaa koodia, ja testit voivat käyttää korviketta.
  - Node (mittaustyökalu) käyttää `pdfjs-dist/legacy/build/pdf.mjs`:ää, koska Node 24:stä puuttuu modernin buildin vaatima `Uint8Array.prototype.toHex`.
  - Selain (receipt-lab, V6) käyttää modernia buildia ja pdf.js:n omaa workeria. Lataustapa ratkaistaan V6:ssa (ks. Seuraukset).
- Tulos on yhteinen välimuoto `TextBox[]` (source `M5`, confidence 1, sivut pinottuna pystysuunnassa). Rivien muodostus, jäsennin ja tarkistukset ovat samat kuin muilla menetelmillä (TV-12).
- PDF:n tavut pysyvät vain muistissa (TS-03). Jos tekstikerrosta ei ole (skannattu PDF), palautetaan `hasTextLayer: false`, ja kuitti ohjataan myöhemmin kuvantunnistukseen.

## Vaihtoehdot

| Vaihtoehto | Hyödyt | Haitat |
| --- | --- | --- |
| **Valittu:** pdf.js (pdfjs-dist) | Laajasti käytetty, toimii selaimessa ja Nodessa, sijainnit tekstipaloille | Iso paketti (sovellukseen tulee vain käytetty osa ja worker) |
| `pdftotext` (Poppler) | Nopea tietokoneella | Ei toimi selaimessa; asettelutila sotki rivejä |
| Oma PDF-jäsennin | Ei riippuvuutta | Fonttien koodaukset ja pakkaukset tekisivät siitä laajan ja virhealttiin |

## Seuraukset

- V6:ssa ratkaistaan ja kirjataan: käynnistetäänkö pdf.js:n worker omasta tunnistuksen työsäikeestä vai ajetaanko se samassa säikeessä, CSP:n `worker-src` ja se, että modernin buildin toimivuus testataan iOS 26:lla.
- pdf.js 6:ssa ei ole `isEvalSupported`-valintaa; tekstin poiminta ei käytä `eval`- tai `new Function` -kutsuja (tarkistettu buildista 3.12.2026). CSP:tä ei tarvitse löysentää.
- Kiertyneitä sivuja (`/Rotate`) ei vielä tueta. Lisätään, jos aineistossa tulee vastaan.
- Version nosto tehdään tarkoituksella, ja mittaus ajetaan uudelleen (Dependabot ilmoittaa haavoittuvuuksista).
