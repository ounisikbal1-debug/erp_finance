import { createHash } from 'node:crypto';
import { TaxDeclarationError, validateTaxPeriod } from './declaration';

export type TunisianDeclarantType = 'PM' | 'PP';
export type TunisianQuarter = string; // Format AAAA-T1 .. AAAA-T4

export interface TunisianFiscalIdValidation {
  valid: boolean;
  normalized: string | null;
  error: string | null;
}

export interface TeledeclarationValidationIssue {
  code: string;
  severity: 'BLOCKING' | 'WARNING';
  message: string;
}

/**
 * Valide le format officiel du Matricule Fiscal Tunisien :
 * 7 chiffres + 1 lettre clé (sauf I, O, U) + code TVA (A/P/B/D/N) + code catégorie (M/C/P/N/E) + 3 chiffres établissement.
 * Accepte les séparateurs `/` ou `-` ou le format compact à 13 caractères.
 */
export function validateTunisianFiscalId(fiscalId: string | null | undefined): TunisianFiscalIdValidation {
  if (typeof fiscalId !== 'string' || !fiscalId.trim()) {
    return { valid: false, normalized: null, error: 'Matricule fiscal tunisien manquant.' };
  }
  const compact = fiscalId.trim().toUpperCase().replace(/[\s/-]+/g, '');
  const match = /^(\d{7})([A-Z])([APBDN])([MCPNE])(\d{3})$/.exec(compact);
  if (!match) {
    return {
      valid: false,
      normalized: null,
      error: `Matricule fiscal « ${fiscalId.trim()} » non conforme au format tunisien (ex: 1234567/A/M/000 -> 7 chiffres + clé + TVA[A/P/B/D/N] + catégorie[M/C/P/N/E] + 3 chiffres).`,
    };
  }
  const [, num, key, vatCode, categoryCode, establishment] = match;
  return {
    valid: true,
    normalized: `${num}/${key}/${vatCode}/${categoryCode}/${establishment}`,
    error: null,
  };
}

/**
 * Valide un numéro d'affiliation / immatriculation CNSS tunisien (format XXXXXXX-XX ou 8 à 10 chiffres).
 */
export function validateTunisianCnssNumber(cnssNumber: string | null | undefined): { valid: boolean; normalized: string | null; error: string | null } {
  if (typeof cnssNumber !== 'string' || !cnssNumber.trim()) {
    return { valid: false, normalized: null, error: 'Numéro CNSS manquant.' };
  }
  const compact = cnssNumber.trim().replace(/[\s-]+/g, '');
  if (!/^\d{8,10}$/.test(compact)) {
    return {
      valid: false,
      normalized: null,
      error: `Numéro CNSS « ${cnssNumber.trim()} » invalide (8 à 10 chiffres attendus).`,
    };
  }
  return { valid: true, normalized: compact, error: null };
}

/**
 * Valide un numéro de Carte d'Identité Nationale tunisienne (8 chiffres).
 */
export function validateTunisianCin(cin: string | null | undefined): { valid: boolean; normalized: string | null; error: string | null } {
  if (typeof cin !== 'string' || !cin.trim()) {
    return { valid: false, normalized: null, error: 'Numéro CIN manquant.' };
  }
  const compact = cin.trim().replace(/\s+/g, '');
  if (!/^\d{8}$/.test(compact)) {
    return {
      valid: false,
      normalized: null,
      error: `Numéro CIN « ${cin.trim()} » invalide (8 chiffres exacts attendus).`,
    };
  }
  return { valid: true, normalized: compact, error: null };
}

export function validateTunisianQuarter(quarter: unknown): { year: number; quarterNumber: 1 | 2 | 3 | 4; label: string; months: [string, string, string] } {
  if (typeof quarter !== 'string' || !/^\d{4}-T[1-4]$/.test(quarter.trim().toUpperCase())) {
    throw new TaxDeclarationError('Le trimestre CNSS doit respecter le format AAAA-T1 à AAAA-T4.', 400);
  }
  const normalized = quarter.trim().toUpperCase();
  const year = Number(normalized.slice(0, 4));
  const q = Number(normalized.slice(6, 7)) as 1 | 2 | 3 | 4;
  const startMonth = (q - 1) * 3 + 1;
  const months: [string, string, string] = [
    `${year}-${String(startMonth).padStart(2, '0')}`,
    `${year}-${String(startMonth + 1).padStart(2, '0')}`,
    `${year}-${String(startMonth + 2).padStart(2, '0')}`,
  ];
  return { year, quarterNumber: q, label: normalized, months };
}

/**
 * Calcule les échéances légales tunisiennes (Code des Droits et Procédures Fiscales & Loi CNSS 60-30).
 * - G50 : le 28 du mois M+1 pour les Personnes Morales (PM), le 15 du mois M+1 pour les Personnes Physiques (PP).
 * - TEJ (RS) : dans les 15 jours suivant la fin du mois (ou échéance G50 selon régime).
 * - CNSS DS : le 15 du mois suivant la fin du trimestre (15/04, 15/07, 15/10, 15/01 N+1).
 */
