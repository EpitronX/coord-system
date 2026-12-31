# Fichier de bus : coord-protocol.md

## Rôle
Spécification du protocole de communication sur le bus de coordination. Définit les formats de messages, types valides, familles de colonnes, conventions d'horodatage, et règles de validation (utilisé par `coord-doctor.ts`).

## Format
Document Markdown de référence technique :
- **Familles de messages** : 5 champs (CONNECT, ACK COORD1, HEARTBEAT, INSTRUCTION COORD1, GO COORD1) ou 6 champs (TASK, REPORT, AUDIT)
- **Types valides** : liste exhaustive (CONNECT, TASK, REPORT, AUDIT, WAIT, HEARTBEAT, ACK COORD1, GO COORD1, INSTRUCTION COORD1, RSI, CONFLIT, FIX, NETTOYAGE, RESTAURATION)
- **Horodatages** : ISO8601 UTC obligatoire (suffixe Z ou +00:00)
- **IDs** : format `coord-YYYYMMDDTHHMMSSZ-[a-z0-9]{6}` pour registres, `task-...` ou `handoff-...` pour autres

## Exemple (extrait)
### Famille 5 champs
| Type | Horodatage | ID | Mission | Statut |
|---|---|---|---|---|
| CONNECT | 2026-12-31T12:00:00Z | coord-abc123 | Connexion COORD2 | ok |

### Famille 6 champs
| Type | Horodatage | ID | Message | Statut | Lock |
|---|---|---|---|---|---|
| TASK | 2026-12-31T12:00:00Z | task-abc123 | Analyser logs | en_cours | lock-xyz |

## Validation
Vérifiée par `scripts/coord-doctor.ts` (structure, types, timestamps, doublons).

## Initialisation
Créé au premier démarrage de `coord-doctor` si absent. Contenu figé (document de référence).

## Mise à jour
Uniquement par COORD1 lors d'évolution du protocole (rare).
