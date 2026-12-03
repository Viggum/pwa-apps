# Kuittilaskuri – tunnistusprototyypin toteutussuunnitelma

Tila: **hyväksytty 2.12.2026**. Toteutetaan vaihe kerrallaan (V0–V8); seuraavaan vaiheeseen siirrytään vain käyttäjän hyväksynnällä.

Vaatimukset: [REQUIREMENTS.md](REQUIREMENTS.md) (tunnisteet VR, TV, EV, PR, TS) · Tilanne: [../PROGRESS.md](../PROGRESS.md)

---

## B1 Prototyypin tavoite

Prototyyppi vastaa yhteen kysymykseen: **täyttääkö jokin paikallinen tunnistusmenetelmä kriteerit B7 iPhone 11 Pro Maxilla kotinäytön PWA:na?**

Tuotokset:

- toimiva repositoriopohja, portaali ja kaksi asennettavaa testisovellusta (A8:n rakenne todennetaan heti alussa)
- uudelleenkäytettävä tunnistusydin: esikäsittely, tunnistusmoottorit, rivien muodostus, jäsennin ja tarkistukset
- laskentaydin A5:n testeineen (pieni, mutta lopullisen sovelluksen kriittisin osa)
- testiaineisto oikeine vastauksineen ja tietokoneella ajettava mittaustyökalu
- iPhonella ajettava testisovellus `receipt-lab`
- tulosraportti ja päätösehdotus

Lopullisen sovelluksen käyttöliittymää ei tehdä. Testisovelluksen ulkoasu saa olla pelkistetty.

Prototyyppi testataan sekä tietokoneella että GitHub Pagesissa julkaistuna ja iPhonen kotinäytöltä avattuna PWA:na. Pelkkä tietokoneella toimiminen ei todista iOS-yhteensopivuutta.

## B2 Vertailtavat menetelmät

Pääehdokas on PaddleOCR yhdistettynä omaan yleiseen jäsentimeen. Muut menetelmät ovat vertailukohtia tai rajattuja kokeiluja.

