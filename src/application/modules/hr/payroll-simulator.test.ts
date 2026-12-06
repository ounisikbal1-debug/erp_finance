import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import prisma from '../../../core/models/prisma';
import HrService from './service';

function replaceMethod(target: object, key: string, value: (...args: any[]) => any) {
  const original = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, value });
  return () => {
    if (original) Object.defineProperty(target, key, original);
    else Reflect.deleteProperty(target, key);
  };
}

function withMethods<T>(replacements: Array<[object, string, (...args: any[]) => any]>, run: () => Promise<T>) {
  const restores = replacements.map(([target, key, value]) => replaceMethod(target, key, value));
  return run().finally(() => restores.reverse().forEach((restore) => restore()));
}

function mockTunisiaCountry() {
  return {
    id: 'country-tn',
    code: 'TN',
    name: 'Tunisie',
    currencyCode: 'TND',
    currencySymbol: 'DT',
    payrollConfig: {
      employeeCnssRate: 9.68,
      employerCnssRate: 17.07,
      employerWorkAccidentRate: 0.5,
      foprolosRate: 1.0,
      cssRate: 0.5,
      profExpensesRate: 10.0,
      profExpensesMaxCap: 2000.0,
      headOfFamilyDeduction: 300.0,
      childDeduction: 100.0,
      parentDeduction: 450.0,
    },
    taxBrackets: [
      { order: 1, minAmount: 0, maxAmount: 5000, rate: 0 },
      { order: 2, minAmount: 5000.001, maxAmount: 10000, rate: 15 },
      { order: 3, minAmount: 10000.001, maxAmount: 20000, rate: 25 },
      { order: 4, minAmount: 20000.001, maxAmount: 30000, rate: 30 },
      { order: 5, minAmount: 30000.001, maxAmount: 40000, rate: 33 },
      { order: 6, minAmount: 40000.001, maxAmount: 50000, rate: 36 },
      { order: 7, minAmount: 50000.001, maxAmount: 70000, rate: 38 },
      { order: 8, minAmount: 70000.001, maxAmount: null, rate: 40 },
    ],
  };
}

