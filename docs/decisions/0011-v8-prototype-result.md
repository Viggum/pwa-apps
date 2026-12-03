# 0011 V8: prototyypin tulos ja jatko

- Päivä: 2026-12-03
- Tila: Hyväksytty 2026-12-03 (käyttäjän valinta: vaihtoehto A)
- Vaihe: V8
- Vaatimukset: B7, B9, EV-01–EV-08, VR-06–VR-08, A9, A10

## Tilanne

Prototyypin tehtävä oli selvittää, riittääkö paikallinen tunnistus iPhone 11 Pro Maxilla päätöskriteereihin (B7). Mukana olivat seuraavat menetelmät:

| Menetelmä | Tila |
| --- | --- |
| M1 PaddleOCR | Pääehdokas (päätös 0006) |
| M2 Tesseract | Vertailukohta, heikompi |
| M3 kuva–kielimalli | Päätetty V7:ssä, ei kestä laitteella (päätös 0010) |
| M4 Live Text | Vertailukohta, heikompi |
| M5 PDF-tekstikerros | Sähköiset kuitit |

Sovellus valitsee menetelmän itse: kuvat luetaan M1:llä ja PDF:t M5:llä.

**Poikkeama suunnitelmasta:** testijoukko mitattiin vain tietokoneella. Käyttäjä päätti 3.12.2026 jättää iPhone-ajot tekemättä, koska tulos ei voinut muuttaa johtopäätöstä. Kehitysjoukossa iPhone oli tarkkuudessa tietokoneen tasolla tai hieman sen alla (valokuvien rivit 24/30 iPhonella ja 26/30 tietokoneella). Siksi tietokoneen tulos on testijoukossakin todennäköisesti yläraja.

## Tulokset B7:n kriteereihin

Testijoukko: 5 kuittia (4 valokuvaa, 1 PDF), 22 riviä, ajo `pc-v8-app`, versio 0.5.0.

| Kriteeri | Raja | Tulos | Täyttyy |
| --- | --- | --- | --- |
| Kuitit 0–1 korjauksella (EV-01) | ≥ 90 % | 1/5 = 20 % | Ei |
| Rivitarkkuus (EV-02) | ≥ 95 % | 10/22 = 45 % (95 %:n luottamusväli 27–65 %) | Ei |
| Laskentatestit (EV-03) | 100 % | Kaikki läpi | Kyllä |
| Kaatumiset iPhonella (EV-04) | 0 / ≥ 20 peräkkäistä ajoa | 0 / 64 (kehitysjoukko, versiot 0.2.0–0.3.0); testijoukkoa ei ajettu iPhonella | Kehitysjoukolla kyllä |
| Virheistä merkitty epävarmaksi | ≥ 90 % | 20/21 = 95 % | Kyllä |
| Tunnistusaika iPhonella (EV-05, tavoite) | ≤ 10 s | Mediaani 4,1 s, enintään 9,0 s (kehitysjoukko); PDF 0,1 s | Kyllä |
| Mallin ensilataus (EV-06) | Raportoidaan | Ei mitattu erikseen; 12,9 Mt omalta sivustolta | – |
| Mallien tallennustila | Raportoidaan | 12,9 Mt (M1); PDF-lukija ei tarvitse mallia | – |

Kuittityypeittäin:

| Kuittityyppi | Kehitysjoukko | Testijoukko |
| --- | --- | --- |
| PDF-kuitit (M5) | 10/10 riviä | 3/3 riviä, kuitti oikein |
| Kuvakaappaukset (M1) | 15/15 riviä | Ei testijoukossa |
| Valokuvat (M1) | 24/30 (iPhone), 26/30 (tietokone) | 7/19 riviä, 0/4 kuittia |

## Johtopäätökset

