# Social-Webseite – Anleitung

Deine eigene Seite mit allen Kanälen, neuesten Uploads, Discord-Knopf, Twitch-Live-Anzeige und Letterboxd-Lieblingsfilmen. Sie läuft kostenlos auf GitHub Pages.

## Was automatisch passiert

| Was | Wie aktuell |
|---|---|
| Twitch „Gerade live“ + Stream | sofort, sobald jemand die Seite öffnet |
| Neueste YouTube-Videos | alle 2 Stunden (GitHub Action) |
| TikTok-Thumbnails, Letterboxd-Poster | alle 2 Stunden (für die Links in `config.json`) |
| TikTok-/Instagram-Posts selbst | du trägst neue Links in `config.json` ein |

## 1. Deine Daten eintragen

Alles steht in **`config.json`**. Ersetze die Platzhalter:

- `name`, `initials`, `tagline` – dein Name, deine Initialen, ein Satz über dich
- `avatar` (optional) – z. B. `"images/profil.jpg"`, wenn du ein Profilbild in den Ordner legst
- `discord` – dein Einladungslink (in Discord: Server → Leute einladen → Link nie ablaufen lassen)
- `twitch.channel` – dein Twitch-Name, `twitch.schedule` – dein Streamplan
- `channels` – Links zu allen Kanälen (`youtube`, `tiktok`, `instagram`, `twitch`, `x` oder beliebige andere)
- `youtube.handle` – z. B. `"@deinkanal"`, `count` = wie viele Videos angezeigt werden
- `posts` – TikTok-/Instagram-Posts. Bei TikTok reicht der Link. Bei Instagram am besten `title` und ein Bild (`image`) angeben
- `letterboxd.user` und `letterboxd.films` – Titel, Jahr und Letterboxd-Link je Film (Poster werden automatisch geholt)

## 2. Auf GitHub veröffentlichen

1. Auf <https://github.com> ein Konto anlegen.
2. Oben rechts **+ → New repository**. Name z. B. `deinname.github.io` (dann wird die Adresse `https://deinname.github.io`). Auf **Public** stellen und **Create repository** klicken.
3. Auf der leeren Repo-Seite **uploading an existing file** anklicken und den **gesamten Inhalt** dieses Ordners hineinziehen.
   Wichtig: der Ordner `.github` muss mit. Wird er im Browser nicht angezeigt, nimm **GitHub Desktop** (<https://desktop.github.com>) oder sag Claude Bescheid, dann geht es per Befehl.
4. **Settings → Pages**: bei *Source* „Deploy from a branch“, Branch `main`, Ordner `/ (root)` → **Save**.
5. **Actions**-Tab → „Uploads aktualisieren“ → **Run workflow**. Danach sind die ersten Videos und Poster drin.

Nach 1–2 Minuten ist die Seite unter deiner Adresse erreichbar.

## 3. Später etwas ändern

`config.json` auf GitHub öffnen → Stift-Symbol → ändern → **Commit changes**. Das Update-Skript läuft dann sofort von selbst.

## Lokal ansehen

```
node scripts/serve.mjs
```
Dann <http://localhost:5173> öffnen. `node scripts/update.mjs` holt die Daten lokal.

## Hinweise

- GitHub pausiert zeitgesteuerte Actions, wenn im Repo 60 Tage lang nichts passiert. Solange neue Videos kommen, committet das Skript selbst und das passiert nicht. Sonst einfach im Actions-Tab wieder aktivieren.
- Instagram blockiert automatische Abfragen. Deshalb dort Titel und Bild selbst angeben.
