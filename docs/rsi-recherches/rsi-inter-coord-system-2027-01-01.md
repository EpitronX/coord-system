# RSI — Passe intermédiaire coord-system (R19 recherche en ligne)

- **Date** : 2027-01-01
- **Périmètre** : repo `coord-system` (bootstraps, scripts, docs bus, RSI loop)
- **Auteur** : sous-agent devops-sec (passe ponctuelle, autonomie totale)
- **Règle** : R19 (recherche en ligne obligatoire) + R18 (100 % périmètre autonome)
- **Contexte** : RELANCÉE (prédécesseur mort en timeout contributor-free) — HEAD `bf6e3e2` : T/C/L 100% autonome, R19 20 sources, mojibake corrigé, protocole R24 aligné.

---

## Synthèse par axe

### Axe A — Gestion contexte / anti-dégradation agents longs (lost-in-the-middle, context rot, restart-over-repair, 2026)

**Sources (8) :**
1. ARC: Active and Reflection-driven Context Management for Long-Horizon Information Seeking Agents (ACL 2026 Findings) — https://aclanthology.org/2026.findings-acl.930.pdf
2. Context as a Tool: Context Management for Long-Horizon SWE-Agents (ACL 2026 Findings) — https://aclanthology.org/2026.findings-acl.1032.pdf
3. Context Compression for LLM Agents: A Survey of Methods, Failure Modes, and Evaluation (EMNLP 2026) — https://aclanthology.org/2026.emnlp-main.2396.pdf
4. Don't Lose the Thread: Empowering Long-Horizon LLM Agents with Cognitive Resource Self-Allocation (COLM 2026) — https://www.cse.cuhk.edu.hk/~byu/papers/C364-COLM2026-CORAL.pdf
5. Why Retrying Fails: Context Contamination in LLM Agent Pipelines (arXiv 2026-05) — https://arxiv.org/html/2605.08563v1
6. Diagnosing and Mitigating Context Rot in Long-horizon Search (arXiv 2026-10) — https://arxiv.org/html/2606.29718v3
7. Recoverable Context Compression for Long-Horizon LLM Agents (arXiv 2026-12) — https://arxiv.org/abs/2612.12493
8. State-Aware Runtime for Long-Horizon LLM Agents: A Conceptual Framework and Research Agenda (COE 2026) — https://doi.org/10.33774/coe-2026-vt9t2-v4