export function getTunisianMonthlyFilingDeadline(period: string, declarantType: TunisianDeclarantType): string {
  validateTaxPeriod(period);
  const [yearStr, monthStr] = period.split('-');
  let year = Number(yearStr);
  let month = Number(monthStr) + 1;
  if (month === 13) {
    month = 1;
    year += 1;
  }
  const day = declarantType === 'PM' ? 28 : 15;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getTunisianQuarterlyCnssDeadline(quarter: string): string {
  const { year, quarterNumber } = validateTunisianQuarter(quarter);
  const dueYear = quarterNumber === 4 ? year + 1 : year;
  const dueMonth = quarterNumber === 4 ? 1 : quarterNumber * 3 + 1;
  return `${dueYear}-${String(dueMonth).padStart(2, '0')}-15`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toMillimes(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 1000);
}

function fromMillimes(millimes: number): number {
  return Math.round(millimes) / 1000;
}

function formatMillimesStr(millimes: number): string {
  return String(Math.round(millimes));
}

function computeSha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

// ---------------------------------------------------------------------------
// 1. TÉLÉDÉCLARATION MENSUELLE G50 (DGI / JIBAYA)
// ---------------------------------------------------------------------------

export interface G50TeledeclarationInput {
  period: string;
  declarantType: TunisianDeclarantType;
  entity: {
    name: string;
    fiscalId: string | null;
    tradeRegister: string | null;
    currency: string;
  };
  declaration: {
    tvaCollectedGlobal: number | null;
    tvaDeductibleGlobal: number | null;
    tvaDue: number | null;
    tvaCredit: number | null;
    rsWithholdingGlobal: number | null;
    tvaDetailsCollected: Array<{ rate: number; baseHT: number; tvaAmount: number; label: string }>;
    tvaDetailsDeductibleByRate: Array<{ rate: number; baseHT: number; tvaAmount: number; label: string }>;
    rsDetails: Array<{ category: string; sourceReference: string; baseTtc: number; rate: number; amount: number }>;
    complianceStatus: string;
    unavailableSections: string[];
  };
  payrollTotals: {
    payslipCount: number;
    grossSalaryTotal: number;
    irppWithheldTotal: number;
    cssWithheldTotal: number;
    foprolosRate: number;
    foprolosAmount: number;
    tfpRate: number;
    tfpAmount: number;
  };
  stampDuty: {
    eligibleInvoiceCount: number;
    unitStampDutyTnd: number;
    totalStampDuty: number;
  };
  tcl: {
    localTurnoverBase: number;
    tclRate: number;
    tclAmount: number;
  };
  hasPendingPreparedCertificates: boolean;
}

export interface G50TeledeclarationResult {
  regime: 'DGI_JIBAYA_G50';
  period: string;
  declarantType: TunisianDeclarantType;
  dueDate: string;
  entityName: string;
  fiscalIdNormalized: string | null;
  currency: 'TND';
  readyForSubmission: boolean;
  issues: TeledeclarationValidationIssue[];
  summary: {
    tvaCollectedMillimes: number;
    tvaDeductibleMillimes: number;
    tvaDueMillimes: number;
    tvaCreditMillimes: number;
    rsWithholdingMillimes: number;
    irppSalariesMillimes: number;
    cssSalariesMillimes: number;
    tfpMillimes: number;
    foprolosMillimes: number;
    tclMillimes: number;
    stampDutyMillimes: number;
    totalPayableMillimes: number;
    totalPayableTnd: number;
  };
  xmlContent: string;
  fileName: string;
  sha256: string;
}

export function buildG50Teledeclaration(input: G50TeledeclarationInput): G50TeledeclarationResult {
  const period = validateTaxPeriod(input.period);
  const dueDate = getTunisianMonthlyFilingDeadline(period, input.declarantType);
  const issues: TeledeclarationValidationIssue[] = [];

  const fiscalCheck = validateTunisianFiscalId(input.entity.fiscalId);
  if (!fiscalCheck.valid) {
    issues.push({
      code: 'FISCAL_ID_INVALID',
      severity: 'BLOCKING',
      message: fiscalCheck.error ?? 'Matricule fiscal invalide.',
    });
  }

  if (input.entity.currency !== 'TND') {
    issues.push({
      code: 'CURRENCY_NOT_TND',
      severity: 'BLOCKING',
      message: `La télédéclaration G50 DGI doit être libellée en TND (devise actuelle : ${input.entity.currency}).`,
    });
  }

  if (input.hasPendingPreparedCertificates) {
    issues.push({
      code: 'PENDING_RS_CERTIFICATES',
      severity: 'BLOCKING',
      message: 'Des certificats de retenue à la source sont encore au statut PREPARED ; émettez-les ou annulez-les avant dépôt.',
    });
  }

  if (input.declaration.tvaDue === null) {
    issues.push({
      code: 'INCOMPLETE_TVA_SECTION',
      severity: 'BLOCKING',
      message: 'Le calcul de la TVA nette due G50 est indisponible ; rapprochez les comptes de TVA (4367/4366) avant dépôt.',
    });
  }

  for (const section of input.declaration.unavailableSections) {
    const isAnnualIs = /imp[ôo]t sur les soci[ée]t[ée]s/i.test(section);
    const isEmptyRs = /retenues [àa] la source/i.test(section) && input.declaration.rsDetails.length === 0;
    const isEmpty4366 = /4366/i.test(section) && (input.declaration.tvaDeductibleGlobal ?? 0) === 0;
    issues.push({
      code: isAnnualIs ? 'IS_ANNUAL_NOTE' : isEmptyRs ? 'RS_EMPTY_NOTE' : isEmpty4366 ? 'TVA_4366_EMPTY_NOTE' : 'FISCAL_SECTION_REVIEW',
      severity: (isAnnualIs || isEmptyRs || isEmpty4366) ? 'WARNING' : 'BLOCKING',
      message: section,
    });
  }

  if (input.payrollTotals.payslipCount === 0) {
    issues.push({
      code: 'NO_PAYSLIPS_FOR_PERIOD',
      severity: 'WARNING',
      message: 'Aucun bulletin de paie enregistré pour cette période (IRPP/CSS/TFP/FOPROLOS sur salaires à 0,000 TND).',
    });
  }

  const tvaCollectedMillimes = toMillimes(input.declaration.tvaCollectedGlobal ?? 0);
  const tvaDeductibleMillimes = toMillimes(input.declaration.tvaDeductibleGlobal ?? 0);
  const tvaDueMillimes = Math.max(0, tvaCollectedMillimes - tvaDeductibleMillimes);
  const tvaCreditMillimes = Math.max(0, tvaDeductibleMillimes - tvaCollectedMillimes);
  const rsWithholdingMillimes = toMillimes(input.declaration.rsWithholdingGlobal ?? 0);
  const irppSalariesMillimes = toMillimes(input.payrollTotals.irppWithheldTotal);
  const cssSalariesMillimes = toMillimes(input.payrollTotals.cssWithheldTotal);
  const tfpMillimes = toMillimes(input.payrollTotals.tfpAmount);
  const foprolosMillimes = toMillimes(input.payrollTotals.foprolosAmount);
  const tclMillimes = toMillimes(input.tcl.tclAmount);
  const stampDutyMillimes = toMillimes(input.stampDuty.totalStampDuty);

  const totalPayableMillimes =
    tvaDueMillimes
    + rsWithholdingMillimes
    + irppSalariesMillimes
    + cssSalariesMillimes
    + tfpMillimes
    + foprolosMillimes
    + tclMillimes
    + stampDutyMillimes;

  const readyForSubmission = !issues.some((issue) => issue.severity === 'BLOCKING');
  const [year, month] = period.split('-');
  const mfCompact = (fiscalCheck.normalized ?? 'NON_VALIDE').replace(/\//g, '');

  const xmlLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<DeclarationG50 version="2026.1" norme="DGI_JIBAYA_TN">',
    '  <Entete>',
    `    <MatriculeFiscal>${escapeXml(fiscalCheck.normalized ?? '')}</MatriculeFiscal>`,
    `    <RaisonSociale>${escapeXml(input.entity.name)}</RaisonSociale>`,
    `    <RegistreCommerce>${escapeXml(input.entity.tradeRegister ?? '')}</RegistreCommerce>`,
    `    <TypeDeclarant>${input.declarantType}</TypeDeclarant>`,
    `    <Periode>${month}/${year}</Periode>`,
    `    <DateLimiteLegale>${dueDate}</DateLimiteLegale>`,
    '    <Devise>TND</Devise>',
    '    <Unite>MILLIMES</Unite>',
    '  </Entete>',
    '  <RetenuesALaSource>',
    `    <IRPPSalaires>${formatMillimesStr(irppSalariesMillimes)}</IRPPSalaires>`,
    `    <CSSSalaires>${formatMillimesStr(cssSalariesMillimes)}</CSSSalaires>`,
    `    <AutresRetenuesSource>${formatMillimesStr(rsWithholdingMillimes)}</AutresRetenuesSource>`,
    '    <DetailsRS>',
    ...input.declaration.rsDetails.map((rs) => (
      `      <LigneRS nature="${escapeXml(rs.category)}" ref="${escapeXml(rs.sourceReference)}" taux="${rs.rate}" baseTTC="${formatMillimesStr(toMillimes(rs.baseTtc))}" montant="${formatMillimesStr(toMillimes(rs.amount))}" />`
    )),
    '    </DetailsRS>',
    '  </RetenuesALaSource>',
    '  <TaxesSurSalaires>',
    `    <MasseSalarialeBrute>${formatMillimesStr(toMillimes(input.payrollTotals.grossSalaryTotal))}</MasseSalarialeBrute>`,
    `    <TFP taux="${input.payrollTotals.tfpRate}">${formatMillimesStr(tfpMillimes)}</TFP>`,
    `    <FOPROLOS taux="${input.payrollTotals.foprolosRate}">${formatMillimesStr(foprolosMillimes)}</FOPROLOS>`,
    '  </TaxesSurSalaires>',
    '  <TVA>',
    '    <TVACollecteeParTaux>',
    ...input.declaration.tvaDetailsCollected.map((line) => (
      `      <TauxTVA taux="${line.rate}" baseHT="${formatMillimesStr(toMillimes(line.baseHT))}" montantTVA="${formatMillimesStr(toMillimes(line.tvaAmount))}" />`
    )),
    '    </TVACollecteeParTaux>',
    '    <TVADeductibleParTaux>',
    ...input.declaration.tvaDetailsDeductibleByRate.map((line) => (
      `      <TauxTVA taux="${line.rate}" baseHT="${formatMillimesStr(toMillimes(line.baseHT))}" montantTVA="${formatMillimesStr(toMillimes(line.tvaAmount))}" />`
    )),
    '    </TVADeductibleParTaux>',
    `    <TotalTVACollectee>${formatMillimesStr(tvaCollectedMillimes)}</TotalTVACollectee>`,
    `    <TotalTVADeductible>${formatMillimesStr(tvaDeductibleMillimes)}</TotalTVADeductible>`,
    `    <TVANetteDue>${formatMillimesStr(tvaDueMillimes)}</TVANetteDue>`,
    `    <CreditTVAAReporter>${formatMillimesStr(tvaCreditMillimes)}</CreditTVAAReporter>`,
    '  </TVA>',
    '  <AutresImpotsEtTaxes>',
    `    <TCL assiette="${formatMillimesStr(toMillimes(input.tcl.localTurnoverBase))}" taux="${input.tcl.tclRate}">${formatMillimesStr(tclMillimes)}</TCL>`,
    `    <DroitTimbreFiscal nbFactures="${input.stampDuty.eligibleInvoiceCount}" tarifUnitaire="${formatMillimesStr(toMillimes(input.stampDuty.unitStampDutyTnd))}">${formatMillimesStr(stampDutyMillimes)}</DroitTimbreFiscal>`,
    '  </AutresImpotsEtTaxes>',
    '  <Recapitulatif>',
    `    <TotalAPayerMillimes>${formatMillimesStr(totalPayableMillimes)}</TotalAPayerMillimes>`,
    `    <StatutValidation>${readyForSubmission ? 'CONFORME_PRET_DEPOT' : 'BLOQUE_ANOMALIES'}</StatutValidation>`,
    '  </Recapitulatif>',
    '</DeclarationG50>',
  ];

  const xmlContent = xmlLines.join('\n');
  return {
    regime: 'DGI_JIBAYA_G50',
    period,
    declarantType: input.declarantType,
    dueDate,
    entityName: input.entity.name,
    fiscalIdNormalized: fiscalCheck.normalized,
    currency: 'TND',
    readyForSubmission,
    issues,
    summary: {
      tvaCollectedMillimes,
      tvaDeductibleMillimes,
      tvaDueMillimes,
      tvaCreditMillimes,
      rsWithholdingMillimes,
      irppSalariesMillimes,
      cssSalariesMillimes,
      tfpMillimes,
      foprolosMillimes,
      tclMillimes,
      stampDutyMillimes,
      totalPayableMillimes,
      totalPayableTnd: fromMillimes(totalPayableMillimes),
    },
    xmlContent,
    fileName: `G50_${mfCompact}_${year}${month}.xml`,
    sha256: computeSha256(xmlContent),
  };
}

// ---------------------------------------------------------------------------
// 2. TÉLÉDÉCLARATION TEJ — CERTIFICATS DE RETENUE À LA SOURCE (DGI)
// ---------------------------------------------------------------------------

export interface TejCertificateInput {
  id: string;
  certificateNumber: string;
  beneficiaryName: string;
  beneficiaryFiscalId: string | null;
  category: string;
  grossAmountTtc: number;
  withholdingRate: number;
  withholdingAmount: number;
  currencyCode: string;
  sourceReference: string;
  status: string;
}

export interface TejTeledeclarationInput {
  period: string;
  entity: {
    name: string;
    fiscalId: string | null;
  };
  certificates: readonly TejCertificateInput[];
}

export interface TejTeledeclarationResult {
  regime: 'DGI_TEJ_RS';
  period: string;
  dueDate: string;
  entityName: string;
  fiscalIdNormalized: string | null;
  readyForSubmission: boolean;
  issues: TeledeclarationValidationIssue[];
  certificateCount: number;
  totalGrossTtcMillimes: number;
  totalWithholdingMillimes: number;
  totalNetPayableMillimes: number;
  operations: Array<{
    certificateNumber: string;
    beneficiaryName: string;
    beneficiaryFiscalId: string | null;
    category: string;
    grossAmountTtc: number;
    withholdingRate: number;
    withholdingAmount: number;
    netPayable: number;
    sourceReference: string;
  }>;
  xmlContent: string;
  fileName: string;
  sha256: string;
}

export function buildTejTeledeclaration(input: TejTeledeclarationInput): TejTeledeclarationResult {
  const period = validateTaxPeriod(input.period);
  const dueDate = getTunisianMonthlyFilingDeadline(period, 'PP'); // Échéance TEJ mensuelle : 15 du mois M+1
  const issues: TeledeclarationValidationIssue[] = [];

  const declarantFiscal = validateTunisianFiscalId(input.entity.fiscalId);
  if (!declarantFiscal.valid) {
    issues.push({
      code: 'DECLARANT_FISCAL_ID_INVALID',
      severity: 'BLOCKING',
      message: declarantFiscal.error ?? 'Matricule fiscal du déclarant invalide.',
    });
  }

  const preparedCerts = input.certificates.filter((c) => c.status === 'PREPARED');
  if (preparedCerts.length > 0) {
    issues.push({
      code: 'TEJ_PREPARED_CERTIFICATES',
      severity: 'BLOCKING',
      message: `${preparedCerts.length} certificat(s) RS encore en statut PREPARED ; émettez-les ou annulez-les avant génération TEJ.`,
    });
  }

  const issuedCerts = input.certificates.filter((c) => c.status === 'ISSUED');
  if (issuedCerts.length === 0) {
    issues.push({
      code: 'TEJ_NO_ISSUED_CERTIFICATES',
      severity: 'WARNING',
      message: 'Aucun certificat de retenue à la source émis (ISSUED) sur la période.',
    });
  }

  let totalGrossTtcMillimes = 0;
  let totalWithholdingMillimes = 0;
  let totalNetPayableMillimes = 0;
  const operations: TejTeledeclarationResult['operations'] = [];

  for (const cert of issuedCerts) {
    if (cert.currencyCode !== 'TND') {
      issues.push({
        code: 'TEJ_NON_TND_CURRENCY',
        severity: 'BLOCKING',
        message: `Le certificat ${cert.certificateNumber} est en ${cert.currencyCode} ; la plateforme TEJ exige le TND.`,
      });
    }

    const benId = cert.beneficiaryFiscalId?.trim() ?? '';
    if (!benId) {
      issues.push({
        code: 'TEJ_MISSING_BENEFICIARY_ID',
        severity: 'BLOCKING',
        message: `Identifiant fiscal ou CIN manquant pour le bénéficiaire « ${cert.beneficiaryName} » (certificat ${cert.certificateNumber}).`,
      });
    } else {
      const mfCheck = validateTunisianFiscalId(benId);
      const cinCheck = validateTunisianCin(benId);
      if (!mfCheck.valid && !cinCheck.valid) {
        issues.push({
          code: 'TEJ_INVALID_BENEFICIARY_ID',
          severity: 'WARNING',
          message: `Identifiant « ${benId} » du bénéficiaire « ${cert.beneficiaryName} » : format MF ou CIN tunisien non reconnu.`,
        });
      }
    }

    const grossMillimes = toMillimes(cert.grossAmountTtc);
    const withholdingMillimes = toMillimes(cert.withholdingAmount);
    const expectedMillimes = Math.round(grossMillimes * cert.withholdingRate / 100);
    if (Math.abs(withholdingMillimes - expectedMillimes) > 1) {
      issues.push({
        code: 'TEJ_ARITHMETIC_MISMATCH',
        severity: 'BLOCKING',
        message: `Écart arithmétique sur certificat ${cert.certificateNumber} : ${fromMillimes(withholdingMillimes).toFixed(3)} TND != ${cert.withholdingRate}% de ${fromMillimes(grossMillimes).toFixed(3)} TND (${fromMillimes(expectedMillimes).toFixed(3)} TND).`,
      });
    }

    const netMillimes = grossMillimes - withholdingMillimes;
    totalGrossTtcMillimes += grossMillimes;
    totalWithholdingMillimes += withholdingMillimes;
    totalNetPayableMillimes += netMillimes;

    operations.push({
      certificateNumber: cert.certificateNumber,
      beneficiaryName: cert.beneficiaryName,
      beneficiaryFiscalId: cert.beneficiaryFiscalId,
      category: cert.category,
      grossAmountTtc: fromMillimes(grossMillimes),
      withholdingRate: cert.withholdingRate,
      withholdingAmount: fromMillimes(withholdingMillimes),
      netPayable: fromMillimes(netMillimes),
      sourceReference: cert.sourceReference,
    });
  }

  const readyForSubmission = !issues.some((issue) => issue.severity === 'BLOCKING');
  const [year, month] = period.split('-');
  const mfCompact = (declarantFiscal.normalized ?? 'NON_VALIDE').replace(/\//g, '');

  const xmlLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TEJDeclaration version="2026.1" norme="DGI_TEJ_TN">',
    '  <Declarant>',
    `    <MatriculeFiscal>${escapeXml(declarantFiscal.normalized ?? '')}</MatriculeFiscal>`,
    `    <RaisonSociale>${escapeXml(input.entity.name)}</RaisonSociale>`,
    `    <Periode>${month}/${year}</Periode>`,
    `    <DateLimite>${dueDate}</DateLimite>`,
    '  </Declarant>',
    '  <ListeOperations>',
    ...operations.map((op) => [
      `    <Operation numeroCertificat="${escapeXml(op.certificateNumber)}">`,
      `      <BeneficiaireNom>${escapeXml(op.beneficiaryName)}</BeneficiaireNom>`,
      `      <BeneficiaireIdentifiant>${escapeXml(op.beneficiaryFiscalId ?? '')}</BeneficiaireIdentifiant>`,
      `      <NatureRetenue>${escapeXml(op.category)}</NatureRetenue>`,
      `      <ReferencePiece>${escapeXml(op.sourceReference)}</ReferencePiece>`,
      `      <MontantBrutTTCMillimes>${formatMillimesStr(toMillimes(op.grossAmountTtc))}</MontantBrutTTCMillimes>`,
      `      <TauxRetenue>${op.withholdingRate}</TauxRetenue>`,
      `      <MontantRetenuMillimes>${formatMillimesStr(toMillimes(op.withholdingAmount))}</MontantRetenuMillimes>`,
      `      <MontantNetServiMillimes>${formatMillimesStr(toMillimes(op.netPayable))}</MontantNetServiMillimes>`,
      '    </Operation>',
    ].join('\n')),
    '  </ListeOperations>',
    '  <Totaux>',
    `    <NombreCertificats>${operations.length}</NombreCertificats>`,
    `    <TotalBrutTTCMillimes>${formatMillimesStr(totalGrossTtcMillimes)}</TotalBrutTTCMillimes>`,
    `    <TotalRetenueMillimes>${formatMillimesStr(totalWithholdingMillimes)}</TotalRetenueMillimes>`,
    `    <TotalNetServiMillimes>${formatMillimesStr(totalNetPayableMillimes)}</TotalNetServiMillimes>`,
    '  </Totaux>',
    '</TEJDeclaration>',
  ];

  const xmlContent = xmlLines.join('\n');
  return {
    regime: 'DGI_TEJ_RS',
    period,
    dueDate,
    entityName: input.entity.name,
    fiscalIdNormalized: declarantFiscal.normalized,
    readyForSubmission,
    issues,
    certificateCount: operations.length,
    totalGrossTtcMillimes,
    totalWithholdingMillimes,
    totalNetPayableMillimes,
    operations,
    xmlContent,
    fileName: `TEJ_RS_${mfCompact}_${year}${month}.xml`,
    sha256: computeSha256(xmlContent),
  };
}

// ---------------------------------------------------------------------------
// 3. TÉLÉDÉCLARATION TRIMESTRIELLE CNSS — DÉCLARATION DES SALAIRES (DS)
// ---------------------------------------------------------------------------

export interface CnssEmployeeQuarterInput {
  employeeId: string;
  empCode: string | null;
  fullName: string;
  cin: string | null;
  cnssNumber: string | null;
  month1Gross: number;
  month2Gross: number;
  month3Gross: number;
  employeeCnssTotal: number;
  employerCnssTotal: number;
  workAccidentAmountTotal: number;
}

export interface CnssDsTeledeclarationInput {
  quarter: string;
  entity: {
    name: string;
    fiscalId: string | null;
    employerCnssAffiliation: string | null;
  };
  rates: {
    employeeCnssRate: number;
    employerCnssRate: number;
    workAccidentRate: number;
  };
  employees: readonly CnssEmployeeQuarterInput[];
}

export interface CnssDsTeledeclarationResult {
  regime: 'CNSS_DS_TRIMESTRIELLE';
  quarter: string;
  months: [string, string, string];
  dueDate: string;
  entityName: string;
  employerCnssNormalized: string | null;
  readyForSubmission: boolean;
  issues: TeledeclarationValidationIssue[];
  employeeCount: number;
  totalMonth1Millimes: number;
  totalMonth2Millimes: number;
  totalMonth3Millimes: number;
  totalGrossQuarterMillimes: number;
  totalEmployeeCnssMillimes: number;
  totalEmployerCnssMillimes: number;
  totalWorkAccidentMillimes: number;
  totalCnssDueMillimes: number;
  rows: Array<{
    fullName: string;
    cin: string | null;
    cnssNumber: string | null;
    month1Gross: number;
    month2Gross: number;
    month3Gross: number;
    quarterTotalGross: number;
    employeeCnss: number;
    employerCnss: number;
    workAccident: number;
  }>;
  txtContent: string;
  xmlContent: string;
  txtFileName: string;
  xmlFileName: string;
  sha256: string;
}

export function buildCnssDsTeledeclaration(input: CnssDsTeledeclarationInput): CnssDsTeledeclarationResult {
  const { year, quarterNumber, label, months } = validateTunisianQuarter(input.quarter);
  const dueDate = getTunisianQuarterlyCnssDeadline(label);
  const issues: TeledeclarationValidationIssue[] = [];

  const employerCheck = validateTunisianCnssNumber(input.entity.employerCnssAffiliation);
  if (!employerCheck.valid) {
    issues.push({
      code: 'CNSS_EMPLOYER_AFFILIATION_INVALID',
      severity: 'BLOCKING',
      message: `Numéro d'affiliation employeur CNSS invalide ou manquant : ${employerCheck.error}`,
    });
  }

  if (input.employees.length === 0) {
    issues.push({
      code: 'CNSS_NO_PAYSLIPS',
      severity: 'BLOCKING',
      message: `Aucun bulletin de paie trouvé pour le trimestre ${label} (${months.join(', ')}).`,
    });
  }

  let totalMonth1Millimes = 0;
  let totalMonth2Millimes = 0;
  let totalMonth3Millimes = 0;
  let totalEmployeeCnssMillimes = 0;
  let totalEmployerCnssMillimes = 0;
  let totalWorkAccidentMillimes = 0;

  const rows: CnssDsTeledeclarationResult['rows'] = [];

  for (const emp of input.employees) {
    const cnssCheck = validateTunisianCnssNumber(emp.cnssNumber);
    if (!cnssCheck.valid) {
      issues.push({
        code: 'CNSS_EMPLOYEE_NUMBER_INVALID',
        severity: 'BLOCKING',
        message: `Salarié « ${emp.fullName} » : ${cnssCheck.error}`,
      });
    }
    const cinCheck = validateTunisianCin(emp.cin);
    if (!cinCheck.valid) {
      issues.push({
        code: 'CNSS_EMPLOYEE_CIN_INVALID',
        severity: 'BLOCKING',
        message: `Salarié « ${emp.fullName} » : ${cinCheck.error}`,
      });
    }

    const m1 = toMillimes(emp.month1Gross);
    const m2 = toMillimes(emp.month2Gross);
    const m3 = toMillimes(emp.month3Gross);
    const qGross = m1 + m2 + m3;
    const empCnss = toMillimes(emp.employeeCnssTotal);
    const emprCnss = toMillimes(emp.employerCnssTotal);
    const atAmount = toMillimes(emp.workAccidentAmountTotal);

    totalMonth1Millimes += m1;
    totalMonth2Millimes += m2;
    totalMonth3Millimes += m3;
    totalEmployeeCnssMillimes += empCnss;
    totalEmployerCnssMillimes += emprCnss;
    totalWorkAccidentMillimes += atAmount;

    rows.push({
      fullName: emp.fullName,
      cin: cinCheck.normalized ?? emp.cin,
      cnssNumber: cnssCheck.normalized ?? emp.cnssNumber,
      month1Gross: fromMillimes(m1),
      month2Gross: fromMillimes(m2),
      month3Gross: fromMillimes(m3),
      quarterTotalGross: fromMillimes(qGross),
      employeeCnss: fromMillimes(empCnss),
      employerCnss: fromMillimes(emprCnss),
      workAccident: fromMillimes(atAmount),
    });
  }

  const totalGrossQuarterMillimes = totalMonth1Millimes + totalMonth2Millimes + totalMonth3Millimes;
  const totalCnssDueMillimes = totalEmployeeCnssMillimes + totalEmployerCnssMillimes + totalWorkAccidentMillimes;
  const readyForSubmission = !issues.some((issue) => issue.severity === 'BLOCKING');

  const empAff = (employerCheck.normalized ?? '00000000').padEnd(10, '0').slice(0, 10);
  // Format texte structuré conforme au dépôt DS CNSS Tunisie (entête employeur + lignes assurés + pied de contrôle)
  const txtLines: string[] = [
    `ENT|${empAff}|${year}|T${quarterNumber}|${input.entity.name.toUpperCase().slice(0, 50)}|${rows.length}|${formatMillimesStr(totalGrossQuarterMillimes)}`,
  ];
  rows.forEach((row, index) => {
    const cnssPad = (row.cnssNumber ?? '0000000000').padEnd(10, '0').slice(0, 10);
    const cinPad = (row.cin ?? '00000000').padEnd(8, '0').slice(0, 8);
    txtLines.push(
      `SAL|${String(index + 1).padStart(4, '0')}|${cnssPad}|${cinPad}|${row.fullName.toUpperCase().slice(0, 40)}|${formatMillimesStr(toMillimes(row.month1Gross))}|${formatMillimesStr(toMillimes(row.month2Gross))}|${formatMillimesStr(toMillimes(row.month3Gross))}|${formatMillimesStr(toMillimes(row.quarterTotalGross))}`,
    );
  });
  txtLines.push(
    `TOT|${empAff}|${year}|T${quarterNumber}|${formatMillimesStr(totalMonth1Millimes)}|${formatMillimesStr(totalMonth2Millimes)}|${formatMillimesStr(totalMonth3Millimes)}|${formatMillimesStr(totalGrossQuarterMillimes)}|${formatMillimesStr(totalCnssDueMillimes)}`,
  );
  const txtContent = txtLines.join('\n');

  const xmlLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<DeclarationSalairesCNSS version="2026.1" norme="CNSS_DS_TN">',
    '  <Employeur>',
    `    <NumeroAffiliation>${escapeXml(employerCheck.normalized ?? '')}</NumeroAffiliation>`,
    `    <RaisonSociale>${escapeXml(input.entity.name)}</RaisonSociale>`,
    `    <Trimestre>T${quarterNumber}/${year}</Trimestre>`,
    `    <DateLimiteLegale>${dueDate}</DateLimiteLegale>`,
    `    <TauxSalarial>${input.rates.employeeCnssRate}</TauxSalarial>`,
    `    <TauxPatronal>${input.rates.employerCnssRate}</TauxPatronal>`,
    `    <TauxAccidentTravail>${input.rates.workAccidentRate}</TauxAccidentTravail>`,
    '  </Employeur>',
    '  <Assures>',
    ...rows.map((row) => [
      `    <Salarie cnss="${escapeXml(row.cnssNumber ?? '')}" cin="${escapeXml(row.cin ?? '')}">`,
      `      <NomComplet>${escapeXml(row.fullName)}</NomComplet>`,
      `      <BrutMois1Millimes>${formatMillimesStr(toMillimes(row.month1Gross))}</BrutMois1Millimes>`,
      `      <BrutMois2Millimes>${formatMillimesStr(toMillimes(row.month2Gross))}</BrutMois2Millimes>`,
      `      <BrutMois3Millimes>${formatMillimesStr(toMillimes(row.month3Gross))}</BrutMois3Millimes>`,
      `      <BrutTrimestreMillimes>${formatMillimesStr(toMillimes(row.quarterTotalGross))}</BrutTrimestreMillimes>`,
      `      <CotisationSalarialeMillimes>${formatMillimesStr(toMillimes(row.employeeCnss))}</CotisationSalarialeMillimes>`,
      `      <CotisationPatronaleMillimes>${formatMillimesStr(toMillimes(row.employerCnss))}</CotisationPatronaleMillimes>`,
      `      <CotisationATMillimes>${formatMillimesStr(toMillimes(row.workAccident))}</CotisationATMillimes>`,
      '    </Salarie>',
    ].join('\n')),
    '  </Assures>',
    '  <Totaux>',
    `    <NombreSalaries>${rows.length}</NombreSalaries>`,
    `    <TotalBrutTrimestreMillimes>${formatMillimesStr(totalGrossQuarterMillimes)}</TotalBrutTrimestreMillimes>`,
    `    <TotalCotisationSalarialeMillimes>${formatMillimesStr(totalEmployeeCnssMillimes)}</TotalCotisationSalarialeMillimes>`,
    `    <TotalCotisationPatronaleMillimes>${formatMillimesStr(totalEmployerCnssMillimes)}</TotalCotisationPatronaleMillimes>`,
    `    <TotalAccidentTravailMillimes>${formatMillimesStr(totalWorkAccidentMillimes)}</TotalAccidentTravailMillimes>`,
    `    <TotalCNSSDumillimes>${formatMillimesStr(totalCnssDueMillimes)}</TotalCNSSDumillimes>`,
    '  </Totaux>',
    '</DeclarationSalairesCNSS>',
  ];
  const xmlContent = xmlLines.join('\n');

  return {
    regime: 'CNSS_DS_TRIMESTRIELLE',
    quarter: label,
    months,
    dueDate,
    entityName: input.entity.name,
    employerCnssNormalized: employerCheck.normalized,
    readyForSubmission,
    issues,
    employeeCount: rows.length,
    totalMonth1Millimes,
    totalMonth2Millimes,
    totalMonth3Millimes,
    totalGrossQuarterMillimes,
    totalEmployeeCnssMillimes,
    totalEmployerCnssMillimes,
    totalWorkAccidentMillimes,
    totalCnssDueMillimes,
    rows,
    txtContent,
    xmlContent,
    txtFileName: `CNSS_DS_${empAff}_${year}T${quarterNumber}.txt`,
    xmlFileName: `CNSS_DS_${empAff}_${year}T${quarterNumber}.xml`,
    sha256: computeSha256(txtContent),
  };
}
