# 0008 Testisovellus iPhonella: mallit omalta sivustolta, WebAssembly-CSP, työsäie ajoa kohden

- Päivä: 2026-12-03
- Tila: Hyväksytty 2026-12-03 (V6:n hyväksynnän yhteydessä)
- Vaihe: V6
- Vaatimukset: B3, B8, VR-15, VR-18, VR-19, VR-20, EV-06, TS-01–TS-04, PR-03, PR-04, A5

## Tilanne

V6:ssa päätösten 0005–0007 tunnistus siirretään receipt-lab-sovellukseen ja ajetaan iPhonella kotinäytön PWA:na. Ratkaistavana oli, mistä mallit ladataan, mitä CSP sallii, mitä service worker ja sovellus tallentavat ja miten muisti vapautetaan ajojen välillä. Käyttäjä hyväksyi 3.12.2026 CSP:n `'wasm-unsafe-eval'` -lisäyksen ja mallien tarjoilun omalta sivustolta.

## Päätös

1. **Mallit omalta sivustolta.** PP-OCRv5-mallit (12,9 Mt, päätös 0006) ovat versionhallinnassa kansiossa `public/receipt-lab/models/pp-ocrv5-mobile/` lisenssitekstin (`LICENSE`, Apache-2.0) ja lähdetietojen (`NOTICE.md`) kanssa. GitHub Pages tarjoilee ne samasta alkuperästä, joten CSP:n `connect-src 'self'` riittää. Mallit ovat julkisia, eikä niiden saatavuus ulkopuolisille aiheuta haittaa.
2. **Mallien tallennus.** Sovellus lataa mallit ensimmäisellä tunnistuskerralla tai painikkeesta. Se tarkistaa koon ja SHA-256:n (TS-01) ja tallentaa ne omaan välimuistiinsa `receipt-lab-models-pp-ocrv5-mobile` (TS-04, VR-19). Tarkistus tehdään uudelleen jokaisella käyttökerralla. Vioittunut tiedosto poistetaan. Mallijoukon vaihtuessa sovelluksen vanhat mallivälimuistit poistetaan. Mallien tila ja koko näytetään, ja mallit voi poistaa ja ladata uudelleen (VR-20). Toteutus: `receipt-lab/src/models/model-store.ts`.
3. **CSP.** Vain receipt-labin CSP:hen lisätään `'wasm-unsafe-eval'` (script-src). Se sallii WebAssemblyn kääntämisen, mutta ei JavaScriptin evalia. `worker-src 'self'` sallii omat työsäikeet (tunnistus ja pdf.js). Muut sovellukset pysyvät ennallaan; testi tarkistaa tämän. Huom (katselmointi): WebAssembly käännetään vain työsäikeessä. CSP3:n mukaan sivun meta-CSP ei koske samasta alkuperästä ladattua työsäiettä, eikä GitHub Pages lähetä CSP-otsaketta, joten työsäikeillä ei käytännössä ole omaa CSP:tä. Ne lataavat vain omaa koodia omasta koonnista. `'wasm-unsafe-eval'` säilytetään varmuuden vuoksi, koska sillä ei ole haittaa, jos selain soveltaa sivun CSP:tä myös työsäikeeseen. Sen tarpeellisuus voidaan kokeilla iPhonella myöhemmin.
4. **Service worker.** receipt-labin service worker (versio 0.2.0) tallentaa sallittujen listan mukaan myös koonnin `.wasm`- ja `.mjs`-tiedostot: ONNX Runtimen WebAssemblyn (14,8 Mt) ja pdf.js:n workerin. Mallit eivät ole service workerin välimuistissa vaan sovelluksen omassa. Kuvia, PDF:iä ja `blob:`-osoitteita ei tallenneta (TS-03, testattu).
5. **Työsäie ajoa kohden.** Jokainen kuva tunnistetaan uudessa työsäikeessä (`receipt-lab/src/recognition/`), ja säie lopetetaan, kun ajo päättyy, epäonnistuu tai perutaan. Peruutus lopettaa säikeen heti. Syy on, että WebAssembly-muisti ei pienene ja esikäsittelyä ei voi keskeyttää kesken. ONNX Runtime ajetaan yhdellä säikeellä ilman välityssäiettä (GitHub Pages ei salli COOP/COEP-otsakkeita). WASM-tiedosto tulee omasta koonnista, ei CDN:stä. Kuva puretaan selaimessa (`createImageBitmap`), joka kääntää EXIF-suunnan itse, joten ydin ei käännä kuvaa toiseen kertaan. Yli 16 Mpx:n kuva pienennetään jo piirrettäessä iOS:n canvas-rajan alle.
6. **PDF (M5) selaimessa.** pdf.js:n moderni koonti ladataan vasta, kun PDF valitaan. Sen worker tulee omasta koonnista (päätös 0005:n avoin kohta).
7. **Diagnostiikka ilman kuittisisältöä.** Loki (`receipt-lab:log`, enintään 300 riviä) ja kaatumisen tunnistus (`receipt-lab:active-run`) tallentuvat localStorageen. Lokiin kirjataan vain kuitin tunniste, tiedostotyyppi ja -koko, ajat, muisti, rivimäärä ja virheteksti, ei tuotenimiä eikä hintoja. Jos sivu käynnistyy ajon ollessa kesken, edellinen ajo kirjataan kaatuneeksi.
8. **Ajojen tulokset säilyvät enintään 24 h.** Ajot ja niiden tunnistetut rivit (vain tiedot, ei kuvia) tallentuvat avaimeen `receipt-lab:runs`. Näin iOS:n muistinpuutteesta johtuva uudelleenlataus ei hävitä testisarjaa. Yli 24 tunnin ikäiset tiedot poistetaan seuraavalla käynnistyksellä samoin kuin keskeneräinen laskelma (VR-15, VR-18). Ajot voi tyhjentää painikkeesta.
9. **Ajokertojen numerointi ja vertailu.** Vain onnistuneet ajot kuluttavat kuitin ajokertanumeron, joten epäonnistunut tai peruttu ajo ei jätä aukkoa tuontiin. Jos sivu sulkeutuu ajon aikana, ajo kirjataan virheeksi. Kaatumisesta erotetaan tilanne, jossa sovellus oli ajon aikana taustalla. Päivityspainike on estetty ajon ajan.
10. **Vienti.** "Vie tulokset" tekee JSON-tiedoston (`receipt-lab-results`, versio 1) ja avaa iOS:n jakovalikon tai lataa tiedoston. Tietokoneella `npm run import-lab -- --file <vienti.json> --run <nimi>` purkaa sen ajoiksi `testdata/runs/<nimi>-<ajokerta>/`, ja `npm run bench` mittaa ne samoin kuin tietokoneen ajot. Tuonti ei korvaa olemassa olevaa ajoa.

