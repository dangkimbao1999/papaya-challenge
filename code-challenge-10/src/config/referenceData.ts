import type {
  BundleDefinitions,
  DiagnosisProcedureMap,
  ProcedureCatalog,
  ProviderRecord
} from "../types/domain.ts";

export const PROCEDURE_CATALOG: ProcedureCatalog = {
  "P-1001": { description: "Basic office consultation", claimType: "OUTPATIENT", surgical: false, meanAmount: 1800, stdDev: 250 },
  "P-1002": { description: "Specialist consultation", claimType: "OUTPATIENT", surgical: false, meanAmount: 3200, stdDev: 400 },
  "P-1003": { description: "Physical therapy session", claimType: "OUTPATIENT", surgical: false, meanAmount: 1400, stdDev: 220 },
  "P-2001": { description: "Appendectomy", claimType: "INPATIENT", surgical: true, meanAmount: 26000, stdDev: 4200 },
  "P-2002": { description: "Knee arthroscopy", claimType: "INPATIENT", surgical: true, meanAmount: 31000, stdDev: 4800 },
  "P-2003": { description: "Gallbladder surgery", claimType: "INPATIENT", surgical: true, meanAmount: 36000, stdDev: 5200 },
  "P-3001": { description: "Dental cleaning", claimType: "DENTAL", surgical: false, meanAmount: 900, stdDev: 120 },
  "P-3002": { description: "Root canal", claimType: "DENTAL", surgical: false, meanAmount: 4200, stdDev: 650 },
  "P-3003": { description: "Tooth extraction", claimType: "DENTAL", surgical: true, meanAmount: 5100, stdDev: 700 },
  "P-4001": { description: "Complete metabolic panel", claimType: "OUTPATIENT", surgical: false, meanAmount: 2400, stdDev: 350 },
  "P-4002": { description: "Chest x-ray", claimType: "OUTPATIENT", surgical: false, meanAmount: 2800, stdDev: 375 },
  "P-4003": { description: "MRI scan", claimType: "OUTPATIENT", surgical: false, meanAmount: 12000, stdDev: 1900 },
  "P-7001": { description: "Specialty infusion therapy", claimType: "OUTPATIENT", surgical: false, meanAmount: 46000, stdDev: 2200 },
  "B-5001": { description: "Annual wellness bundle", claimType: "OUTPATIENT", surgical: false, meanAmount: 4800, stdDev: 500 },
  "B-5002": { description: "Diabetes monitoring bundle", claimType: "OUTPATIENT", surgical: false, meanAmount: 6200, stdDev: 650 },
  "B-5003": { description: "Cardiac follow-up bundle", claimType: "OUTPATIENT", surgical: false, meanAmount: 7800, stdDev: 800 },
  "B-5004": { description: "Dental restorative bundle", claimType: "DENTAL", surgical: false, meanAmount: 6900, stdDev: 750 },
  "B-5005": { description: "Orthopedic imaging bundle", claimType: "OUTPATIENT", surgical: false, meanAmount: 14500, stdDev: 1600 }
};

export const BUNDLE_DEFINITIONS: BundleDefinitions = {
  "B-5001": ["P-1001", "P-4001"],
  "B-5002": ["P-1002", "P-4001", "P-1003"],
  "B-5003": ["P-1002", "P-4002"],
  "B-5004": ["P-3001", "P-3003"],
  "B-5005": ["P-4002", "P-4003"]
};

export const DIAGNOSIS_PROCEDURE_MAP: DiagnosisProcedureMap = {
  "E11.9": ["P-1002", "P-4001", "P-1003", "B-5002"],
  "I10": ["P-1001", "P-1002", "P-4001"],
  "J18.9": ["P-1001", "P-4002", "P-4003"],
  "K35.80": ["P-2001", "P-4001"],
  "K80.20": ["P-2003", "P-4001"],
  "M25.56": ["P-2002", "P-1003", "B-5005"],
  "M54.50": ["P-1001", "P-1003"],
  "K02.9": ["P-3001", "P-3002", "P-3003", "B-5004"],
  "Z00.00": ["P-1001", "P-4001", "B-5001"],
  "R07.9": ["P-1002", "P-4002", "B-5003"],
  "Z51.11": ["P-7001"]
};

export const AUTO_APPROVAL_THRESHOLD = 50000;

export const PROVIDERS: ProviderRecord[] = Array.from({ length: 50 }, (_, index) => {
  const providerId = `PRV-${String(index + 1).padStart(3, "0")}`;

  return {
    provider_id: providerId,
    provider_name: `Provider ${String(index + 1).padStart(2, "0")}`,
    lowWeekendVolume: index < 20
  };
});

export const MEMBERS: string[] = Array.from({ length: 500 }, (_, index) => `MBR-${String(index + 1).padStart(4, "0")}`);
