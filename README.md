# isen-bot

Bot Discord pour l'ENT ISEN Méditerranée (Toulon).

## Fonctionnalités

- `/login` : ouvre un formulaire (visible uniquement par toi) pour renseigner ton
  identifiant/mot de passe ISEN. Le bot teste la connexion sur l'ENT ; si elle
  réussit, tes identifiants sont chiffrés (AES-256-GCM) et enregistrés en base,
  liés à ton ID Discord. Si elle échoue, rien n'est enregistré.
- `/note` : affiche les notes classées par matière.
- `/notes` : affiche les notes dans une réponse privée avec un menu de sélection
  depuis l'accueil (moyennes des modules et moyenne générale), puis par module
  et par matière. Les boutons de retour permettent de remonter d'un niveau ;
  les moyennes pondérées sont calculées lorsque les coefficients sont renseignés.
  Choisis entre l’ENT et Educ’ISEN au lancement ; les relevés ENT sont gardés en
  cache une minute et la navigation dans les menus ne relance pas de requête.
- `/nouvelle_note` : vérifie les nouvelles notes depuis le dernier relevé.
- La synchronisation automatique des notes a lieu chaque heure à la 5e minute,
  avec de nouvelles tentatives en cas de coupure réseau temporaire.
- `/planning` : affiche la semaine civile en grille d'emploi du temps.
- `/planning-quotidien on|off` : active ou désactive la notification quotidienne
  du planning à minuit. Désactivée par défaut.
- `/classement-notes` : commande réservée aux membres du rôle Discord
  `1576945426278654083` (les administrateurs sans ce rôle sont refusés) ;
  choisis ENT ou Educ’ISEN pour comparer les moyennes générales puis les notes
  des comptes enregistrés.
  La moyenne générale est calculée comme la moyenne simple des évaluations
  ramenées sur 20.
- `!confettis` : accessible à tous. Le bot réagit 🎉 aux 10 messages précédents
  du salon et envoie 🎉 en DM à la personne qui lance la commande.
  Elle nécessite l’intent privilégié **Message Content Intent** activé dans le
  Discord Developer Portal.
- Après `/login`, un salon privé est créé dans la catégorie `Espaces élèves`.
- Le salon reçoit le planning du jour à minuit, avec de nouvelles tentatives en
  cas de coupure réseau temporaire (jusqu'à trois reprises différées), et une
  alerte pour chaque nouvelle note.
- `/logout` supprime les identifiants enregistrés et permet une nouvelle connexion.
- Le départ d'un membre du serveur supprime automatiquement son salon et ses
  identifiants de la base.

## Installation

```bash
npm install
cp .env.example .env
```

Remplis le `.env` :
- `DISCORD_TOKEN` et `DISCORD_CLIENT_ID` : depuis le Discord Developer Portal
- `DISCORD_GUILD_ID` : optionnel, pour déployer les commandes instantanément
  sur un seul serveur pendant le développement
- `ENCRYPTION_KEY` : génère-la avec
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- `DISCORD_ADMIN_USER_ID` : ton identifiant Discord ; il sera autorisé dans les
  salons élèves avec l'élève et le bot.
- Active aussi l'intent privilégié **Server Members Intent** dans le Discord
  Developer Portal pour détecter les départs du serveur.
- Les adresses des pages de l'ENT sont définies dans
  `src/urls.json`. La variable `ENT_BASE_URL`
  permettent de remplacer le domaine de l’ENT sans modifier le code.
- Les adresses Educ’ISEN et les relevés de notes à récupérer sont également
  définis dans `src/urls.json` ; `MOODLE_BASE_URL` permet de remplacer son domaine.
- Ne publie jamais le vrai `.env` ni `database/isen.json` : ils contiennent
  des secrets et des identifiants. Le dépôt fournit `.env.example` avec les
  noms des variables, sans valeurs secrètes.

## Lancement

```bash
npm run deploy   # enregistre les slash commands auprès de Discord
npm start        # démarre le bot
```

## Points à vérifier / ajuster

- `src/services/entAuth.js` : la détection succès/échec de connexion est une
  base de départ. Vérifie via les DevTools (onglet Network, connexion
  manuelle) le comportement exact du endpoint `/login` (code retourné,
  header `Location`, cookie posé) et ajuste la fonction en conséquence.
- Le flux ICS (`prenom.nom.ics`) semble accessible sans authentification
  (sécurité par obscurité côté ENT) : à confirmer, ça ne dépend pas du bot.
- Les mots de passe sont chiffrés at-rest, mais le bot possède la clé de
  déchiffrement (`ENCRYPTION_KEY`) : ce n'est donc pas un stockage "zero
  knowledge". Garde le `.env` et le fichier de base de données hors de tout
  dépôt GitHub, et limite l'accès au serveur qui héberge le bot.
