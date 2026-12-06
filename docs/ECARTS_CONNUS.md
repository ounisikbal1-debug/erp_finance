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