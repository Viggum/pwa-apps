# CLAUDE.md – pwa-apps (sovellusportaali)

Staattinen sovellusportaali GitHub Pagesissa (`/pwa-apps/`): `index.html` ja `portal/portal.css`. Sovellukset ovat omissa repositorioissaan (Kuittilaskuri: `Viggum/receipt-calculator`, Reseptikirja: `Viggum/cookbook`). Rakenteen perustelut: päätös 0012 kuittilaskurin repositoriossa.

## Säännöt

- **Ei koontia, riippuvuuksia eikä service workeria.** Portaali ei ole asennettava (ei manifestia). Pages julkaisee `main`-haaran juuren sellaisenaan ("Deploy from a branch"); `.nojekyll` ohittaa Jekyllin.
- **CSP säilyy tiukkana:** ei skriptejä, ei ulkoisia osoitteita; kuvakkeet saman alkuperän poluilla (`/<repositorio>/…`).
- **Uusi sovellus** = oma repositorio + yksi `<li>` portaalin listaan. Sovellusten yhteiset säännöt (yksilöllinen tunniste kaikkien repositorioiden kesken, absoluuttinen manifest-`id`) README:ssä.
- **Kehitystyökaluja ei listata** (esim. Kuittitesti).
- Ei oikeita kuitteja, henkilötietoja eikä salaisuuksia; repositorio on julkinen. 0 € (ei maksullisia palveluita).
- Kommunikointi käyttäjän kanssa suomeksi. Pyydä lupa ennen commitia ja pushia.

## Tarkistus muutoksen jälkeen

Testejä ei ole. Tarkista julkaisun jälkeen: `https://viggum.github.io/pwa-apps/` avautuu, jokainen linkki ja kuvake vastaa 200, CSP-meta on ennallaan.
