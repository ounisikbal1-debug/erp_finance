import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCnssDsTeledeclaration,
  buildG50Teledeclaration,
  buildTejTeledeclaration,
  getTunisianMonthlyFilingDeadline,
  getTunisianQuarterlyCnssDeadline,
  validateTunisianCin,
  validateTunisianCnssNumber,
  validateTunisianFiscalId,
} from './teledeclaration';

describe('Télédéclarations tunisiennes — validateurs légaux', () => {
  it('valide et normalise le matricule fiscal tunisien officiel', () => {
    const valid = validateTunisianFiscalId('1234567/A/M/000');
    assert.equal(valid.valid, false); // manque la lettre clé avant A/M

    const validFull = validateTunisianFiscalId('1234567XAM000');
    assert.equal(validFull.valid, true);
    assert.equal(validFull.normalized, '1234567/X/A/M/000');

    const validSlashed = validateTunisianFiscalId('0459871/B/A/M/000');
    assert.equal(validSlashed.valid, true);
    assert.equal(validSlashed.normalized, '0459871/B/A/M/000');

    const invalid = validateTunisianFiscalId('INVALID-MF');
    assert.equal(invalid.valid, false);
  });

  it('valide les numéros CNSS et CIN tunisiens', () => {
    assert.equal(validateTunisianCnssNumber('1234567-89').valid, true);
    assert.equal(validateTunisianCnssNumber('1234567-89').normalized, '123456789');
    assert.equal(validateTunisianCnssNumber('123').valid, false);

    assert.equal(validateTunisianCin('09876543').valid, true);
    assert.equal(validateTunisianCin('0987654').valid, false);
  });

  it('calcule les échéances légales G50 (PM 28 / PP 15) et CNSS DS (15 du mois suivant le trimestre)', () => {
    assert.equal(getTunisianMonthlyFilingDeadline('2026-11', 'PM'), '2026-12-28');
    assert.equal(getTunisianMonthlyFilingDeadline('2026-12', 'PM'), '2027-01-28');
    assert.equal(getTunisianMonthlyFilingDeadline('2026-11', 'PP'), '2026-12-15');

    assert.equal(getTunisianQuarterlyCnssDeadline('2026-T1'), '2026-04-15');
    assert.equal(getTunisianQuarterlyCnssDeadline('2026-T4'), '2027-01-15');
  });
});

describe('Télédéclaration G50 DGI / Jibaya', () => {
  it('génère un XML G50 conforme au millime près et valide le statut prêt au dépôt', () => {
    const result = buildG50Teledeclaration({
      period: '2026-11',
      declarantType: 'PM',
      entity: {
        name: 'Safe Tunisie Industries SARL',
        fiscalId: '0459871/B/A/M/000',
        tradeRegister: 'B01123452020',
        currency: 'TND',
      },
      declaration: {
        tvaCollectedGlobal: 1900.125,
        tvaDeductibleGlobal: 700.025,
        tvaDue: 1200.1,
        tvaCredit: 0,
        rsWithholdingGlobal: 150.5,
        tvaDetailsCollected: [{ rate: 19, baseHT: 10000.658, tvaAmount: 1900.125, label: 'TVA 19%' }],
        tvaDetailsDeductibleByRate: [{ rate: 19, baseHT: 3684.342, tvaAmount: 700.025, label: 'TVA 19%' }],
        rsDetails: [{ category: 'honoraires_residents', sourceReference: 'FAC-001', baseTtc: 1003.333, rate: 15, amount: 150.5 }],
        complianceStatus: 'CONFORME',
        unavailableSections: [],
      },
      payrollTotals: {
        payslipCount: 2,
        grossSalaryTotal: 5000,
        irppWithheldTotal: 420.3,
        cssWithheldTotal: 25.0,
        foprolosRate: 1,
        foprolosAmount: 50.0,
        tfpRate: 1,
        tfpAmount: 50.0,
      },
      stampDuty: {
        eligibleInvoiceCount: 3,
        unitStampDutyTnd: 1,
        totalStampDuty: 3,
      },
      tcl: {
        localTurnoverBase: 10000,
        tclRate: 0.2,
        tclAmount: 20,
      },
      hasPendingPreparedCertificates: false,
    });

    assert.equal(result.readyForSubmission, true);
    assert.equal(result.dueDate, '2026-12-28');
    assert.equal(result.summary.tvaDueMillimes, 1200100);
    // 1200.100 + 150.500 + 420.300 + 25.000 + 50.000 + 50.000 + 20.000 + 3.000 = 1918.900 TND = 1918900 millimes
    assert.equal(result.summary.totalPayableMillimes, 1918900);
    assert.equal(result.summary.totalPayableTnd, 1918.9);
    assert.match(result.xmlContent, /<MatriculeFiscal>0459871\/B\/A\/M\/000<\/MatriculeFiscal>/);
    assert.match(result.xmlContent, /<TotalAPayerMillimes>1918900<\/TotalAPayerMillimes>/);
    assert.equal(result.sha256.length, 64);
  });

  it('bloque le dépôt G50 si le matricule fiscal est manquant ou des certificats RS sont en attente', () => {
    const result = buildG50Teledeclaration({
      period: '2026-11',
      declarantType: 'PM',
      entity: { name: 'Société Test', fiscalId: null, tradeRegister: null, currency: 'TND' },
      declaration: {
        tvaCollectedGlobal: 0,
        tvaDeductibleGlobal: 0,
        tvaDue: 0,
        tvaCredit: 0,
        rsWithholdingGlobal: 0,
        tvaDetailsCollected: [],
        tvaDetailsDeductibleByRate: [],
        rsDetails: [],
        complianceStatus: 'CONFORME',
        unavailableSections: [],
      },
      payrollTotals: {
        payslipCount: 0,
        grossSalaryTotal: 0,
        irppWithheldTotal: 0,
        cssWithheldTotal: 0,
        foprolosRate: 1,
        foprolosAmount: 0,
        tfpRate: 2,
        tfpAmount: 0,
      },
      stampDuty: { eligibleInvoiceCount: 0, unitStampDutyTnd: 1, totalStampDuty: 0 },
      tcl: { localTurnoverBase: 0, tclRate: 0.2, tclAmount: 0 },
      hasPendingPreparedCertificates: true,
    });

    assert.equal(result.readyForSubmission, false);
    assert.ok(result.issues.some((i) => i.code === 'FISCAL_ID_INVALID' && i.severity === 'BLOCKING'));
    assert.ok(result.issues.some((i) => i.code === 'PENDING_RS_CERTIFICATES' && i.severity === 'BLOCKING'));
  });
});

