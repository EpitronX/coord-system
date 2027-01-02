# Fichier de bus : master-directives.md

## Rôle
Directives stratégiques émises par COORD1 pour guider l'ensemble du système de coordination. Contient les décisions d'architecture, règles de gouvernance, seuils d'alerte et politiques globales.

## Format
Sections Markdown structurées :
- **Gouvernance** : règles de décision, seuils d'escalade
- **Architecture** : choix techniques validés, patterns obligatoires
- **Sécurité** : politiques d'accès, rotation secrets, audit
- **Opérations** : seuils RSI, health checks, maintenance

## Exemple
## Gouvernance
- Parallélisme max : 10 coordinateurs (COORD1 + 9 COORDN)
- QA obligatoire après chaque vague : lint → typecheck → test → build

## Sécurité
- Aucun secret committé dans le dépôt.
- R23 : preuves matérielles obligatoires (jamais de conformité déclarée sans preuve).
- R24 : boucle fermée (ACCUSÉ terminal, anti-boucle, fidélité des ordres).


## Ordonnancement (graphe de dépendances)
- Paralléliser par défaut, sérialiser seulement sur dépendance réelle (réf. MidasERP n°9 / §11.12, incident v1.0.1 2027-01-01).
- Avant attribution : cartographier les scopes fichiers ; scopes disjoints → dispatch parallèle obligatoire (≤10 sous-agents, vagues G1..G10).
- Sérialisation uniquement si dépendance fichier/ordre logique, justification bus `[ETAT id=X-SERIAL] raison=...`.
- Re-mapper les slots après chaque livraison ; quota partagé ≠ raison de sérialiser ; auto-audit si slot libre + travail disjoint.
## Initialisation
Créé au premier démarrage de `coord-automation` si absent. Contenu minimal : en-tête + sections vides.

## Mise à jour
Uniquement par COORD1 via `coord-responder` (type INSTRUCTION COORD1).
