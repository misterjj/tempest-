#!/bin/sh
# Prépare le site des prises (projet Cloudflare Pages « tempest-sons ») : seulement les fichiers
# audio de la bibliothèque, et leurs en-têtes. Ni LISEZMOI.txt ni sources.json : ils restent chez nous.
#   TEMPEST_SONS : dossier des prises (../tempest-sons par défaut)
#   SONS_SITE    : dossier produit, à déployer (../tempest-sons-site par défaut)
set -eu
cd "$(dirname "$0")/.."
SOURCE="${TEMPEST_SONS:-../tempest-sons}"
SITE="${SONS_SITE:-../tempest-sons-site}"
mkdir -p "$SITE"
# --delete : une prise retirée de la bibliothèque disparaît aussi du site.
rsync -a --delete --include='*.m4a' --exclude='*' "$SOURCE"/ "$SITE"/
# Les en-têtes : lisibles depuis l'extension (le moteur lit les prises par fetch, en CORS), et
# gardés une semaine par le navigateur. Une prise changée doit donc changer de nom.
cat > "$SITE/_headers" <<'HEADERS'
/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=604800
  X-Content-Type-Options: nosniff
HEADERS
echo "$(find "$SITE" -name '*.m4a' | wc -l | tr -d ' ') prises, $(du -sh "$SITE" | cut -f1), dans $SITE"
# Déployer depuis ce dossier (pnpm deploy:sons) : depuis le dépôt, wrangler y joindrait le dossier
# functions/ de l'extension (les fonctions Patreon), qui n'ont rien à faire sur ce site.
