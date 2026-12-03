# Kuittilaskuri – sovelluksen toteutussuunnitelma

Tila: **hyväksytty 3.12.2026**. Toteutetaan vaihe kerrallaan (S0–S6). Seuraavaan vaiheeseen siirrytään vain käyttäjän hyväksynnällä.

Vaatimukset: [REQUIREMENTS.md](REQUIREMENTS.md) · Prototyypin tulos: [päätös 0011](decisions/0011-v8-prototype-result.md) · Prototyypin suunnitelma: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) · Tilanne: [../PROGRESS.md](../PROGRESS.md)

---

## C1 Tavoite ja lähtökohta

Tehdään varsinainen kuittilaskuri vaatimusten VR-01–VR-20 mukaan. Käyttö etenee neljässä vaiheessa:

1. Kuitti sisään.
2. Tunnistettu luonnos tarkistetaan ja korjataan.
3. Rivien jakotavat valitaan.
4. Kaverin maksettava summa luetaan.

Päätöksen 0011 mukaan tunnistus tehdään paikallisesti, ja sen tulos on aina **luonnos**. Sovelluksen tärkein tehtävä on tehdä tarkistuksesta nopeaa:

- Epävarmat rivit ja summien erotus näkyvät ensimmäisenä.
- Korjaus vaatii mahdollisimman vähän napautuksia.

Valmiina prototyypistä (testattu tietokoneella ja iPhonella):

| Osa | Sijainti | Käyttö sovelluksessa |
| --- | --- | --- |
| Laskentaydin A5 (kokonaisluvut, tarkka murtoluku, yksi pyöristys) | `shared/receipt-core/calc/` | Sellaisenaan |
| Jäsennin, tarkistukset ja rivimerkinnät | `shared/receipt-core/{parser,validate,layout}/` | Sellaisenaan |
| M1 PaddleOCR (kuvat ja kuvakaappaukset) ja esikäsittelyn oletukset (päätös 0007) | `shared/receipt-core/{engines,preprocess}/` | Sellaisenaan |
| M5 PDF-tekstikerros | `shared/receipt-core/engines/pdf-text.ts`, `shared/receipt-browser/recognition/pdf.ts` | Siirretty yhteiseksi S0:ssa (C3) |
| Työsäie, keskeytys, edistyminen, jumivahti | `shared/receipt-browser/recognition/` | Siirretty yhteiseksi S0:ssa (C3) |
| Mallivarasto (lataus, SHA-256, poisto, tila) | `shared/receipt-browser/models/` | Siirretty yhteiseksi S0:ssa (C3) |
| Loki ja kaatumisen tunnistus | `shared/receipt-browser/diagnostics/log.ts` | Siirretty yhteiseksi S0:ssa (C3) |
| PWA-pohja (manifest, service worker, CSP, päivitys) | `public/<sovellus>/`, `shared/pwa/` | Kopioidaan (`docs/DEVELOPMENT.md`, "Uuden sovelluksen lisääminen") |

Lopullisesta sovelluksesta jätetään pois M2 Tesseract, M4 Live Text, mittaustyökalun vientiominaisuudet ja hylätyt esikäsittelyvalinnat.

## C2 Sovellus portaalissa

- **Hakemisto ja tunniste:** `receipt-calculator`, osoite `/pwa-apps/receipt-calculator/` (PR-02:n esimerkki). Kotinäytön nimi "Kuittilaskuri".
- **Avaimet:** oma manifest, `id`, service worker, kuvakkeet ja CSP. Välimuistit `receipt-calculator-…` ja tallennusavaimet `receipt-calculator:…` (TS-04).
- **CSP:** sama kuin Kuittitestissä (`'wasm-unsafe-eval'`, `connect-src 'self'`). Lisäksi `img-src 'self' blob:`, jotta muistissa oleva kuitin kuva voidaan näyttää (C9 kohta 5). Ulkoisia osoitteita ei ole.
- **Kuittitesti (`receipt-lab`)** jää kehitystyökaluksi mittauksia varten. Se käyttää samaa yhteistä tunnistuskoodia, joten uudet kuitit voidaan mitata samalla tunnistuksella kuin sovelluksessa.

## C3 Arkkitehtuuri

