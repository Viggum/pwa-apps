# 0006 Kuvantunnistuksen moottorit: PaddleOCR omalla putkella (M1), Tesseract vertailukohtana (M2)

- Päivä: 2026-12-03
- Tila: Hyväksytty 2026-12-03 (V4:n hyväksynnän yhteydessä)
- Vaihe: V4
- Vaatimukset: B2 (M1, M2), B3, B4, B8, EV-01–EV-10, TS-01, TS-03

## Tilanne

V4:ssä mitattiin kaksi paikallista kuvantunnistusmenetelmää samoilla kehitysjoukon kuvilla ja samalla jäsentimellä. Käyttäjä päätti 3.12.2026, että PaddleOCR toteutetaan omana ohuena putkena onnxruntime-webin päälle ilman valmista PaddleOCR-kirjastoa tai OpenCV:tä (B4: ei raskaita kuvankäsittelykirjastoja; iPhonen muisti, B8). Riippuvuudet onnxruntime-web 1.31.1, tesseract.js 7.0.0 ja jpeg-js 0.4.4 (vain kehitys) lisättiin käyttäjän luvalla.

## Päätös

**M1 PaddleOCR PP-OCRv5 (pääehdokas, viedään V6:n iPhone-testeihin).**

- Mallit: PaddlePaddlen viralliset ONNX-versiot, lukittu commit-tunnisteisiin ja SHA-256-summiin (`tools/models/manifest.ts`, lataus `npm run models` kansioon `models/`, ei versionhallintaan):

  | Malli | Lähde | Koko | Lisenssi |
  | --- | --- | --- | --- |
  | Tekstin paikannus `PP-OCRv5_mobile_det` | Hugging Face `PaddlePaddle/PP-OCRv5_mobile_det_onnx` @ e6f4fa85 | 4,8 Mt | Apache-2.0 |
  | Tekstin luku `latin_PP-OCRv5_mobile_rec` + sanasto (836 merkkiä) | Hugging Face `PaddlePaddle/latin_PP-OCRv5_mobile_rec_onnx` @ 89d3a50e | 8,0 Mt | Apache-2.0 |

- Putki (`shared/receipt-core/preprocess/`, `engines/`): kuva → `RasterImage` (RGBA, sama muoto kuin selaimen ImageData) → EXIF-asento ja pienennys (pidempi sivu 2400 px) → paikannus → oma jälkikäsittely (kynnystys, yhtenäiset alueet, pienin ympäröivä suorakulmio, laajennus) → tekstin luku rajaus kerrallaan ilman täyttöä → CTC-purku → `TextBox[]`. Alle 0,5:n luottamuksen tekstit pudotetaan (PaddleOCR:n oletus).
- onnxruntime-web annetaan moottorille parametrina; WebAssembly, yksi säie (GitHub Pages ei salli COOP/COEP-otsakkeita, joita säikeet vaatisivat).
- Moottorin rajapinta `OcrEngine.recognize` palauttaa `{ boxes, warnings }`. Kun tekstialueiden enimmäismäärä täyttyy, kuitti saa varoituksen `too-many-text-regions`, jotta alaosa ei putoa pois hiljaa.
- Mallien koko ja SHA-256 tarkistetaan sekä latauksessa että jokaisella käyttökerralla (`engines/model-integrity.ts`, crypto.subtle, toimii myös selaimessa).
- Korkean kapean rajauksen kääntö pystytekstinä (`recRotateTall`) on päällä oletuksena: rivitarkkuus oli sama, ja vääriä hälytyksiä oli yksi vähemmän.
- Rajaus kerrallaan tekee tuloksesta deterministisen (kaksi ajoa tavu tavulta samat) ja oli 20–35 % nopeampi kuin Paddlen oletus (6 rajausta erässä, täyttö 320 px:iin).

**M2 Tesseract (vain vertailukohta).** tesseract.js 7.0.0 (kehitysriippuvuus, ei sovellukseen) + `tessdata_fast` fin + eng (lukittu commit @ 87416418, SHA-256), sivunjakotila 4, kaikki tiedostot paikallisesti (ei CDN-hakuja, `cacheMethod: 'none'`). `tessdata_best` kaatoi tesseract.js-core 7:n, ja `best_int` ei ollut tarkempi.

## Perusteet

Mittaus 3.12.2026, kehitysjoukko, WhatsAppin pienentämät kuvat (pääagentti toisti ajot):

