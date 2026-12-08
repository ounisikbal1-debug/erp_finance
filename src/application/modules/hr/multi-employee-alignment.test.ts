import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import prisma from '../../../core/models/prisma';
import HrService from './service';
import { calculateSinglePayslip } from '../../../presentation/multiEmployeePayrollService';
import type { CustomPayrollRates } from '../../../presentation/multiEmployeePayrollService';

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

const multiRates: CustomPayrollRates = {
  cnssEmployeeRate: 9.68,
  cnssEmployerRate: 17.07,
  workAccidentRate: 0.5,
  foprolosRate: 1.0,
  profExpensesRate: 10.0,
  profExpensesMaxCap: 2000.0,
  headOfFamilyDeduction: 300.0,
  childDeduction: 100.0,
  parentDeduction: 450.0,
  cssRate: 0.5,
  employerInsuranceRate: 0,
  employeeInsuranceRate: 0,
  assuranceDecesRate: 0.5,
  assuranceInvaliditeRate: 0.78400752510838,
  assuranceMaladieRate: 0.0048212520380679,
  irppBrackets: [
    { min: 0, max: 5000, rate: 0 },
    { min: 5000.001, max: 10000, rate: 15 },
    { min: 10000.001, max: 20000, rate: 25 },
    { min: 20000.001, max: 30000, rate: 30 },
    { min: 30000.001, max: 40000, rate: 33 },
    { min: 40000.001, max: 50000, rate: 36 },
    { min: 50000.001, max: 70000, rate: 38 },
    { min: 70000.001, max: Infinity, rate: 40 },
  ],
};

describe('multi-employee alignment with service.ts', () => {
  it('aligns grossSalary, CNSS, IRPP, CSS and net for a single employee with AVANTAGE_FISCAL', async () => {
    await withMethods([
      [prisma.countryProfile, 'findUnique', async () => mockTunisiaCountry()],
    ], async () => {
      const inputs = {
        fiscalBenefitType: 'COMPLEMENTARY_RETIREMENT' as const,
        baseSalary: 4000,
        presenceBonus: 100,
        transportBonus: 50,
        isHeadOfFamily: true,
        childrenCount: 2,
        dependentParents: 0,
        complementaryRetirementRate: 4,
        period: '2025-12',
        rubriques: [
          { code: 'ASSUR_VIE', category: 'AVANTAGE_FISCAL', amount: 200 },
        ],
      };

      const serviceResult = await HrService.calculatePayroll({
        countryCode: 'TN',
        ...inputs,
      });

      const multiResult = calculateSinglePayslip(inputs, multiRates, 'TN');

      assert.ok(Math.abs(multiResult.grossSalary - serviceResult.grossSalary) < 0.0015, `grossSalary: multi ${multiResult.grossSalary} vs service ${serviceResult.grossSalary}`);
      assert.ok(Math.abs(multiResult.employeeCnss - serviceResult.employeeCnss) < 0.0015, `employeeCnss: multi ${multiResult.employeeCnss} vs service ${serviceResult.employeeCnss}`);
      assert.ok(Math.abs(multiResult.irpp - serviceResult.irpp) < 0.0015, `irpp: multi ${multiResult.irpp} vs service ${serviceResult.irpp}`);
      assert.ok(Math.abs(multiResult.css - serviceResult.css) < 0.0015, `css: multi ${multiResult.css} vs service ${serviceResult.css}`);
      assert.ok(Math.abs(multiResult.netSalary - serviceResult.netSalary) < 0.002, `netSalary: multi ${multiResult.netSalary} vs service ${serviceResult.netSalary}`);
    });
  });

  it('aligns for AVANTAGE_TRANSPORT in 2026-01 (exempt from IRPP/CSS)', async () => {
    await withMethods([
      [prisma.countryProfile, 'findUnique', async () => mockTunisiaCountry()],
    ], async () => {
      const inputs = {
        fiscalBenefitType: 'COMPLEMENTARY_RETIREMENT' as const,
        baseSalary: 3000,
        presenceBonus: 0,
        transportBonus: 0,
        isHeadOfFamily: false,
        childrenCount: 0,
        dependentParents: 0,
        complementaryRetirementRate: 0,
        period: '2026-01',
        rubriques: [
          { code: 'AVANTAGE_TRANSPORT_TEST', category: 'AVANTAGE_TRANSPORT', amount: 100 },
        ],
      };

      const serviceResult = await HrService.calculatePayroll({
        countryCode: 'TN',
        ...inputs,
      });

      const multiResult = calculateSinglePayslip(inputs, multiRates, 'TN');

      assert.ok(Math.abs(multiResult.grossSalary - serviceResult.grossSalary) < 0.0015, `grossSalary: multi ${multiResult.grossSalary} vs service ${serviceResult.grossSalary}`);
      assert.ok(Math.abs(multiResult.employeeCnss - serviceResult.employeeCnss) < 0.0015, `employeeCnss: multi ${multiResult.employeeCnss} vs service ${serviceResult.employeeCnss}`);
      assert.ok(Math.abs(multiResult.irpp - serviceResult.irpp) < 0.0015, `irpp: multi ${multiResult.irpp} vs service ${serviceResult.irpp}`);
      assert.ok(Math.abs(multiResult.css - serviceResult.css) < 0.0015, `css: multi ${multiResult.css} vs service ${serviceResult.css}`);
      assert.ok(Math.abs(multiResult.netSalary - serviceResult.netSalary) < 0.002, `netSalary: multi ${multiResult.netSalary} vs service ${serviceResult.netSalary}`);
    });
  });
});
