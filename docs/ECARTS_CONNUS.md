# Écarts connus

## Paie — service multi-employés
`src/presentation/multiEmployeePayrollService.ts` ne prend en compte que la retraite complémentaire.
Il ne lit pas les rubriques AVANTAGE_FISCAL (assurance vie, épargne retraite) et n'applique pas le plancher de 45 %.
Pour un même salarié, sa fiche peut donc différer de celle de `calculatePayroll` (`src/application/modules/hr/service.ts`).
Statut : à corriger après ajout des rubriques dans PayrollSimulationInputs. Non validé.

## Paie — règles en attente de validation comptable
- plafond de déduction : 100 000 DT/an (note commune 1/2021), à confirmer pour le contrat réel ;
- plancher de l'IRPP à 45 % : appliqué à l'IRPP annuel, arrondi au dinar supérieur avant barème, à confirmer ;
- taux minimal de cotisation (4 % ou 10 %) : dépend de la nature du contrat, à confirmer.

## Dépôt — fichiers non suivis
AUDIT.md, docs/PROMPT_VERIFICATION.md, docs/specs/, et les tests audit-chain, balance-extended, journal-validation-extended, stock-pump : créés hors revue, non commités.

## Transport : règles et points ouverts

- Prime de Transport (espèces, champ de l'écran) : CNSS, charges patronales, IRPP et CSS, à toutes les périodes.
- Avantage transport (catégorie AVANTAGE_TRANSPORT, libellé libre, couvre aussi les remboursements de frais) : CNSS salariale et charges patronales (CNSS patronale, accident du travail, FOPROLOS) toujours ; IRPP et CSS dus si période < 2026-01, exonérés si période >= 2026-01 (loi 2025-17, art. 22 et 110). Règle confirmée par le comptable.
- L'avantage entre dans le brut. Pas d'ajout au net en fin de chaîne : un net de 1698,212 au lieu de 1598,212 en 2025-12 serait un double comptage.
- Retraite complémentaire, assurance vie et contrats en pourcentage du brut avant CNSS : base SANS l'avantage.
- À faire : ajouter AVANTAGE_TRANSPORT à CATEGORIES (payroll-rubriques.ts) et au type union (payroll-input.ts). Le composant d'édition des rubriques n'est pas localisé.
- Seed : INDEMNITE_TRANSPORT est en PRIME_NON_COTISABLE. Classement à décider (reclasser ou supprimer). Ne pas modifier avant accord.
- Les autres rubriques PRIME_NON_COTISABLE restent exonérées à 100 %.
- La paie est dupliquée dans satellites_sectoriels/06_SAFE_PME_Tunisie_Express/ ; multiEmployeePayrollService.ts ne gère pas l'avantage transport. Hors périmètre.
- Le libellé du seed « Indemnité de transport forfaitaire » peut se confondre avec « Prime de Transport ».
- Règle de cumul avantage en nature et espèces : non contrôlée.
- Valeurs de référence (base 2000, célibataire, sans enfant, avantage 100) : 2025-12 net 1598,212 ; 2026-01 net 1626,882.