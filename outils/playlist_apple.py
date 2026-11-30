"""Récupère la liste des titres d'une playlist Apple Music PUBLIQUE à partir de son lien.

Lancé par GitHub Actions (aucun mot de passe, aucune clé : on lit la page publique comme un navigateur).
Écrit playlists/<id>.json et met à jour playlists/index.json, que le jeu propose ensuite à l'import.
"""
import html
import json
import os
import re
import sys
import urllib.request
from datetime import date

LIEN = os.environ.get("LIEN", "").strip()
MOTIF = re.compile(r"^https://(?:embed\.)?music\.apple\.com/[a-z]{2}/playlist/[^/?#\s]*/?(pl\.[A-Za-z0-9.\-]+)")


def lire(url):
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        "Accept-Language": "fr-FR,fr;q=0.9",
    })
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read(8_000_000).decode("utf-8", "replace")


def depuis_serveur(page):
    """Données intégrées par Apple dans la page (titre + artiste de chaque morceau)."""
    m = re.search(r'<script[^>]*id="serialized-server-data"[^>]*>(.*?)</script>', page, re.S)
    if not m:
        return []
    try:
        data = json.loads(m.group(1))
    except ValueError:
        return []
    out, vus = [], set()

    def parcourir(x):
        if isinstance(x, dict):
            t, a = x.get("title"), x.get("artistName")
            if isinstance(t, str) and isinstance(a, str) and t and a:
                cle = (t.lower(), a.lower())
                if cle not in vus:
                    vus.add(cle)
                    out.append({"t": t, "a": a})
            for v in x.values():
                parcourir(v)
        elif isinstance(x, list):
            for v in x:
                parcourir(v)

    parcourir(data)
    return out


def depuis_jsonld(page):
    """Secours : données schema.org de la page."""
    out = []
    for bloc in re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', page, re.S):
        try:
            d = json.loads(bloc)
        except ValueError:
            continue
        for piste in (d.get("track") or []) if isinstance(d, dict) else []:
            t = piste.get("name")
            art = piste.get("byArtist")
            if isinstance(art, list):
                art = art[0] if art else {}
            a = art.get("name") if isinstance(art, dict) else ""
            if t:
                out.append({"t": t, "a": a or ""})
    return out


def main():
    m = MOTIF.match(LIEN)
    if not m:
        sys.exit("Lien invalide : il doit ressembler à https://music.apple.com/fr/playlist/nom/pl.xxxx")
    ident = m.group(1)
    page = lire(LIEN)
    titres = depuis_serveur(page) or depuis_jsonld(page)
    # La page ajoute parfois des suggestions après la playlist : on garde le nombre exact de morceaux annoncé.
    annonces = len(re.findall(r'<meta[^>]*property="music:song"', page))
    if annonces and len(titres) > annonces:
        titres = titres[:annonces]
    nom = re.search(r'<meta[^>]*property="og:title"[^>]*content="([^"]*)"', page)
    nom = html.unescape(nom.group(1)) if nom else "Playlist Apple Music"
    nom = re.sub(r"\s+(par|by)\s+.+$", "", re.sub(r"\s*(sur|on|-|–)\s*Apple\s*Music\s*$", "", nom)).strip()[:60] or "Playlist Apple Music"
    print(f"Playlist : {nom} · {len(titres)} morceaux (annoncés par Apple : {annonces or '?'})")
    for x in titres[:5]:
        print("  ", x["t"], "—", x["a"])
    if not titres:
        sys.exit("Aucun morceau trouvé : la playlist est-elle bien publique ?")
    titres = titres[:300]
    os.makedirs("playlists", exist_ok=True)
    with open(f"playlists/{ident}.json", "w", encoding="utf-8") as f:
        json.dump({"id": ident, "nom": nom, "lien": LIEN, "date": date.today().isoformat(), "titres": titres}, f, ensure_ascii=False, indent=1)
    try:
        index = json.load(open("playlists/index.json", encoding="utf-8"))
    except (OSError, ValueError):
        index = []
    index = [p for p in index if p.get("id") != ident]
    index.insert(0, {"id": ident, "nom": nom, "nb": len(titres), "date": date.today().isoformat()})
    with open("playlists/index.json", "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
