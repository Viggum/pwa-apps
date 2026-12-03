# 0004 Mittaustyökalun mittarien tulkinnat

- Päivä: 2026-12-03
- Tila: Hyväksytty 2026-12-03 (V2:n hyväksynnän yhteydessä)
- Vaihe: V2
- Vaatimukset: B5, B7, B10, A5, TS-06

## Tilanne

B5 määrittelee mittarit sanallisesti. Mittaustyökalu (`tools/bench/`) tarvitsee niistä yksiselitteiset laskusäännöt, jotta tulokset ovat vertailukelpoisia menetelmien ja vaiheiden välillä.

## Päätös

**Rivien kohdistus.** Ennusteen ja oikean vastauksen rivit kohdistetaan järjestyksen säilyttävällä vähimmäiskustannuskohdistuksella (dynaaminen ohjelmointi). Parin kustannus on eroavien kenttien määrä: tyyppi, nimi, määrä, yksikkö, yksikköhinta, alennus, pantti, rivin summa. Puuttuva tai ylimääräinen rivi maksaa 1. Jos parin ero on yli 2 kenttää, rivi lasketaan puuttuvaksi ja ylimääräiseksi (kustannus 2).

**Korjaukset** (B5: kentän muutos, puuttuvan rivin lisäys tai ylimääräisen poisto):

- rivien kohdistuksen kokonaiskustannus
- \+ 1, jos koko ostoksen alennus D eroaa
- \+ ryhmäalennukset: ryhmät pariutetaan rivijoukon perusteella rivikohdistuksen kautta; parin eroava summa on 1 korjaus, pariutumaton ryhmä kummaltakin puolelta 1 korjaus
- ketju ja tulostettu loppusumma eivät ole korjauksia (eivät vaikuta laskentaan).

Määrä ja yksikkö ovat erillisiä kenttiä (2 korjausta, jos molemmat väärin); kenttätarkkuudessa ne raportoidaan yhdessä.

**Nimi** on oikein, kun se on sama Unicode NFC -muodossa, pienillä kirjaimilla ja ilman välilyöntejä (B10).

**Rivitarkkuus ja kenttätarkkuus:** nimittäjä on oikean vastauksen rivien määrä; puuttuva rivi on väärin kaikissa kentissä. Ylimääräiset rivit eivät laske rivitarkkuutta, mutta ne näkyvät korjauksissa ja omana lukunaan.

**Merkintöjen kattavuus:** virheelliset ennusterivit (kohdistettu rivi, jossa on ero, ja ylimääräinen rivi), joilla on vähintään yksi merkintä, jaettuna kaikilla virheellisillä ennusteriveillä. Puuttuvia rivejä ei voi merkitä, joten ne eivät ole mukana; ne näkyvät korjauksissa.

**Väärät hälytykset:** oikein olleet merkityt rivit jaettuna kaikilla merkityillä riveillä.

**Loppusumman täsmäys:** ennusteen Σ rivit + Σ ryhmäalennukset + D = ennusteen tulostettu loppusumma (TV-08).

**Luottamusvälit:** Wilsonin 95 %:n väli; n = 0 → "ei määritelty".

**Vastausten tarkistus:** jokainen vastaus ajetaan laskentaytimen (`splitReceipt`) läpi, joten vastaukset noudattavat samoja sääntöjä kuin laskenta.

**Testijoukon suoja (B5):** testijoukosta raportoidaan vain koostetut lukumäärät; kuittikohtainen erittely vain kehitysjoukosta ja vain tiedostoon `testdata/reports/`. Konsoliin ei tulosteta tuotenimiä. Tunnistusta kehittävä agentti (ocr-specialist) ei lue testijoukon vastauksia, tarkistussivuja eikä raporttien testijoukon osia. Merkintäsuodatin `--tag` on sallittu vain kehitysjoukolle, koska se voisi rajata testijoukon yhteen kuittiin (lisäys 3.12.2026, V3, käyttäjä hyväksynyt). Ajotyökalu (`npm run recognize`) tulostaa testijoukosta vain koostetut luvut.

## Seuraukset

- Tulkinnat ovat koodissa (`tools/bench/metrics.ts`) ja testattuja (`bench.test.ts`). Muutos tulkintaan tehdään uudella päätöksellä, koska se muuttaa aiempien mittausten vertailukelpoisuutta.
- Mittaustulokset ovat alustavia, kunnes aineistossa on vähintään 12 käyttäjän tarkistamaa kuittia (V2) ja ketjujakauma vastaa B5:tä.
