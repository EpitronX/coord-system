# Fichier de bus : phase1-coord-registry.md

## Rôle
Registre des coordinateurs actifs (COORD1..N). Suit les connexions, missions en cours, statuts et heartbeats. Utilisé par `coord-polling` pour détecter le parallélisme excessif et les heartbeats stale.

## Format
Tableau Markdown 7 colonnes :
| id | horodatage | type | mission | statut | agent | note |

## Exemple
| coord-20261231T120000Z-abc123 | 2026-12-31T12:00:00Z | COORD2 | Analyser logs RSI | actif | COORD2 | - |

## Synchronisation
Géré par `scripts/coord-health.ts --sync-registry` (créé au besoin avec en-tête seulement).

## Initialisation
Créé automatiquement par `coord-health --sync-registry` au premier appel si absent.
