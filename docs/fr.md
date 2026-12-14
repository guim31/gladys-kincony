# KinCony

Pilotez les relais de vos cartes KinCony KC868 et lisez leurs entrées numériques et analogiques
depuis Gladys, sur votre réseau local, grâce au protocole texte TCP intégré aux cartes (série
KC868-H, série KC868-A avec le firmware KinCony, firmware KCS).

> Développée sans le matériel, à partir des documents de protocole de KinCony : vos retours sont les
> bienvenus. Si quelque chose ne se comporte pas comme décrit, dites-le sur le forum de Gladys.

## Présentation

- Un appareil Gladys par relais, avec son interrupteur. La carte renvoie chaque commande : l'état
  affiché dans Gladys est celui que la carte a appliqué.
- Un appareil par entrée numérique (allumé quand l'entrée est déclenchée, c'est-à-dire son contact
  fermé).
- Un appareil par entrée analogique, avec sa tension (0 à 5 V).
- Une action de scène **impulsion** : allume un relais quelques secondes puis l'éteint (portail,
  gâche, sonnette, contact de chaudière).
- Un widget de tableau de bord avec les relais, les entrées et les tensions d'une carte, et un
  bouton pour commuter ou pulser un relais.
- Des déclencheurs de scène quand une carte ne répond plus et quand elle répond de nouveau.

Tout reste sur votre réseau local : pas de compte cloud, pas d'accès à internet nécessaire.

## Prérequis

- Gladys Assistant 5.2 ou plus récent.
- Une carte KinCony avec un port Ethernet (ou Wi-Fi), en mode **serveur TCP** (port `4196` par
  défaut) : les KC868-H2, H4, H8, H16, H32 et H32B, ou une carte KC868-A (A2, A4, A6, A8, A16, A32,
  A64, A128, E16S…) avec le firmware KinCony ou KCS.
- La carte et Gladys sur le même réseau, la carte à une adresse IP fixe (adresse d'usine :
  `192.168.1.200`).

Une carte flashée avec ESPHome ou Tasmota ne parle pas ce protocole : utilisez alors l'intégration
ESPHome ou MQTT de Gladys.

## Configuration

1. Avec l'outil KinCony ou la page web de la carte, vérifiez son adresse IP et que son mode de
   fonctionnement est **TCP Server** (port `4196`).
2. Dans Gladys, ouvrez **Intégrations → KinCony → Configuration**. Pour chaque carte (jusqu'à
   trois), saisissez :
   - son **adresse** : l'adresse IP (`192.168.1.200`), avec le port si vous l'avez changé
     (`192.168.1.200:4196`) ;
   - son nombre de **relais**, d'**entrées numériques** et d'**entrées analogiques** (voir le tableau
     des modèles ci-dessous). Le protocole ne les donne pas : une carte répond par groupes entiers de
     huit.
3. Choisissez l'**intervalle de rafraîchissement** (5 secondes par défaut) et la **langue** des noms
   et des messages.
4. Enregistrez, puis cliquez sur **Tester la connexion** : une ligne par carte, avec ce qui a été
   trouvé.
5. Ouvrez l'onglet **Découverte** et ajoutez les appareils voulus.

Gardez chaque carte à sa place (carte 1, 2 ou 3) : le protocole ne donne aucun numéro de série, c'est
donc la place qui nomme ses appareils dans Gladys. Changer une carte de place crée de nouveaux
appareils.

## Modèles courants

| Modèle           | Relais | Entrées numériques |
| ---------------- | ------ | ------------------ |
| KC868-H32 / H32B | 32     | 6                  |
| KC868-H16        | 16     | 8                  |
| KC868-H8         | 8      | 8                  |
| KC868-A4         | 4      | 4                  |
| KC868-A8         | 8      | 8                  |
| KC868-A16 / E16S | 16     | 16                 |
| KC868-A64        | 64     | 64                 |

Entrées analogiques : aucune sur la série H ; sur une carte de la série A, comptez les entrées
marquées `A1`, `A2`… (quatre sur une KC868-A4).

Vérifiez les nombres imprimés sur votre carte : ils varient d'une version à l'autre. Un nombre de
relais ou d'entrées plus grand que ce que la carte renvoie est signalé par « moins de voies que
configuré ».

## Appareils

| Appareil          | Fonctionnalité | Unité | Remarques                                        |
| ----------------- | -------------- | ----- | ------------------------------------------------ |
| Relais            | Relais         |       | un interrupteur, pilotable, renvoyé par la carte |
| Entrée            | Entrée         |       | 1 quand déclenchée (contact fermé), sinon 0      |
| Entrée analogique | Tension        | V     | 0 à 5 V, d'après la mesure 0-4095                |

Un relais s'appelle `KinCony relais 3` (`KinCony 2 relais 3` sur la deuxième carte), une entrée
`KinCony entrée 2`, une entrée analogique `KinCony entrée analogique 1`. Renommez-les dans Gladys à
votre guise.

Les relais et les entrées partent vers Gladys dès qu'ils changent, dans l'intervalle de
rafraîchissement. Ce que la carte signale d'elle-même part aussitôt : un relais commuté ailleurs
(firmware KCS) et une alarme d'entrée (série H). Les tensions partent vers Gladys une fois par minute
au plus. Une entrée 4-20 mA affiche la tension mesurée par la carte, pas le courant.

