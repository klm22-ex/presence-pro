# Checklist de mise en production — PrésencePro RDC

Dernière revue : 30 novembre 2026.

Cette checklist distingue ce qui est déployé, ce qui a été contrôlé techniquement et ce qui nécessite encore un essai réel ou une décision du propriétaire du produit.

## Déjà en place / vérifié techniquement

- [x] Site publié par GitHub Pages ; dernier workflow vérifié : build et deploy réussis.
- [x] Backend Supabase actif et migrations du projet enregistrées.
- [x] Comptes et profils, rôles et politiques RLS.
- [x] Pointage QR côté serveur ; jeton renouvelé toutes les 60 secondes et expire après 60 secondes (au plus tard à la fin du jour de Kinshasa).
- [x] Contrôle des appareils agents et sérialisation des opérations sensibles.
- [x] Limitation des tentatives QR invalides et journalisation des événements.
- [x] Fonctions RH : contrats, congés, justifications, calendrier et cycle de vie des employés.
- [x] Messagerie privée agent–administration : tables, RLS, envoi/réponse et publication Realtime vérifiés par tests SQL transactionnels.
- [x] Messagerie chargée après connexion/création de compte agent ; migration SQL ajoutée au dépôt pour garder le schéma versionné.
- [x] PWA : manifeste, service worker et cache de l'interface.
- [x] Vérification statique des références locales, ancres et gestionnaires inline du HTML.

## À tester sur de vrais appareils avant usage officiel

- [ ] Connexion et déconnexion administrateur sur ordinateur.
- [ ] Création/connexion d'un agent sur téléphone.
- [ ] Affichage du QR administrateur et renouvellement automatique pendant plusieurs minutes.
- [ ] Scanner le QR courant depuis un second téléphone.
- [ ] Confirmer qu'une capture du QR précédent est refusée après expiration.
- [ ] Vérifier arrivée, départ, double scan et scan trop rapproché.
- [ ] Vérifier le parcours de remplacement d'un téléphone et l'approbation administrateur.
- [ ] Tester la caméra et les permissions sur iPhone Safari et Android Chrome.
- [ ] Tester le géorepérage activé, désactivé, autorisation refusée et position imprécise.
- [ ] Tester pièces jointes, liens signés, export CSV et impression.
- [ ] Tester l'envoi d'un message depuis un compte agent, la réponse depuis l'administration et l'arrivée du message en direct sur les deux téléphones.
- [ ] Avec deux comptes agents distincts, confirmer que chaque agent ne peut voir que sa propre conversation.
- [ ] Vérifier le comportement de la messagerie après perte de réseau, reconnexion et fermeture de l'application.
- [ ] Tester les rôles owner, admin, manager et viewer avec des comptes distincts.
- [ ] Tester les erreurs réseau, rechargement, cache PWA et mise à jour du service worker.
- [ ] Réaliser un essai de charge avec des données de test et plusieurs agents simultanés.

## Configuration de sécurité et exploitation à finaliser

- [ ] Activer la protection Supabase contre les mots de passe compromis (le conseiller Supabase la signale désactivée).
- [ ] Configurer et tester la confirmation e-mail, la récupération de compte et un SMTP de production si nécessaire.
- [ ] Définir une politique de sauvegarde et effectuer un exercice de restauration.
- [ ] Configurer la surveillance des erreurs et un processus de réponse aux incidents.
- [ ] Vérifier les URL autorisées et les redirections Supabase Auth pour le domaine final.
- [ ] Publier une politique de confidentialité, des conditions d'utilisation et une politique de conservation/suppression des données.
- [ ] Vérifier les obligations locales applicables au traitement des données du personnel.

## Fonctions commerciales non activées

- [ ] Choisir le prestataire de paiement qui accepte réellement les paiements des entreprises ciblées en RDC.
- [ ] Obtenir les identifiants marchands et intégrer le paiement récurrent ou la facturation mensuelle.
- [ ] Définir les plans, prix, limites, période d'essai, suspension et résiliation.
- [ ] Implémenter et tester les webhooks de paiement côté serveur avant d'accorder ou de retirer un abonnement.
- [ ] Configurer les notifications e-mail/SMS/WhatsApp souhaitées et leurs prestataires.
- [ ] Préparer support client, procédure de remboursement et facturation.

## Limites techniques à ne pas masquer

- Le QR dynamique et le géorepérage augmentent la difficulté de fraude, mais ne prouvent pas à eux seuls la présence physique.
- L'identifiant d'appareil dans le navigateur peut être effacé ou falsifié ; ce n'est pas un verrou matériel.
- La géolocalisation du téléphone peut être falsifiée sur un appareil compromis.
- Le projet ne contient actuellement aucune Supabase Edge Function déployée.
- Les alertes Supabase actuelles incluent 14 fonctions `SECURITY DEFINER` exécutables par `authenticated`. C'est attendu pour plusieurs RPC de l'application uniquement parce que chaque fonction doit vérifier elle-même l'identité, le rôle et l'organisation ; ces avertissements doivent être revus à chaque évolution.
- Les avertissements de performance qui restent concernent surtout l'ancienne table `biometric_credentials` et des index non encore utilisés. Ne pas supprimer les index sans données d'utilisation représentatives.
- La protection des mots de passe compromis est un réglage du projet Auth à activer dans les paramètres Supabase ; ne pas prétendre qu'elle est active tant qu'elle n'a pas été vérifiée.

## Décision de lancement

Ne pas utiliser PrésencePro pour établir les présences officielles d'une entreprise avant d'avoir terminé les tests réels ci-dessus, vérifié les sauvegardes et validé les règles de confidentialité. Ne pas vendre un abonnement tant que le paiement, les conditions commerciales et le support ne sont pas opérationnels.
