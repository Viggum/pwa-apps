# 0007 Esikäsittely ja M1:n oletusasetukset

- Päivä: 2026-12-03
- Tila: Hyväksytty 2026-12-03 (V5:n hyväksynnän yhteydessä)
- Vaihe: V5
- Vaatimukset: B4, B5, B7, B8, TV-09, EV-01–EV-10

## Tilanne

V4:n jälkeen M1 (PaddleOCR) käytti alkuperäisillä kuvilla Nodessa noin 1,2 Gt muistia, alennusten miinusmerkki jäi usein tunnistamatta, ja vain puolet virheellisistä riveistä merkittiin epävarmoiksi. V5:ssä B4:n esikäsittelyvaihtoehdot kokeiltiin yksi kerrallaan kehitysjoukon alkuperäisillä kuvilla (7 valokuvaa / 30 riviä, 2 kuvakaappausta / 15 riviä). Jokainen vaihe on asetus, joka voidaan kytkeä päälle ja pois (`npm run recognize` -valitsimet).

## Päätös

**Uudet oletukset (M1):**

- Kuva pienennetään pidemmältä sivultaan 2400 px:iin alueen keskiarvolla.
- Kontrasti venytetään (1–99 %:n persentiilit), mutta vain kun vahvistus on vähintään 1,25. Siksi valmiiksi kontrastikkaat kuvakaappaukset jäävät ennalleen.
- Tekstin paikannus tehdään enintään 768 px leveästä kuvasta 640 rivin korkuisina suikaleina 128 rivin limityksellä, ja suikaleiden laatikot yhdistetään. Tekstin luku tehdään 2400 px:n kuvasta.
- Pois päältä: suoristus, automaattinen rajaus, harmaasävy, kynnystys, terävöitys ja bilineaarinen pienennys.

**Epävarmuusmerkinnät (kaikille menetelmille):**

- Tekstilaatikon luottamus on sen heikoimman merkin todennäköisyys (aiemmin merkkien keskiarvo). Merkintäkynnys on 0,7 (aiemmin 0,8).
- Uusi merkintä `unsigned-discount`: alennukselta kuulostava rivi (yleinen suomenkielinen sanasto JSON-datana: alennus, etu, säästö, hyvitys), jolla on positiivinen summa, merkitään, samoin kuin sen yläpuolinen tuote. Summia ei muuteta.

## Perusteet

Mittaus 3.12.2026, kehitysjoukko, tietokone (pääagentti toisti oletusajon):

| | V4-oletus | Uusi oletus |
| --- | --- | --- |
| Rivitarkkuus, valokuvat | 19/30 | 21/30 (52–83 %) |
| Rivitarkkuus, kuvakaappaukset | 15/15 | 15/15 |
| Korjauksia, valokuvat | 22 | 13 |
| Alennusrivit oikein | 5/9 | 9/9 |
| Merkintöjen kattavuus, valokuvat | 5/16 | 10/10 |
| Väärät hälytykset (oikein olleita merkityistä) | – | 9/19 valokuvat, 2/2 kuvakaappaukset |
| Tunnistus/kuitti, mediaani | 4,5 s | 2,5 s |
| WebAssembly-muisti | 899 Mt | 132 Mt (ei riipu kuitin pituudesta) |
| Noden muistihuippu (RSS, alaraja) | 1,3 Gt | 0,56 Gt |

- Pienikin uudelleennäytteistys vaihtaa 1–2 riviä. Siksi ratkaisevat vaihtoehdot ajettiin kolmella kuvakoolla (2400, 2352 ja 2304 px): uusi oletus antoi joka kerta 21/30, ja vanha 19–20/30.
- Kuittikohtaisesti kolme kuittia parani, yksi heikkeni yhden rivin verran (rivi merkitään epävarmaksi), muut pysyivät ennallaan.
- Merkintäkynnyksen vertailu (kolmen kuvakoon summat): heikoin merkki 0,6 → kattavuus 29/33, 0,7 → 31/33, 0,8 → 33/33, mutta väärät hälytykset kasvavat 21/50 → 27/58 → 33/66. Kynnys 0,7 on kompromissi; B7:n ehdotus ≥ 90 % täyttyy kehitysjoukolla.

## Vaihtoehdot

| Vaihtoehto | Tulos | Päätös |
| --- | --- | --- |
| Pikselikatto 2 Mpx (ei suikaleita) | 21/30, WASM 444 Mt | Hylätty: suikaleet rajaavat muistin paremmin ja riippumatta kuitin pituudesta |
| Kuva 1600 px | Kuvakaappausten rivejä putosi | Hylätty |
| Suoristus kuvasta | 19/30 | Hylätty; laatikoiden suoristus ei muuttanut mitään |
| Automaattinen rajaus | 18/30 | Hylätty |
| Harmaasävy, kynnystys, terävöitys, bilineaarinen pienennys | Ei hyötyä | Hylätty |

## Seuraukset

- **Valinta on alustava.** Valokuvia on 7, ja oletukset on valittu samalla aineistolla, jolla ne mitataan. Ylisovituksen riski arvioidaan testijoukolla V8:ssa ja uusilla kuiteilla.
- **Väärät hälytykset:** noin puolet merkityistä riveistä on oikein. Tämä on hinta kattavuudesta, koska käyttäjä tarkistaa merkityt rivit.
- **Muistibudjetti V6:een:** työsäikeelle noin 400 Mt, josta WebAssemblyä enintään 256 Mt. Selainprosessin raja (noin 1,5–2 Gt) mitataan iPhonella. Kiinteät rajat: kuvan pidempi sivu 2400, paikannuksen leveys 768, suikaleen korkeus 640. Työsäie lopetetaan kuittien välillä, koska WebAssembly-muisti ei pienene.
- Puhelimen tunnistusaika voi olla 2–4 kertaa tietokoneen; mitataan V6:ssa.
- **Paikannuksen kiinteä 768 px:n leveys olettaa, että kuitti täyttää kuvan leveyden.** Jos kuitti on kuvattu väljästi, teksti pienenee. V6:n ohjeeseen lisätään "täytä kuva kuitilla", ja tapaus tarkistetaan V8:ssa.
- **Esikäsittelyä (pienennys, kontrasti) ei voi keskeyttää kesken.** V6:n vaatimus: keskeytys lopettaa koko työsäikeen.
- **Hylättyjen vaihtoehtojen asetukset** (harmaasävy, kynnystys, terävöitys, bilineaarinen pienennys, suoristus, rajaus, pikselikatto) jäävät toistaiseksi koodiin vertailuja varten. V6:ssa päätetään, mitkä jäävät pois sovelluspaketista.
- Heikoimman merkin luottamukseen lasketaan myös välilyönnit; tämä voi lisätä vääriä hälytyksiä.
- M2:n (Tesseract) merkintäkynnys muuttui samalla 0,8:sta 0,7:ään, koska kynnys on yhteinen. M2 on vain vertailukohta, eikä sitä mitattu uudelleen.