```text
shared/receipt-core/        Ennallaan: laskenta, jäsennin, tarkistukset, moottorit (selain + Node)
shared/receipt-browser/     UUSI: selainpuolen tunnistus, siirretty receipt-labista
  recognition/              työsäie, asiakas, PDF, protokolla (yksi malli muistissa, keskeytys, vahti)
  models/                   mallivarasto, parametrina sovelluksen välimuistin etuliite (TS-04)
  diagnostics/              loki ja kaatumisen tunnistus, parametrina sovelluksen avainetuliite
receipt-calculator/         UUSI sovellus
  main.ts                   käynnistys ja näkymien vaihto
  src/state/                laskelman tila: rivit, korjaukset, jakovalinnat, kumoaminen (puhtaat funktiot)
  src/storage/              keskeneräinen laskelma 24 h (VR-15–VR-18)
  src/views/                näkymät: syöttö, tarkistus, jako ja tulos, asetukset
public/receipt-calculator/  manifest, sw.js, kuvakkeet
public/models/pp-ocrv5-mobile/  mallit siirretään yhteiseen paikkaan; molemmat sovellukset hakevat ne täältä omiin välimuisteihinsa
```

- **Tila on puhdas tietorakenne,** ja sitä muutetaan puhtailla funktioilla, jotka testataan Vitestillä. Näkymät vain piirtävät tilan ja välittävät käyttäjän toiminnot.
- **Laskenta tehdään aina laskentaytimellä** tilasta johdettuna. Sovellus ei tallenna eikä laske summia muuten (A5).
- **Ei UI-kehystä.** TypeScript ja pieni oma piirtoapu, jossa teksti asetetaan aina `textContent`-tyyppisesti (TS-02). Perustelu: näkymiä on neljä, uusi riippuvuus lisäisi ylläpitoa (EV-10), ja prototyypin käyttöliittymä toimi samalla tavalla. Jos näkymien koodi alkaa monimutkaistua, Preactin (noin 4 kt) käyttöönotosta kysytään lupa erikseen.
- **Rivin tila:** prototyypin `DraftRow` sekä seuraavat lisätiedot:
  - jakovalinta (`full`/`half`/`none`, oletus `full`)
  - tieto käsin tehdystä korjauksesta tai lisäyksestä
  - pysyvä tunniste kumoamista ja animointia varten.

  Ryhmäalennukset ja koko ostoksen alennus pidetään tilassa omina kenttinään, kuten jäsentimen tuloksessa.
- **Hinnat ja summat:** "Hintoja ei koskaan muuteta automaattisesti". Kun käyttäjä muuttaa määrää tai yksikköhintaa, rivin summa ei muutu itsestään. Sovellus näyttää ristiriidan merkintänä, kuten tunnistuksessakin. Summien erotus lasketaan aina uudelleen.

## C4 Näkymät ja käyttö

| Näkymä | Sisältö | Vaatimukset |
| --- | --- | --- |
| **Syöttö** | Yksi painike "Kuvaa tai valitse kuitti": iOS tarjoaa kameran, kuvakirjaston ja Tiedostot (myös PDF). Vihje: sähköinen kuitti tai kuvakaappaus on tarkin. Jos tallessa on laskelma, "Jatka edellistä". | VR-01, VR-02, VR-15 |
| **Tunnistus** | Edistyminen vaiheittain ja Keskeytä. Virheen sattuessa Yritä uudelleen tai Vaihda kuva. Ensimmäisellä kerralla mallien lataus näytetään erikseen (13 Mt). | VR-04, VR-05, VR-19, EV-06 |
| **Tarkistus** | Ylimpänä yhteenveto: kuitin loppusumma, rivien summa ja erotus. Epävarmat rivit merkitään, niiden määrä näkyy otsikon vieressä ja syy rivin muokkauksessa (C9 kohta 6). Rivin napautus avaa muokkauksen (nimi, määrä tai paino, yksikköhinta, summa, alennus, pantti). Rivin voi poistaa (kumottavissa) ja lisätä. Koko ostoksen alennus ja ryhmäalennukset näkyvät omina riveinään ja ovat muokattavissa. "Rajaa kuva käsin", jos tunnistus epäonnistui. | VR-03, VR-06–VR-08 |
| **Jako ja tulos** | Jokaisella rivillä valinta Kokonaan / Puoliksi / Poista (oletus Kokonaan). Pikatoiminnot ⋯-valikossa: Kaikki kokonaan (palauttaa valinnat), Kaikki puoliksi, Tyhjennä laskelma (C9 kohdat 7–8). Poiston tai puolituksen perii napauttamalla painiketta uudelleen; pikatoiminnon jälkeen Kumoa-ilmoitus (C9 kohta 6). Alareunassa kiinteästi **Kaveri maksaa X €** (suurin teksti) sekä kuitin summa ja oma osuus. Negatiivinen osuus muodossa "Maksat kaverille X €". | VR-09–VR-14 |
| **Asetukset** (pieni) | Mallien koko, mallien poisto ja uudelleenlataus, versio ja päivitys, loki vianetsintään | VR-20 |