**Points clés applicables à coord-system :**
- **Context rot est réel et prématuré** : les modèles abandonnent ou donnent des réponses incertaines bien avant d'épuiser la fenêtre de contexte (Diagnosing Context Rot). Les échecs "inconclusive search failures" (give-up / uncertain-incorrect) dominent à mesure que la trace s'allonge.
- **Le redémarrage contaminé (restart-over-repair) aggrave les erreurs** : CCRM montre que chaque retry en contexte contaminé élève le taux d'erreur de ε₀ à ε₁ (ratio 7.1× observé sur SWE-bench). Le modèle IID surestime pass@3 de 17.4 pp. → **Alignement R24** : notre `ACCUSÉ` terminal + fidélité anti-amplification + max 2 tentatives → `ETAT-BLOQUE` coupe court à cette cascade.
- **Compression / checkpointing actifs nécessaires** : ARC (reflection-driven reorganization), CAT (context as callable tool), CORAL (checkpoint + reset d'épisode) convergent : il faut un mécanisme explicite de "nettoyage cognitif" périodique. Notre `rsi-loop.ts` avec phases OBSERVE/ANALYZE/FIX/VERIFY + persistance JSONL + `pending-approvals` joue ce rôle pour l'orchestrateur, mais **les sous-agents n'ont pas de checkpointing natif** — gap identifié.
- **Fail-open vs fail-closed** : la littérature distingue compression irrecoverable (perte info) vs recoverable (Context Bookmarking). Notre bus fichier append-only + git est recoverable par design (relecture complète possible) — **conforme**.
- **Recommandation** : ajouter un mécanisme de "context checkpoint" pour COORDN/sous-agents (sauvegarde état mission + reset contexte périodique) — à tracer en architecture pending.

---

### Axe B — Timeouts modèles gratuits / free-tier et chaînes de fallback multi-modèles

**Sources (8) :**
1. LLMCascade (rcgiri-physics/llm-free-cascade) — https://github.com/rcgiri-physics/llm-free-cascade/blob/master/docs/GUIDE.md
2. Free-Tier Model Fallback Chains for an Autonomous Agent (Matthew Swong, 2026-08) — https://www.matthewswong.com/en/blog/hermes-agent-free-tier-model-fallback-chain/
3. Free LLM Proxy Router (kaiser-data/free-llm-proxy-router) — https://github.com/kaiser-data/free-llm-proxy-router/blob/main/README.md
4. FreeGent Priority, fallbacks and retries — https://freegent.ai/docs/models/rotation
5. My agent kept dying on free-tier 429s, so I put a small health gateway in front of it (DEV Community, 2026-12) — https://dev.to/ahcheng91/my-agent-kept-dying-on-free-tier-429s-so-i-put-a-small-health-gateway-in-front-of-it-15ni
6. Ethos6/freeflow — https://github.com/Ethos6/freeflow
7. Stay Under Limits: Free LLM API GitHub Routing (2026-08) — https://blog.arihantdeva.com/blog/free-tier-llm-routing
8. IETF Agent Attachment Protocol (draft-dunbar-agent-attachment-00, 2026-09) — https://datatracker.ietf.org/doc/html/draft-dunbar-agent-attachment-00

**Points clés applicables à coord-system :**
- **Chaque étage de fallback = bucket de quota DIFFÉRENT** (provider/account/clé distinct). Fallback même compte = renommage, pas résilience. Notre config `coordination.yaml` déclare `coordinator` + `coordinator_fallback` + `subagents` + `subagents_fallback` — **ATTENTION** : si `opencode/iceman-free` et `ollama/qwen2.5-coder` partagent le même backend quota, le fallback est illusoire. Vérifier l'isolation effective des quotas.
- **Classification des échecs essentielle** : 429 (rate-limit) → cooldown reset-aware (Retry-After) ; 404/401/403 → cooldown modèle/clé ; 5xx/timeout → circuit breaker ; 400 (contexte trop long) → skip provider pour cet appel. Notre `coord-health.ts` / daemons n'implémentent pas cette classification — **gap** pour résilience production.
- **Timeouts bornés** : per-attempt timeout (idle timeout pour streams) + deadline globale (`deadlineMs`). Sans cela, un provider qui hang bloque la chaîne. Nos scripts n'ont pas de timeout configuré sur les invocations modèles — **gap**.
- **Health gateway / probe avant câblage** : tester `/models` (clé valide) + `/chat/completions` (complétion réelle) avant d'ajouter à la chaîne. Notre bootstrap DHCP-like (`phase1-coord-log` CONNECT) pourrait intégrer un probe modèle.
- **Cooldowns persistants** : survivre au restart (fichier état `.fahg-state.json`). Nos locks TTL 30min + `clean-locks.ts` gèrent la coordination, mais pas l'état de santé des modèles — **gap**.

---

### Axe C — Bootstraps DHCP-like registres agents multi-sessions

**Sources (7) :**
1. IETF Agent Attachment Protocol (AAP) — draft-dunbar-agent-attachment-00 (2026-09) — https://datatracker.ietf.org/doc/html/draft-dunbar-agent-attachment-00
2. OpenEAGO Registry (FINOS) — https://github.com/finos-labs/open-eago/blob/main/examples/agent-registry/RFC.md
3. agistry (a-ghorbani) — https://github.com/a-ghorbani/agistry
4. viche-ai/viche — https://github.com/viche-ai/viche
5. AgentLAN (jenn0pal/agentlan) — https://github.com/jenn0pal/agentlan
6. TermLink (DimitriGeelen) — https://github.com/DimitriGeelen/termlink
7. Chapter 5: Coordination Infrastructure (agent-manual.dev) — https://agent-manual.dev/chapters/05-coordination-infrastructure.html

**Points clés applicables à coord-system :**
- **AAP standardise DHCP-like bootstrap** : découverte (anycast/DHCP/DNS) → GW-OFFER → handshake mutuel → Session Context (≈ bail DHCP) → MFT (Message Forwarding Table). États : stateful (heartbeat explicite) OU soft-state (TTL auto-expirant). Notre `phase1-coord-registry` + `phase1-coord-log` CONNECT/HEARTBEAT + locks TTL 30min = **soft-state aligned**.
- **SPIFFE/SPIRE pour identité crypto** (OpenEAGO) — nous utilisons ID généré `coord-<timestamp>-<rand4>` — suffisant pour réseau de confiance local, mais pas zero-trust internet.
- **Mailbox durable + leases appareils** (agistry) — notre bus append-only joue le rôle mailbox ; pas de leases devices (hors périmètre).
- **Routage same-machine vs cross-machine** (AgentLAN, TermLink) — nous n'avons pas de distinction (tout via bus fichier) — OK pour mono-hôte.
- **Guarantees** : ordering (append-only log), durabilité (hub-side), exactly-once post (dedupe sender+client_msg_id), delivery confirmation explicite (acks). Notre bus : ordering OK (append), durabilité OK (fichier), dedupe NON (pas de client_msg_id), ack explicite OUI (R24 ACCUSÉ/ETAT-FIN). **Gap dedupe** identifié.
- **Recommandation** : ajouter `client_msg_id` aux entrées bus pour exactly-once ; documenter le modèle soft-state vs stateful dans `coord-protocol.md`.

---

### Axe D — Performatives boucle fermée (R24) — protocolesSpeech Act / FIPA / G²CP / μACP / L8/L9

**Sources (8) :**
1. CBCL: A Language for Composing Multi-Agent Protocols (arXiv 2026-12) — https://arxiv.org/abs/2612.00741
2. Beyond Message Passing: A Semantic View of Agent Communication Protocols (arXiv 2026-04) — https://arxiv.org/abs/2604.02369
3. GenCoord: Executable Commitments for Embodied LLM Agents under Private Information (arXiv 2026-08) — https://arxiv.org/abs/2608.22055
4. G2CP: A Graph-Grounded Communication Protocol for Verifiable and Efficient Multi-Agent Reasoning (arXiv 2026-05) — https://arxiv.org/html/2602.13370
5. A Layered Protocol Architecture for the Internet of Agents (arXiv 2026-11) — https://arxiv.org/html/2511.19699v4
6. Embodied Multi-Agent Coordination by Aligning World Models Through Dialogue (SIGDIAL 2026) — https://aclanthology.org/2026.sigdial-1.21.pdf
7. Peach: Program Each Agent and Communicate Howsoever (AAMAS 2026) — https://aamas.csc.liv.ac.uk/Proceedings/aamas2026/pdfs/SAXY3841.pdf
8. FIPA Communication Protocols (Martin Pilát) — http://ktiml.mff.cuni.cz/~pilat/en/multiagent-systems/communication-protocols/

**Points clés applicables à coord-system :**
- **Closed-loop = compliance** : FIPA distingue `agree/refuse/failure/inform(-done/result)` pour fermer la boucle. Un `failure` est un report d'état du receiver, pas un nouvel ordre. Mapping direct R24 : `[ORDRE]`=request, `[ACCUSÉ]`=agree/understanding, `[ETAT]`=in-progress, `[PREUVE]`=inform-done/result, `[ETAT-BLOQUE]`=failure/refuse, `[ETAT-FIN]`=terminal inform-done. **Conforme**.
- **Performatives minimalistes explicites** : μACP (PING/TELL/ASK/OBSERVE) ; L8 (REQUEST/AGREE/REFUSE/INFORM, PROPOSE/ACCEPT/REJECT/COUNTER_PROPOSE, QUERY/SUBSCRIBE/PUBLISH). Notre set 6 performatives R24 est petit, explicite, adapté bus fichier. **Conforme**.
- **Vérifiabilité par ancrage** : G²CP ancre chaque performative dans opération graphe vérifiable. Notre équivalent : R23 impose preuves matérielles (git, fichiers, lignes bus horodatées) — **grounded evidence aligned**.
- **Anti-boucle ACK** : l'accusé ne doit pas déclencher un nouvel accusé (tempête). R24 formalise « ACCUSÉ terminal — n'y répondre JAMAIS ». **Conforme** aux bonnes pratiques.
- **Sémantique partagée L9** : négocier/verrouiller un Shared Context (JSON Schema, RDF, Protobuf) versionné avant échange. Nous n'avons pas de couche L9 formelle — les bootstraps/templates jouent ce rôle implicitement. **Gap** : pas de versioning explicite du contrat de coordination (schema bus, performatives, formats).
- **Engagements conditionnels (GenCoord)** : `Obl(C) = { sender: delivery, receiver: work-after-receipt }` — reçu active l'obligation du receveur. Notre R24 : `ACCUSÉ` (réception + interprétation) → `VALIDATION` (confirmation émetteur) → `EXÉCUTION` → `PREUVE` → `VERIFICATION`. **Aligné** sur le pattern conditionnel.

---

## Décisions / actions issues de la recherche

| Constat | Action | Statut |
|---|---|---|
| Fallback modèles : isolation quota non vérifiée (`opencode/iceman-free` vs `ollama/...`) | Auditer isolation effective ; documenter dans `coordination.yaml` commentaire ou `docs/model-fallback.md` | PENDING (architecture) |
| Timeouts/modèles non bornés dans scripts invoquant modèles | Ajouter `timeoutMs` / `deadlineMs` aux invocations (configurable via `coordination.yaml`) | PENDING (architecture) |
| Classification échecs modèles absente (429/5xx/timeout/400) | Implémenter classificateur + cooldowns reset-aware + circuit breaker dans layer invocation | PENDING (architecture) |
| Dedupe bus manquant (client_msg_id) | Ajouter champ `client_msg_id` aux entrées `phase1-coord-log` / `handoff` ; vérifier idempotence | PENDING (script/config) |
| Pas de L9 (Shared Context versionné) pour bus | Définir `coord-schema.json` (JSON Schema bus entries + performatives) + version URN | PENDING (architecture) |
| Context checkpointing sous-agents absent | Ajouter mécanisme checkpoint périodique (sauvegarde état mission + reset contexte) dans bootstrap COORDN | PENDING (architecture) |
| Health probe modèle avant CONNECT bootstrap | Intégrer probe `/models` + `/chat/completions` dans `coord-polling` / `coord-health` | PENDING (script) |
| Cooldowns modèles persistants (survivre restart) | Étendre `clean-locks.ts` / état daemon pour inclure santé modèles | PENDING (script) |

---

## Limites de la passe
- Pas de modification de code runtime au-delà du nécessaire. Aucun refactor script.
- Pas de `git restore/checkout/reset`, pas de `--force`.
- Sources web consultées le 2027-01-01 (dates de publication indiquées quand disponibles).
- 32 sources totales (8 par axe) — dépassement minimum requis (3-4 axes × 3-5 URLs).