describe('calculatePayroll — conformité simulateur IRPP 2025', () => {
  it('simulator exact case — irpp, css, net, gains match IRPP 2025', async () => {
    await withMethods([
      [prisma.countryProfile, 'findUnique', async () => mockTunisiaCountry()],
    ], async () => {
      const result = await HrService.calculatePayroll({
        baseSalary: 4580.673275,
        presenceBonus: 18.668,
        transportBonus: 93.216,
        maritalStatus: 'MARRIED',
        isHeadOfFamily: true,
        childrenCount: 2,
        dependentParents: 0,
        fiscalBenefitType: 'LIFE_INSURANCE',
        countryCode: 'TN',
        period: '2025-12',
        rubriques: [
          { code: 'ASSUR_VIE', label: 'Assurance vie', category: 'AVANTAGE_FISCAL', amount: 187.702291 },
          { code: 'MUTUELLE_PARENT', label: 'Mutuelle parent à charge', category: 'RETENUE', amount: 145.833 },
        ],
      });

      // Source : simulateur IRPP 2025 (docs/specs/IRPP_2025_Simulator.xlsx)
      // Note: avec la logique unifiée, TOUT avantage fiscal (incl. assurance vie) génère un gain
      assert.ok(Math.abs(result.irpp - 979.073) < 0.0015, `irpp: attendu 979.073, obtenu ${result.irpp}`);
      assert.ok(Math.abs(result.css - 19.211) < 0.0015, `css: attendu 19.211, obtenu ${result.css}`);
      assert.ok(Math.abs(result.netSalary - 2906.498) < 0.002, `netSalary: attendu 2906.498, obtenu ${result.netSalary}`);
      assert.ok(Math.abs(result.gainIrpp - 67.560) < 0.005, `gainIrpp: attendu 67.560, obtenu ${result.gainIrpp}`);
      assert.ok(Math.abs(result.gainCss - 0.939) < 0.001, `gainCss: attendu 0.939, obtenu ${result.gainCss}`);
    });
  });

  it('no fiscal advantage — gainIrpp = 0, gainCss = 0, beforeGain === afterGain', async () => {
    await withMethods([
      [prisma.countryProfile, 'findUnique', async () => mockTunisiaCountry()],
    ], async () => {
      const result = await HrService.calculatePayroll({
        baseSalary: 3000,
        presenceBonus: 15.589,
        transportBonus: 88.778,
        maritalStatus: 'SINGLE',
        isHeadOfFamily: false,
        childrenCount: 0,
        dependentParents: 0,
        fiscalBenefitType: undefined,
        complementaryRetirementRate: 0,
        countryCode: 'TN',
        period: '2025-12',
        rubriques: [],
      });

      assert.equal(result.gainIrpp, 0, 'gainIrpp doit être 0 sans avantage fiscal');
      assert.equal(result.gainCss, 0, 'gainCss doit être 0 sans avantage fiscal');
      assert.equal(result.irppBeforeAdvantageGain, result.irpp, 'irppBeforeAdvantageGain === irpp sans avantage');
      assert.equal(result.cssBeforeAdvantageGain, result.css, 'cssBeforeAdvantageGain === css sans avantage');
    });
  });

  it('plancher 45 % — assurance vie 800 DT/mois', async () => {
    await withMethods([
      [prisma.countryProfile, 'findUnique', async () => mockTunisiaCountry()],
    ], async () => {
      const result = await HrService.calculatePayroll({
        baseSalary: 2000,
        presenceBonus: 0,
        transportBonus: 0,
        maritalStatus: 'MARRIED',
        isHeadOfFamily: true,
        childrenCount: 2,
        dependentParents: 0,
        fiscalBenefitType: 'LIFE_INSURANCE',
        complementaryRetirementRate: 0,
        countryCode: 'TN',
        period: '2025-12',
        rubriques: [
          { code: 'ASSUR_VIE', label: 'Assurance vie', category: 'AVANTAGE_FISCAL', amount: 800 },
        ],
      });

      // Cas 1 : plancher 45 % actif
      assert.ok(Math.abs(result.irpp - 114.159) < 0.0015, `irpp: attendu 114.159, obtenu ${result.irpp}`);
      assert.ok(Math.abs(result.css - 3.990) < 0.0015, `css: attendu 3.990, obtenu ${result.css}`);
      assert.ok(Math.abs(result.netSalary - 888.250) < 0.002, `netSalary: attendu 888.250, obtenu ${result.netSalary}`);
      assert.ok(Math.abs(result.gainIrpp - 139.528) < 0.0015, `gainIrpp: attendu 139.528, obtenu ${result.gainIrpp}`);
      assert.ok(Math.abs(result.gainCss - 4.000) < 0.001, `gainCss: attendu 4.000, obtenu ${result.gainCss}`);
    });
  });

  it('taux de l\'entente 4 % — assurance vie 80 DT/mois', async () => {
    await withMethods([
      [prisma.countryProfile, 'findUnique', async () => mockTunisiaCountry()],
    ], async () => {
      const result = await HrService.calculatePayroll({
        baseSalary: 2000,
        presenceBonus: 0,
        transportBonus: 0,
        maritalStatus: 'MARRIED',
        isHeadOfFamily: true,
        childrenCount: 2,
        dependentParents: 0,
        fiscalBenefitType: 'LIFE_INSURANCE',
        complementaryRetirementRate: 0,
        countryCode: 'TN',
        period: '2025-12',
        rubriques: [
          { code: 'ASSUR_VIE', label: 'Assurance vie', category: 'AVANTAGE_FISCAL', amount: 80 },
        ],
      });

      // Cas 2 : plancher ne joue pas (4 % du brut)
      assert.ok(Math.abs(result.irpp - 233.688) < 0.0015, `irpp: attendu 233.688, obtenu ${result.irpp}`);
      assert.ok(Math.abs(result.css - 7.590) < 0.0015, `css: attendu 7.590, obtenu ${result.css}`);
      assert.ok(Math.abs(result.netSalary - 1485.122) < 0.002, `netSalary: attendu 1485.122, obtenu ${result.netSalary}`);
      assert.ok(Math.abs(result.gainIrpp - 20.000) < 0.0015, `gainIrpp: attendu 20.000, obtenu ${result.gainIrpp}`);
      assert.ok(Math.abs(result.gainCss - 0.400) < 0.001, `gainCss: attendu 0.400, obtenu ${result.gainCss}`);
    });
  });
});