1. **Valokuvien tunnistus ei täytä kriteerejä.** Ero kehitys- ja testijoukon välillä on suuri: kehitysjoukossa 87 % rivistä oli oikein, testijoukossa 37 %. Jäsennin on siis sovittunut kehitysjoukon kuitteihin eikä yleisty uusiin ketjuihin ja asetteluihin. Testijoukossa oli 14 ylimääräistä ja 5 puuttuvaa riviä, ja korjauksia oli keskimäärin noin 8 valokuvakuittia kohden. Aineisto on pieni (16 kuittia), joten luvut ovat epätarkkoja, mutta ero 95 %:n rajaan on joka tapauksessa selvä.
2. **Virheet näkyvät käyttäjälle.** 95 % virheellisistä riveistä merkittiin epävarmoiksi, ja summien erotus näytetään (VR-08). Käyttäjä näkee siis, mitkä rivit pitää tarkistaa. Silloinkin, kun tunnistus menee väärin, laskenta ei vääristy huomaamatta, kunhan rivit tarkistetaan.
3. **PDF-kuitit ja kuvakaappaukset ovat luotettavia** (kaikki rivit oikein). Kun kauppa tarjoaa sähköisen kuitin, se on paras syöte.
4. **Laite kestää M1:n hyvin:** ei kaatumisia, noin 4 s ja 13 Mt.
5. **Pilvivaihtoehto (B9) ei ole käytettävissä:** käyttäjä päätti 3.12.2026, ettei pilvitunnistusta oteta käyttöön. Suunnitelman mukainen jatko (B7: kriteerien jäädessä täyttymättä siirrytään B9:n tarkistuksiin) ei siksi ole mahdollinen, ja jatkosta tarvitaan uusi päätös.

## Vaihtoehdot

| Vaihtoehto | Hyödyt | Haitat |
| --- | --- | --- |
| **A. Kuittilaskuri paikallisella tunnistuksella; tunnistus on luonnos, jonka käyttäjä tarkistaa** (suositus) | 0 €, ei palvelinta, kuva ei poistu puhelimesta. PDF:t ja kuvakaappaukset oikein. Epävarmat rivit ja summien erotus ohjaavat korjauksia. Valmiit osat (laskenta, PWA, tunnistus) voidaan käyttää sellaisinaan. | Valokuvissa korjattavaa on noin 8 kohtaa kuittia kohden (testijoukko). EV-01 ja EV-02 muuttuvat tavoitteiksi, eivätkä ne enää ole hyväksymisehtoja. |
| B. Lisää tarkkuustyötä ennen sovellusta | Voi parantaa valokuvien tulosta | Vaatii 15–30 uutta kuittia ja uuden testijoukon, koska nykyinen on nyt käytetty. Hyöty on epävarma, ja sovellus viivästyy. |
| C. Pilvitunnistus (B9) | Todennäköisesti tarkin | Käyttäjä hylkäsi sen |
| D. Ei tunnistusta, rivit syötetään käsin | Yksinkertaisin | Hitain käyttää. Hukkaa PDF-kuittien ja kuvakaappausten valmiin tunnistuksen. |

## Ehdotus

Valitaan **A**, ja tarkkuutta parannetaan myöhemmin käytön ohessa:

- Varsinainen kuittilaskuri tehdään vaatimusten VR-01–VR-18 mukaan. Tunnistettu kuitti on aina luonnos, ja käyttöliittymä ohjaa tarkistamaan merkityt rivit ja summien erotuksen ennen jakoa (VR-06–VR-08).
- Ohjeessa suositellaan sähköistä kuittia (PDF) tai kuvakaappausta aina, kun kauppa tarjoaa sellaisen.
- EV-01 ja EV-02 muutetaan hyväksymisehdoista tavoitteiksi (tehty: REQUIREMENTS A7 ja muutoshistoria).
- Käytön aikana kertyvät kuitit voidaan lisätä aineistoon: uudet kuitit ensin testijoukkoon (B8). Jäsennintä parannetaan yleisillä säännöillä vasta, kun aineisto sen osoittaa.
- Prototyypin ylimääräiset menetelmät (M2 Tesseract, M4 Live Text) ja hylätyt esikäsittelyvalinnat jätetään pois lopullisesta sovelluksesta.

## Seuraukset

- Prototyyppi (V0–V8) päättyy. Kuittitestisovellus jää kehitystyökaluksi, kunnes lopullinen sovellus korvaa sen.
- A9:n pilviosuus ja Firebase (A10) jäävät käyttämättä. Niitä ei poisteta vaatimuksista ilman käyttäjän lupaa.
- Lopullisen sovelluksen toteutussuunnitelma laaditaan erikseen ja hyväksytetään ennen toteutusta.
