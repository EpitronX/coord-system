# RSI — Passe finale coord-system (R19 recherche en ligne)

- **Date** : 2027-01-01
- **Périmètre** : repo `coord-system` (bootstraps, scripts, docs bus, RSI loop)
- **Auteur** : sous-agent devops-sec (passe ponctuelle, autonomie totale)
- **Règle** : R19 (recherche en ligne obligatoire) + R18 (100 % périmètre autonome)

## Synthèse par axe

### Axe A — Méthodologies RSI / auto-amélioration d'agents (récence 2025-2026)

**Sources (5) :**
1. Arize AI, « Self-improving agents: how to prove each update » (2026-08-27) — https://arize.com/resources/self-improving-agents
2. Nir Adler, « How We Make AI Agents Improve Themselves - Piece by Piece » (2026-11-22) — https://blog.niradler.com/how-to-make-ai-agents-improve-themselves
3. Google Developers Blog, « Self evolving AI in practice: Six emerging enterprise patterns » (2026-12-18) — http://developers.googleblog.com/en/self-evolving-ai-in-practice-six-emerging-enterprise-patterns
4. SaferAI, « When AI Checks AI: A Governance Structure for Recursive Self-Improvement » (2026-12-03) — https://www.safer-ai.org/research/when-ai-checks-ai-a-governance-structure-for-recursive-self-improvement
5. Qiita (mhamadajp), « 自己改善AIを本番に入れる前に──RSIを変更管理・評価・停止設計として実装する » (2026-10-16) — https://qiita.com/mhamadajp/items/6ae57fdbad85220c8fb5

**Points clés applicables à coord-system :**
- La RSI fiable est une **boucle** observe→discover→evaluate→propose→verify→promote, pas une feature (Arize). Notre `rsi-loop.ts` implémente déjà OBSERVE/ANALYZE/FIX/VERIFY ; le « promote/gate » est couvert par le human-in-the-loop (pending-approvals) — aligné.
- **Ne jamais modifier en place** le système en cours : proposer un changement versionné, le rejouer sur jeux représentatifs, ne garder que si gain > bruit et zéro régression (Nir Adler, gate « zero-regression »). Pour coord-system : les correctifs scripts/docs sont versionnés git (OK) ; les items architecture restent en pending (OK).
- **Contraintes/garde-fous non éditables** : évaluateur, critères, sécurité, sandbox, permissions, gate d'acceptation doivent être hors scope d'auto-modif (Arize « edit scope » ; Google « fail-closed admission gates » ; SaferAI R1-R13). Mapping coord-system : R23/R24, R10, R14, R16-R17 sont des règles de gouvernance non auto-modifiables par les enfants.
- **Séparer exécution et assurance** ; au moins une couche d'oversight indépendante ; stop plus facile à imposer qu'à lever (SaferAI). Mapping : COORD1 seul valide QA/push (R14/R8) ; enfants en sous-ensemble d'autorité.
- **Gestion du changement = config d'agent versionnée** (modèle, prompts, outils, permissions, evals, limites, rollback) — pas seulement le modèle (Qiita). Pertinent pour les bootstraps/templates : les traiter comme artefacts versionnés (déjà le cas).

### Axe B — Production-readiness SaaS / coordination multi-agents

**Sources (5) :**
1. Microsoft Learn, « Considerations for Multitenant Agentic Systems » (2026-09-25) — https://learn.microsoft.com/en-us/azure/architecture/guide/multitenant/considerations/agentic-systems
2. AWS, « Building multi-tenant agents with Amazon Bedrock AgentCore » (2026-05-21) — https://aws.amazon.com/blogs/machine-learning/building-multi-tenant-agents-with-amazon-bedrock-agentcore
3. AWS Prescriptive Guidance, « Data, operations, and testing (agentic AI multitenant) » — https://docs.aws.amazon.com/prescriptive-guidance/latest/agentic-ai-multitenant/data-operations-and-testing.html
4. AWS Samples, « Production Readiness | AgentCore Central » — https://aws-samples.github.io/sample-ac-central/docs/operate/production-readiness
5. NextOlive, « SaaS Architecture Checklist: 71 Items to Review » (2026-09-16) — https://nextolive.com/free-tools/saas-architecture-checklist

