# 0009 Tarkkuuskorjaukset ennen V7:ää: jäsentimen rivirakenteet, merkistön rajaus, yksikkökorjaus

- Päivä: 2026-12-03
- Tila: Ehdotus (hyväksytään käyttäjän hyväksynnän yhteydessä)
- Vaihe: V6:n ja V7:n välissä (käyttäjän päätös 3.12.2026)
- Vaatimukset: B4, B5, TV-01–TV-10, A5 (hintoja ei muuteta), TS-02

## Tilanne

V6:n jälkeen käyttäjä halusi parantaa tarkkuutta, vaikka tunnistus hidastuisi. Virheanalyysi (PROGRESS.md, "Tarkkuusanalyysi V6:n jälkeen") osoitti, että paikannus löysi kehitysjoukon valokuvien kaiken tekstin. Virheet syntyivät jäsentimessä (2 riviä) ja merkkien luvussa (7 riviä).

## Päätös

Oletuksiksi otetaan kolme korjausta. Ne toimivat samalla koodipolulla Nodessa ja työsäikeessä.

1. **Jäsentimen yleiset rivirakenteet** (`parser/parse-receipt.ts`, data `parser/receipt-rules.json`):
   - Numeroksi luettu ALV-koodi hinnan perässä (A → 4, B → 8; sääntö `^[48]$`) ei estä hinnan tunnistusta.
   - Hinnaton nimirivi yhdistetään seuraavaan määrä- ja summariviin (`1 @ hinta`, `n x hinta`).
   - Jos YHTEENSÄ-otsikon rivillä ei ole summaa, arvo luetaan seuraavalta riviltä, jolla on pelkkä summa.
   - Tuotemäärärivi ("Tuotteita kpl") ei ole tuote.
   - Jos yhdistetty nimi on tuotealueen alkua edeltävältä riviltä (voi olla otsikkotietoa, esim. myyjän nimi), rivi saa merkinnän `name-from-header`.
   - Hinta, joka on enintään 4 rivikorkeuden päässä hintasarakkeesta, hyväksytään merkinnällä `price-off-column`. Aiemmin ensimmäisen tuotteen rivi saattoi kadota kokonaan ilman merkintää, jos sen hinta oli vähänkin sarakkeen vieressä (katselmoinnissa löydetty, jo ennestään ollut heikkous).
2. **Tunnistuksen merkistön rajaus** (`engines/paddle-rec.ts`, asetus `charset`, oletus `receipt`): CTC-purku valitsee vain suomen, ruotsin ja englannin kirjaimia (myös ÅÄÖ, š, ž, é, è, ü, à), numeroita, välimerkkejä ja kuiteilla tavallisia merkkejä (lainausmerkit, ®, ™, ½, …). Kielletty tarkkeellinen kirjain korvataan saman peruskirjaimen suomen tai ruotsin muodolla (ã → ä). Muuten valitaan paras sallittu merkki. Pois jätettyjä merkkejä ovat muut viivat, keskipiste ja yläindeksit; ne voisivat sotkea miinusmerkin tai desimaalierottimen. Työsäie hyväksyy vain tunnetut asetusarvot.
3. **Yksiköiden korjaus nimissä** (dataa `nameCorrections`): numeron perässä yksikössä 1:ksi luettu l korjataan (esim. `75m1` → `75ml`, `16r1` → `16rl`). Sääntö koskee vain hinnallisten rivien nimiä, ei koskaan hintoja eikä määriä.

**Hylätään oletuksena: epävarmojen rivien toinen lukukerta** (`rereadVariants`, oletus 0). Se ei parantanut yhtään riviä. Lisäksi se nosti erään väärin luetun nimen varmuuden kynnyksen yli, jolloin virhe jäi merkitsemättä (kattavuus 4/4 → 3/4), ja se hidasti tunnistusta 47 %. Ensimmäinen versio luki myös alennuksen miinusmerkin pois. Rajoituksenkin jälkeen siinä löytyi katselmoinnissa vikoja (välilyönnit numeroryhmissä, avainsanaluokan vaihtuminen). Siksi toinen lukukerta poistetaan koodista kokonaan; sen palauttaminen vaatii uuden kokeen.

## Vaihtoehdot

| Vaihtoehto | Hyödyt | Haitat |
| --- | --- | --- |
| Korjaukset 1–3 (valittu) | +5 riviä kehitysjoukossa, ei lisäaikaa, ei uusia riippuvuuksia | Pieni aineisto: ylisovituksen riski; säännöt kirjoitettu yleisiksi |
| Lisäksi toinen lukukerta | Voisi auttaa haalistuneisiin riveihin | Ei parannusta, heikensi merkintöjä, +47 % aikaa |
| Isompi paikannusmalli | – | Paikannus ei ole pullonkaula; raskaampi muistille |

## Perusteet

Kehitysjoukko, ajot `pc-v6` → `acc-123` (ajettu uudelleen oletuksilla, `pc-acc`):

| | Valokuvat: rivit | Korjauksia | Kuitit 0–1 korj. | Merkintöjen kattavuus | Väärät hälytykset | Kuvakaappaukset | PDF |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Ennen | 21/30 | 13 | 3/7 | 10/10 | 9/19 | 15/15 | 10/10 |
| Jälkeen | 26/30 | 5 | 6/7 | 4/4 | 13/17 | 15/15 | 10/10 |

Tunnistusaika ei muuttunut: tietokoneella mediaani 2,5–2,6 s. WebAssembly-muisti on edelleen 132 Mt. Väärien hälytysten osuus nousi, koska korjatut rivit ovat nyt oikein, mutta niiden varmuus on yhä matala. Merkintöjä ei poisteta keinotekoisesti.

## Seuraukset

- Sovellusversio 0.3.0; iPhonella ajetaan yksi tarkistussarja.
- Uudet rivimerkinnät `name-from-header` ja `price-off-column`. Ne lisäävät tarkistettavia rivejä vain, kun tulkinta on epävarma; kehitysjoukossa ne eivät lisänneet vääriä hälytyksiä.
- Katselmointi tehty (code-reviewer): tärkeä havainto (à muuttui ä:ksi ja rikkoi määrärivit) ja pienet havainnot korjattu ennen hyväksyntää.
- Testijoukkoa ei ole käytetty, joten todellinen hyöty mitataan V8:ssa.
- Jäljellä olevat virheet: haalistunut kuitti (3 riviä, yhdeltä puuttuu hinta) ja tuotekoodi nimen edessä. Ketjukohtainen sääntö vasta, jos aineistossa on useampi samanlainen kuitti.
- Kuitti, jonka loppusumma on pyöristetty (esim. 4,00 vaikka rivit ovat 3,99), näyttää erotuksen. Hintoja ei muuteta (A5).
