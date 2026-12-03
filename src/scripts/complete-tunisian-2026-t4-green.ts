import prisma from '../core/models/prisma';
import TaxationService from '../application/modules/taxation/service';

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function computeTunisianPayroll(gross: number) {
  const employeeCnss = round3(gross * 0.0968);
  const employerCnss = round3(gross * 0.1707);
  const foprolos = round3(gross * 0.01);
  const taxableGross = round3(gross - employeeCnss);
  const annualTaxable = Math.max(0, taxableGross * 12 - Math.min(taxableGross * 12 * 0.1, 2000));
  let annualIrpp = 0;
  if (annualTaxable > 5000) annualIrpp += Math.min(annualTaxable - 5000, 15000) * 0.15;
  if (annualTaxable > 20000) annualIrpp += Math.min(annualTaxable - 20000, 10000) * 0.25;
  if (annualTaxable > 30000) annualIrpp += Math.min(annualTaxable - 30000, 10000) * 0.30;
  if (annualTaxable > 40000) annualIrpp += Math.min(annualTaxable - 40000, 10000) * 0.33;
  if (annualTaxable > 50000) annualIrpp += (annualTaxable - 50000) * 0.36;
  const irpp = round3(annualIrpp / 12);
  const css = round3((annualTaxable * 0.005) / 12);
  const netSalary = round3(taxableGross - irpp - css);
  return { gross, employeeCnss, employerCnss, foprolos, taxableGross, irpp, css, netSalary };
}

