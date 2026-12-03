# Kuittilaskuri – vaatimusmäärittely

Tila: **hyväksytty 2.12.2026**. Vaatimuksia ei muuteta ilman käyttäjän lupaa. Muutokset kirjataan tämän tiedoston loppuun muutoshistoriaan.

Toteutussuunnitelma: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) · Tilanne: [../PROGRESS.md](../PROGRESS.md)

---

## A1 Tausta ja tavoitteet

Kuittilaskuri on henkilökohtainen PWA-sovellus, jolla jaetaan yhden kuitin ostokset minun ja yhden kaverin kesken. Kuitti kuvataan tai tuodaan, sovellus tunnistaa rivit, käyttäjä korjaa ja valitsee jakotavat, ja sovellus näyttää kaverin maksettavan summan.

Tavoitteet tärkeysjärjestyksessä:

1. Luotettava kuitintunnistus.
2. Virheetön laskenta.
3. Täydellinen maksuttomuus (0 €).
4. Sujuva käyttökokemus.
5. Mahdollisimman vähäinen ylläpitotarve.
6. Mahdollisimman yksinkertainen arkkitehtuuri.

Tunnistuksen tarkkuus on nopeutta tärkeämpi. Ensisijainen ratkaisu on täysin paikallinen tunnistus ilman palvelinta, kirjautumista ja käyttökiintiöitä.

## A2 Rajaukset

Ensimmäiseen versioon ei toteuteta:

- muita käyttäjiä, käyttäjätilien jakamista tai laskelman jakamista muille
- velkojen tai saldojen seurantaa useamman kuitin yli
- kuittihistoriaa, tietokantaa tai synkronointia laitteiden välillä
- henkilölistaa tai nimien syöttämistä
- kopiointi-, jakamis- tai maksutoimintoja (esim. MobilePay)
- ALV-tietojen näyttämistä
- usean kuvan yhdistämistä yhdeksi kuitiksi (yksi kuva tai yksi PDF per kuitti)
- prosenttiosuuksia tai useamman kuin kahden henkilön jakoa
- automaattista pilvivarapalvelua

## A3 Käyttäjä ja käyttöympäristö

Sovelluksella on yksi käyttäjä, ja kohdelaite on iPhone 11 Pro Max (iOS 26). Kaikkien ratkaisujen on toimittava luotettavasti juuri tällä laitteella.

| Ominaisuus | Arvo | Merkitys suunnittelulle |
| --- | --- | --- |
| Laite | iPhone 11 Pro Max, A13 Bionic | Vanhin laite, jolle iOS 26 on saatavilla; suorituskyky ja muisti ovat rajallisia |
| Keskusmuisti | 4 Gt | Selainprosessin muistiraja on tätä pienempi; isot mallit voivat kaataa sovelluksen |
| Käyttöjärjestelmä | iOS 26, Safari 26 | WebGPU on käytettävissä, mutta sen vakaus pitää testata |
| Käyttötapa | Kotinäytölle asennettu PWA | Testaus myös asennettuna, ei pelkästään Safarissa |
| Kieli ja ulkoasu | Suomi, iOS-henkinen, tumma ja vaalea tila järjestelmän mukaan | Minimalistinen, sulavat animaatiot, jotka eivät hidasta |
| Kehityskone | Windows, VS Code, Claude Code | Safarin etävianetsintä vaatii Macin, joten iPhonen virheet kerätään sovelluksen omalla lokilla |

## A4 Toiminnalliset vaatimukset

Käyttö etenee kolmessa vaiheessa: kuitti sisään, tiedot tarkistetaan ja korjataan, jakovalinnat tehdään ja tulos luetaan. Lopullisen sovelluksen vaatimukset:

