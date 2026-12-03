# pwa-apps

Pieniä henkilökohtaisia sovelluksia iPhonen kotinäytölle. Sovellukset ovat PWA-sovelluksia, ja ne julkaistaan GitHub Pagesissa: **<https://viggum.github.io/pwa-apps/>**

Sovelluksissa ei ole palvelinta eikä maksullisia palveluita. Kaikki tapahtuu puhelimessa.

## Kuittilaskuri

Kuittilaskuri jakaa yhden kuitin ostokset kahden kesken: kuka maksaa kenelle ja kuinka paljon.

- **Kuitti luetaan puhelimessa.** Valokuva tai kuvakaappaus tunnistetaan laitteella ([PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) ja [ONNX Runtime Web](https://onnxruntime.ai/)), ja sähköisen kuitin PDF:stä luetaan sen tekstikerros ([pdf.js](https://mozilla.github.io/pdf.js/)). Kuvaa tai PDF:ää ei lähetetä minnekään eikä tallenneta.
- **Tunnistus on luonnos, jonka käyttäjä tarkistaa.** Epävarmat rivit merkitään. Rivien summaa verrataan kuitin loppusummaan, ja mahdollinen erotus näytetään. Hintoja ei koskaan muuteta automaattisesti täsmäämään. Kuitin voi avata rivien alle vertailtavaksi.
- **Jako riveittäin.** Jokainen rivi on oletuksena kaverin. Rivin voi puolittaa tai jättää pois kaverin osuudesta, ja tulos näkyy alareunassa: "Kaveri maksaa X €".
- **Laskenta on tarkka.** Rahat käsitellään kokonaislukusentteinä, jako lasketaan tarkkoina murtolukuina, ja tulos pyöristetään vain kerran lopussa. Alennukset ja pantit jaetaan sääntöjen mukaan ([vaatimukset, A5](docs/REQUIREMENTS.md)).

### Käyttöönotto

1. Avaa iPhonen Safarissa <https://viggum.github.io/pwa-apps/receipt-calculator/> ja valitse Jaa → **Lisää Koti-valikkoon**.
2. Avaa sovellus kotinäytöltä ja valitse **Kuvaa tai valitse kuitti**. Ensimmäinen kuvan luku lataa tunnistusmallit (noin 13 Mt) laitteelle. Lataus tehdään vain kerran.
3. Tarkista oranssilla merkityt rivit napauttamalla niitä. Valitse sitten rivien jako:
   - **Roskakori** rivin vasemmassa reunassa: rivi ei kuulu kaverille.
   - **½** rivin oikeassa reunassa: rivi jaetaan puoliksi.

Laskelma säilyy laitteella 24 tuntia, ja uusi kuitti korvaa sen. Oikean yläkulman ⋯-valikosta voi puolittaa tai palauttaa kaikki rivit kerralla tai tyhjentää laskelman.

## Muut sovellukset

| Sovellus | Tarkoitus |
| --- | --- |
| [Portaali](https://viggum.github.io/pwa-apps/) | Linkit sovelluksiin ja asennusohje |
| [Kuittitesti](https://viggum.github.io/pwa-apps/receipt-lab/) | Kehitystyökalu, jolla kuitintunnistusta mitataan iPhonella |
| [Laskuri](https://viggum.github.io/pwa-apps/counter/) | Pieni testisovellus, jolla todennetaan, että sovellukset pysyvät erillään |

Jokainen sovellus asennetaan erikseen. Kullakin on oma manifest, service worker, välimuisti ja tallennustila, joten yhden sovelluksen päivitys tai tiedot eivät vaikuta muihin.

## Tekniikka

TypeScript, [Vite](https://vite.dev/) ja [Vitest](https://vitest.dev/). Käyttöliittymäkehystä ei käytetä. Tunnistus ajetaan Web Workerissa. Tunnistus- ja laskentaydin (`shared/receipt-core/`) on yhteinen selaimelle ja Node.js:lle, joten samaa koodia voidaan mitata tietokoneella oikeita kuitteja vasten. Push `main`-haaraan testaa, kokoaa ja julkaisee sivuston GitHub Actionsilla.

## Kehitys

```sh
npm ci
npm run dev    # http://localhost:5173/pwa-apps/
npm test
```

Rakenne, komennot, testaus tietokoneella ja iPhonella, julkaisu ja uuden sovelluksen lisääminen: **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**.

## Dokumentaatio

| Dokumentti | Sisältö |
| --- | --- |
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) | Vaatimukset ja laskentasäännöt |
| [docs/APP_IMPLEMENTATION_PLAN.md](docs/APP_IMPLEMENTATION_PLAN.md) | Kuittilaskurin toteutussuunnitelma |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | Tunnistusprototyypin suunnitelma ja mittaukset |
| [docs/decisions/](docs/decisions/) | Tekniset päätökset perusteluineen |
| [PROGRESS.md](PROGRESS.md) | Tilanne ja muutosloki |
