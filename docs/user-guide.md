# Guide utilisateur — coord-system

## Objectif

`coord-system` fournit le protocole et les scripts de coordination multi-agents (COORD1 racine, COORD2..N enfants, sous-agents) pour piloter des travaux parallèles en toute sécurité.

## Prérequis

- Node.js 22+
- `npm install`

## Installation dans un projet cible

```bash
npm run coord:install -- --target=C:\projets\MonProjet --env=development
```

Options :

- `--source` : racine du repo coord-system (défaut : cwd)
- `--target` : projet cible où installer `.coord/`
- `--env` : `development` | `staging` | `production`
- `--dry-run` : affiche les actions sans écrire

## Commandes utiles

- `npm run coord:status` — état de la coordination
- `npm run coord:health` — santé des agents/locks
- `npm run coord:doctor` — diagnostic
- `npm run locks:clean` — purge des locks orphelins
- `npm run rsi:loop` — boucle RSI (OBSERVE/ANALYZE/FIX/VERIFY)

## Règles clés

- Max 10 sous-agents en parallèle.
- 1 fichier = 1 agent max.
- QA sur HEAD committé (jamais sur working tree sale).
- Locks orphelins purgés avant tout push.
- Human-in-the-loop pour changements d'architecture, migrations, sécurité.