| ID | Alue | Vaatimus |
| --- | --- | --- |
| VR-01 | Syöttö | Kuitin voi kuvata kameralla tai valita kuvana tai PDF-tiedostona puhelimesta. |
| VR-02 | Syöttö | Tunnistus alkaa heti valinnan jälkeen ilman pakollista rajausvaihetta. |
| VR-03 | Syöttö | Käsin rajaaminen säädettävillä kulmilla on tarjolla, jos automaattinen esikäsittely epäonnistuu. |
| VR-04 | Tunnistus | Tunnistuksen eteneminen näytetään, ja tunnistuksen voi keskeyttää. |
| VR-05 | Tunnistus | Tunnistusta voi yrittää uudelleen, ja kuittikuvan voi vaihtaa. |
| VR-06 | Korjaus | Tuotteen nimeä, määrää, painoa ja hintaa voi muokata, samoin koko ostoksen alennusta ja usean rivin yhteisiä alennuksia. |
| VR-07 | Korjaus | Virheellisiä rivejä voi poistaa ja puuttuvia tuotteita lisätä käsin. |
| VR-08 | Korjaus | Epävarmat rivit ja summien erotus näytetään selvästi. |
| VR-09 | Jako | Jokaiselle riville voi valita Kokonaan, Puoliksi tai Poista; oletus on Kokonaan. |
| VR-10 | Jako | Pikatoiminnot: Kaikki kokonaan (palauttaa samalla valinnat), Kaikki puoliksi, Tyhjennä laskelma. |
| VR-11 | Jako | Kaikki kokonaan palauttaa vain jakovalinnat; käsin tehdyt korjaukset ja lisätyt tuotteet säilyvät. |
| VR-12 | Jako | Poiston tai puolituksen voi perua helposti. |
| VR-13 | Tulos | Laskelma päivittyy heti; näkyvissä kuitin summa, oma osuus ja kaverin osuus. |
| VR-14 | Tulos | Kaverin maksettava summa on näkymän tärkein tieto. |
| VR-15 | Tallennus | Yksi keskeneräinen laskelma tallennetaan paikallisesti enintään 24 tunniksi ja palautuu, jos iOS sulkee sovelluksen. |
| VR-16 | Tallennus | Tallennetaan vain tunnistetut ja korjatut tiedot sekä valinnat, ei kuvaa eikä PDF:ää. |
| VR-17 | Tallennus | Uusi kuitti korvaa edellisen; Tyhjennä poistaa laskelman ja sen tallennetut tiedot. |
| VR-18 | Tallennus | Yli 24 tuntia vanhaa laskelmaa ei palauteta, ja se poistetaan viimeistään seuraavalla avauskerralla. |
| VR-19 | Mallit | Ladatut tunnistusmallit säilytetään välimuistissa, jotta niitä ei ladata joka kerta. |
| VR-20 | Mallit | Mallien käyttämän tallennustilan voi nähdä ja mallit voi poistaa; puuttuvat mallit ladataan uudelleen. |

## A5 Laskentasäännöt

Kaverin osuus lasketaan ensin tarkkana murtolukuna ja pyöristetään vasta lopuksi kerran alaspäin kokonaisiin sentteihin. Näin ylimääräisen sentin maksan aina minä, myös puolituksissa ja negatiivisissa summissa. Laskenta tehdään ohjelmakoodissa kokonaislukuina, ei koskaan tekoälymallilla eikä liukuluvuilla.

### Rivien summat

- Rivin summa *a* (senttiä) sisältää tuotekohtaiset alennukset ja tuotteeseen kuuluvan pantin. Esimerkki: 0,95 € tölkki, jossa on 0,15 € pantti, on rivinä 1,10 €.
- Pullonpalautus on oma rivinsä, ja sen summa on negatiivinen.
- Rivin jakovalinta *c* on Kokonaan = 1, Puoliksi = ½ tai Poista = 0.
- Lahjakortti- ja bonusmaksut ovat maksutapoja eivätkä muuta jaettavaa summaa. ALV-erittely ohitetaan.

### Usean rivin yhteinen alennus (ryhmäalennus)

