# Guide développeur — coord-system

## Architecture

- `config/` : source de vérité de la configuration (projet, coordination, environnements, plugins).
- `templates/` : templates Handlebars (`.hbs`) pour générer les agents, bootstraps et scripts.
- `core/` :
  - `config-loader.ts` — lecture/validation YAML.
  - `template-engine.ts` — rendu Handlebars.
  - `plugin-manager.ts` — découverte/chargement des plugins.
  - `installer.ts` — installation dans un projet cible.
- `scripts/` : scripts opérationnels exécutables via `tsx`.

## Conventions

- TypeScript strict, ESM (`"type": "module"`).
- Noms en français quand ils relèvent du métier/coordination.
- Pas de dépendance à une base de données.
- Les scripts doivent rester idempotents et sûrs (pas de suppression destructive sans garde).

## Ajouter un template

1. Créer le fichier dans `templates/` (suffixe `.hbs`).
2. Utiliser les variables du contexte (`project`, `coordination`, `env`).
3. Déclarer le rendu dans `core/installer.ts` si nécessaire.

## Ajouter un plugin

1. Créer `config/plugins/<nom>.yaml` selon le schéma de `example-plugin.yaml`.
2. Implémenter le hook référencé.
3. Vérifier avec `npm run typecheck`.

## Tests / vérification

Validation de base :

```bash
npm run typecheck
npm test
npm run build
```