## Vaihtoehdot

| Vaihtoehto | Hyödyt | Haitat |
| --- | --- | --- |
| Mallit omalta sivustolta (valittu) | Sama alkuperä, ei ulkoista palvelua, CSP pysyy tiukkana, versio lukittu | 12,9 Mt binääriä julkiseen repositorioon |
| Mallit Hugging Facesta ajossa | Repositorio pysyy pienenä | Ulkoinen alkuperä CSP:hen, saatavuus ja muutokset kolmannen osapuolen varassa |
| Yksi pysyvä työsäie | Mallit latautuvat kerran | WASM-muisti kasvaa ajojen välillä; peruutus ei vapauta muistia |
| Tulokset vain muistissa | Ei tallennusta lainkaan | Kaatuminen hävittää koko testisarjan |

## Perusteet

- Tietokoneella (päätös 0007): WASM-muisti 132 Mt ja tunnistus noin 2,5 s. iPhonen WebContent-prosessin muistiraja on ratkaiseva (B8), joten muistin vapautus ajojen välillä on tärkeämpää kuin mallin uudelleenkäynnistyksen aika (EV-06 mitataan ajassa `loadMs`).
- Mallien ja ajonaikaisten tiedostojen lisenssit (Apache-2.0, MIT) eivät maksa mitään. Ne edellyttävät lisenssitekstiä ja tekijätietoja, jotka ovat tiedostoissa `public/receipt-lab/THIRD-PARTY-NOTICES.txt` ja `models/pp-ocrv5-mobile/`.

**Myöhempi muutos (S0, 3.12.2026):** tunnistuskoodi siirrettiin yhteiseksi hakemistoon `shared/receipt-browser/` ja mallit hakemistoon `public/models/pp-ocrv5-mobile/`. Kukin sovellus tallentaa mallit omaan välimuistiinsa `<sovellus>-models-pp-ocrv5-mobile-2`. Lokin ja ajomerkinnän avaimet saavat sovelluksen etuliitteen (`appStorage`), joten Kuittitestin avaimet pysyivät ennallaan. Muuten päätös on voimassa.

## Seuraukset

- Ensimmäinen tunnistus lataa noin 13 Mt malleja ja 15 Mt WebAssemblya (pakattuna noin 4 Mt).
- Riski: 12 Mpx:n kuvan purku vie hetkellisesti noin 150 Mt WASM-muistin ja mallien lisäksi. Muisti voi loppua; kaatumisen tunnistus kirjaa sen. Mitataan V6:ssa.
- Työsäikeen jumiutumisvahti (120 s ilman viestiä) lopettaa ajon. Taustalla olo voi laukaista sen turhaan; tarkistetaan iPhonella.
- ONNX Runtimen WebAssemblyyn käännettyjen kirjastojen täydellinen ilmoitusliite (ThirdPartyNotices.txt) puuttuu vielä, koska sitä ei voitu hakea kehitysympäristöstä. Se lisätään ennen lopullista sovellusta.
- WebAssemblyn CSP, työsäie, pdf.js:n moduulityösäie ja jakovalikko on testattava iPhonella kotinäytön sovelluksena.
