# Fichier de bus : phase1-coord-log.md

## Rôle
Journal principal des opérations de coordination (famille REPORT 6 colonnes). Enregistre les événements CONNECT, TASK, REPORT, AUDIT, HEARTBEAT, ACK COORD1, GO COORD1, INSTRUCTION COORD1, RSI, CONFLIT, FIX, NETTOYAGE, RESTAURATION.

## Format
Lignes de tableau Markdown (6 colonnes pour TASK/REPORT/AUDIT, 5 colonnes pour les autres) :
| Type | Horodatage | ID | Mission/Message | Statut | Lock |

## Exemple
| REPORT | 2026-12-31T12:00:00Z | task-abc123 | Analyse logs RSI | ok | - |

## Rotation
Géré par `scripts/rotate-coord-log.ts` (garde 500 lignes, archive le reste dans `docs/coord-log-archive-YYYY-MM-DD.md`).

## Initialisation
Créé automatiquement par `coord-responder` ou `coord-polling` au premier écriture si absent.