async function main() {
  const tnCountry = await prisma.countryProfile.findFirst({ where: { code: 'TN' } });
  if (!tnCountry) throw new Error('Profil pays TN introuvable');

  // Mettre à jour le libellé du compte 431000 à 17.07%
  await prisma.chartOfAccount.updateMany({
    where: { countryId: tnCountry.id, code: '431000' },
    data: { description: 'Sécurité Sociale - CNSS à payer (9.68% + 17.07%)' },
  });

  const tva19 = await prisma.taxRate.findFirst({
    where: { countryId: tnCountry.id, code: 'TVA_19' },
  });
  if (!tva19) throw new Error('Taux TVA_19 introuvable');

  const entities = await prisma.entity.findMany({
    where: { code: { in: ['TN01', 'SAFE-TN-001'] } },
    select: { id: true, code: true, name: true },
  });

  const periods = ['2026-10', '2026-11', '2026-12'];

  for (const entity of entities) {
    // 1. S'assurer que l'entité possède des salariés tunisiens valides (CIN 8 chiffres + CNSS)
    let employees = await prisma.employee.findMany({ where: { entityId: entity.id } });
    if (employees.length === 0) {
      const seedEmps = [
        {
          empId: `${entity.code}-EMP-001`,
          cin: '07451289',
          cnssNumber: '44556677-01',
          firstName: 'Youssef',
          lastName: 'Khelifi',
          email: `y.khelifi.${entity.code.toLowerCase()}@safe-tn.com`,
          position: 'Directeur Administratif et Financier',
          baseSalary: 3800,
          entityId: entity.id,
        },
        {
          empId: `${entity.code}-EMP-002`,
          cin: '08912345',
          cnssNumber: '55667788-02',
          firstName: 'Sonia',
          lastName: 'Bouaziz',
          email: `s.bouaziz.${entity.code.toLowerCase()}@safe-tn.com`,
          position: 'Chef Comptable',
          baseSalary: 2600,
          entityId: entity.id,
        },
        {
          empId: `${entity.code}-EMP-003`,
          cin: '09345678',
          cnssNumber: '66778899-03',
          firstName: 'Mehdi',
          lastName: 'Mansouri',
          email: `m.mansouri.${entity.code.toLowerCase()}@safe-tn.com`,
          position: 'Ingénieur Exploitation',
          baseSalary: 2200,
          entityId: entity.id,
        },
      ];
      for (const emp of seedEmps) {
        await prisma.employee.upsert({
          where: { email: emp.email },
          update: {},
          create: emp,
        });
      }
      employees = await prisma.employee.findMany({ where: { entityId: entity.id } });
    }

    // 2. Calculer les fiches de paie (2026-10, 2026-11, 2026-12) et les imputer en comptabilité (OD Paie POSTED)
    for (const period of periods) {
      let totGross = 0;
      let totEmpCnss = 0;
      let totEmprCnss = 0;
      let totFoprolos = 0;
      let totIrpp = 0;
      let totCss = 0;
      let totNet = 0;

      for (const emp of employees) {
        const calc = computeTunisianPayroll(emp.baseSalary);
        await prisma.payslip.upsert({
          where: { employeeId_period: { employeeId: emp.id, period } },
          update: {
            grossSalary: calc.gross,
            employeeCnss: calc.employeeCnss,
            employerCnss: calc.employerCnss,
            foprolos: calc.foprolos,
            taxableGross: calc.taxableGross,
            irpp: calc.irpp,
            css: calc.css,
            netSalary: calc.netSalary,
          },
          create: {
            employeeId: emp.id,
            period,
            currencyCode: 'TND',
            grossSalary: calc.gross,
            employeeCnss: calc.employeeCnss,
            employerCnss: calc.employerCnss,
            foprolos: calc.foprolos,
            taxableGross: calc.taxableGross,
            irpp: calc.irpp,
            css: calc.css,
            netSalary: calc.netSalary,
          },
        });
        totGross = round3(totGross + calc.gross);
        totEmpCnss = round3(totEmpCnss + calc.employeeCnss);
        totEmprCnss = round3(totEmprCnss + calc.employerCnss);
        totFoprolos = round3(totFoprolos + calc.foprolos);
        totIrpp = round3(totIrpp + calc.irpp);
        totCss = round3(totCss + calc.css);
        totNet = round3(totNet + calc.netSalary);
      }

      const [yr, mo] = period.split('-').map(Number);
      const entryDate = new Date(Date.UTC(yr, mo - 1, 25));
      const odNumber = `OD-PAIE-${entity.code}-${period}`;
      const totalChargesPatronales = round3(totEmprCnss + totFoprolos);
      const totalCnssCredit = round3(totEmpCnss + totEmprCnss);
      const totalEtatCredit = round3(totIrpp + totCss + totFoprolos);

      // Ajustement éventuel d'1 millime d'arrondi cumulé pour équilibre strict Débit = Crédit
      const debitSum = round3(totGross + totalChargesPatronales);
      const creditSum = round3(totNet + totalCnssCredit + totalEtatCredit);
      const diff = round3(debitSum - creditSum);
      const balancedNet = round3(totNet + diff);

      const existingOd = await prisma.journalEntry.findUnique({ where: { entryNumber: odNumber } });
      if (!existingOd) {
        await prisma.journalEntry.create({
          data: {
            entryNumber: odNumber,
            entityId: entity.id,
            date: entryDate,
            reference: `PAIE-${period}`,
            description: `Imputation comptable paie ${period} (${entity.code}) — CNSS 9.68%/17.07%, FOPROLOS 1%, IRPP & CSS`,
            status: 'POSTED',
            lines: {
              create: [
                { accountCode: '640', debit: totGross, credit: 0, description: `Salaires bruts ${period}` },
                { accountCode: '647', debit: totalChargesPatronales, credit: 0, description: `Charges sociales patronales (CNSS 17.07% + FOPROLOS 1%) ${period}` },
                { accountCode: '421', debit: 0, credit: balancedNet, description: `Rémunérations nettes dues au personnel ${period}` },
                { accountCode: '434', debit: 0, credit: totalCnssCredit, description: `CNSS à payer (salariale 9.68% + patronale 17.07%) ${period}` },
                { accountCode: '432', debit: 0, credit: totalEtatCredit, description: `État — IRPP, CSS et FOPROLOS retenus ${period}` },
              ],
            },
          },
        });
      }
    }

    // 3. Période 2026-12 : Vente + TVA 4367, Achat + TVA 4366, Certificat RS ISSUED, Workpapers G50/RS/IS
    const decDate = new Date(Date.UTC(2026, 11, 10));
    const dueDecDate = new Date(Date.UTC(2027, 0, 10));

    // Client & Fournisseur de l'entité
    let customer = await prisma.customer.findFirst({ where: { entityId: entity.id } });
    if (!customer) {
      customer = await prisma.customer.create({
        data: {
          code: `CLI-${entity.code}-01`,
          name: 'Société Tunisienne de Distribution SARL',
          fiscalId: '1122334/A/A/M/000',
          entityId: entity.id,
        },
      });
    }
    let vendor = await prisma.vendor.findFirst({ where: { entityId: entity.id } });
    if (!vendor) {
      vendor = await prisma.vendor.create({
        data: {
          code: `FRN-${entity.code}-01`,
          name: 'Cabinet Expertise & Conseil Tunisie',
          fiscalId: '1122334/C/A/P/000',
          entityId: entity.id,
        },
      });
    }

    // Facture de vente 2026-12 (10 000 HT + 1 900 TVA 19%)
    const invNum = `FAC-${entity.code}-2026-1201`;
    const existingInv = await prisma.invoice.findUnique({ where: { invoiceNumber: invNum } });
    if (!existingInv) {
      await prisma.invoice.create({
        data: {
          invoiceNumber: invNum,
          entityId: entity.id,
          customerId: customer.id,
          currencyCode: 'TND',
          subTotal: 10000,
          taxAmount: 1900,
          stampDuty: 1,
          totalAmount: 11901,
          status: 'ISSUED',
          dueDate: dueDecDate,
          createdAt: decDate,
          items: {
            create: [
              { description: 'Prestations & fournitures industrielles décembre 2026', quantity: 1, unitPrice: 10000, taxRate: 19, totalAmount: 11900 },
            ],
          },
        },
      });
    }
    const jeSaleNum = `JE-VTE-${entity.code}-202612`;
    if (!(await prisma.journalEntry.findUnique({ where: { entryNumber: jeSaleNum } }))) {
      await prisma.journalEntry.create({
        data: {
          entryNumber: jeSaleNum,
          entityId: entity.id,
          date: decDate,
          reference: invNum,
          description: `Comptabilisation facture vente ${invNum}`,
          status: 'POSTED',
          lines: {
            create: [
              { accountCode: '411', debit: 11900, credit: 0, description: `Client ${invNum}` },
              { accountCode: '701', debit: 0, credit: 10000, description: `Ventes HT ${invNum}` },
              { accountCode: '4367', debit: 0, credit: 1900, description: `TVA collectée 19% ${invNum}` },
            ],
          },
        },
      });
    }

    const jePurchNum = `JE-ACH-${entity.code}-202612`;
    let jePurch = await prisma.journalEntry.findUnique({ where: { entryNumber: jePurchNum } });
    if (!jePurch) {
      jePurch = await prisma.journalEntry.create({
        data: {
          entryNumber: jePurchNum,
          entityId: entity.id,
          date: decDate,
          reference: purchNum,
          description: `Comptabilisation facture achat ${purchNum}`,
          status: 'POSTED',
          lines: {
            create: [
              { accountCode: '601', debit: 3000, credit: 0, description: `Achats HT ${purchNum}` },
              { accountCode: '4366', debit: 570, credit: 0, description: `TVA déductible 19% ${purchNum}` },
              { accountCode: '401', debit: 0, credit: 3570, description: `Fournisseur ${purchNum}` },
            ],
          },
        },
      });
    }

    // Facture d'achat 2026-12 (3 000 HT + 570 TVA 19% récupérable)
    const purchNum = `ACH-${entity.code}-2026-1201`;
    const existingPurch = await prisma.purchaseInvoice.findFirst({ where: { entityId: entity.id, invoiceNumber: purchNum } });
    let purchId = existingPurch?.id;
    if (!existingPurch) {
      const createdPurch = await prisma.purchaseInvoice.create({
        data: {
          invoiceNumber: purchNum,
          entityId: entity.id,
          vendorId: vendor.id,
          issueDate: decDate,
          dueDate: dueDecDate,
          currencyCode: 'TND',
          functionalCurrencyCode: 'TND',
          documentCurrencyCode: 'TND',
          subTotal: 3000,
          taxRateId: tva19.id,
          taxRateCode: tva19.code,
          taxRate: tva19.rate,
          taxAmount: 570,
          totalAmount: 3570,
          status: 'POSTED',
          postedAt: decDate,
          postedByUserId: 'seed-system',
          postedByUsername: 'admin',
          postingJournalEntryId: jePurch.id,
          lines: {
            create: [
              { description: 'Honoraires & prestations de conseil décembre 2026', quantity: 1, unitPrice: 3000 },
            ],
          },
        },
      });
      purchId = createdPurch.id;
    } else if (!existingPurch.postedAt || !existingPurch.postingJournalEntryId) {
      await prisma.purchaseInvoice.update({
        where: { id: existingPurch.id },
        data: {
          postedAt: existingPurch.postedAt ?? decDate,
          postedByUserId: existingPurch.postedByUserId ?? 'seed-system',
          postedByUsername: existingPurch.postedByUsername ?? 'admin',
          postingJournalEntryId: existingPurch.postingJournalEntryId ?? jePurch.id,
          functionalCurrencyCode: existingPurch.functionalCurrencyCode ?? 'TND',
          documentCurrencyCode: existingPurch.documentCurrencyCode ?? 'TND',
        },
      });
    }

    // Certificat RS ISSUED en 2026-12 (15% sur honoraires 1 000 TND TTC = 150 TND)
    const certNum = `RS-${entity.code}-2026-1201`;
    const existingCert = await prisma.withholdingCertificate.findFirst({ where: { entityId: entity.id, certificateNumber: certNum } });
    if (!existingCert) {
      await prisma.withholdingCertificate.create({
        data: {
          entityId: entity.id,
          purchaseInvoiceId: purchId ?? null,
          certificateNumber: certNum,
          beneficiaryName: vendor.name,
          beneficiaryFiscalId: vendor.fiscalId ?? '1122334/C/A/P/000',
          category: 'honoraires_residents',
          grossAmountTtc: 1000,
          withholdingRate: 15,
          withholdingAmount: 150,
          currencyCode: 'TND',
          period: '2026-12',
          sourceType: 'PURCHASE_INVOICE',
          sourceReference: purchNum,
          ruleSource: 'Code IRPP/IS Tunisie — Honoraires résidents 15%',
          status: 'ISSUED',
          preparedByUserId: 'seed-system',
          preparedByUsername: 'admin',
          issuedByUserId: 'seed-system',
          issuedByUsername: 'admin',
          issuedAt: decDate,
        },
      });
    }

    // Dossiers de travail fiscaux validés (G50, RS, IS) pour 2026-12
    const actor = { id: 'seed-system', username: 'admin', role: 'ADMIN' };
    const existingWps = await prisma.taxDeclarationWorkpaper.findMany({ where: { entityId: entity.id, period: '2026-12' } });
    const hasSection = (s: string) => existingWps.some((w) => w.section === s);

    if (!hasSection('G50')) {
      await TaxationService.recordTaxDeclarationWorkpaper({
        period: '2026-12',
        section: 'G50',
        sourceReference: `JIBAYA-G50-${entity.code}-202612`,
        reviewNote: 'Rapprochement TVA 4367/4366 validé',
        confirmed: true,
      }, entity.id, actor);
    }
    if (!hasSection('RS')) {
      await TaxationService.recordTaxDeclarationWorkpaper({
        period: '2026-12',
        section: 'RS',
        sourceReference: `TEJ-RS-${entity.code}-202612`,
        reviewNote: 'Certificats RS émis rapprochés',
        confirmed: true,
      }, entity.id, actor);
    }
    if (!hasSection('IS')) {
      await TaxationService.recordTaxDeclarationWorkpaper({
        period: '2026-12',
        section: 'IS',
        taxableBase: 7000,
        amount: 1400,
        sourceReference: `IS-EST-${entity.code}-202612`,
        reviewNote: 'Base IS provisoire validée (taux légal 20%)',
        confirmed: true,
      }, entity.id, actor);
    }

    console.log(`✅ Entité ${entity.code} (${entity.name}) complétée : paies T4 + OD comptables + TVA 4367/4366 + RS + Dossiers G50/RS/IS.`);
  }

  // Vérification finale des 3 télédéclarations sur les 2 entités
  for (const entity of entities) {
    const g50 = await TaxationService.getG50Teledeclaration('2026-12', entity.id, 'PM', 2);
    const tej = await TaxationService.getTejTeledeclaration('2026-12', entity.id);
    const cnss = await TaxationService.getCnssTeledeclaration('2026-T4', entity.id, '1234567-89');
    console.log(`\n=== ${entity.code} ===`);
    console.log('G50 ready:', g50.readyForSubmission, '| issues:', g50.issues.length, '| totalPayableTnd:', g50.summary.totalPayableTnd);
    console.log('TEJ ready:', tej.readyForSubmission, '| issues:', tej.issues.length, '| certs:', tej.certificateCount);
    console.log('CNSS ready:', cnss.readyForSubmission, '| issues:', cnss.issues.length, '| totalCnssTnd:', cnss.totalCnssDueMillimes / 1000);
  }
}

main()
  .catch((err) => {
    console.error('❌ Erreur:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
