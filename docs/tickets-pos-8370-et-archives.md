# Tickets de caisse POS-8370 et archives PDF

## Mise en service

1. Appliquer la migration Prisma `20261224000100_cash_tickets_and_sales_pdf_archive`, puis déployer le backend et le frontend du même commit. Les deux nouvelles tables restent vides avant la migration.
2. Sur le poste Windows, installer le pilote fourni pour la POS-8370 et définir son papier thermique sur **80 mm**. Imprimer une page de test Windows avant d'utiliser l'ERP.
3. Dans **Ventes → Tickets de caisse**, sélectionner la journée, cliquer sur **Imprimer**, puis choisir la POS-8370 dans la boîte de dialogue Windows. Le navigateur ne sélectionne pas silencieusement une imprimante USB.
4. Dans **Ventes → Archives PDF**, cliquer une fois sur **Archiver les anciens documents** pour conserver les devis et factures déjà émis et encore accessibles au compte courant.
5. Dans **Ventes → Tickets de caisse**, le bouton **Récupérer les tickets manquants** recrée les tickets d'opérations historiques ou manquées, sans doublonner ceux déjà enregistrés.

## Fonctionnement

- Format : rouleau thermique de **80 mm** (texte limité à 66 mm et aligné à gauche, hauteur libre). Le ticket présente l'entreprise (adresse, téléphone, NINEA, RCCM), le numéro, la date, l'opération, le client, le caissier, les articles (quantité × prix unitaire TTC), le montant, la TVA et, pour un règlement, le reste à payer.
- Sur un devis validé, le bouton **Imprimer le ticket** (liste et détail des devis) imprime le ticket de la commande, sans passer par la page des tickets.
- Les devis s'impriment avec le bouton **Imprimer** de la page des devis (format A4 : choisir une imprimante de bureau, pas la POS-8370).
- **Aucun ticket ne s'imprime automatiquement.** Le ticket est enregistré au moment de l'opération ; il ne sort de l'imprimante que lorsqu'on clique sur **Imprimer** dans **Ventes → Tickets de caisse** et qu'on valide la boîte de dialogue.
- Un ticket dont le règlement est contrepassé, ou dont la commande ou la facture est annulée, est marqué **Annulé** à l'écran et à l'impression.
- Le ticket de commande porte la mention « Ne vaut pas reçu de paiement » ; le ticket de règlement indique le montant encaissé et le total de la commande.
- Un échec de création du ticket ou de l'archive n'annule pas la vente enregistrée : utiliser le bouton de récupération.
- La conversion d'un devis en commande, l'émission d'une facture et l'enregistrement de chaque règlement créent chacun un ticket distinct. La clé du document source évite de créer un second ticket en cas de répétition de la requête.
- Le compteur commun repart de `0001` à chaque nouvelle journée selon le fuseau `Africa/Dakar`. Les tickets anciens ne sont jamais renumérotés. Il n'y a aucune tâche planifiée à lancer à minuit.
- Les tickets conservent un instantané du nom du client, des lignes, du montant, de l'entreprise et du caissier (pour un règlement : la personne qui a encaissé ; pour un ticket récupéré de commande ou de facture : la personne qui le récupère). Une modification ultérieure de ces données ne réécrit pas les tickets.
- L'émission d'un devis ou d'une facture enregistre une copie binaire du PDF dans la base. Le bouton de synchronisation peut archiver les documents historiques depuis leur état actuel ; il ne peut pas retrouver une ancienne version qui n'a jamais été conservée.
- L'accès aux tickets et aux PDF reste limité aux magasins autorisés pour l'utilisateur connecté. Les PDF de l'archive sont servis avec `Cache-Control: private, no-store`.

## Limites de l'impression

L'impression utilise le pilote Windows et la boîte de dialogue du navigateur. Une impression directe sans dialogue nécessite un service local signé sur chaque poste ; la PWA seule ne peut pas accéder librement à l'imprimante USB. La largeur et la coupe du papier dépendent du pilote et du réglage de la POS-8370.