| Tunnus | Menetelmä | Rooli | Tuottaa | Suurin riski |
| --- | --- | --- | --- | --- |
| M1 | [PaddleOCR PP-OCRv5](https://www.paddleocr.ai/latest/en/version3.x/algorithm/PP-OCRv5/PP-OCRv5_multi_languages.html) (tekstin paikannusmalli + `latin_PP-OCRv5_mobile_rec`, suomi tuettu) ONNX Runtime Webillä | Pääehdokas | Tekstilaatikot, sijainnit, luottamusarvot | Haalistunut lämpöpaperi, pitkät kuitit |
| M2 | Tesseract.js, suomi + englanti | Vertailukohta | Rivit, sanat, sijainnit, luottamusarvot | Heikompi kuittien fonteilla ja sarakkeilla |
| M3 | Selaimen kuva–kielimalli WebGPU:lla, esim. [Florence-2](https://huggingface.co/posts/Xenova/581079116072653) tai [Granite-Docling 258M](https://huggingface.co/onnx-community/granite-docling-258M-ONNX/blob/main/README.md) | Rajattu kokeilu | Tekstiä tai rakenteista dokumenttia | Muistiraja ja sivun uudelleenkäynnistys, satojen Mt:n lataus |
| M4 | Applen Live Text: käyttäjä kopioi kuitin tekstin Kuvat-sovelluksesta ja liittää sen | Halpa kokeilu | Pelkkää tekstiä ilman sijainteja | Lisävaihe käyttäjälle, rivijärjestys epävarma |
| M5 | PDF:n tekstikerros pdf.js:llä | Oma reitti PDF-kuiteille | Tekstilaatikot ja sijainnit ilman kuvantunnistusta | Skannatut PDF:t vaativat M1:n |

Selainkirjastovaihtoehtoja M1:lle: virallinen PaddleOCR.js (`@paddleocr/paddleocr-js`) ja yhteisön [ppu-paddle-ocr](https://github.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr). Valinta tehdään V4:ssä mittausten perusteella; ppu-paddle-ocr:n ilmoittama kuittitarkkuus on tekijän oma luku, ei riippumaton.

**Huomio M3:sta.** Applen kehittäjäfoorumilla raportoidaan iPhonen selainprosessille noin [2 Gt:n muistiraja](https://developer.apple.com/forums/thread/823061). Eräässä [julkaistussa testissä](https://hackernews-dynamic.seasondane.workers.dev/news/48624985) juuri iPhone 11 Pro Max ilmoitti tukevansa WebGPU:ta, mutta sivu käynnistyi uudelleen kesken pienen kielimallin ajon. Siksi M3 aloitetaan muistikokeella, ja se lopetetaan heti, jos laite ei kestä sitä (vaihe V7).

## B3 Prototyypin arkkitehtuuri ja teknologiat

Kaikki tunnistusmenetelmät tuottavat saman välimuodon, tekstilaatikot sijainteineen. Siksi jäsennin, tarkistukset ja laskenta ovat yhteisiä, ja menetelmän voi vaihtaa koskematta niihin (TV-12). Sama ydinkoodi ajetaan sekä tietokoneella (mittaustyökalu) että iPhonella (testisovellus).

```mermaid
flowchart TD
    photo["Valokuva<br/><small>kamera tai kuvakirjasto</small>"]
    pdf["PDF-tiedosto<br/><small>sähköinen kuitti</small>"]
    paste["Liitetty teksti<br/><small>M4 Live Text, ei sijainteja</small>"]

    pre["Esikäsittely<br/><small>suoristus, rajaus, kontrasti</small>"]
    pdftext["PDF-tekstikerros (M5)<br/><small>skannattu PDF esikäsittelyyn</small>"]
    engine["Tunnistusmoottori<br/><small>M1 PaddleOCR (pääehdokas)<br/>M2 Tesseract, M3 kuva–kielimalli</small>"]

    boxes["<b>Yhteinen välimuoto: tekstilaatikot</b><br/><small>teksti, sijainti kuvassa, varmuus 0–1</small>"]

    subgraph core["Yhteinen ydin (shared/receipt-core)"]
        rows["Rivien muodostus<br/><small>pystysijainti, hintasarake</small>"]
        parser["Yleinen jäsennin<br/><small>avainsanat ja ketjuprofiilit datana</small>"]
        checks["Tarkistukset ja varmuus<br/><small>epävarmat rivit, summien erotus</small>"]
        calc["Laskentaydin<br/><small>kokonaisluvut, yksi pyöristys lopussa</small>"]
        rows --> parser --> checks -- kuittiluonnos --> calc
    end

    cloud["Pilvi (B9)<br/><small>vain varalla</small>"]
    result["Kaverin osuus ja oma osuus"]

    photo --> pre --> engine --> boxes
    pdf --> pdftext --> boxes
    pdftext -. skannattu PDF .-> pre
    paste --> boxes
    boxes --> rows
    cloud -. kuittiluonnos .-> checks
    calc --> result

    style boxes stroke-width:2px
    style cloud stroke-dasharray: 5 5
```

Valokuva kulkee esikäsittelyn ja tunnistusmoottorin kautta, PDF:n tekstikerros ja liitetty teksti ohittavat ne, ja pilvi liittyisi vasta tarkistuksiin.

### Teknologiat

| Osa | Valinta | Peruste |
| --- | --- | --- |
| Kieli ja koonti | TypeScript, Vite (monisivuinen koonti) | Yksi työkalu portaalille ja kaikille sovelluksille; toimii hyvin VS Codessa |
| Käyttöliittymä (testisovellus) | Pelkkä TypeScript ja CSS | Ei kehystä prototyyppiin; lopullisen sovelluksen kehys päätetään myöhemmin |
| Tunnistus | onnxruntime-web (M1), tesseract.js (M2), Transformers.js (M3), pdfjs-dist (M5) | Kaikki toimivat selaimessa ja Nodessa |
| Taustalaskenta | Web Worker | Käyttöliittymä pysyy reagoivana; keskeytys lopettaa työsäikeen välittömästi |
| Testit | Vitest, fast-check (ominaisuustestit) | Laskennan ja jäsentimen yksikkötestit sekä satunnaistetut testit |
| Julkaisu | GitHub Actions → GitHub Pages | Push päähaaraan julkaisee automaattisesti |

### Repositorion rakenne

```text
pwa-apps/                     (repositorio, julkaistaan osoitteeseen /pwa-apps/)
  portal/                     sovellusportaali (/pwa-apps/)
  receipt-lab/                tunnistuksen testisovellus (/pwa-apps/receipt-lab/)
  counter/                    pieni testisovellus PWA-eristämisen todentamiseen
  shared/receipt-core/        esikäsittely, moottorit, rivit, jäsennin, tarkistukset, laskenta
  tools/bench/                tietokoneella ajettava mittaustyökalu
  testdata/                   oikeat kuitit ja vastaukset (versionhallinnan ulkopuolella)
  docs/                       ohjeet ja päätösdokumentit
```

### Keskeiset tietorakenteet

| Rakenne | Sisältö |
| --- | --- |
| Tekstilaatikko (`TextBox`) | teksti, nelikulmio kuvassa, luottamusarvo 0–1, lähde (M1–M5) |
| Tunnistusmoottori (`OcrEngine`) | lataa mallin (edistyminen, keskeytys), tunnistaa kuvan tekstilaatikoiksi, vapauttaa muistin |
| Kuittiluonnos (`ReceiptDraft`) | ketju (jos tunnistettu), rivit, usean rivin yhteiset alennukset (`GroupDiscount`), koko ostoksen alennus, loppusumma, varoitukset |
| Rivi (`ReceiptRow`) | tyyppi, nimi, määrä ja yksikkö, yksikköhinta, rivin summa sentteinä, alennus, pantti, varmuus, liput, lähdelaatikot |

Englanninkieliset nimet ovat ehdotuksia koodin nimeämiseen. Pilvivaihtoehto (B9) liitettäisiin samaan kohtaan toisella tasolla: se palauttaisi suoraan kuittiluonnoksen tekstilaatikoiden sijaan.

**iPhonen testaus ilman Macia.** Safarin etävianetsintä vaatii Macin, joten testisovellukseen tehdään oma lokinäkymä ja kaatumisen tunnistus. Ajon alkaessa tallennetaan merkki, ja jos sovellus käynnistyy merkin ollessa yhä voimassa, edellinen ajo kaatui. Tulokset voi viedä JSON-tiedostona tietokoneelle vertailtaviksi.

**Mallien välimuisti.** Mallit tallennetaan omaan, sovelluksen nimellä alkavaan välimuistiin. Testisovellus näyttää mallien viemän tilan, osaa poistaa mallit ja ladata puuttuvat uudelleen (VR-19, VR-20). Kuittikuvia välimuistiin ei koskaan tallenneta.

## B4 Esikäsittely ja yleinen kuittijäsennin

Esikäsittely ja jäsennys tehdään ilman raskaita kuvankäsittelykirjastoja ja ilman ketjukohtaista koodia. Ketjukohtaiset säännöt lisätään datana vasta, kun testiaineisto osoittaa yleisen säännön riittämättömäksi.

### Esikäsittely

Jokainen vaihe on kytkettävissä päälle ja pois vertailua varten.

1. Kuvan asento EXIF-tiedon mukaan ja pienennys mitattavaan kokoon (vertaillaan esim. pidemmän sivun 1600, 2400 ja 3200 px).
2. Harmaasävy ja kontrastin venytys; kynnystys (mustavalkoistus) vain vertailuvarianttina.
3. Suoristus: ensimmäisen tunnistuskierroksen tekstilaatikoista lasketaan kallistuskulma, ja kuva kierretään.
4. Automaattinen rajaus tekstilaatikoiden yhteisen alueen mukaan. Kuitin reunoja ei tarvitse etsiä, koska teksti itse kertoo, missä kuitti on.
5. Pitkät kuitit: kuva jaetaan limittäisiin vaakasuikaleisiin, ja päällekkäiset laatikot yhdistetään.

### Rivien muodostus

1. Tekstilaatikot ryhmitellään riveiksi pystysijainnin mukaan; toleranssina käytetään laatikoiden mediaanikorkeutta.
2. Hintasarake tunnistetaan oikeaan reunaan tasattujen hintamuotoisten lukujen sijainnista.
3. Numeroyhteydessä korjataan tyypilliset tunnistusvirheet (esim. O → 0, l → 1) vain hintakentissä, ja korjaus merkitään riville.

### Yleinen jäsennin

1. Kuitti jaetaan alueisiin: yläosa, tuoterivit, summarivit, maksutavat ja alaosa. Tuotealue päättyy YHTEENSÄ-tyyppiseen riviin.
2. Rivit luokitellaan suomenkielisen avainsanaluettelon ja hintamuotojen perusteella: tuote, määrä- tai painorivi, alennus, pantti, pullonpalautus, koko ostoksen alennus, summa, maksutapa, ohitettava.
3. Lisärivit liitetään tuotteeseen: määrä-, paino-, alennus- ja panttirivi edelliseen tuotteeseen, ellei rivin sijainti osoita muuta.
4. Avainsanat ja hintamuodot ovat JSON-tiedostossa. Ketjuprofiili voi täydentää niitä, mutta ei korvaa yleistä logiikkaa.

### Tarkistukset ja varmuus

Rivi merkitään epävarmaksi, jos:

- tunnistuksen luottamusarvo alittaa kynnyksen
- määrä × yksikköhinta ei täsmää rivin summaan
- nimeltä puuttuu hinta tai hinnalta nimi
- alennus tai pantti ei löydä tuotetta
- hintaan tehtiin numerokorjaus.

Lisäksi rivien summaa verrataan loppusummaan (TV-08). Kynnysarvot kalibroidaan testiaineistolla siten, että mahdollisimman moni virheellinen rivi tulee merkityksi.

## B5 Testiaineisto ja mittaaminen

Tarkkuus mitataan rivi ja kenttä kerrallaan käsin tarkistettuja oikeita vastauksia vasten, ei pelkällä loppusummalla. Testiaineisto jaetaan kehitys- ja testijoukkoon, jotta jäsennintä ei viritetä vain niihin kuitteihin, joilla se arvioidaan.

### Aineisto

- Aloitus 12–16 kuittia: 3–4 kustakin ketjusta (Prisma, Lidl, K-Citymarket, K-Market), mahdollisuuksien mukaan myös sähköinen PDF-kuitti.
- Mukaan tarkoituksella hankalia: haalistunut, pitkä, rypistynyt, paljon alennuksia, pantteja, punnittavia ja monikappaleostoja.
- Noin kaksi kolmasosaa kehitysjoukkoon ja kolmasosa testijoukkoon. Testijoukkoa ei käytetä sääntöjen kehittämiseen.
- Kuitit ja vastaukset ovat kansiossa `testdata/`, joka on rajattu versionhallinnan ulkopuolelle (TS-06).
- Aineistoa laajennetaan tarpeen mukaan kehityksen aikana.

### Oikeat vastaukset

Jokaisesta kuitista tehdään JSON-tiedosto: ketju, rivit (tyyppi, nimi kuten kuittiin tulostettu, määrä ja yksikkö, yksikköhinta, summa, alennus, pantti), koko ostoksen alennus ja loppusumma. Claude Code luonnostelee tiedoston kuvasta, ja käyttäjä tarkistaa ja merkitsee sen tarkistetuksi. Vain tarkistettuja vastauksia käytetään mittauksissa.

### Mittarit

| Mittari | Määritelmä | Tavoite |
| --- | --- | --- |
| Kuitit 0–1 korjauksella | Korjaukseksi lasketaan yhden kentän muutos, puuttuvan rivin lisäys tai ylimääräisen rivin poisto | ≥ 90 % |
| Rivitarkkuus | Rivi on oikein, kun kaikki sen kentät ovat oikein; nimi verrataan vakioidussa muodossa | ≥ 95 % |
| Kenttätarkkuus | Nimi, määrä, hinta, alennus ja pantti erikseen | Seurataan |
| Merkintöjen kattavuus | Kuinka suuri osa virheellisistä riveistä oli merkitty epävarmaksi | Ehdotus ≥ 90 % |
| Väärät hälytykset | Kuinka suuri osa merkityistä riveistä oli oikein | Seurataan |
| Loppusumman täsmäys | Rivien summa = kuitin loppusumma | Seurataan |
| Ajat iPhonella | Mallin ensilataus ja tunnistus erikseen, kylmä ja lämmin ajo | Tunnistus ≤ 10 s (tavoite) |
| Vakaus iPhonella | Kaatumiset ja uudelleenkäynnistykset | 0 |

**Pienen aineiston tulkinta.** Tulokset raportoidaan aina lukumäärinä (esim. 11/12 kuittia) ja 95 %:n luottamusvälillä. Esimerkiksi 12 kuitin aineistolla täydellinenkään tulos ei vielä todista 90 %:n tasoa, joten päätös on alustava, ja aineistoa kasvatetaan ennen lopullista valintaa.

## B6 Toteutusvaiheet

Vaiheet etenevät riskijärjestyksessä: ensin todennetaan, että PWA-rakenne toimii iPhonella, sitten jäsennin puhtaalla tekstillä ja vasta sitten kuvantunnistus. Jokainen vaihe päättyy tarkistettavaan lopputulokseen. Seuraavaan vaiheeseen siirrytään vasta käyttäjän hyväksynnällä.

```mermaid
flowchart LR
    V0["V0 Pohja ja<br/>PWA-eristäminen"] --> V1["V1 Laskentaydin"] --> V2["V2 Testiaineisto ja<br/>mittaustyökalu"] --> V3["V3 Jäsennin puhtaalla<br/>tekstillä (M5, M4)"] --> V4["V4 Kuvantunnistus<br/>tietokoneella (M1, M2)"] --> V5["V5 Esikäsittely-<br/>kokeet"] --> V6["V6 Testisovellus<br/>iPhonella"] --> V7["V7 Kuva–kielimalli (M3)<br/>rajattu kokeilu"] --> V8{"V8 Tulosraportti<br/>ja päätös"}
    V8 -- kriteerit täyttyvät --> L["Paikallinen ratkaisu"]
    V8 -- ei täyty --> C["Varasuunnitelma B9:<br/>tarkistukset ennen käyttöä"]
```

1. **V0 Pohja ja PWA-eristäminen.** Repositorio `pwa-apps`, Vite-monisivukoonti, portaali, `receipt-lab`- ja `counter`-pohjat omine manifesteineen ja service workereineen, CSP, GitHub Actions -julkaisu, README-ohjeet. GitHub Pagesin rajat tarkistetaan.
    - Valmis, kun: molemmat sovellukset asentuvat iPhonen kotinäytölle erikseen, ja toisen päivitys ei muuta toista.
2. **V1 Laskentaydin.** A5:n säännöt puhtaina funktioina kokonaisluvuilla, esimerkkitestit ja ominaisuustestit (myös negatiiviset summat ja koko ostoksen alennus).
    - Valmis, kun: kaikki testit menevät läpi.
3. **V2 Testiaineisto ja mittaustyökalu.** 12–16 kuittia, oikeiden vastausten JSON-muoto, luonnokset ja käyttäjän tarkistus, mittaustyökalu, joka tuottaa B5:n mittarit raporttina.
    - Valmis, kun: vähintään 12 tarkistettua kuittia ja raportti toimii.
4. **V3 Jäsennin puhtaalla tekstillä (M5 ja M4).** PDF-tekstikerros pdf.js:llä, rivien muodostus, yleinen jäsennin ja tarkistukset. Samalla kokeillaan Live Text -liitettyä tekstiä. Näin jäsentimen laatu erotetaan kuvantunnistuksen laadusta.
    - Valmis, kun: PDF-kuiteissa rivitarkkuus ≥ 95 % kehitysjoukossa.
5. **V4 Kuvantunnistus tietokoneella (M1 ja M2).** PaddleOCR ja Tesseract mittaustyökaluun, samoilla kuvilla.
    - Valmis, kun: molempien mittarit ovat raportissa, ja parempi valitaan iPhone-testeihin.
6. **V5 Esikäsittelykokeet.** B4:n vaihtoehdot (koko, kontrasti, kynnystys, suoristus, rajaus, suikalointi) testataan yksi kerrallaan.
    - Valmis, kun: paras yhdistelmä on valittu mittareiden perusteella.
7. **V6 Testisovellus iPhonella.** Tunnistus työsäikeessä, edistyminen, keskeytys, ajanotot, lokinäkymä, kaatumisen tunnistus, mallien tallennustilan näkymä ja poisto, tulosten vienti. Testataan kotinäytöltä avattuna.
    - Valmis, kun: jokainen kuitti on ajettu vähintään kolmesti ja tulokset vastaavat tietokoneen tuloksia.
8. **V7 Selaimen kuva–kielimalli (M3), rajattu kokeilu.** Ensin muistikoe pienimmällä mallilla iPhonella, sitten tarkkuusmittaus vain, jos laite kestää.
    - Lopetetaan, jos sivu kaatuu tai käynnistyy uudelleen vähintään kahdesti viidestä ajosta.
9. **V8 Tulosraportti ja päätös.** Mittarit testijoukolla, vertailu B7:n kriteereihin, suositus ja päätösdokumentti.
    - Valmis, kun: käyttäjä päättää paikallisen ratkaisun tai varasuunnitelman (B9).

## B7 Päätöskriteerit

Paikallinen ratkaisu valitaan, jos se täyttää kaikki pakolliset kriteerit testijoukolla iPhonella. Jos yksikin pakollinen kriteeri jää täyttymättä, siirrytään varasuunnitelman (B9) tarkistuksiin.

| Kriteeri | Raja | Pakollinen |
| --- | --- | --- |
| Kuitit oikein 0–1 korjauksella | ≥ 90 % | Kyllä |
| Rivitarkkuus | ≥ 95 % | Kyllä |
| Laskentatestit | 100 % läpi | Kyllä |
| Kaatumiset tai uudelleenkäynnistykset iPhonella | 0 vähintään 20 peräkkäisessä ajossa | Kyllä |
| Virheellisistä riveistä merkitty epävarmaksi | ≥ 90 % (ehdotus) | Kyllä |
| Tunnistusaika iPhonella | ≤ 10 s | Ei, tavoite |
| Mallin ensilataus | Mitataan ja raportoidaan | Ei |
| Mallien tallennustila | Mitataan ja raportoidaan | Ei |

Jos kaksi menetelmää täyttää kriteerit, valitaan pienempi ja yksinkertaisempi, ellei isompi ole selvästi tarkempi (EV-08). Mittaustulokset lisätään [PROGRESS.md](../PROGRESS.md)-tiedostoon ja päätösdokumenttiin vaiheessa V8.

## B8 Riskit ja niiden hallinta

Suurin tekninen riski on iPhone 11 Pro Maxin muisti. Suurin pitkän aikavälin riski on jäsentimen ylläpito, kun ketjut muuttavat kuittiensa ulkoasua.

| Riski | Vaikutus | Hallinta |
| --- | --- | --- |
| Selainprosessin muistiraja 4 Gt:n laitteella | Kaatuminen tai uudelleenkäynnistys kesken tunnistuksen | Yksi malli kerrallaan muistissa, muistin vapautus, suikalointi, muistikoe ennen tarkkuustestejä |
| WebGPU:n virheet iOS:ssä | Epävakaus | WebAssembly oletuksena; WebGPU vain mitattuna lisänä |
| Ei Safarin etävianetsintää Windowsilla | Virheiden syyt piiloon | Oma lokinäkymä, kaatumisen tunnistus, tulosten vienti |
| Jäsentimen ylisovitus pieneen aineistoon | Hyvät testitulokset, huono todellinen tarkkuus | Erillinen testijoukko, uudet kuitit ensin testijoukkoon |
| Ketjujen kuittimuutokset | Tarkkuus heikkenee yllättäen | Yleiset säännöt, profiilit datana, regressiotestit, summien erotuksen hälytys |
| Haalistunut lämpöpaperi | Puuttuvia tai vääriä merkkejä | Kontrastikokeet, epävarmojen rivien merkintä, käsin korjaus |
| iOS tyhjentää mallien välimuistin | Uusi lataus | Puuttuvan mallin automaattinen uudelleenlataus (VR-20) |
| GitHub Pagesin koko- ja tiedostorajat | Isoja malleja ei voi tarjoilla omasta sivustosta | Rajojen tarkistus V0:ssa; tarvittaessa lukitut versiot Hugging Facesta tarkistussummalla |
| Testikuitti päätyy julkiseen repositorioon | Henkilötietojen vuoto | `testdata/` versionhallinnan ulkopuolella, tarkistus ennen jokaista commitia |

## B9 Varasuunnitelma: Cloudflare Workers AI

Jos paikallinen ratkaisu ei täytä kriteerejä, varavaihtoehto on Cloudflare Workers AI ja malli Gemma 4 26B A4B. Sitä ei oteta käyttöön ennen alla olevia tarkistuksia ja käyttäjän erillistä hyväksyntää.

Jo selvitetty (2.12.2026):

- [Hinnoittelusivun](https://developers.cloudflare.com/workers-ai/platform/pricing/) mukaan ilmaisella Workers-tasolla on 10 000 neuronin päiväkiintiö. Kiintiön ylitys johtaa virheeseen, ja laskutus vaatii maksullisen tason.
- [Tietosuojasivun](https://developers.cloudflare.com/workers-ai/privacy/) mukaan syötteitä ei säilytetä käsittelyä pidempään eikä käytetä mallien kouluttamiseen.
- [Gemma 4 26B A4B](https://developers.cloudflare.com/changelog/post/2026-04-04-gemma-4-26b-a4b-workers-ai) ymmärtää kuvia, ja sen kyvyiksi on listattu monikielinen tekstintunnistus sekä asiakirjojen jäsentäminen. Hinnasto: 9 091 neuronia / milj. syötetokenia ja 27 273 neuronia / milj. tuotettua tokenia. Oma arvio on 50–150 neuronia kuittia kohden, mikä mahtuisi kiintiöön moneen kertaan.
- Llama 3.2- ja Llama 4 -kuvamallit rajataan pois, koska [Metan ehdot](https://developer.meta.com/ai/faq/) eivät salli EU:ssa asuvan henkilön omakäyttöä.
- Cloudflaren oma Clef-malli ei sovellu rivien poimintaan (päätösmalli, joka palauttaa todennäköisyyksiä).
- Google Gemini API:n ilmaistaso on kolmas vaihtoehto; sen ETA-aluetta koskeva käyttöehto on tulkinnanvarainen.

Tarkistettava ennen käyttöönottoa:

- [ ] Cloudflaren käyttöehdot henkilökohtaisessa käytössä Suomessa
- [ ] Gemma-mallin lisenssiehdot
- [ ] Neuronikulutus mitattuna omilla kuiteilla
- [ ] Firebase Authenticationin ilmaistaso ilman laskutustiliä ja toimivuus kotinäytön PWA:ssa
- [ ] Palvelinpuolen tarkistus: kirjautumistunniste, sallittu käyttäjätunnus, kokorajoitus, käyttörajoitus (A9)
- [ ] Mallin nimi on Workerin asetus, jotta mallin vaihtuminen ei vaadi sovelluksen päivitystä

Arkkitehtuurissa pilvi liitetään samaan kohtaan kuin paikallinen tunnistus (B3), joten laskenta, tarkistukset, käyttöliittymä ja testiaineisto pysyvät ennallaan. Samalla mittaustyökalulla voidaan verrata pilveä suoraan paikalliseen ratkaisuun.

## B10 Avoimet kysymykset ja oletukset

Seuraavat oletukset ovat voimassa, kunnes ne vahvistetaan tai testiaineisto osoittaa toisin:

- Koko ostoksen alennus jaetaan tuoterivien hintojen suhteessa pantteineen (vahvistettu 2.12.2026); hinta on tuotekohtaisen alennuksen jälkeen (vahvistettu 3.12.2026); pullonpalautus ei saa osuutta alennuksesta.
- Tuotteeseen liitetty pantti seuraa tuotteen jakovalintaa.
- Usean rivin yhteinen alennus (ryhmäalennus) jaetaan ryhmän riveille niiden summien suhteessa ja kirjataan kuitin tasolle, ei rivien summiin (vahvistettu 3.12.2026, A5).
- Mittauksissa tuotenimi on oikein, kun se vastaa kuittiin tulostettua nimeä kirjainkoosta ja välilyönneistä riippumatta (toteutus: pienet kirjaimet, Unicode NFC, välilyönnit poistettu).
- Merkintöjen kattavuuden raja 90 % on ehdotus.
- Käsin rajaamisen näkymä tehdään vasta lopulliseen sovellukseen, ei prototyyppiin.

Avoinna:

- [x] GitHub-käyttäjänimi ja repositorion nimi: `Viggum`, `pwa-apps` (päätetty 3.12.2026)
- [ ] Ensimmäiset 12–16 testikuittia, myös PDF-kuitteja, jos saatavilla

---

## Liite: PWA- ja iOS-tarkistuslista

Johdettu vaatimuksista A3, A8 ja A9; ei uusia vaatimuksia. Pääagentti käyttää tätä V0:ssa ja V6:ssa, ja code-reviewer tarkistaa sen.

- [ ] Viten `base` ja kaikki polut toimivat alihakemistossa `/pwa-apps/` (PR-06).
- [ ] Jokaisella sovelluksella oma `manifest.webmanifest`: `id`, `start_url` ja `scope` sovelluksen omaan hakemistoon (päättyy `/`), `display: standalone`, `name`, `short_name`, kuvakkeet (PR-02).
- [ ] iOS-kotinäyttöä varten `apple-touch-icon` (180 × 180) ja sovelluskohtainen otsikko.
- [ ] Service worker rekisteröidään sovelluksen omasta hakemistosta, ja sen `scope` on sovelluksen hakemisto (PR-03).
- [ ] Välimuistien nimet alkavat sovelluksen tunnisteella, ja `activate`-vaihe poistaa vain oman tunnisteen vanhat välimuistit, ei koskaan muiden sovellusten välimuisteja (PR-04).
- [ ] Service worker ei tallenna kuittikuvia, PDF:iä, `blob:`-osoitteita eikä käyttäjän tiedostoja (TS-03).
- [ ] Mallien välimuisti on erillinen ja versioitu; sen koon voi näyttää ja sen voi tyhjentää (VR-19, VR-20).
- [ ] `localStorage`- ja IndexedDB-avaimet alkavat sovelluksen tunnisteella (TS-04).
- [ ] CSP jokaiselle sivulle; ei ulkoisia ajonaikaisia skriptejä (TS-01). WebAssemblyn vaatimat CSP-asetukset testataan iPhonella.
- [ ] Tunnistettu teksti näytetään `textContent`-tyyppisesti, ei `innerHTML`:llä (TS-02).
- [ ] Portaalissa ohje: asennus tehdään sovelluksen omalla sivulla (PR-05).
- [ ] Testaus kotinäytöltä avattuna: kotinäytön sovellus ja Safari eivät jaa tallennustilaa.
- [ ] Päivityspolku: uusi versio havaitaan ja otetaan käyttöön hallitusti; toisen sovelluksen päivitys ei vaikuta tähän.

## Lähteet

- [PaddleOCR: PP-OCRv5 multilingual text recognition](https://www.paddleocr.ai/latest/en/version3.x/algorithm/PP-OCRv5/PP-OCRv5_multi_languages.html)
- [ppu-paddle-ocr](https://github.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr)
- [Florence-2 WebGPU (Transformers.js)](https://huggingface.co/posts/Xenova/581079116072653)
- [Granite-Docling 258M ONNX](https://huggingface.co/onnx-community/granite-docling-258M-ONNX/blob/main/README.md)
- [Apple Developer Forums: WebContent memory limit on iPhone](https://developer.apple.com/forums/thread/823061)
- [WebGPU feature detection was not enough to run small LLMs on phones](https://hackernews-dynamic.seasondane.workers.dev/news/48624985)
- [Cloudflare Workers AI: Pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Cloudflare Workers AI: Privacy](https://developers.cloudflare.com/workers-ai/privacy/)
- [Gemma 4 26B A4B on Workers AI](https://developers.cloudflare.com/changelog/post/2026-04-04-gemma-4-26b-a4b-workers-ai)
- [Meta: Llama FAQ (EU restrictions)](https://developer.meta.com/ai/faq/)