describe('Télédéclaration TEJ (Retenues à la Source) & CNSS DS', () => {
  it('valide l’arithmétique TEJ et échappe le XML', () => {
    const tej = buildTejTeledeclaration({
      period: '2026-11',
      entity: { name: 'Safe & Co', fiscalId: '0459871/B/A/M/000' },
      certificates: [
        {
          id: 'c1',
          certificateNumber: 'RS-2026-001',
          beneficiaryName: 'Cabinet Audit & Conseil',
          beneficiaryFiscalId: '1122334/C/A/P/000',
          category: 'honoraires_residents',
          grossAmountTtc: 1000,
          withholdingRate: 15,
          withholdingAmount: 150,
          currencyCode: 'TND',
          sourceReference: 'FAC-100',
          status: 'ISSUED',
        },
      ],
    });

    assert.equal(tej.readyForSubmission, true);
    assert.equal(tej.totalWithholdingMillimes, 150000);
    assert.equal(tej.totalNetPayableMillimes, 850000);
    assert.match(tej.xmlContent, /Safe &amp; Co/);
    assert.match(tej.xmlContent, /Cabinet Audit &amp; Conseil/);
  });

  it('génère la déclaration trimestrielle CNSS DS (TXT + XML) avec contrôle CIN/CNSS', () => {
    const cnss = buildCnssDsTeledeclaration({
      quarter: '2026-T4',
      entity: {
        name: 'Safe Tunisie Industries',
        fiscalId: '0459871/B/A/M/000',
        employerCnssAffiliation: '1234567-89',
      },
      rates: { employeeCnssRate: 9.68, employerCnssRate: 16.57, workAccidentRate: 0.5 },
      employees: [
        {
          employeeId: 'e1',
          empCode: 'EMP-001',
          fullName: 'Ben Ali Ahmed',
          cin: '09123456',
          cnssNumber: '88776655',
          month1Gross: 2000,
          month2Gross: 2000,
          month3Gross: 2200,
          employeeCnssTotal: 600.16,
          employerCnssTotal: 1027.34,
          workAccidentAmountTotal: 31,
        },
      ],
    });

    assert.equal(cnss.readyForSubmission, true);
    assert.equal(cnss.dueDate, '2027-01-15');
    assert.equal(cnss.totalGrossQuarterMillimes, 6200000);
    assert.equal(cnss.totalCnssDueMillimes, 1658500);
    assert.match(cnss.txtContent, /^ENT\|1234567890\|2026\|T4\|/);
    assert.match(cnss.txtContent, /\nSAL\|0001\|8877665500\|09123456\|BEN ALI AHMED\|2000000\|2000000\|2200000\|6200000/);
    assert.match(cnss.xmlContent, /<TotalBrutTrimestreMillimes>6200000<\/TotalBrutTrimestreMillimes>/);
  });
});