**Points clés applicables à coord-system :**
- **Contexte tenant/identité propagé à chaque frontière** (subagent invocation, handoff, tool call) et re-validé ; jamais de confiance implicite (MS Learn, AWS checklist « identity propagated through hops »). Mapping : R23 exige preuves matérielles par session enfant ; R24 impose ACCUSÉ d'interprétation + fidélité anti-amplification.
- **Observabilité structurée** : logs/traces corrélables avec identifiants session/tenant/acteur, audit des tool calls/handoffs, alertes sur anomalies (toutes sources). Mapping : bus append-only (phase1-coord-log, rsi-history JSONL), heartbeats/registry, traces de handoff — présent mais à garder cohérent.
- **Isolation / least privilege** : identités scoped, pas de compte partagé, namespaces isolés, tests cross-tenant (MS/AWS). Mapping : COORDN = sous-ensemble d'autorité COORD1, outils limités, pas de canal utilisateur (R10) — déjà formalisé.
- **Runbooks/SLOs/alertes** plutôt que métriques brutes (NextOlive). Mapping : `coord-health`, `coord-doctor`, `rsi-loop --deep` fournissent des signaux ; les seuils/alerting daemon restent un point d'attention opérationnel (Node v26).

### Axe C — Locks distribués / stale lock / daemon health-checks

**Sources (5) :**
1. HashiCorp Consul, « Sessions and distributed locks overview » (2026-03-31) — https://developer.hashicorp.com/consul/docs/automate/session
2. Shaken Fist, « Locks — Watchdog-assisted lock failover » — https://shakenfist.com/operator_guide/locks
3. Buglyst, « Distributed-lock checklist » — https://buglyst.com/learn/checklists/clarity-checklist-distributed-lock
4. Scixa, « Distributed Locks: Safety, Liveness, and Fencing Tokens in Production » (2026-10-20) — https://scixa.com/en/article/distributed-locks-fencing
5. mcp-agent-mail-rust, `disk_monitor.rs` (stalled lock wait detection, observational) — https://github.com/Dicklesworthstone/mcp_agent_mail_rust/blob/main/crates/mcp-agent-mail-server/src/disk_monitor.rs

**Points clés applicables à coord-system :**
- **Liveness vs safety** : un lock basé sur health-check/TTL peut libérer sur faux positif (sacrifie safety) ; sans health-check il faut intervention opérateur (sacrifie liveness). Consul documente explicitement ce compromis. Mapping coord-system : locks fichier + TTL 30 min (Règle bus) = compromis liveness ; `clean-locks.ts`/doctor assurent la reprise.
- **Le watchdog ne suffit pas si le thread de refresh survit** : un process « vivant mais bloqué » peut continuer à rafraîchir un lease → failover bloqué (Shaken Fist). Solution : watchdog sur la boucle principale + refresh lié à la liveness réelle. Mapping : nos daemons utilisent `setInterval`/timers Node ; le risque Node v26 (timing drift) est justement tracé en pending-approvals — cohérent.
- **Détection de stalls observabilité-first** : journaliser holder/waiter/âge d'attente comme preuve observationnelle (pas « deadlock proof ») avant action destructive (mcp-agent-mail-rust). Mapping : `coord-doctor`/`coord-health` doivent rester diagnostiques, pas destructifs par défaut.
- **Fencing token / monotonie** pour la vraie safety en écriture ; TTL seul ne protège pas d'un holder zombie (Scixa, Buglyst). Mapping : notre bus est fichier append-only (pas de store à fencing) — le risque est limité, mais les locks doivent rester des verrous de coordination (pas d'autorité d'écriture finale) et les commits git restent la preuve d'effet.
- **Tests chaos** : SIGSTOP > TTL puis vérifier rejet du holder stale (Buglyst). Hors périmètre auto ici, mais recommandé en backlog test.

### Axe D — Protocoles d'orchestration (closed-loop, performatives)

