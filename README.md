# PrésencePro RDC

Application web de gestion des présences et du personnel, conçue pour les organisations en République démocratique du Congo.

- **Application publiée :** https://klm22-ex.github.io/presence-pro/
- **Dépôt :** https://github.com/klm22-ex/presence-pro
- **Backend :** Supabase (Auth, PostgreSQL, Storage, Row Level Security)
- **Fuseau métier :** Africa/Kinshasa

## Fonctionnalités présentes dans le projet

- Comptes administrateur et agents, rattachement d'un agent par e-mail et matricule.
- Gestion des employés, départs et réintégrations avec historique.
- Pointage arrivée/départ par QR, avec jeton renouvelé côté serveur toutes les 60 secondes.
- Appareils agents : premier appareil activé, remplacement soumis à validation administrative.
- Historique des présences, rapports, export CSV et impression.
- Demandes de congé et justifications d'absence avec pièces jointes privées.
- Messagerie privée agent–administration : fil de discussion par agent, réponses depuis l'espace RH, historique, indicateurs de messages non lus et synchronisation Realtime protégée par RLS.
- Calendrier de l'entreprise et jours fériés configurables.
- Contrats CDI, CDD, stage, consultance et alertes d'échéance.
- Journal de sécurité et limitation des tentatives QR invalides.
- Géorepérage optionnel au moment du pointage.
- Interface installable comme PWA ; le pointage exige une connexion Internet.

## Architecture

- `index.html` : interface.
- `css/style.css` : styles.
- `js/app.js` : logique cliente.
- `js/supabase-config.js` : URL Supabase et clé publique publishable.
- `service-worker.js` et `manifest.webmanifest` : installation PWA et cache de l'interface.

## Messagerie agent–administration

Chaque agent dispose d'une conversation privée avec les responsables autorisés de son organisation. Les messages sont enregistrés dans PostgreSQL et les changements sont diffusés par Supabase Realtime. Les politiques RLS limitent la lecture à l'agent propriétaire et aux rôles `owner`, `admin` et `manager` de la même organisation. La messagerie nécessite une connexion Internet ; les notifications push et e-mail ne sont pas encore configurées.
- `supabase/migrations/` : migrations SQL appliquées au projet, y compris la messagerie privée agent–administration (`20261130200223_employee_admin_private_messaging.sql`).

La clé `sb_publishable_...` utilisée dans le navigateur est une clé publique. **Ne jamais y placer une clé `sb_secret_*` ou `service_role`.** La protection des données dépend des politiques RLS et des fonctions SQL qui contrôlent les rôles.

## Développement et publication

Le dépôt est publié depuis la racine de la branche `main` avec GitHub Pages. Après une modification, vérifier l'exécution du workflow Pages avant de considérer la nouvelle version en ligne.

Pour travailler localement, servir le dossier par un serveur HTTP local. Les fonctions caméra, géolocalisation et PWA nécessitent HTTPS ou un contexte local sécurisé.

## État de préparation au lancement

La version web et la base de données sont déployées. Cela ne signifie pas encore que le service est prêt à recevoir des clients payants. Avant un lancement commercial, consulter [CHECKLIST_PRODUCTION.md](CHECKLIST_PRODUCTION.md).

## Limites de sécurité à garder visibles

- Le QR à durée courte réduit le partage d'anciens codes, mais un QR seul ne prouve pas une présence physique.
- Le géorepérage vérifie la position communiquée par le téléphone ; un appareil compromis ou une position falsifiée peut contourner cette mesure.
- L'identifiant d'appareil côté navigateur n'est pas une identité matérielle inviolable.
- Les fonctions SQL `SECURITY DEFINER` accessibles aux utilisateurs authentifiés doivent conserver leurs contrôles internes de session, rôle et organisation.
- La biométrie WebAuthn n'est pas proposée comme fonction de production dans l'interface actuelle ; ne pas la présenter comme vérification biométrique validée.

## Contrôles effectués le 30 novembre 2026

- Workflow GitHub Pages du commit `00a6c437f0528a89cf855b49d80fe6484fd5855a` terminé avec succès.
- Vérification statique des ressources locales et des gestionnaires inline : aucune ressource locale manquante ni fonction inline non définie détectée.
- Syntaxe JavaScript contrôlée par GitHub Actions après l'ajout de la messagerie.
- Tests SQL transactionnels : un agent peut ouvrir une conversation et envoyer un message ; un propriétaire peut lire et répondre ; les données de test ont été annulées (rollback).
- Les deux tables de messagerie ont RLS activé, cinq politiques d'accès et sont inscrites dans la publication Supabase Realtime.
- Migrations QR présentes dans Supabase ; le renouvellement après expiration a été vérifié dans une transaction annulée ensuite.
- Le contrôle statique GitHub Actions et le déploiement GitHub Pages de la première version de la messagerie sont réussis.
- Le parcours de connexion/création de compte agent a été corrigé pour charger aussi la messagerie ; ce correctif et la migration SQL archivée sont en cours de validation par les workflows.
- Les tests réels sur appareils, les tests de bout en bout dans un navigateur utilisateur et les tests de charge restent à effectuer.
