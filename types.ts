export type Frequency = 'Monthly' | 'Quarterly' | 'Semi-Annual' | 'Annual';

export interface SIP {
  id: string;
  name: string;
  amount: number;
  expectedReturn: number;
  timePeriodYears: number;
  startDate: string; // ISO date string
  attachments?: string[]; // Base64 strings or URLs
}

export interface Stock {
  id: string;
  symbol: string;
  units: number;
  buyPrice: number; // Purchase price (WACC)
  ltp: number; // Last Traded Price (Current) or Sell Price if realized
  purchaseDate: string; // To calculate tax rate (Short vs Long term)
  transactionType: 'Buy' | 'Sell'; 
  attachments?: string[];
}

export interface GoldSilver {
  id: string;
  type: 'Gold' | 'Silver';
  tola: number;
  lal?: number;
  buyingPricePerTola: number;
  makingCharge: number;
  purchaseDate: string;
  // Loan fields
  hasLoan?: boolean;
  bankName?: string;
  loanAmount?: number;
  loanInterestRate?: number;
  loanInterestAmount?: number;
  attachments?: string[];
}

export interface Deposit {
  id: string;
  type: 'Fixed Deposit' | 'Recurring Deposit' | 'Saving';
  bankName: string;
  amount: number; // Principal for FD/Saving, Monthly for RD
  returnPercent: number; // Interest Rate
  durationMonths: number;
  startDate: string;
  installmentsPaid?: number; // Only for Recurring Deposit
  attachments?: string[];
}

export interface PensionFund {
  id: string;
  type: 'CIT' | 'SSF' | 'EPF';
  monthlyContribution: number;
  totalContributed: number; // User's total principal
  currentBalance: number;
  interestRate?: number;
  interestAmount?: number;
  durationMonths?: number;
  startDate: string;
  attachments?: string[];
}

export interface Insurance {
  id: string;
  name: string;
  premium: number;
  frequency: Frequency;
  sumAssured: number;
  interestRate?: number;
  durationMonths?: number;
  startDate: string;
  attachments?: string[];
}

export interface Expense {
  id: string;
  date: string;
  amount: number;
  category: string;
  description?: string;
  bankName?: string;
  attachments?: string[];
}

export interface FinanceStore {
  sips: SIP[];
  stocks: Stock[];
  preciousMetals: GoldSilver[];
  deposits: Deposit[];
  pensionFunds: PensionFund[];
  insurances: Insurance[];
  expenses: Expense[];
}

export type FinanceCategory = keyof FinanceStore;