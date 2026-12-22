# pwa-apps

Sovellusportaali: lista henkilökohtaisista PWA-sovelluksista iPhonen kotinäytölle. **<https://viggum.github.io/pwa-apps/>**

Portaali on pelkkä staattinen sivu (`index.html` ja `portal/portal.css`). Siinä ei ole koontia, riippuvuuksia eikä service workeria, eikä sitä asenneta kotinäytölle. GitHub Pages julkaisee `main`-haaran sellaisenaan.

## Sovellukset

Jokainen sovellus on omassa repositoriossaan ja asennetaan kotinäytölle omalta sivultaan.

| Sovellus | Repositorio | Osoite |
| --- | --- | --- |
| Kuittilaskuri | [Viggum/receipt-calculator](https://github.com/Viggum/receipt-calculator) | <https://viggum.github.io/receipt-calculator/receipt-calculator/> |
| Reseptikirja | [Viggum/cookbook](https://github.com/Viggum/cookbook) | <https://viggum.github.io/cookbook/> |

Rakenteen perustelut: [päätös 0012](https://github.com/Viggum/receipt-calculator/blob/main/docs/decisions/0012-portal-and-apps-in-own-repositories.md) kuittilaskurin repositoriossa.

## Uuden sovelluksen lisääminen

1. Tee sovellus omaan repositorioonsa ja julkaise se GitHub Pagesiin. Osoitteeksi tulee `https://viggum.github.io/<repositorio>/`.
2. Lisää portaalin `index.html`:n listaan uusi `<li>`: linkki `../<repositorio>/…` ja kuvake polulla `/<repositorio>/…/icon-180.png`.
3. Tarkista julkaisun jälkeen, että linkki ja kuvake toimivat.

Kaikki sovellukset jakavat saman alkuperän (`viggum.github.io`) ja siten välimuistit ja selaimen tallennustilan. Siksi jokaisella sovelluksella on oltava:

- **Yksilöllinen tunniste kaikkien repositorioiden kesken.** Välimuistien nimet alkavat `<tunniste>-` ja tallennusavaimet `<tunniste>:`, eikä tunniste saa alkaa toisen sovelluksen tunnisteella ja viivalla (esim. `receipt` ja `receipt-lab` eivät käy yhdessä).
- **Oma manifest, jossa `id` on absoluuttinen polku** (`/<repositorio>/…/`), sekä oma `scope` ja service worker, jotka rajautuvat sovelluksen omaan hakemistoon.
- **Tiukka CSP jokaisella sivulla.**

Portaalin CSP sallii vain saman alkuperän kuvat (`img-src 'self'`), joten kuvakkeet viitataan polulla eikä ulkoisella osoitteella.