Alennus, joka koskee useaa tuoteriviä (esim. "5 kpl 10 eurolla" eri tuotteista), jaetaan ryhmän riveille niiden summien suhteessa: gᵢ = G × aᵢ / A, jossa G on ryhmän alennus (negatiivinen) ja A ryhmän rivien summa. Osuus gᵢ on rivin tuotekohtaista alennusta, joten se kuuluu rivin hintaan sekä koko ostoksen alennuksen jakoperusteeseen (bᵢ = aᵢ + gᵢ) ja kaverin osuuteen (aᵢ:n tilalla aᵢ + gᵢ). Osuudet pidetään tarkkoina murtolukuina; pyöristys tehdään vain kerran lopussa. Yhden rivin monikappalealennus (esim. "2 kpl / 3,40") on tavallinen tuotekohtainen alennus.

### Koko ostoksen alennus

Koko ostosta koskeva alennus *D* (negatiivinen) jaetaan alennuskelpoisille riveille niiden hintojen suhteessa. Rivin osuus on dᵢ = D × bᵢ / B, jossa bᵢ on rivin hinta tuotekohtaisine alennuksineen ja pantteineen eli sama kuin rivin summa aᵢ (esim. 0,95 € + 0,15 € pantti = 1,10 €) ja B näiden summa kaikilla alennuskelpoisilla riveillä. Pullonpalautus ei ole alennuskelpoinen.

### Kaverin osuus

```math
F = \sum_{c_i = 1} (a_i + d_i) + \frac{1}{2} \sum_{c_i = 1/2} (a_i + d_i), \qquad \text{Kaveri} = \lfloor F \rfloor, \qquad \text{Minä} = T - \lfloor F \rfloor
```

Tekstinä: F = Σ(Kokonaan-rivit: aᵢ + dᵢ) + ½ × Σ(Puoliksi-rivit: aᵢ + dᵢ); Kaveri = ⌊F⌋; Minä = T − ⌊F⌋.

T on kuitin loppusumma eli kaikkien rivien summa plus ryhmäalennukset ja D. Pyöristys ⌊ ⌋ tehdään kohti miinus ääretöntä, ei kohti nollaa. Negatiivinen kaverin osuus näytetään muodossa "Maksat kaverille X €".

Hyväksytty sääntö käyttäjän sanoin: puolitettavien tuotteiden hinnat lasketaan ensin yhteen ja summa puolitetaan vasta sen jälkeen; mahdollisen ylimääräisen sentin maksan minä, eli kaverin osuus pyöristetään alaspäin kokonaisiin sentteihin. Pullonpalautuksella on samat kolme jakovalintaa kuin tuotteilla.

### Esimerkit (testitapauksia)

| Tapaus | Tarkka osuus | Kaveri maksaa |
| --- | --- | --- |
| 3,49 € Kokonaan + 1,99 € Puoliksi | 4,485 € | 4,48 € |
| 1,99 € Puoliksi + 2,00 € Puoliksi | 1,995 € | 1,99 € |
| Pullonpalautus −0,15 € Puoliksi | −0,075 € | −0,08 € (maksat kaverille 0,08 €) |
| 5,00 € Kokonaan + pullonpalautus −1,20 € Kokonaan | 3,80 € | 3,80 € |
| 3,33 € Kokonaan + 6,67 € Poista, koko ostoksen alennus −1,00 € | 2,997 € | 2,99 € |

### Pakolliset ominaisuustestit (satunnaisilla syötteillä)

- Kaverin ja oman osuuden summa on aina T.
- Kaverin osuus on aina enintään tarkka osuus ja alle sentin sitä pienempi (F − 1 < Kaveri ≤ F).
- Kaikki Poista antaa 0.
- Kaikki Kokonaan antaa T.

## A6 Tunnistuksen vaatimukset

