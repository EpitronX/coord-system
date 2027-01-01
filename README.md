# Coord System

Système de coordination multi-agents extrait de MidasERP.

Ce dépôt contient la configuration, les templates et les scripts utilisés pour orchestrer des sessions d'agents (coordinateurs / sous-agents) de manière reproductible.

## Contenu

- `config/` - Configuration du projet et de la coordination (`coordination.yaml`, `project.yaml`, environnements, plugins).
- `templates/` - Templates Handlebars pour les bootstraps coordinateurs (`bootstrap-coord1`, `bootstrap-coordn`) et les agents.
- `scripts/` - Scripts utilitaires de coordination (statut, santé, verrous, ACK, RSI, etc.).
- `core/` - Noyau du système (chargement config, rendu templates, plugins, installateur).
- `docs/` - Documentation et bus de coordination.

## Origine

Structure initiale copiée depuis `MidasERP/.coord/` (commit initial).

## Utilisation

1. Adapter `config/project.yaml` et `config/coordination.yaml` au projet cible.
2. Générer les bootstraps à partir des templates dans `templates/`.
3. Utiliser les scripts de `scripts/` pour le suivi (health, status, locks, RSI).

## Notes

- Les fichiers de configuration contiennent des valeurs d'exemple : les ajuster avant usage.
- Aucun secret ne doit être committé dans ce dépôt.

## Compatibilité Node.js

- **Version requise : Node 22 LTS** (`engines: { "node": ">=22 <23" }` dans `package.json`).
- Node 26+ n'est **pas supporté** pour les daemons (`coord-polling`, `coord-automation`, `coord-responder`) en raison de changements de comportement sur `setInterval`/`setTimeout` et `timer.unref()` qui causent des détections de heartbeat stale erronées (faux positifs) et de la dérive d'intervalle.
- Les daemons utilisent le pattern « recursive setTimeout » (planification du prochain tick à la fin du traitement courant) au lieu de `setInterval` pour garantir un intervalle stable et une libération propre de l'event loop.
- Pour la production, utiliser `nvm use 22` ou un conteneur basé sur `node:22-alpine`.
