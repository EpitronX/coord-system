# Coord System

Système de coordination multi-agents extrait de MidasERP.

Ce dépôt contient la configuration, les templates et les scripts utilisés pour orchestrer des sessions d'agents (coordinateurs / sous-agents) de manière reproductible.

## Contenu

- `config/` — Configuration du projet et de la coordination (`coordination.yaml`, `project.yaml`, environnements, plugins).
- `templates/` — Templates Handlebars pour les bootstraps coordinateurs (`bootstrap-coord1`, `bootstrap-coordn`) et les agents.
- `scripts/` — Scripts utilitaires de coordination (statut, santé, verrous, ACK, RSI, etc.).
- `core/` — Noyau du système (à compléter).
- `docs/` — Documentation (à compléter).

## Origine

Structure initiale copiée depuis `MidasERP/.coord/` (commit initial).

## Utilisation

1. Adapter `config/project.yaml` et `config/coordination.yaml` au projet cible.
2. Générer les bootstraps à partir des templates dans `templates/`.
3. Utiliser les scripts de `scripts/` pour le suivi (health, status, locks, RSI).

## Notes

- Les fichiers de configuration contiennent des valeurs d'exemple : les ajuster avant usage.
- Aucun secret ne doit être committé dans ce dépôt.