Tarkistus sekä jako ja tulos voivat olla sama vieritettävä näkymä, jossa on kaksi välilehteä tai osiota. Ratkaistaan S3:ssa iPhonella kokeillen.

Ulkoasu (A3): iOS-henkinen, järjestelmän fontti, tumma ja vaalea tila järjestelmän mukaan, kevyet siirtymät (`prefers-reduced-motion` huomioidaan). Painikkeiden kosketusalueet ovat vähintään 44 pt.

## C5 Tallennus ja tietosuoja

- Keskeneräinen laskelma tallennetaan avaimeen `receipt-calculator:calculation`: rivit, korjaukset, valinnat ja kuitin lukuaika. Ei kuvaa, PDF:ää eikä tunnistuksen raakatekstiä (VR-16, TS-03).
- Tallennus tehdään jokaisen muutoksen jälkeen. Avattaessa laskelma, jonka kuitti luettiin yli 24 tuntia sitten, poistetaan eikä sitä palauteta (VR-15, VR-18; käyttäjän päätös 3.12.2026: aika lasketaan kuitin lukemisesta, ei viimeisestä muutoksesta). Uusi kuitti korvaa edellisen, ja Tyhjennä poistaa tallennuksen (VR-17).
- Loki ei sisällä kuitin sisältöä (vain vaiheet, ajat, muisti ja virhekoodit), kuten prototyypissä.
- Kuva tai PDF pidetään muistissa niin kauan kuin sovellus on auki, jotta sen voi katsoa tarkistuksen aikana ("Näytä kuitti", C9 kohta 5). Sitä ei tallenneta (TS-03), joten se katoaa, kun sovellus suljetaan tai iOS sulkee sen; laskelma jatkuu silloin ilman kuvaa. Uusi kuitti korvaa sen.

## C6 Vaiheet

Jokaisen vaiheen lopussa:
- testit, tyyppitarkistus ja koonti
- code-reviewer
- PROGRESS.md
- käyttäjän hyväksyntä.

Merkinnät **T** (testattu tietokoneella) ja **i** (testattu iPhonella kotinäytöltä) erotellaan.

1. **S0 Pohja ja yhteinen tunnistus**
   - `receipt-calculator`: manifest, service worker, kuvakkeet, CSP ja linkki portaalissa.
   - Selainpuolen tunnistus siirretään hakemistoon `shared/receipt-browser/` ja mallit hakemistoon `public/models/`. Kuittitesti käyttää siirrettyä koodia.
   - Valmis, kun Kuittilaskuri asentuu kotinäytölle erikseen ja Kuittitesti toimii ennallaan (yksi tarkistusajo iPhonella).
2. **S1 Laskelman tila ja tallennus**
   - Tilan tietorakenne ja puhtaat muutosfunktiot: luonnoksesta tilaksi, rivin muokkaus, poisto, lisäys, jakovalinnat, pikatoiminnot ja kumoaminen.
   - Tila kytketään laskentaytimeen. Lisäksi 24 tunnin tallennus.
   - Valmis, kun yksikkö- ja ominaisuustestit kattavat VR-09–VR-18:n säännöt, A5:n esimerkit läpäistään tilan kautta ja "Palauta valinnat" säilyttää korjaukset (VR-11).
3. **S2 Syöttö ja tunnistus**
   - Tiedoston valinta (kamera, kuva, PDF), tunnistus työsäikeessä, edistyminen, keskeytys, uudelleenyritys ja kuvan vaihto.
   - Mallien lataus ja virhetilanteet. Kaatumisen tunnistus.
   - Valmis, kun kuva ja PDF tunnistuvat iPhonella kotinäytöltä ja keskeytys sekä uudelleenyritys toimivat.
4. **S3 Tarkistus ja korjaus**
   - Rivilista merkintöineen, summien erotus, muokkaus, poisto, lisäys sekä alennusten ja pantin muokkaus.
   - Valmis, kun kehitysjoukon kuitti korjautuu sovelluksessa oikeaksi ja erotus nollautuu.
5. **S4 Jako ja tulos**
   - Jakovalinnat, pikatoiminnot, kumoaminen ja tulosalue.
   - Valmis, kun A5:n esimerkit voi toistaa käsin syötettyinä ja tulos vastaa laskentaytimen testejä.
6. **S5 Käsin rajaus**
   - Kuvan neljä kulmaa säädettävinä, perspektiivin oikaisu ja uusi tunnistus (VR-03).
   - Valmis, kun vinossa kuvattu kuitti voidaan rajata ja tunnistaa uudelleen iPhonella.