**Sources (5) :**
1. Martin Pilát (MFF CUNI), « Communication Protocols (FIPA) » — http://ktiml.mff.cuni.cz/~pilat/en/multiagent-systems/communication-protocols/
2. Yifang et al., « Toward the Science of Multi-Agent Communication » (compliance/closed-loop) — https://yifang99.github.io/Towards-The-Science-of-Agent-Communication
3. G²CP, « A Graph-Grounded Communication Protocol for Verifiable and Efficient Multi-Agent Reasoning » (2026) — https://arxiv.org/html/2602.13370
4. μACP, « A Formal Calculus for Expressive, Resource-Constrained Agent Communication » (2026) — https://arxiv.org/html/2601.00219v2
5. BusMA (ACL Anthology), « A Bus Communication Substrate for Multi-Agent Systems » (2026) — http://aclanthology.org/2026.aacl-long.31

**Points clés applicables à coord-system :**
- **Closed-loop / compliance** : une directive n'est pas « fire-and-forget » ; FIPA distingue `agree/refuse/failure/inform(-done/result)` pour fermer la boucle. Un `failure` est un report d'état du receiver (self-state), pas un nouvel ordre (Pilát, Yifang). Mapping direct avec R24 : `[ACCUSÉ]` = agree/understanding, `[ETAT]` = in-progress, `[PREUVE]` = inform-done/result avec preuve, `[ETAT-BLOQUE]` = failure/refuse, `[ETAT-FIN]` = terminal inform-done.
- **Performatives minimalistes mais explicites** : μACP montre qu'une base minimale (PING/TELL/ASK/OBSERVE) peut encoder des protocoles FIPA sous contraintes ; l'important est la sémantique non ambiguë et la borne de ressources. Mapping : notre set R24 (ORDRE/ACCUSÉ/ETAT/PREUVE/ETAT-BLOQUE/ETAT-FIN) est petit, explicite, adapté au bus fichier.
- **Canal partagé + adressage + mémoire partagée** : BusMA valide le pattern « bus partagé + intents typés + chair/coordinateur qui surveille » pour réduire erreurs de routage et garder convergence. Mapping : notre bus `docs/` + COORD1 chair est exactement ce pattern (et R24 ajoute les performatives d'intent).
- **Vérifiabilité** : G²CP remplace le contenu libre par des opérations vérifiables (ancrage graphe) pour limiter dérive/hallucination. Mapping : R23 impose des preuves matérielles (git, fichiers, lignes bus horodatées) — c'est notre équivalent « grounded evidence ».
- **Règle anti-boucle** : l'accusé ne doit pas déclencher un nouvel accusé (risque de tempête). R24 le formalise déjà (« ACCUSÉ terminal ») — conforme aux bonnes pratiques de protocoles requête/réponse.

## Décisions / actions issues de la recherche

| Constat | Action | Statut |
|---|---|---|
| Bootstraps R23/R24 présents mais texte mojibake (illisible) | Réécriture propre des sections R23/R24 dans `templates/bootstrap-coord1.md.hbs` et `bootstrap-coordn.md.hbs` | APPLIQUÉ (ce passe) |
| Docs bus/protocole corrompus en mojibake | Correction des docs de référence (protocol, master-directives, handoff, README, dev-guide, api-reference, user-guide, phase1-*, coord-tasks) | APPLIQUÉ (ce passe) |
| `coord-protocol.md` sans R23/R24 / performatives closed-loop | Ajout section R24 (performatives normalisées, cycle, ACK terminal, anti-boucle) + note R23 | APPLIQUÉ (ce passe) |
| Doublons `rsi-pending-approvals.md` (entrées 2027-01-01 dupliquées par run accidentel) | Déduplication | APPLIQUÉ (ce passe) |
| Node v26 vs pin 22.x (timing daemons/locks) | Déjà tracé en pending-approvals ; confirmé par axe C | PENDING (human) |
| Fencing/chaos tests locks | Backlog test (non bloquant, bus fichier) | PENDING (human/backlog) |
| Évaluateur RSI non-éditable / gate zero-regression formel | Partiellement couvert (QA + human-in-the-loop archi) ; renforcer gate si RSI auto-fix s'étend | PENDING (human) |

## Limites de la passe
- Pas de modification de code runtime au-delà du nécessaire (corrections doc/config). Aucun refactor script.
- Pas de `git restore/checkout/reset`, pas de `--force`.
- Sources web consultées le 2027-01-01 (dates de publication indiquées quand disponibles). 