## Impulsions

L'action de scène **Impulsion sur un relais KinCony** allume un relais puis l'éteint après le nombre
de secondes choisi (1 à 3600). Le bouton du widget propose la même chose. Bon à savoir :

- la scène continue aussitôt, sans attendre la fin de l'impulsion ;
- une autre commande sur le même relais (l'interrupteur, une autre impulsion) remplace la fin en
  attente ;
- si la carte ne répond pas à la fin de l'impulsion, l'intégration réessaie 5 secondes plus tard,
  puis de moins en moins souvent (une fois par minute au plus), jusqu'à réussir ou jusqu'à ce qu'une
  autre commande sur le relais la remplace ;
- si l'intégration s'arrête pendant une impulsion (mise à jour, redémarrage de Gladys), le relais est
  éteint aussitôt.

Le protocole texte n'a pas d'impulsion à lui : la fin de l'impulsion est envoyée par l'intégration.

## Widget

Ajoutez le widget **Carte KinCony** à un tableau de bord. Ses réglages :

- **Carte** : n'importe quel appareil de la carte à afficher (la première carte si vide) ;
- **Afficher les entrées analogiques** : leur tension, quatre au plus ;
- **Afficher les entrées numériques** : déclenchée ou au repos, après les relais ;
- **Afficher le bouton de pilotage** : un bouton qui ouvre un formulaire pour choisir un relais, une
  commande (allumer, éteindre, impulsion) et la durée de l'impulsion.

La liste affiche dix lignes au plus : les relais, puis les entrées (cinq chacun quand la carte a
beaucoup des deux). Le widget affiche les noms que vous avez donnés aux appareils dans Gladys. Il
n'envoie jamais de requête à la carte : il montre la dernière lecture.

## Scènes

Déclencheurs :

- **Carte KinCony injoignable** : une carte qui répondait ne répond plus (coupure de courant, réseau
  en panne, débranchée). Variable : le nom de la carte (`KinCony`, `KinCony 2`…). Rien ne se
  déclenche pour une carte déjà muette au démarrage de l'intégration.
- **Carte KinCony de nouveau joignable** : la même carte répond de nouveau, par exemple après une
  coupure de courant. Ses relais peuvent alors être dans leur état de démarrage : une scène peut les
  remettre en place.

Action **Impulsion sur un relais KinCony** : voir plus haut.

L'interrupteur de chaque relais, chaque entrée et chaque tension s'utilisent aussi dans les
conditions et actions des scènes, comme tout appareil de Gladys (par exemple : « quand l'entrée 2 est
déclenchée, allumer le relais 5 »).

## Sécurité

Un relais peut commander n'importe quoi : un portail, un chauffage, une pompe. Chaque interrupteur de
Gladys peut être utilisé par le tableau de bord, les scènes et les assistants vocaux (un « tout
éteindre » compris). Pour un portail ou une gâche, préférez l'action d'impulsion dans une scène à
l'interrupteur du tableau de bord, et n'exposez pas le relais à un assistant vocal.

## Dépannage

- **« pas de connexion »** : vérifiez l'adresse et le port, que la carte est alimentée, sur le même
  réseau et en mode serveur TCP.
- **« connectée mais sans réponse »** : quelque chose répond sur ce port mais ne parle pas le
  protocole texte KinCony (firmware ESPHome ou Tasmota, mode Modbus), ou la carte n'a pas d'entrées
  analogiques (série H) : mettez le nombre d'entrées analogiques à 0.
- **« moins de voies que configuré »** : baissez le nombre de relais ou d'entrées à celui de votre
  carte.
- **« la carte a répondu ERROR »** : la carte a refusé la commande (un numéro de relais qu'elle n'a
  pas).
- La carte accepte peu de clients TCP à la fois : fermez l'application KinCony ou un autre programme
  connecté si la connexion échoue sans cesse.
- Mettez `LOG_LEVEL=debug` sur le conteneur pour une ligne par lecture.

## Limites

- Développée sans le matériel, à partir des documents de protocole de KinCony : vos retours sont les
  bienvenus.
- Jusqu'à trois cartes, par le protocole texte TCP seulement : ni les modes HTTP, MQTT ou Modbus, ni
  les fonctions RS485, IR, RF et DAC des cartes.
- Une entrée est affichée déclenchée quand la carte renvoie son bit à 0 (contact fermé), comme le disent les documents
  de KinCony (un de leurs exemples dit l'inverse) : si toutes les entrées semblent inversées, dites-le
  sur le forum.
- Les entrées analogiques ne sont lues que sur la série A et le firmware KCS (`RELAY-GET_ADC`).
- Le protocole n'a ni chiffrement ni mot de passe : gardez les cartes sur un réseau de confiance.

## Données et réseau

- L'intégration ouvre une connexion TCP vers chaque adresse de carte saisie, sur votre réseau local,
  et la garde ouverte (la carte y signale ses changements).
- Rien n'est stocké sur disque. Les adresses restent dans la configuration de Gladys.
- Pas de cloud, pas de compte, aucune donnée ne quitte votre réseau.
