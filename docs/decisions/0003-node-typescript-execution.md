# 0003 Ydinkoodin ajaminen Nodessa ilman koontia

- Päivä: 2026-12-03
- Tila: Hyväksytty 2026-12-03 (V2:n hyväksynnän yhteydessä)
- Vaihe: V2
- Vaatimukset: CLAUDE.md "Sama ydinkoodi ajetaan selaimessa ja Nodessa", A11

## Tilanne

Mittaustyökalu (`tools/bench/`) ajaa samaa ydinkoodia (`shared/receipt-core/`) kuin selainsovellus. Vite kääntää koodin selaimelle, mutta Nodessa tarvitaan tapa ajaa TypeScriptiä.

## Päätös

Node 24 ajaa TypeScript-tiedostot suoraan (sisäänrakennettu tyyppien poisto). Siksi:

- suhteelliset tuonnit kirjoitetaan `.ts`-päätteellä (`import { splitReceipt } from './split.ts'`); Vite ja TypeScript hyväksyvät tämän (`allowImportingTsExtensions`)
- käytetään vain poistettavissa olevaa TypeScript-syntaksia (`erasableSyntaxOnly`: ei `enum`, `namespace` eikä parametri-ominaisuuksia)
- työkalu ajetaan komennolla `npm run bench` (`node tools/bench/cli.ts`).

## Vaihtoehdot

| Vaihtoehto | Hyödyt | Haitat |
| --- | --- | --- |
| **Valittu:** Noden oma TypeScript-tuki | Ei riippuvuuksia eikä koontivaihetta | `.ts`-päätteet tuonneissa; rajoitettu syntaksi |
| tsx tai ts-node | Ei päätevaatimusta | Uusi riippuvuus |
| Erillinen koonti (tsc/Vite) Nodelle | Mikä tahansa syntaksi | Lisävaihe ja konfiguraatio |

## Perusteet

Kokeiltu 2026-12-03 Node 24.16.0:lla: `.ts`-päätteinen tuonti toimii, pääte puuttuessa `ERR_MODULE_NOT_FOUND`. TypeScript-tarkistus valvoo molemmat säännöt, joten virhe näkyy jo `npm run typecheck` -vaiheessa.

## Seuraukset

- Kaikki uusi koodi `shared/`- ja `tools/`-hakemistoissa noudattaa sääntöjä; sovellusten selainkoodi saa myös käyttää niitä yhtenäisyyden vuoksi.
- Raskaat selainkirjastot (esim. onnxruntime-web) voivat vaatia Nodessa eri paketin tai sovittimen; ratkaistaan V4:ssä moottorikohtaisesti.
