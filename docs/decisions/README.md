# Tekniset päätökset

Merkittävät tekniset päätökset kirjataan tähän hakemistoon lyhyinä päätösdokumentteina. Suunnitteluvaiheen päätökset on kirjattu `docs/REQUIREMENTS.md`- ja `docs/IMPLEMENTATION_PLAN.md`-tiedostoihin sekä `PROGRESS.md`:n päätöstaulukkoon.

Nimeäminen: `NNNN-lyhyt-kuvaus.md`, esimerkiksi `0001-ocr-library-choice.md`. Numerot juoksevat, eikä vanhoja päätöksiä poisteta: korvattu päätös merkitään tilaan "Korvattu" ja siihen viitataan uudesta.

## Pohja

```markdown
# NNNN Otsikko

- Päivä: VVVV-KK-PP
- Tila: Ehdotettu | Hyväksytty | Korvattu (→ NNNN)
- Vaihe: V0–V8
- Vaatimukset: esim. TV-12, EV-08

## Tilanne
Mikä ongelma tai kysymys ratkaistaan ja miksi nyt.

## Päätös
Mitä päätettiin, yhdellä tai kahdella lauseella.

## Vaihtoehdot
| Vaihtoehto | Hyödyt | Haitat |
| --- | --- | --- |

## Perusteet
Mittaukset, lähteet ja syyt valintaan.

## Seuraukset
Mitä päätöksestä seuraa: uudet riippuvuudet, rajoitteet, jatkotyö.
```