Tunnistus on oikein vasta, kun jokainen rivi on oikein: pelkkä loppusumman täsmääminen ei riitä. Ensisijaisia ovat Prisman, Lidlin, K-Citymarketin ja K-Marketin kuitit, mutta moottoria ei sidota niihin.

| ID | Vaatimus |
| --- | --- |
| TV-01 | Jokaisesta tuoterivistä tunnistetaan nimi, kappalemäärä tai paino ja rivin lopullinen hinta alennuksineen. |
| TV-02 | Tuotekohtainen alennus kohdistetaan oikeaan tuotteeseen. |
| TV-03 | Pullon tai tölkin pantti lisätään tuotteen hintaan. |
| TV-04 | Monikappaleostot (esim. 2 KPL x 1,29) ja punnittavat tuotteet (esim. 0,456 kg x 3,99 €/kg) tunnistetaan oikein. |
| TV-05 | Pullonpalautus tunnistetaan omaksi negatiiviseksi rivikseen. |
| TV-06 | Koko ostoksen alennus tunnistetaan erikseen ja jaetaan A5:n mukaan. |
| TV-07 | Maksutavat (kortti, käteinen, bonus, lahjakortti) ja ALV-erittely eivät tule tuoteriveiksi. |
| TV-08 | Rivien summaa verrataan kuitin loppusummaan, ja erotus ilmoitetaan selvästi. Hintoja ei koskaan muuteta automaattisesti vastaamaan loppusummaa. |
| TV-09 | Epävarmat rivit merkitään (esim. matala tunnistusvarmuus tai määrä × yksikköhinta ei täsmää). |
| TV-10 | Jos PDF:ssä on tekstikerros, teksti luetaan siitä suoraan ilman kuvantunnistusta. |
| TV-11 | Rakenne jäsennetään ensisijaisesti yleisillä säännöillä; ketjukohtaisia sääntöjä käytetään vain tarvittaessa. |
| TV-12 | Tunnistusmoottori on vaihdettavissa koskematta jäsentimeen ja laskentaan. |

## A7 Ei-toiminnalliset vaatimukset

Tarkkuus ja vakaus menevät nopeuden edelle: 10 sekunnin tunnistusaika on tavoite, ei ehdoton raja.

| ID | Alue | Vaatimus |
| --- | --- | --- |
| EV-01 | Tarkkuus | Tavoite: vähintään 90 % kuiteista on oikein ilman korjauksia tai yhdellä korjauksella. Ei hyväksymisehto (päätös 0011); tunnistus on luonnos, jonka käyttäjä tarkistaa (VR-06–VR-08). |
| EV-02 | Tarkkuus | Tavoite: vähintään 95 % tuoteriveistä on täysin oikein (nimi, määrä, hinta, alennus, pantti). Ei hyväksymisehto (päätös 0011). |
| EV-03 | Laskenta | Laskentalogiikka toimii virheettömästi; kaikki A5:n testit menevät läpi. |
| EV-04 | Vakaus | Sovellus ei kaadu eikä sulkeudu tunnistuksen aikana. |
| EV-05 | Suorituskyky | Tunnistus kestää tavoitteena enintään 10 s; pidempi aika hyväksytään, jos tarkkuus paranee merkittävästi. |
| EV-06 | Suorituskyky | Mallin ensimmäinen latausaika ja varsinainen tunnistusaika mitataan erikseen. |
| EV-07 | Käytettävyys | Käyttöliittymä pysyy reagoivana tunnistuksen aikana (raskas laskenta taustasäikeessä). |
| EV-08 | Mallit | Isompaa mallia käytetään vain, jos sen hyöty on todellinen; arvioidaan tarkkuus, nopeus, muisti, vakaus, tallennustila ja latausaika. |
| EV-09 | Verkko | Sovellus saa vaatia verkkoyhteyden. |
| EV-10 | Ylläpito | Ratkaisu on yksinkertainen, ja ylläpitotarve on pieni; ketjukohtaiset säännöt ovat dataa eivätkä koodia. |

