# Fichier de bus : coord-tasks.md

## Rôle
Ce fichier liste les tâches de coordination actives et en attente. Il sert de « tableau de bord » partagé entre COORD1 et les coordinateurs enfants (COORD2..N) pour suivre l'avancement des missions.

## Format
Chaque ligne représente une tâche au format Markdown tableau :
| id | horodatage | type | mission | statut | agent | priorite | note |

## Exemple
| id | horodatage | type | mission | statut | agent | priorite | note |
|---|---|---|---|---|---|---|---|
| task-20261231T120000Z-abc123 | 2026-12-31T12:00:00Z | TASK | Analyser logs RSI | en_cours | COORD2 | haute | En attente résultats |

## Initialisation
Ce fichier est créé automatiquement au premier démarrage du daemon `coord-polling` ou `coord-automation` s'il est absent. Ne pas éditer manuellement sauf pour ajuster les priorités.
