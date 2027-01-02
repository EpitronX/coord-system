# Fichier de bus : coord-protocol.md

## Rôle
Spécification du protocole de communication sur le bus de coordination. Définit les formats de messages, types valides, familles de colonnes, conventions d'horodatage, règles de validation (utilisé par `coord-doctor.ts`) et le protocole R24 (boucle fermée).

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

## R24 — Communication en boucle fermée (performatives normalisées)
Tout ordre opérationnel suit le cycle : **ÉMISSION → ACCUSÉ-INTERPRÉTATION → VALIDATION → EXÉCUTION → PREUVE → VÉRIFICATION COORD1**.

Performatives bus (à utiliser dans le champ Message/Statut selon le contexte) :
| Performative | Sens | Émetteur typique | Terminal ? |
|---|---|---|---|
| `[ORDRE]` | Instruction avec id-message + contrat 5 champs | COORD1 | Non |
| `[ACCUSÉ]` | Reformulation intention + étapes + risques | COORDN | **OUI (terminal, jamais de réponse)** |
| `[ETAT]` | Progression intermédiaire | COORDN | Non |
| `[PREUVE]` | Preuve matérielle (commit, fichier, ligne bus) | COORDN | Non |
| `[ETAT-BLOQUE]` | Blocage après 2 tentatives max / sous-tâche | COORDN | Non (attend décision COORD1) |
| `[ETAT-FIN]` | Fin de mission + résumé + stats + reliquats | COORDN | Non (déclenche vérification COORD1) |

Règles R24 :
- L'**ACCUSÉ est terminal** : n'y répondre jamais (anti-boucle d'acquittement).
- **Fidélité** : un COORDN transmet l'intention exacte sans l'élargir.
- **Anti-boucle** : max 2 tentatives/sous-tâche → `[ETAT-BLOQUE]` puis tâche suivante.
- **Silence radio > 20 min** → escalade COORD1.
- **Preuve matérielle** (R23) : aucune conformité déclarée sans artefact vérifiable.

## Ordonnancement (graphe de dépendances) — dispatch parallèle
Règle opérationnelle (référence croisée MidasERP n°9 / §11.12 ; incident v1.0.1 MidasERP 2027-01-01) :
1. **Cartographier les scopes AVANT attribution** (fichiers impactés par tâche) → graphe de dépendances.
2. **Scopes disjoints → dispatch parallèle OBLIGATOIRE** (≤10 sous-agents, vagues disjointes G1..G10). Jamais sérialiser sans conflit de fichier.
3. **Sérialisation UNIQUEMENT sur dépendance réelle** (fichier/ordre logique) + justification tracée au bus : `[ETAT id=X-SERIAL] raison=<...>`.
4. **Re-mapper les slots après CHAQUE livraison** (slot libre + travail disjoint prêt → dispatch immédiat).
5. **Quota partagé ≠ raison de sérialiser** (rapports partiels honnêtes prévus).
6. **Auto-audit** : agent livre + slot libre + travail disjoint existant → alerter COORD1.

## Validation
Vérifié par `scripts/coord-doctor.ts` (structure, types, timestamps, doublons).

## Initialisation
Créé au premier démarrage de `coord-doctor` si absent. Contenu figé (document de référence).

## Mise à jour
Uniquement par COORD1 lors d'évolution du protocole (rare).