## A8 Sovellusportaali ja itsenäiset PWA-sovellukset

Uusi GitHub-repositorio `pwa-apps` julkaistaan GitHub Pagesiin osoitteeseen `https://viggum.github.io/pwa-apps/`. Jokainen sovellus asuu omassa alihakemistossaan ja asennetaan kotinäytölle erikseen.

| ID | Vaatimus |
| --- | --- |
| PR-01 | `/pwa-apps/` on sovellusportaali, josta siirrytään sovellusten omille sivuille. Portaali ei itse ole asennettava. |
| PR-02 | Jokaisella sovelluksella on oma manifest, yksilöllinen `id`, `start_url`, `scope`, kuvakkeet ja tarvittaessa oma service worker. Esimerkiksi `/pwa-apps/receipt-calculator/` ja `/pwa-apps/counter/`. |
| PR-03 | Service workerin `scope` rajataan sovelluksen omaan hakemistoon, ja välimuistien nimet alkavat sovelluksen tunnisteella. |
| PR-04 | Yhden sovelluksen päivitys tai välimuistin tyhjennys ei vaikuta muihin sovelluksiin. |
| PR-05 | Portaalissa on lyhyt ohje: iOS:ssä Lisää Koti-valikkoon tehdään sovelluksen omalla sivulla, ei portaalissa. |
| PR-06 | Rakenne huomioi GitHub Pagesin alihakemistopolun (`/pwa-apps/`) kaikissa poluissa ja koontiasetuksissa. |
| PR-07 | Uuden sovelluksen lisääminen on dokumentoitu ja onnistuu kopioimalla sovelluspohja. |

## A9 Tietoturva ja tietosuoja

Kuitin kuva ei paikallisessa ratkaisussa poistu puhelimesta lainkaan, mikä on vahvin tietosuojakeino. Suurin jäljelle jäävä riski on se, että kaikki portaalin sovellukset jakavat saman alkuperän (`<käyttäjä>.github.io`) ja siten saman selaintallennustilan.

| ID | Vaatimus |
| --- | --- |
| TS-01 | Tiukka sisältöturvakäytäntö (CSP) jokaiselle sovellukselle; ei ajonaikaisia kolmannen osapuolen skriptejä. Kirjastot ja mallit tarjoillaan omasta sivustosta tai ladataan lukituilla versioilla ja tarkistussummalla. |
| TS-02 | Kuitista tunnistettu teksti on epäluotettavaa syötettä: se näytetään aina tekstinä, ei koskaan HTML:nä. |
| TS-03 | Kuva ja PDF käsitellään vain muistissa. Niitä ei tallenneta service workerin välimuistiin, selaimen pysyvään tallennustilaan eikä palvelimelle. |
| TS-04 | Tallennusavaimet ja välimuistien nimet alkavat sovelluksen tunnisteella, jotta sovellukset eivät sotke toistensa tietoja. |
| TS-05 | Repositoriossa ei ole API-avaimia tai muita salaisuuksia. |
| TS-06 | Oikeita kuitteja ei julkaista julkisessa repositoriossa: testikuitit ovat paikallisessa, versionhallinnasta rajatussa kansiossa. |
| TS-07 | Riippuvuudet lukitaan lukkotiedostolla, ja GitHubin tietoturvahälytykset ovat päällä. |

**Jos pilvivaihtoehto otetaan käyttöön (B9):** kirjautuminen Firebase-tunnuksella (sähköposti ja salasana, uusien tilien luonti estetty). Palvelin tarkistaa jokaisen pyynnön kirjautumistunnisteen ja sallii vain oman käyttäjätunnukseni. Rajapinnassa on kokorajoitus ja käyttörajoitus, ja suorat kutsut sovelluksen ohi torjutaan samalla tarkistuksella. Pelkkä käyttöliittymän suojaus, piilotettu osoite tai selaimessa tarkistettava salasana ei riitä. Ilmaiskiintiön loppuminen ei saa aiheuttaa maksuja. Kirjautuminen säilyy käyttökertojen välillä ja toimii kotinäytön PWA:ssa.

