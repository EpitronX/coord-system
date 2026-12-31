# Fichier de bus : handoff-coordinateurs.md

## Rôle
Journal des transferts de responsabilité entre coordinateurs (COORD1 → COORDN, COORDN → COORDN, COORDN → COORD1). Assure la traçabilité des passages de relais et la continuité des missions.

## Format
Tableau Markdown :
| id | horodatage | de | vers | mission | contexte | statut |

## Exemple
| handoff-20261231T120000Z-abc123 | 2026-12-31T12:00:00Z | COORD1 | COORD2 | Analyser logs RSI | Contexte complet joint | transmis |

## Types de handoff
- **transmis** : responsabilité transférée, acquittement attendu
- **acquitte** : COORDN confirme la reprise
- **retour** : mission terminée, résultats remis à COORD1
- **escalade** : problème bloquant remonté à COORD1

## Initialisation
Créé automatiquement par `coord-polling` au premier handoff détecté si absent.
