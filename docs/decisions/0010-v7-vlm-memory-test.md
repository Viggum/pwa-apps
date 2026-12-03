# 0010 V7: kuva–kielimallin muistikoe Florence-2-basella, malli Hugging Facesta

- Päivä: 2026-12-03
- Tila: Hyväksytty 2026-12-03 (käyttäjän valinta: pelkkä muistikoe, malli Hugging Facesta)
- Vaihe: V7
- Vaatimukset: B2 (M3), B6 (V7 ja sen lopetusehto), B7, B8, TS-01, TS-03, TS-04

## Tilanne

V7:ssä selvitetään, voiko selaimen kuva–kielimalli toimia iPhone 11 Pro Maxilla. Selvityksen (PROGRESS.md, V7) mukaan ainoa realistinen ehdokas on Florence-2-base-ft:
- 0,23 miljardia parametria
- int8-tiedostot yhteensä noin 275 Mt
- MIT-lisenssi.

Malli on koulutettu englanniksi, WASM-polulla kuittiin kuluisi arviolta minuutteja, ja ajonaikainen muisti on lähellä selainprosessin arvioitua rajaa (noin 1,4–2 Gt). Isommat mallit eivät mahdu laitteeseen.

## Päätös

- **Vain muistikoe.**
  - Malli ladataan ja tarkistetaan, ja sen istunnot luodaan.
  - Yksi kuva ajetaan kuvaenkooderin ja tekstienkooderin läpi, ja dekooderilla tuotetaan enintään 64 tokenia.
  - Tekstiä ei pureta eikä jäsennetä.
  - Viisi ajoa. Koe lopetetaan, jos sivu kaatuu tai käynnistyy uudelleen vähintään kahdesti (B6).
  - Täysi toteutus ja tarkkuusmittaus vaativat käyttäjän erillisen päätöksen.
- **Ajotapa:**
  - Oma ohut toteutus nykyisen onnxruntime-web 1.31.1:n päälle, WASM ja yksi säie, kuten M1.
  - Ei uusia npm-paketteja. Transformers.js toisi viisi riippuvuutta, joista kaksi on natiivikirjastoja, sekä toisen ORT-version.
  - WebGPU:ta ei kokeilla, koska ORT:n WebGPU-polulla on tunnettuja kaatumisia iOS 26:lla.
- **Malli Hugging Facesta, ei omalta sivustolta.**
  - Revisio lukitaan (onnx-community/Florence-2-base-ft @ e88a44ea…), ja koko ja SHA-256 tarkistetaan (TS-01).
  - Malli tallennetaan omaan välimuistiinsa `receipt-lab-vlm-…`, joka on erillään M1-malleista (TS-04).
  - Ilmainen. 275 Mt ei jää julkisen repositorion historiaan.
- **Erillinen koesivu `receipt-lab/vlm.html`.**
  - Ulkoinen yhteys sallitaan vain tällä sivulla: `connect-src 'self' https://huggingface.co/onnx-community/Florence-2-base-ft/resolve/<revisio>/ https://*.hf.co`. Hugging Face ohjaa lataukset CDN-palvelimelle (esim. `us.aws.cdn.hf.co`).
  - Työsäie ei saa sivun CSP:tä (päätös 0008), joten testi varmistaa, ettei kokeen työsäikeen koodi lataa mitään verkosta; se lukee vain sivun lataaman ja tarkistaman mallin.
  - Koe vaatii valmiiksi ladatun mallin, ja ohje kehottaa käynnistämään sovelluksen uudelleen latauksen jälkeen, jotta latauksen muisti ei sekoitu mittaukseen.
  - Pääsivun CSP ei muutu. Testi varmistaa, ettei millään muulla sivulla ole ulkoisia osoitteita.
  - Sivulla on oma kaatumismerkintänsä (`receipt-lab:vlm-active-run`), joten sivut eivät raportoi toistensa ajoja.
  - Tuloksiin tallennetaan vain ajat, muisti ja tokenien määrä; kuitin tekstiä tai token-tunnisteita ei tallenneta (TS-03).
- **Mallivarasto on yleistetty mallijoukoiksi** (`ModelSet`). Sama koodi palvelee M1:tä ja koetta, ja se toimii myös työsäikeessä. Työsäie lukee 275 Mt:n mallin itse välimuistista, joten pääsäie ei pidä sitä muistissa.

## Vaihtoehdot

| Vaihtoehto | Hyödyt | Haitat |
| --- | --- | --- |
| Pelkkä muistikoe (valittu) | Vastaa suunnitelman kysymykseen pienellä työllä | Ei kerro tarkkuudesta |
| Lopetus pelkän selvityksen perusteella | Ei lainkaan työtä | Muistiraja jää arvioksi; poikkeaa suunnitelmasta |
| Täysi kokeilu Transformers.js:llä | Nopein tarkkuusmittaukseen | Raskaat riippuvuudet; hyöty epätodennäköinen |
| Malli omalta sivustolta | Ei ulkoista alkuperää | 275 Mt pysyvästi julkiseen repositorioon |

## Seuraukset

- Koesivulla on ulkoinen yhteys Hugging Faceen. Jos koe lopetetaan, sivu ja sen CSP-poikkeus poistetaan V8:ssa.
- Hugging Facen saatavuus ja nopeusrajat (anonyymisti 3 000 pyyntöä / 5 min) eivät rajoita viittä ajoa.
- Mallin lisenssi (MIT) mainitaan kolmannen osapuolen ilmoituksissa, jos mallia käytetään kokeen jälkeen.