## A10 Kustannukset

Kustannusraja on ehdottomasti 0 €. Mikään palvelu ei saa voida laskuttaa, vaikka ilmaiskiintiö ylittyisi, eikä maksulliseen tasoon siirrytä automaattisesti.

| Palvelu | Käyttö | Miksi maksuton |
| --- | --- | --- |
| GitHub (repositorio, Pages, Actions) | Lähdekoodi, julkaisu, automaattinen koonti | Julkinen repositorio ilmaisella tilillä |
| Hugging Face (tarvittaessa) | Avoimien mallitiedostojen lataus | Julkiset mallit ladataan ilman tiliä |
| Cloudflare Workers ja Workers AI (vain varasuunnitelma) | Tunnistus pilvessä | Ilmaistasolla kiintiön ylitys johtaa virheeseen, ei laskuun |
| Firebase Authentication (vain varasuunnitelma) | Kirjautuminen | Ilmainen Spark-taso ilman laskutustiliä |

GitHub Pagesin koko- ja tiedostorajat (noin 1 Gt sivusto ja 100 Mt tiedosto) rajoittavat sitä, mitä malleja voi tarjoilla omasta sivustosta. Rajat tarkistetaan vaiheessa V0 ennen mallien sijoittamista.

## A11 Kehitysympäristö ja dokumentaatio

Kehitys tehdään Windowsilla Visual Studio Codella ja Claude Codella, versionhallintana Git ja GitHub. Teknologiat valitaan yksinkertaisuuden ja ylläpidettävyyden perusteella.

Repositoriossa on oltava selkeät ohjeet:

- paikalliseen kehitykseen (asennus, kehityspalvelin)
- testaamiseen tietokoneella (yksikkötestit ja kuittien testiajo)
- testaamiseen iPhonella (julkaisu, asennus kotinäytölle, lokin lukeminen)
- julkaisemiseen ja päivittämiseen GitHub Pagesiin
- uuden sovelluksen lisäämiseen portaaliin

Merkittävät teknologiapäätökset kirjataan lyhyinä päätösdokumentteina (`docs/decisions/`).

---

## Muutoshistoria

| Päivä | Muutos | Hyväksyjä |
| --- | --- | --- |
| 2.12.2026 | Vaatimukset hyväksytty haastattelukierroksilla | Käyttäjä |
| 2.12.2026 | A5: koko ostoksen alennuksen jakoperuste on rivin hinta pantteineen | Käyttäjä |
| 3.12.2026 | A8: repositorion nimi `apps` → `pwa-apps`, osoite `https://viggum.github.io/pwa-apps/` (pienet kirjaimet, koska scope ja id erottavat kirjainkoon) | Käyttäjä |
| 3.12.2026 | A5: koko ostoksen alennuksen jakoperuste bᵢ on rivin hinta tuotekohtaisen alennuksen jälkeen (= aᵢ) | Käyttäjä |
| 3.12.2026 | A5: usean rivin yhteinen alennus (ryhmäalennus) jaetaan ryhmän riveille niiden summien suhteessa | Käyttäjä |
| 3.12.2026 | A4: VR-06 laajennettu: myös koko ostoksen alennus ja ryhmäalennukset ovat muokattavissa | Käyttäjä |
| 3.12.2026 | A4: VR-10 ja VR-11: "Palauta valinnat" yhdistetty "Kaikki kokonaan" -toimintoon, koska ne tekivät saman (S6:n palaute) | Käyttäjä |
| 3.12.2026 | A7: EV-01 ja EV-02 muutettu hyväksymisehdoista tavoitteiksi; paikallinen tunnistus tuottaa luonnoksen, jonka käyttäjä tarkistaa; pilvitunnistusta ei oteta käyttöön (päätös 0011) | Käyttäjä |