| Mittari | M1 | M2 |
| --- | --- | --- |
| Rivitarkkuus, valokuvat (7 kuittia) | 22/30 = 73 % (56–86 %) | 6/30 = 20 % (10–37 %) |
| Rivitarkkuus, kuvakaappaukset (2) | 15/15 | 15/15 |
| Kuitit 0–1 korjauksella, valokuvat | 4/7 | 2/7 |
| Tunnistusaika/kuitti tietokoneella, mediaani | 3,1 s | 0,6 s |
| Noden muistihuippu | 611 Mt | 325 Mt |

Uusintamittaus 3.12.2026 käyttäjän toimittamilla alkuperäisillä kuvilla (valokuvat enimmäkseen 2160 × 2882 px, pidempi sivu pienennetty 2400 px:iin; pääagentti toisti ajot):

| Mittari | M1 | M2 | M4 Live Text |
| --- | --- | --- | --- |
| Rivitarkkuus, valokuvat | 19/30 = 63 % (46–78 %) | 3/30 = 10 % (4–26 %) | 13/30 = 43 % (27–61 %) |
| Rivitarkkuus, kuvakaappaukset | 15/15 | 10/15 | 0/15 |
| Kuitit 0–1 korjauksella, valokuvat | 3/7 | 2/7 | 1/7 |
| Merkintöjen kattavuus, valokuvat | 5/16 | 23/24 | 36/36 |
| Tunnistusaika/kuitti tietokoneella, mediaani | 4,9 s | 0,9 s | – |
| Noden muistihuippu (alaraja) | 1,2 Gt | 0,57 Gt | – |

M1 on valokuvissa selvästi tarkempi kuin M2; luottamusvälit eivät mene päällekkäin. Alkuperäiset kuvat eivät parantaneet M1:tä: 2400 px:n koolla alennusten miinusmerkki jää tunnistamatta. Pidemmän sivun vertailussa (1280–3200 px) erot olivat 1–3 riviä ilman selvää suuntaa. Live Textin (M4) merkit ovat enimmäkseen oikein, mutta ilman sijainteja rivien järjestys (erillinen hintasarake, pilkkoutuvat nimet) ei ratkea yleisellä säännöllä. Siksi M4:ää ei jatketa pääreittinä. Sen virheet kuitenkin merkittiin kattavasti epävarmoiksi. M1:n jäljellä olevat virheet ovat enimmäkseen nimien yksittäisiä merkkejä (l/1, ä) ja haalistuneen kuitin puuttuvia osia.

## Vaihtoehdot

| Vaihtoehto | Hyödyt | Haitat |
| --- | --- | --- |
| **Valittu:** oma putki + onnxruntime-web | Vähiten riippuvuuksia ja muistia, täysi hallinta, sama koodi selaimessa ja Nodessa | Oma jälkikäsittely on ylläpidettävä ja testattava |
| PaddleOCR.js (virallinen) | Valmis | OpenCV (noin 10 Mt WebAssemblyä lisää muistiin), enemmän riippuvuuksia |
| ppu-paddle-ocr | Valmis, kevyempi | Oma kuvakirjasto, ulkopuolinen ylläpitäjä |
| Tesseract pääehdokkaana | Pieni ja nopea | Liian epätarkka valokuvatuissa kuiteissa |

## Seuraukset

- **Tulokset ovat alustavia:** valokuvia on 7 (30 riviä). Koko, pienennystapa ja kontrasti kuuluvat V5:een.
- **Muisti iPhonella (B8):** M1:n muisti kasvaa kuvan koon mukana (Nodessa noin 0,96 Gt 2048 px:n ja 1,2 Gt 2400 px:n koolla; luku on alaraja), eikä `release()` pienennä WebAssembly-muistia. V5:ssä kokeillaan paikannuksen pikselikattoa tai suikalointia; V6:ssa työsäie lopetetaan kuittien välillä.
- **Merkintöjen kattavuus** jää M1:llä heikoksi (5/9), koska nimien merkkivirheillä on korkea luottamus. Kynnysten kalibrointi kuuluu V5:een.
- **V6:ssa päätetään** mallien tarjoilu selaimeen (oma sivusto vai lukittu Hugging Face -osoite tarkistussummalla), CSP ja WebAssemblyn lataus.
- **M2 selaimessa** vaatisi CSP-muutoksia (`workerBlobURL`), ja sen polkujen ratkaisu olettaa `window`-olion. Sitä ei viedä iPhonelle, ellei M1 epäonnistu.