7. **S6 Viimeistely ja hyväksyntä**
   - Ulkoasu, animaatiot ja saavutettavuus.
   - Liitteen tarkistuslista (prototyypin suunnitelma).
   - README:n ohjeet: käyttö, testaus iPhonella ja päivitys.
   - Lopputesti iPhonella: vähintään 10 kuittia koko polku läpi ilman kaatumisia (EV-04). Mukaan PDF, kuvakaappaus ja valokuvia.
   - Valmis, kun käyttäjä hyväksyy sovelluksen käyttöön.

Vaiheiden S3 ja S4 järjestystä voi vaihtaa. S5:n voi myös siirtää käyttöönoton jälkeen, jos rajausta ei käytännössä tarvita.

## C7 Testaus

- **Laskenta ja tila:** Vitest-esimerkki- ja ominaisuustestit (A5:n pakolliset ominaisuudet tilan kautta).
- **Tallennus:** 24 tunnin rajat ja vanhan laskelman poisto (vale-kello).
- **Näkymät:** piirtofunktioiden testit DOM-ympäristössä vain, jos se ei vaadi uutta riippuvuutta. Muuten iPhonella tarkistuslistalla.
- **PWA:** nykyiset rakennetestit laajenevat automaattisesti uuteen sovellukseen (CSP, manifest, tunnisteiden eristys).
- **Tunnistuksen tarkkuus:** ei uusia hyväksymisrajoja (EV-01 ja EV-02 ovat tavoitteita). Kuittitestillä ja mittaustyökalulla seurataan, ettei tarkkuus heikkene.
- **iPhone:** jokaisen vaiheen lopussa lyhyt tarkistus kotinäytöltä. Laaja ajo vain S6:ssa.

## C8 Riskit

| Riski | Hallinta |
| --- | --- |
| Valokuvien korjaaminen on työlästä (noin 8 korjausta kuittia kohden) | Epävarmat rivit ensin, nopea muokkaus, poisto pyyhkäisyllä tai painikkeella, sähköisen kuitin suositus. Tarkkuutta parannetaan myöhemmin uusilla kuiteilla. |
| iOS sulkee sovelluksen kesken käytön | Tallennus jokaisen muutoksen jälkeen (VR-15) |
| Koodin siirto rikkoo Kuittitestin | S0:ssa siirto ilman toiminnallisia muutoksia, testit ja iPhone-tarkistus |
| Mallien siirto uuteen polkuun lataa ne uudelleen | Kertaluonteinen 13 Mt lataus, ja vanha välimuisti poistetaan |
| Käyttöliittymäkoodi monimutkaistuu ilman kehystä | Tila erillään näkymistä. Tarvittaessa Preact käyttäjän luvalla. |

## C9 Käyttäjän päätökset (3.12.2026)

1. Hakemisto `receipt-calculator`, kotinäytön nimi "Kuittilaskuri".
2. Käyttöliittymä ilman kehystä. Preact vain käyttäjän luvalla, jos koodi monimutkaistuu.
3. Koko ostoksen alennus ja ryhmäalennukset ovat muokattavissa (VR-06 laajennettu).
4. Kuittitesti jää portaaliin kehitystyökaluksi.
5. Luettua kuittia voi katsoa sovelluksessa ("Näytä kuitti"); kuva tai PDF on muistissa vain sovelluksen ollessa auki, ei tallennusta (C5 muutettu S3:n iPhone-palautteesta, 3.12.2026).
6. Vähemmän tekstiä tarkistusnäkymään (S6:n iPhone-palaute, 3.12.2026). Riveillä ei ole tarkistusperustetta: oranssi merkki riittää, lukumäärä näkyy otsikon vieressä ja syy rivin muokkauksessa. Yläreunan painikkeet "Tarkista seuraava", "Kumoa" ja "Näytä kuitti" poistettiin. Kuitti avautuu rivien alle, jotta rivejä voi verrata siihen. Jakopainikkeen uusi napautus perii valinnan (VR-12), joten siitä ei näytetä ilmoitusta. Kumoa-ilmoitus jäi vain rivin poistoon ja pikatoimintoihin, koska ne muuttavat kerralla enemmän.
7. Tarkistusnäkymän jatkopalaute (3.12.2026). Alareunan "Alkuun" korvattiin vasemman yläkulman ‹-painikkeella. Jako-osio poistettiin: pikatoiminnot (VR-10) ovat oikean yläkulman ⋯-valikossa ilman selitystekstiä. Erotus-rivi näkyy vain, kun summat eroavat; kun ne täsmäävät, loppusumman perässä on ✓.
8. ⋯-valikko on pieni ponnahduslista painikkeen alla, ja jokaisella rivillä on ikoni ja lyhyt teksti. "Palauta valinnat" yhdistettiin "Kaikki kokonaan" -toimintoon, koska ne tekivät saman (VR-10 ja VR-11 muutettu, 3.12.2026).
