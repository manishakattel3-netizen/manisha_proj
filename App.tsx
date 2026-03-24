import React, { useState, useEffect, useMemo, useRef, memo } from 'react';
import { FinanceStore, FinanceCategory, SIP, Stock, GoldSilver, Deposit, PensionFund, Insurance } from './types';
import { ICONS } from './constants';
import { getFinancialAdvice, parseStockText, parseGoldBillImage, parseExpenseText } from './services/gemini';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';

const STORAGE_KEY = 'nepal_wealth_v8_final';

const INITIAL_DATA: FinanceStore = {
  sips: [],
  stocks: [],
  preciousMetals: [],
  deposits: [],
  pensionFunds: [],
  insurances: [],
  expenses: [],
};

const CATEGORIES: { id: FinanceCategory | 'dashboard'; label: string; icon: any; shortLabel: string; color?: string; type?: 'income' | 'expense' }[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: ICONS.Dashboard, color: '#94A3B8' },
  { id: 'sips', label: 'Mutual Funds (SIP)', shortLabel: 'SIP', icon: ICONS.SIP, color: '#34A853', type: 'income' },
  { id: 'stocks', label: 'NEPSE Stocks', shortLabel: 'Stocks', icon: ICONS.Stock, color: '#4285F4', type: 'income' },
  { id: 'preciousMetals', label: 'Gold & Silver', shortLabel: 'Gold', icon: ICONS.Gold, color: '#FBBC05', type: 'income' },
  { id: 'deposits', label: 'Bank Deposits', shortLabel: 'Bank', icon: ICONS.Bank, color: '#EA4335', type: 'income' },
  { id: 'pensionFunds', label: 'Retirement (CIT/SSF)', shortLabel: 'Retire', icon: ICONS.Passive, color: '#8E24AA', type: 'income' },
  { id: 'insurances', label: 'Insurance', shortLabel: 'Insure', icon: ICONS.Insurance, color: '#00BCD4', type: 'expense' },
  { id: 'expenses', label: 'Daily Expenses', shortLabel: 'Expense', icon: ICONS.Import, color: '#F06292', type: 'expense' },
];

// --- NEPSE Regulatory Math ---

const getBrokerCommission = (amount: number) => {
  if (amount <= 50000) return Math.max(10, amount * 0.0036);    
  if (amount <= 500000) return amount * 0.0033;                
  if (amount <= 2000000) return amount * 0.0031;               
  if (amount <= 10000000) return amount * 0.0027;              
  return amount * 0.0024;                                      
};

const calcStockNepse = (units: number, buyPrice: number, ltp: number, purchaseDate: string, type: 'Buy' | 'Sell' = 'Buy', manualTaxRate?: number) => {
  const u = Number(units) || 0;
  const b = Number(buyPrice) || 0;
  const l = Number(ltp) || 0;
  
  if (u === 0) return { principal: 0, totalCost: 0, currentValue: 0, netReceivable: 0, profit: 0, tax: 0, taxRate: 0, holdingDays: 0, holdingType: 'N/A', buyingDetails: { commission: 0, sebon: 0, dp: 0, totalDeducted: 0 }, sellingDetails: { commission: 0, sebon: 0, dp: 0, totalDeducted: 0 } };

  const SEBON_FEE_RATE = 0.00015; 
  const DP_FEE = 25; 

  // BUY SIDE
  const buyBase = u * b;
  const buyCommission = getBrokerCommission(buyBase);
  const buySebon = buyBase * SEBON_FEE_RATE;
  const totalCost = buyBase + buyCommission + buySebon + DP_FEE;
  const buyTotalDeducted = buyCommission + buySebon + DP_FEE;

  // SELL SIDE
  const sellBase = u * l;
  const sellCommission = getBrokerCommission(sellBase);
  const sellSebon = sellBase * SEBON_FEE_RATE;
  const sellNetBeforeTax = sellBase - sellCommission - sellSebon - DP_FEE;
  const sellTotalDeducted = sellCommission + sellSebon + DP_FEE;

  let tax = 0;
  let taxRatePercent = manualTaxRate !== undefined ? manualTaxRate : 7.5; 
  let holdingDays = 0;
  const profitBeforeTax = sellNetBeforeTax - totalCost;

  if (purchaseDate && manualTaxRate === undefined) {
    const pDate = new Date(purchaseDate);
    const today = new Date();
    holdingDays = Math.ceil((today.getTime() - pDate.getTime()) / (1000 * 60 * 60 * 24));
    taxRatePercent = holdingDays >= 365 ? 5 : 7.5; 
  }

  if (profitBeforeTax > 0) {
    tax = profitBeforeTax * (taxRatePercent / 100);
  }

  const netReceivable = sellNetBeforeTax - tax;

  return {
    principal: buyBase,
    totalCost,
    currentValue: sellBase,
    netReceivable,
    profit: netReceivable - totalCost,
    tax,
    taxRate: taxRatePercent,
    holdingDays,
    holdingType: holdingDays >= 365 ? 'Long Term' : 'Short Term',
    buyingDetails: { commission: buyCommission, sebon: buySebon, dp: DP_FEE, totalDeducted: buyTotalDeducted },
    sellingDetails: { commission: sellCommission, sebon: sellSebon, dp: DP_FEE, totalDeducted: sellTotalDeducted }
  };
};

const calcSIP = (m: any, r: any, p: any) => {
  const amount = parseFloat(m) || 0;
  const rate = parseFloat(r) || 0;
  const installments = parseFloat(p) || 0;
  const principal = amount * installments;
  if (!amount || !rate || !installments) return { current: principal, principal, interest: 0 };
  const i = (rate / 100) / 12;
  const current = Math.round(amount * (((Math.pow(1 + i, installments) - 1) / i) * (1 + i)));
  return { current, principal, interest: current - principal };
};

const calcGoldValue = (t: any, l: any, p: any, m: any) => {
  const tola = parseFloat(t) || 0;
  const lal = parseFloat(l) || 0; 
  const price = parseFloat(p) || 0;
  const making = parseFloat(m) || 0;
  const totalTola = tola + (lal / 100);
  return Math.round((totalTola * price) + making);
};

// --- Shared Components ---

const FormInput = ({ label, name, value, onChange, type = "number", step = "any", placeholder = "" }: any) => (
  <div className="space-y-1">
    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">{label}</label>
    <input 
      type={type} 
      step={step}
      value={value} 
      placeholder={placeholder}
      onChange={(e) => onChange(name, e.target.value)} 
      className="w-full px-4 py-3 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/5 outline-none transition-all font-bold text-sm shadow-sm"
      required
    />
  </div>
);

const FileUpload = ({ attachments = [], onChange }: any) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    Array.from(files).forEach((file: File) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = reader.result as string;
        onChange([...attachments, { name: file.name, type: file.type, data: base64String }]);
      };
      reader.readAsDataURL(file);
    });
  };

  const removeFile = (index: number) => {
    const newFiles = [...attachments];
    newFiles.splice(index, 1);
    onChange(newFiles);
  };

  return (
    <div className="space-y-2">
      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Attachments (Receipts/Docs)</label>
      <div className="flex flex-wrap gap-2">
        {attachments.map((file: any, index: number) => (
          <div key={index} className="flex items-center gap-2 px-3 py-2 bg-indigo-50 border border-indigo-100 rounded-xl text-[11px] font-bold text-indigo-600">
            <ICONS.Paperclip className="w-3 h-3" />
            <span className="max-w-[100px] truncate">{file.name}</span>
            <button type="button" onClick={() => removeFile(index)} className="text-rose-500 hover:text-rose-700">
              <ICONS.Close className="w-3 h-3" />
            </button>
          </div>
        ))}
        <button 
          type="button" 
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-2 px-4 py-2 bg-slate-50 border-2 border-dashed border-slate-200 rounded-xl text-[11px] font-bold text-slate-400 hover:border-indigo-300 hover:text-indigo-500 transition-all"
        >
          <ICONS.Plus className="w-3 h-3" /> Add File
        </button>
      </div>
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={handleFileChange} 
        className="hidden" 
        multiple 
        accept="image/*,.pdf"
      />
    </div>
  );
};

const CalculatorForm = ({ category, initial, onSave }: any) => {
  const [form, setForm] = useState({
    ...initial,
    manualTaxRate: initial.manualTaxRate ?? (initial.purchaseDate ? undefined : 7.5)
  });
  const handleChange = (name: string, value: string) => setForm((prev: any) => ({ ...prev, [name]: value }));
  const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); onSave(form); };

  const stockPreview = category === 'stocks' ? calcStockNepse(Number(form.units), Number(form.buyPrice), Number(form.ltp), form.purchaseDate, form.transactionType, form.manualTaxRate) : null;

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {category !== 'expenses' && (
          <div className="col-span-full">
              <FormInput 
                label={category === 'stocks' ? (form.transactionType === 'Sell' ? "Sale Realization Date" : "Initial Purchase Date") : "Start Date"} 
                name={category === 'stocks' ? "purchaseDate" : "startDate"} 
                type="date" 
                value={form.purchaseDate || form.startDate} 
                onChange={handleChange} 
              />
          </div>
        )}
        
        {category === 'stocks' && (
          <div className="col-span-full mb-2">
             <div className="flex gap-2 p-1 bg-slate-100 rounded-2xl">
                <button type="button" onClick={() => setForm({...form, transactionType: 'Buy'})} className={`flex-1 py-3 rounded-xl font-black text-xs transition-all ${form.transactionType === 'Buy' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400'}`}>BUY</button>
                <button type="button" onClick={() => setForm({...form, transactionType: 'Sell'})} className={`flex-1 py-3 rounded-xl font-black text-xs transition-all ${form.transactionType === 'Sell' ? 'bg-rose-600 text-white shadow-md' : 'text-slate-400'}`}>SELL</button>
             </div>
          </div>
        )}

        {category === 'stocks' && (
          <>
            <FormInput label="Script Symbol" name="symbol" type="text" value={form.symbol} onChange={handleChange} placeholder="e.g. NTC" />
            <FormInput label="Share Units" name="units" value={form.units} onChange={handleChange} />
            <FormInput label="Buy Price" name="buyPrice" value={form.buyPrice} onChange={handleChange} />
            <FormInput label={form.transactionType === 'Sell' ? "Final Sell Price" : "Market LTP"} name="ltp" value={form.ltp} onChange={handleChange} />
            
            {form.transactionType === 'Sell' && (
              <div className="col-span-full space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Capital Gain Tax Rate</label>
                <div className="flex gap-2 p-1 bg-slate-100 rounded-2xl">
                  <button 
                    type="button" 
                    onClick={() => setForm({...form, manualTaxRate: 5})} 
                    className={`flex-1 py-3 rounded-xl font-black text-xs transition-all ${form.manualTaxRate === 5 ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-400'}`}
                  >
                    5% (Long Term)
                  </button>
                  <button 
                    type="button" 
                    onClick={() => setForm({...form, manualTaxRate: 7.5})} 
                    className={`flex-1 py-3 rounded-xl font-black text-xs transition-all ${form.manualTaxRate === 7.5 ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-400'}`}
                  >
                    7.5% (Short Term)
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        
        {category === 'sips' && (
          <>
            <FormInput label="Fund Name" name="name" type="text" value={form.name} onChange={handleChange} />
            <FormInput label="Monthly SIP" name="amount" value={form.amount} onChange={handleChange} />
            <FormInput label="Expected %" name="expectedReturn" value={form.expectedReturn} onChange={handleChange} />
          </>
        )}
        {category === 'preciousMetals' && (
          <>
             <div className="col-span-full">
              <label className="text-[10px] font-black text-slate-400 uppercase ml-1">Asset</label>
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl outline-none font-bold text-sm shadow-sm mt-1">
                <option value="Gold">Gold</option>
                <option value="Silver">Silver</option>
              </select>
            </div>
            <FormInput label="Weight (Tola)" name="tola" value={form.tola} onChange={handleChange} />
            <FormInput label="Buying Rate" name="buyingPricePerTola" value={form.buyingPricePerTola} onChange={handleChange} />
            <FormInput label="Making Charge" name="makingCharge" value={form.makingCharge} onChange={handleChange} />
          </>
        )}
        {category === 'deposits' && (
          <>
            <div className="col-span-full">
              <label className="text-[10px] font-black text-slate-400 uppercase ml-1">Deposit Type</label>
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl outline-none font-bold text-sm shadow-sm mt-1">
                <option value="Fixed Deposit">Fixed Deposit</option>
                <option value="Recurring Deposit">Recurring Deposit</option>
                <option value="Saving">Saving</option>
              </select>
            </div>
            <FormInput label="Bank Name" name="bankName" type="text" value={form.bankName} onChange={handleChange} placeholder="e.g. Nabil Bank" />
            <FormInput label={form.type === 'Recurring Deposit' ? "Monthly Amount" : "Principal Amount"} name="amount" value={form.amount} onChange={handleChange} />
            <FormInput label="Interest Rate (%)" name="returnPercent" value={form.returnPercent} onChange={handleChange} />
            {form.type !== 'Saving' && <FormInput label="Duration (Months)" name="durationMonths" value={form.durationMonths} onChange={handleChange} />}
          </>
        )}
        {category === 'pensionFunds' && (
          <>
            <div className="col-span-full">
              <label className="text-[10px] font-black text-slate-400 uppercase ml-1">Fund Type</label>
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl outline-none font-bold text-sm shadow-sm mt-1">
                <option value="CIT">CIT</option>
                <option value="SSF">SSF</option>
                <option value="EPF">EPF</option>
              </select>
            </div>
            <FormInput label="Monthly Contribution" name="monthlyContribution" value={form.monthlyContribution} onChange={handleChange} />
            <FormInput label="Interest Rate (%)" name="interestRate" value={form.interestRate} onChange={handleChange} />
            <FormInput label="Duration (Months)" name="durationMonths" value={form.durationMonths} onChange={handleChange} />
            
            {/* Calculation Preview */}
            {form.monthlyContribution && form.interestRate && (
              <div className="col-span-full p-4 bg-indigo-50 rounded-2xl border border-indigo-100 space-y-2 mt-2">
                <p className="text-[9px] font-black text-indigo-400 uppercase tracking-widest text-center">Automated Growth Projection</p>
                <div className="grid grid-cols-2 gap-4">
                  <div className="text-center">
                    <p className="text-[8px] font-black text-slate-400 uppercase">Interest Amount (Profit)</p>
                    <p className="text-sm font-black text-indigo-600">
                      Rs. {calcSIP(
                        form.monthlyContribution, 
                        form.interestRate, 
                        form.durationMonths ? Number(form.durationMonths) : Math.max(0, (new Date().getFullYear() - new Date(form.startDate).getFullYear()) * 12 + (new Date().getMonth() - new Date(form.startDate).getMonth()))
                      ).interest.toLocaleString()}
                    </p>
                  </div>
                  <div className="text-center">
                    <p className="text-[8px] font-black text-slate-400 uppercase">Maturity Balance</p>
                    <p className="text-sm font-black text-indigo-600">
                      Rs. {calcSIP(
                        form.monthlyContribution, 
                        form.interestRate, 
                        form.durationMonths ? Number(form.durationMonths) : Math.max(0, (new Date().getFullYear() - new Date(form.startDate).getFullYear()) * 12 + (new Date().getMonth() - new Date(form.startDate).getMonth()))
                      ).current.toLocaleString()}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
        {category === 'insurances' && (
          <>
            <FormInput label="Policy Name" name="name" type="text" value={form.name} onChange={handleChange} />
            <div className="col-span-1">
              <label className="text-[10px] font-black text-slate-400 uppercase ml-1">Premium Frequency</label>
              <select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })} className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl outline-none font-bold text-sm shadow-sm mt-1">
                <option value="Annual">Annual</option>
                <option value="Semi-Annual">Semi-Annual</option>
                <option value="Quarterly">Quarterly</option>
                <option value="Monthly">Monthly</option>
              </select>
            </div>
            <FormInput label="Premium Amount" name="premium" value={form.premium} onChange={handleChange} />
            <FormInput label="Duration (Months)" name="durationMonths" value={form.durationMonths} onChange={handleChange} />
            <FormInput label="Interest Rate (%)" name="interestRate" value={form.interestRate} onChange={handleChange} />
            <FormInput label="Sum Assured" name="sumAssured" value={form.sumAssured} onChange={handleChange} />
          </>
        )}
        {category === 'expenses' && (
          <>
            <FormInput label="Expense Date" name="date" type="date" value={form.date} onChange={handleChange} />
            <FormInput label="Amount" name="amount" value={form.amount} onChange={handleChange} />
            <div className="col-span-1">
              <label className="text-[10px] font-black text-slate-400 uppercase ml-1">Category</label>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl outline-none font-bold text-sm shadow-sm mt-1">
                <option value="Food">Food</option>
                <option value="Rent">Rent</option>
                <option value="Travel">Travel</option>
                <option value="Shopping">Shopping</option>
                <option value="Utilities">Utilities</option>
                <option value="Health">Health</option>
                <option value="Entertainment">Entertainment</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <FormInput label="Bank Name (Optional)" name="bankName" type="text" value={form.bankName} onChange={handleChange} placeholder="e.g. Nabil Bank" />
            <div className="col-span-full">
              <FormInput label="Description" name="description" type="text" value={form.description} onChange={handleChange} />
            </div>
          </>
        )}
        {category !== 'preciousMetals' && category !== 'expenses' && (
          <div className="col-span-full mt-4">
            <FileUpload 
              attachments={form.attachments} 
              onChange={(files: any) => setForm((prev: any) => ({ ...prev, attachments: files }))} 
            />
          </div>
        )}
      </div>

      {stockPreview && (
        <div className="p-5 bg-indigo-50 border border-indigo-100 rounded-[2rem] space-y-4 animate-in fade-in zoom-in duration-300">
           <h4 className="text-[10px] font-black text-indigo-500 uppercase tracking-widest text-center border-b border-indigo-200 pb-2">
             {form.transactionType === 'Buy' ? 'BUY' : 'SELL'}
           </h4>
           
           <div className="grid grid-cols-2 gap-y-2 text-[11px] font-bold">
              <div className="text-slate-500">
                {form.transactionType === 'Buy' ? 'Buy Base Price:' : 'Gross Sell Value:'}
              </div>
              <div className="text-right">
                Rs. {(form.transactionType === 'Buy' ? stockPreview.principal : stockPreview.currentValue).toLocaleString()}
              </div>
              
              <div className="col-span-full text-[9px] font-black text-slate-400 uppercase tracking-tight mt-1 mb-0.5">Deductions:</div>
              
              <div className="text-slate-400 italic font-medium pl-3">Broker Commission:</div>
              <div className="text-right text-slate-400">
                Rs. {Math.round(form.transactionType === 'Buy' ? stockPreview.buyingDetails.commission : stockPreview.sellingDetails.commission).toLocaleString()}
              </div>
              
              <div className="text-slate-400 italic font-medium pl-3">SEBON Fee (0.015%):</div>
              <div className="text-right text-slate-400">
                Rs. {(form.transactionType === 'Buy' ? stockPreview.buyingDetails.sebon : stockPreview.sellingDetails.sebon).toFixed(2)}
              </div>
              
              <div className="text-slate-400 italic font-medium pl-3">DP Charge (Fixed):</div>
              <div className="text-right text-slate-400">
                Rs. {form.transactionType === 'Buy' ? stockPreview.buyingDetails.dp : stockPreview.sellingDetails.dp}
              </div>

              {form.transactionType === 'Sell' && (
                <>
                  <div className="text-rose-500 font-black pl-3">Cap. Gain Tax ({stockPreview.taxRate}%):</div>
                  <div className="text-right text-rose-500">Rs. {Math.round(stockPreview.tax).toLocaleString()}</div>
                </>
              )}

              {form.transactionType === 'Buy' && Number(form.units) > 0 && (
                <>
                  <div className="col-span-full border-t border-indigo-100/50 mt-1 pt-2"></div>
                  <div className="text-indigo-600 font-black">WACC Price (Per Share):</div>
                  <div className="text-right text-indigo-600 font-black">
                    Rs. {(stockPreview.totalCost / Number(form.units)).toFixed(2)}
                  </div>
                </>
              )}
           </div>

           <div className="bg-white p-4 rounded-2xl border border-indigo-100 flex flex-col items-center shadow-inner">
              <p className="text-[9px] font-black text-slate-500 uppercase mb-1">Total Fee Amount Deducted</p>
              <p className="text-sm font-black text-rose-500">
                Rs. {Math.round((form.transactionType === 'Buy' ? stockPreview.buyingDetails.totalDeducted : stockPreview.sellingDetails.totalDeducted) + (form.transactionType === 'Sell' ? stockPreview.tax : 0)).toLocaleString()}
              </p>
           </div>

           <div className="bg-indigo-600 p-4 rounded-2xl flex flex-col items-center shadow-lg">
              <p className="text-[9px] font-black text-white/70 uppercase mb-1">
                {form.transactionType === 'Buy' ? 'Total Investment' : 'Net Cash Receivable'}
              </p>
              <p className="text-lg font-black text-white">
                Rs. {Math.round(form.transactionType === 'Buy' ? stockPreview.totalCost : stockPreview.netReceivable).toLocaleString()}
              </p>
           </div>
        </div>
      )}

      <button type="submit" className="w-full py-4.5 bg-indigo-600 text-white rounded-[2rem] font-black shadow-xl active:scale-95 transition-all text-sm uppercase tracking-widest">
        Confirm Asset Record
      </button>
    </form>
  );
};

const Modal = ({ children, onClose, title }: any) => (
  <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4">
    <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-md" onClick={onClose} />
    <div className="relative bg-white w-full max-w-2xl rounded-t-[2.5rem] sm:rounded-[2.5rem] shadow-2xl overflow-hidden animate-in slide-in-from-bottom sm:zoom-in duration-300">
      <div className="px-8 py-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
        <h3 className="text-xl font-black text-slate-900">{title}</h3>
        <button onClick={onClose} className="p-3 text-slate-400 hover:text-rose-600 rounded-2xl hover:bg-slate-50 transition-all">
           <ICONS.Close className="w-6 h-6" />
        </button>
      </div>
      <div className="p-8 max-h-[85vh] overflow-y-auto custom-scrollbar">{children}</div>
    </div>
  </div>
);

// --- Import Logic ---

// --- Import Logic ---

const DataImportForm = ({ onImported, category }: { onImported: (items: any[]) => void, category: FinanceCategory | 'dashboard' }) => {
  const [activeTab, setActiveTab] = useState<'csv' | 'text'>('csv');
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [parsedItems, setParsedItems] = useState<any[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleParseText = async () => {
    if (!text.trim()) return;
    setLoading(true);
    try {
      const results = category === 'expenses' ? await parseExpenseText(text) : await parseStockText(text);
      setParsedItems(results);
    } catch (e) {
      console.error(e);
      alert("Failed to parse text. Please check format.");
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      const content = event.target?.result as string;
      if (file.name.endsWith('.csv')) {
        // Simple CSV parsing
        const rows = content.split('\n').map(r => r.split(','));
        const headers = rows[0].map(h => h.trim().toLowerCase());
        const dataRows = rows.slice(1).filter(r => r.length > 1);
        
        const extracted = dataRows.map(row => {
          const item: any = {};
          headers.forEach((h, i) => {
            if (category === 'expenses') {
              if (h.includes('date')) item.date = row[i]?.trim();
              if (h.includes('amount')) item.amount = parseFloat(row[i]);
              if (h.includes('category')) item.category = row[i]?.trim();
              if (h.includes('desc')) item.description = row[i]?.trim();
              if (h.includes('bank')) item.bankName = row[i]?.trim();
            } else {
              if (h.includes('symbol')) item.symbol = row[i]?.trim().toUpperCase();
              if (h.includes('unit') || h.includes('qty')) item.units = parseFloat(row[i]);
              if (h.includes('price') || h.includes('rate')) item.price = parseFloat(row[i]);
              if (h.includes('side') || h.includes('type')) item.side = row[i]?.trim().toLowerCase();
            }
          });
          
          if (category === 'expenses') {
            if (!item.category) item.category = 'Other';
            if (!item.date) item.date = new Date().toISOString().split('T')[0];
          } else {
            if (!item.side) item.side = 'buy';
          }
          return item;
        }).filter(item => category === 'expenses' ? (item.amount && item.date) : (item.symbol && item.units && item.price));
        
        setParsedItems(extracted);
      } else {
        // If it's something else, let the AI try to read it as text
        const results = category === 'expenses' ? await parseExpenseText(content) : await parseStockText(content);
        setParsedItems(results);
      }
      setLoading(false);
    };
    reader.readAsText(file);
  };

  const handleConfirm = () => {
    onImported(parsedItems);
    setParsedItems([]);
    setText('');
  };

  return (
    <div className="space-y-6">
      <div className="flex gap-2 p-1 bg-slate-100 rounded-2xl mb-2">
        <button onClick={() => { setActiveTab('csv'); setParsedItems([]); }} className={`flex-1 py-3 rounded-xl font-black text-xs transition-all ${activeTab === 'csv' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400'}`}>FILE (CSV/EXCEL)</button>
        <button onClick={() => { setActiveTab('text'); setParsedItems([]); }} className={`flex-1 py-3 rounded-xl font-black text-xs transition-all ${activeTab === 'text' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400'}`}>SMS / TEXT</button>
      </div>

      {parsedItems.length === 0 ? (
        <>
          {activeTab === 'csv' ? (
            <div className="space-y-4">
              <div 
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-48 border-2 border-dashed border-slate-200 rounded-[2.5rem] bg-slate-50 hover:bg-slate-100 hover:border-indigo-300 transition-all flex flex-col items-center justify-center gap-3 cursor-pointer group"
              >
                <div className="p-4 bg-white rounded-2xl shadow-sm text-indigo-600 group-hover:scale-110 transition-transform">
                  <ICONS.Import className="w-8 h-8" />
                </div>
                <div className="text-center">
                  <p className="text-sm font-black text-slate-800">Select CSV/Excel File</p>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Maximum size 5MB</p>
                </div>
                <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".csv,.txt" className="hidden" />
              </div>
              <div className="p-4 bg-indigo-50 border border-indigo-100 rounded-2xl">
                <p className="text-[10px] font-black text-indigo-600 uppercase tracking-widest mb-1">Format Guide</p>
                <p className="text-[11px] text-indigo-500 font-medium">
                  {category === 'expenses' 
                    ? "CSV should have headers like: Date, Amount, Category, Description. AI will auto-detect if headers differ."
                    : "CSV should have headers like: Symbol, Units, Price, Side. AI will auto-detect if headers differ."}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Paste SMS or Text Data</label>
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={category === 'expenses' 
                    ? "Example: Spent 500 on lunch today. Or paste bank transaction SMS."
                    : "Example: Bought 100 units of NTC at 900. Or paste raw rows from NEPSE."}
                  className="w-full h-40 px-4 py-3 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/5 outline-none transition-all font-medium text-sm shadow-sm resize-none custom-scrollbar"
                />
              </div>
              <button
                onClick={handleParseText}
                disabled={loading || !text.trim()}
                className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-black shadow-xl active:scale-95 disabled:opacity-50 transition-all flex items-center justify-center gap-2 uppercase tracking-widest text-xs"
              >
                {loading ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Analyzing...</> : "Scan Text with AI"}
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-4 animate-in fade-in zoom-in duration-300">
          <div className="flex justify-between items-center border-b pb-2">
            <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Extracted Results</h4>
            <button onClick={() => setParsedItems([])} className="text-[10px] font-black text-rose-500 uppercase tracking-widest">Clear All</button>
          </div>
          <div className="max-h-64 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
            {parsedItems.map((item, idx) => (
              <div key={idx} className="flex justify-between items-center p-4 bg-slate-50 border border-slate-100 rounded-2xl">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-black text-slate-800">{category === 'expenses' ? item.category : item.symbol}</span>
                    {category !== 'expenses' && (
                      <span className={`text-[8px] font-black px-2 py-0.5 rounded-full ${item.side.toLowerCase() === 'buy' ? 'bg-emerald-100 text-emerald-600' : 'bg-rose-100 text-rose-600'}`}>{item.side.toUpperCase()}</span>
                    )}
                  </div>
                  <p className="text-[10px] font-bold text-slate-400">
                    {category === 'expenses' 
                      ? `${item.date} • Rs. ${item.amount}${item.bankName ? ` • ${item.bankName}` : ''}`
                      : `${item.units} Units @ Rs. ${item.price}`}
                  </p>
                </div>
                <div className="text-right flex items-center gap-3">
                  <p className="text-[10px] font-black text-indigo-600">Rs. {(category === 'expenses' ? item.amount : (item.units * item.price)).toLocaleString()}</p>
                  <button onClick={() => setParsedItems(prev => prev.filter((_, i) => i !== idx))} className="text-rose-500 p-2 hover:bg-rose-50 rounded-xl transition-all">
                    <ICONS.Delete className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="pt-4 border-t border-slate-100">
            <button
              onClick={handleConfirm}
              className="w-full py-4.5 bg-emerald-600 text-white rounded-2xl font-black shadow-xl active:scale-95 transition-all uppercase tracking-widest text-xs flex items-center justify-center gap-2"
            >
              Add {parsedItems.length} {category === 'expenses' ? 'Expenses' : 'Transactions'}
            </button>
          </div>
        </div>
      )}
      
      {loading && parsedItems.length === 0 && (
        <div className="flex flex-col items-center justify-center py-10 gap-4 animate-pulse">
           <div className="w-12 h-12 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
           <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Processing Data...</p>
        </div>
      )}
    </div>
  );
};

// --- Primary Views ---

const Dashboard = ({ totals, aiAdvice, onCategoryClick }: any) => {
  const chartData = [
    { name: 'Stocks', value: totals.stocks, color: '#4285F4', id: 'stocks' },
    { name: 'SIP', value: totals.sips, color: '#34A853', id: 'sips' },
    { name: 'Gold', value: totals.preciousMetals, color: '#FBBC05', id: 'preciousMetals' },
    { name: 'Bank', value: totals.deposits, color: '#EA4335', id: 'deposits' },
    { name: 'Retire', value: totals.pensionFunds, color: '#8E24AA', id: 'pensionFunds' },
    { name: 'Insure', value: totals.insurances, color: '#00BCD4', id: 'insurances' },
    { name: 'Expense', value: totals.expenses, color: '#F06292', id: 'expenses' },
  ].filter(d => d.value > 0);
  
  // Total balance logic (Assets minus Liabilities/Expenses)
  const totalAssets = totals.sips + totals.stocks + totals.preciousMetals + totals.deposits + totals.pensionFunds;
  const totalLiabilities = totals.expenses + totals.insurances;
  const netWorth = totalAssets - totalLiabilities;
  
  // Position icons in a circle
  const activeCategories = CATEGORIES.filter(c => c.id !== 'dashboard');
  const radius = 150; // pixels

  return (
    <div className="space-y-6 animate-in fade-in duration-500 relative flex flex-col items-center py-6 sm:py-10">
      
      {/* Monefy Style Central Circular Layout */}
      <div className="relative w-full max-w-[360px] h-[360px] flex items-center justify-center my-6 sm:my-8 scale-90 sm:scale-100">
        {/* Floating Category Icons */}
        {activeCategories.map((cat, i) => {
          const angle = (i * (360 / activeCategories.length)) - 90;
          const radians = angle * (Math.PI / 180);
          const x = Math.cos(radians) * radius;
          const y = Math.sin(radians) * radius;
          return (
            <button
              key={cat.id}
              onClick={() => onCategoryClick(cat.id)}
              className="absolute z-10 w-16 h-16 rounded-full shadow-xl flex flex-col items-center justify-center transition-transform hover:scale-110 active:scale-95 bg-white border-4 border-slate-50"
              style={{
                transform: `translate(${x}px, ${y}px)`,
                color: cat.color || '#94A3B8',
                boxShadow: `0 10px 25px -5px ${cat.color}60`,
              }}
            >
              <cat.icon className="w-6 h-6 mb-0.5" />
              <span className="text-[8px] font-black uppercase tracking-tighter text-slate-500">{cat.shortLabel}</span>
            </button>
          );
        })}

        {/* Central Pie Chart */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-auto">
          <div className="w-[220px] h-[220px] bg-white rounded-full shadow-[0_20px_50px_rgba(0,0,0,0.1)] flex items-center justify-center relative overflow-hidden ring-8 ring-slate-50">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie 
                    data={chartData} 
                    innerRadius={75} 
                    outerRadius={105} 
                    paddingAngle={4} 
                    dataKey="value"
                    onClick={(entry) => onCategoryClick(entry.id)}
                    className="cursor-pointer outline-none transition-all duration-300"
                  >
                    {chartData.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.color} strokeWidth={0} className="hover:opacity-80 transition-opacity" />)}
                  </Pie>
                  <Tooltip 
                    formatter={(val: number) => `Rs. ${val.toLocaleString()}`} 
                    contentStyle={{ borderRadius: '20px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)', fontSize: '11px', fontWeight: 'bold' }} 
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="w-full h-full rounded-full border-[15px] border-slate-100 flex items-center justify-center">
              </div>
            )}
            
            {/* Center Balance Display */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Balance</p>
              <p className={`text-xl font-black ${netWorth >= 0 ? 'text-emerald-600' : 'text-rose-500'} tracking-tight px-4 text-center line-clamp-1 drop-shadow-sm`}>
                Rs. {netWorth.toLocaleString()}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 w-full mt-4 sm:mt-8 px-4 sm:px-0 max-w-xl">
        <div className="p-5 rounded-[2rem] border-2 bg-emerald-50 border-emerald-100 text-emerald-600 shadow-sm text-center transform transition duration-500 hover:scale-105">
          <p className="text-[10px] font-black uppercase tracking-widest opacity-70 mb-1">Total Assets</p>
          <p className="text-xl font-black tracking-tight">Rs. {totalAssets.toLocaleString()}</p>
        </div>
        <div className="p-5 rounded-[2rem] border-2 bg-rose-50 border-rose-100 text-rose-600 shadow-sm text-center transform transition duration-500 hover:scale-105">
          <p className="text-[10px] font-black uppercase tracking-widest opacity-70 mb-1">Liabilities / Exp</p>
          <p className="text-xl font-black tracking-tight">Rs. {totalLiabilities.toLocaleString()}</p>
        </div>
      </div>

      <div className="bg-white w-full max-w-xl p-6 rounded-[2.5rem] border-2 border-slate-100 shadow-sm mt-4 mx-4 sm:mx-0">
        <h3 className="font-black text-sm mb-4 flex items-center gap-3 justify-center"><ICONS.Sparkles className="w-5 h-5 text-indigo-500" /> AI Coach</h3>
        <div className="text-xs text-slate-600 leading-relaxed bg-indigo-50/50 p-6 rounded-[2rem] border border-indigo-100 italic shadow-inner text-center">
          {aiAdvice || "Tap 'Coach' or interact with categories to build your portfolio."}
        </div>
      </div>
    </div>
  );
};

const CategoryView = ({ category, items, categoryTotal, buyTotal, onAdd, onEdit, onRemove, onImport, onUpdate }: any) => {
  const [isParsing, setIsParsing] = useState(false);
  const billInputRef = useRef<HTMLInputElement>(null);

  const handleBillImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsParsing(true);
    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64 = (reader.result as string).split(',')[1];
      const result = await parseGoldBillImage(base64, file.type);
      if (result) {
        onAdd(result);
      }
      setIsParsing(false);
      if (billInputRef.current) billInputRef.current.value = '';
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end mb-8 px-2 gap-4">
        <div className="flex flex-col sm:flex-row gap-8 sm:gap-12">
          <div>
            <p className="text-[11px] font-black text-slate-400 uppercase tracking-widest leading-none mb-2">
              {category === 'stocks' ? 'Total Buy Amount' : 
               category === 'sips' ? 'Allocated SIPs' :
               category === 'preciousMetals' ? 'Allocated Gold & Silver' :
               category === 'deposits' ? 'Total Bank Deposits' :
               category === 'pensionFunds' ? 'Allocated Retirement Funds' :
               category === 'insurances' ? 'Total Insurance Premiums' :
               category === 'expenses' ? 'Total Expenses' :
               `Allocated ${category}`}
            </p>
            <h3 className="text-3xl font-black text-slate-900 tracking-tight">
              Rs. {(category === 'stocks' ? buyTotal : categoryTotal).toLocaleString()}
            </h3>
          </div>
          {category === 'stocks' && (
            <div>
              <p className="text-[11px] font-black text-indigo-400 uppercase tracking-widest leading-none mb-2">Total Sell Amount</p>
              <h3 className="text-3xl font-black text-indigo-600 tracking-tight">Rs. {categoryTotal.toLocaleString()}</h3>
            </div>
          )}
        </div>
        <div className="flex gap-3 w-full sm:w-auto">
          {category === 'stocks' && (
            <button onClick={onImport} className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-4 bg-white text-indigo-600 border-2 border-indigo-100 rounded-[1.25rem] shadow-sm hover:border-indigo-200 active:scale-95 transition-all font-black text-xs uppercase tracking-widest">
              <ICONS.Import className="w-4 h-4" /> Import
            </button>
          )}
          {category === 'expenses' && (
            <button onClick={onImport} className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-4 bg-white text-emerald-600 border-2 border-emerald-100 rounded-[1.25rem] shadow-sm hover:border-emerald-200 active:scale-95 transition-all font-black text-xs uppercase tracking-widest">
              <ICONS.Import className="w-4 h-4" /> Import
            </button>
          )}
          {category === 'preciousMetals' && (
            <>
              <input type="file" ref={billInputRef} onChange={handleBillImport} accept="image/*" className="hidden" />
              <button 
                onClick={() => billInputRef.current?.click()} 
                disabled={isParsing}
                className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-4 bg-white text-amber-600 border-2 border-amber-100 rounded-[1.25rem] shadow-sm hover:border-amber-200 active:scale-95 transition-all font-black text-xs uppercase tracking-widest disabled:opacity-50"
              >
                <ICONS.Import className="w-4 h-4" /> {isParsing ? 'Parsing...' : 'Import Bill'}
              </button>
            </>
          )}
          <button onClick={() => onAdd()} className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-4 bg-indigo-600 text-white rounded-[1.25rem] shadow-2xl active:scale-95 transition-all font-black text-xs uppercase tracking-widest">
            <ICONS.Plus className="w-4 h-4" /> Add
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {items.map((item: any) => {
          let principal = 0, currentVal = 0, profitAmt = 0, deducted = 0;
          if (category === 'sips') { 
            const months = Math.max(1, (new Date().getFullYear() - new Date(item.startDate).getFullYear()) * 12 + (new Date().getMonth() - new Date(item.startDate).getMonth()) + 1);
            const r = calcSIP(item.amount, item.expectedReturn, months); 
            principal = r.principal; currentVal = r.current; profitAmt = r.interest; 
          } else if (category === 'stocks') { 
            const r = calcStockNepse(item.units, item.buyPrice, item.ltp || item.buyPrice, item.purchaseDate, item.transactionType, item.manualTaxRate); 
            principal = r.totalCost; 
            currentVal = r.netReceivable; 
            profitAmt = r.profit;
            deducted = item.transactionType === 'Buy' ? r.buyingDetails.totalDeducted : r.sellingDetails.totalDeducted + r.tax;
          } else if (category === 'pensionFunds') {
            const months = item.durationMonths ? Number(item.durationMonths) : Math.max(0, (new Date().getFullYear() - new Date(item.startDate).getFullYear()) * 12 + (new Date().getMonth() - new Date(item.startDate).getMonth()));
            const r = calcSIP(item.monthlyContribution, item.interestRate, months);
            principal = r.principal; currentVal = r.current; profitAmt = r.interest;
          } else if (category === 'insurances') {
            const months = Math.max(0, (new Date().getFullYear() - new Date(item.startDate).getFullYear()) * 12 + (new Date().getMonth() - new Date(item.startDate).getMonth()));
            let count = 1;
            if (item.frequency === 'Monthly') count += months;
            else if (item.frequency === 'Quarterly') count += Math.floor(months / 3);
            else if (item.frequency === 'Semi-Annual') count += Math.floor(months / 6);
            else if (item.frequency === 'Annual') count += Math.floor(months / 12);
            principal = Number(item.premium) * count;
            currentVal = principal; // For insurance, we show total paid as current value unless maturity logic is added
          } else if (category === 'preciousMetals') { 
            currentVal = calcGoldValue(item.tola, item.lal, item.buyingPricePerTola, item.makingCharge); principal = currentVal; 
          } else if (category === 'expenses') {
            principal = Number(item.amount) || 0;
            currentVal = principal;
          } else {
            currentVal = Number(item.amount || item.currentBalance || 0); principal = currentVal;
          }

          return (
            <div key={item.id} className="bg-white rounded-[2.5rem] border-2 border-slate-100 p-6 shadow-sm hover:border-indigo-200 transition-all group relative overflow-hidden">
              <div className="flex justify-between items-start mb-5">
                <div className="flex items-center gap-3">
                  <div className="p-3.5 bg-slate-50 text-indigo-600 rounded-2xl shadow-inner">
                    {category === 'stocks' ? <ICONS.Stock className="w-5 h-5" /> : 
                     category === 'preciousMetals' ? <ICONS.Gold className="w-5 h-5" /> : 
                     category === 'deposits' ? <ICONS.Bank className="w-5 h-5" /> :
                     category === 'pensionFunds' ? <ICONS.Passive className="w-5 h-5" /> :
                     category === 'insurances' ? <ICONS.Insurance className="w-5 h-5" /> :
                     category === 'expenses' ? <ICONS.Import className="w-5 h-5" /> :
                     <ICONS.SIP className="w-5 h-5" />}
                  </div>
                  <div className="max-w-[140px]">
                    <h4 className="font-black text-slate-800 text-sm truncate leading-tight mb-1">
                      {item.bankName && category === 'expenses' ? `${item.bankName} (${item.category})` : (item.bankName ? `${item.bankName} (${item.type})` : (item.name || item.symbol || item.type || item.category))}
                    </h4>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{item.purchaseDate || item.startDate || item.date}</p>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button onClick={() => onEdit(item)} className="p-2.5 text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all"><ICONS.Edit className="w-4 h-4" /></button>
                  <button onClick={() => onRemove(item.id)} className="p-2.5 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"><ICONS.Delete className="w-4 h-4" /></button>
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-5 border-t-2 pt-5 border-slate-50">
                <div>
                  <p className="text-[10px] font-black text-slate-400 uppercase mb-1.5">{category === 'expenses' ? 'Amount' : 'Investment'}</p>
                  <p className="text-xs font-black text-slate-800">Rs. {principal.toLocaleString()}</p>
                </div>
                {category !== 'insurances' && category !== 'expenses' && (
                  <div>
                    <p className="text-[10px] font-black text-slate-400 uppercase mb-1.5">Net Profit</p>
                    <p className={`text-xs font-black ${profitAmt >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>Rs. {profitAmt.toLocaleString()}</p>
                  </div>
                )}
                {category === 'expenses' && (
                  <div>
                    <p className="text-[10px] font-black text-slate-400 uppercase mb-1.5">Category</p>
                    <p className="text-xs font-black text-indigo-600 uppercase tracking-widest">{item.category}</p>
                  </div>
                )}
                {category === 'expenses' && item.description && (
                  <div className="col-span-2 py-2 px-3 bg-slate-50 rounded-xl border border-slate-100">
                    <p className="text-[9px] font-black text-slate-400 uppercase mb-1">Description</p>
                    <p className="text-[10px] font-bold text-slate-600 italic">{item.description}</p>
                  </div>
                )}
                {category === 'deposits' && item.returnPercent && (
                  <div className="col-span-2 py-2 px-3 bg-indigo-50/50 rounded-xl border border-indigo-100">
                    <div className="flex justify-between items-center">
                       <span className="text-[9px] font-black text-indigo-400 uppercase">Interest Rate:</span>
                       <span className="text-[10px] font-black text-indigo-600">{item.returnPercent}% p.a.</span>
                    </div>
                  </div>
                )}
                {category === 'pensionFunds' && (item.interestRate || profitAmt > 0) && (
                  <div className="col-span-2 py-2 px-3 bg-indigo-50/50 rounded-xl border border-indigo-100 space-y-1">
                    <div className="flex justify-between items-center">
                       <span className="text-[9px] font-black text-indigo-400 uppercase">Interest Rate:</span>
                       <span className="text-[10px] font-black text-indigo-600">{item.interestRate}% p.a.</span>
                    </div>
                    <div className="flex justify-between items-center">
                       <span className="text-[9px] font-black text-indigo-400 uppercase">Interest Earned:</span>
                       <span className="text-[10px] font-black text-indigo-600">Rs. {Math.round(profitAmt).toLocaleString()}</span>
                    </div>
                    {item.durationMonths && (
                      <div className="flex justify-between items-center">
                        <span className="text-[9px] font-black text-indigo-400 uppercase">Duration:</span>
                        <span className="text-[10px] font-black text-indigo-600">{item.durationMonths} Months</span>
                      </div>
                    )}
                  </div>
                )}
                {category === 'insurances' && (item.interestRate || item.durationMonths || item.frequency) && (
                  <div className="col-span-2 py-2 px-3 bg-indigo-50/50 rounded-xl border border-indigo-100 space-y-1">
                    {item.frequency && (
                      <div className="flex justify-between items-center">
                        <span className="text-[9px] font-black text-indigo-400 uppercase">Frequency:</span>
                        <span className="text-[10px] font-black text-indigo-600">{item.frequency}</span>
                      </div>
                    )}
                    {item.interestRate && (
                      <div className="flex justify-between items-center">
                        <span className="text-[9px] font-black text-indigo-400 uppercase">Expected Bonus/Rate:</span>
                        <span className="text-[10px] font-black text-indigo-600">{item.interestRate}% p.a.</span>
                      </div>
                    )}
                    {item.durationMonths && (
                      <div className="flex justify-between items-center">
                        <span className="text-[9px] font-black text-indigo-400 uppercase">Policy Term:</span>
                        <span className="text-[10px] font-black text-indigo-600">{item.durationMonths} Months</span>
                      </div>
                    )}
                  </div>
                )}
                {category === 'stocks' && (
                  <div className="col-span-2 py-2 px-3 bg-slate-50 rounded-xl border border-slate-100">
                    <div className="flex justify-between items-center">
                       <span className="text-[9px] font-black text-slate-400 uppercase">Total Fees/Deduction:</span>
                       <span className="text-[10px] font-black text-rose-500">Rs. {Math.round(deducted).toLocaleString()}</span>
                    </div>
                  </div>
                )}
                <div className="col-span-2">
                  <p className="text-[10px] font-black text-indigo-400 uppercase mb-1.5">
                    {category === 'stocks' ? 'Exit Value (Post-Tax)' : category === 'expenses' ? 'Total Expense' : 'Current Value'}
                  </p>
                  <p className="text-xl font-black text-indigo-600 tracking-tight">Rs. {currentVal.toLocaleString()}</p>
                </div>

                {category === 'preciousMetals' ? (
                  <div className="col-span-2 mt-4 pt-4 border-t border-slate-50">
                    <FileUpload 
                      attachments={item.attachments} 
                      onChange={(files: any) => onUpdate({ ...item, attachments: files })} 
                    />
                  </div>
                ) : (
                  category !== 'expenses' && item.attachments && item.attachments.length > 0 && (
                    <div className="col-span-2 flex flex-wrap gap-2 mt-2">
                      {item.attachments.map((file: any, idx: number) => (
                        <a 
                          key={idx} 
                          href={file.data} 
                          download={file.name}
                          className="flex items-center gap-1.5 px-2 py-1 bg-slate-50 border border-slate-100 rounded-lg text-[9px] font-bold text-slate-500 hover:bg-indigo-50 hover:text-indigo-600 hover:border-indigo-100 transition-all"
                        >
                          <ICONS.Paperclip className="w-2.5 h-2.5" />
                          <span className="max-w-[80px] truncate">{file.name}</span>
                        </a>
                      ))}
                    </div>
                  )
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// --- Main Root Component ---

export default function App() {
  const [data, setData] = useState<FinanceStore>(INITIAL_DATA);
  const [activeTab, setActiveTab] = useState<FinanceCategory | 'dashboard'>('dashboard');
  const [aiAdvice, setAiAdvice] = useState('');
  const [isAdviceLoading, setIsAdviceLoading] = useState(false);
  const [editingItem, setEditingItem] = useState<{ category: FinanceCategory; item: any } | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) try { setData(JSON.parse(saved)); } catch (e) {}
  }, []);

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }, [data]);

  const totals = useMemo(() => {
    const sipsRes = data.sips.map(s => {
      const months = Math.max(1, (new Date().getFullYear() - new Date(s.startDate).getFullYear()) * 12 + (new Date().getMonth() - new Date(s.startDate).getMonth()) + 1);
      return calcSIP(s.amount, s.expectedReturn, months);
    });
    const sipVal = sipsRes.reduce((acc, r) => acc + r.current, 0);
    const sipProfit = sipsRes.reduce((acc, r) => acc + r.interest, 0);

    const stocksRes = data.stocks.filter(s => s.transactionType === 'Buy').map(s => calcStockNepse(s.units, s.buyPrice, s.ltp || s.buyPrice, s.purchaseDate, s.transactionType, (s as any).manualTaxRate));
    const stockVal = stocksRes.reduce((acc, r) => acc + r.netReceivable, 0);
    const stockBuyTotal = stocksRes.reduce((acc, r) => acc + r.totalCost, 0);
    const stockProfit = stocksRes.reduce((acc, r) => acc + r.profit, 0);

    const goldVal = data.preciousMetals.reduce((acc, g) => acc + calcGoldValue(g.tola, g.lal, g.buyingPricePerTola, g.makingCharge), 0);
    const bankVal = data.deposits.reduce((acc, d) => acc + (Number(d.amount) || 0), 0);
    const pensionRes = data.pensionFunds.map(p => {
      const months = p.durationMonths ? Number(p.durationMonths) : Math.max(0, (new Date().getFullYear() - new Date(p.startDate).getFullYear()) * 12 + (new Date().getMonth() - new Date(p.startDate).getMonth()));
      return calcSIP(p.monthlyContribution, p.interestRate, months);
    });
    const pensionVal = pensionRes.reduce((acc, r) => acc + r.current, 0);
    const pensionProfit = pensionRes.reduce((acc, r) => acc + r.interest, 0);

    const insureVal = data.insurances.reduce((acc, i) => {
      const months = Math.max(0, (new Date().getFullYear() - new Date(i.startDate).getFullYear()) * 12 + (new Date().getMonth() - new Date(i.startDate).getMonth()));
      let count = 1; // Initial premium
      if (i.frequency === 'Monthly') count += months;
      else if (i.frequency === 'Quarterly') count += Math.floor(months / 3);
      else if (i.frequency === 'Semi-Annual') count += Math.floor(months / 6);
      else if (i.frequency === 'Annual') count += Math.floor(months / 12);
      return acc + (Number(i.premium) * count);
    }, 0);

    const expenseVal = data.expenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
    
    const totalProfit = sipProfit + stockProfit + pensionProfit;

    return {
      sips: sipVal, stocks: stockVal, stockBuy: stockBuyTotal, preciousMetals: goldVal, deposits: bankVal, pensionFunds: pensionVal, insurances: insureVal, expenses: expenseVal,
      invested: sipVal + stockVal,
      total: sipVal + stockVal + goldVal + bankVal + pensionVal + insureVal,
      totalProfit
    };
  }, [data]);

  const handleSaveItem = (category: FinanceCategory, item: any) => {
    const id = item.id || Math.random().toString(36).substr(2, 9);
    const finalItem = { ...item, id };
    const numFields = ['amount', 'expectedReturn', 'timePeriodYears', 'units', 'buyPrice', 'ltp', 'tola', 'lal', 'buyingPricePerTola', 'makingCharge', 'totalContributed', 'currentBalance', 'premium', 'sumAssured', 'returnPercent', 'durationMonths', 'manualTaxRate', 'interestRate', 'interestAmount', 'monthlyContribution'];
    numFields.forEach(f => { if (f in finalItem) finalItem[f] = finalItem[f] === '' ? 0 : parseFloat(finalItem[f]); });
    setData(prev => ({ ...prev, [category]: item.id ? prev[category].map((i: any) => i.id === item.id ? finalItem : i) : [...prev[category], finalItem] }));
    setEditingItem(null);
  };

  const handleImportItems = (items: any[]) => {
    const stocksToAdd: Stock[] = items.map(item => ({
      id: Math.random().toString(36).substr(2, 9),
      symbol: item.symbol,
      units: item.units,
      buyPrice: item.price,
      ltp: item.price,
      purchaseDate: new Date().toISOString().split('T')[0],
      transactionType: (item.side?.charAt(0).toUpperCase() + item.side?.slice(1).toLowerCase()) as 'Buy' | 'Sell' || 'Buy'
    }));
    
    setData(prev => ({
      ...prev,
      stocks: [...prev.stocks, ...stocksToAdd]
    }));
    setShowImportModal(false);
  };

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 overflow-hidden font-sans select-none">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-80 bg-white border-r-2 border-slate-100 p-10 shadow-sm z-20">
        <div className="flex items-center gap-4 mb-14">
          <div className="p-3 bg-indigo-600 rounded-2xl text-white shadow-xl shadow-indigo-200"><ICONS.Dashboard className="w-7 h-7" /></div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">WealthTrack</h1>
        </div>
        <nav className="flex-1 space-y-2.5 overflow-y-auto custom-scrollbar pr-2">
          {CATEGORIES.map(cat => (
            <button key={cat.id} onClick={() => setActiveTab(cat.id as any)} className={`w-full flex items-center gap-4 px-6 py-4 rounded-[1.25rem] transition-all duration-300 group ${activeTab === cat.id ? 'bg-indigo-600 text-white shadow-2xl scale-105' : 'text-slate-500 hover:bg-slate-50 hover:text-indigo-600'}`}>
              <cat.icon className="w-6 h-6 transition-transform group-active:scale-90" /> <span className="font-bold text-sm tracking-wide">{cat.label}</span>
            </button>
          ))}
        </nav>
        <div className="mt-10 pt-10 border-t-2 border-slate-50">
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Portfolio Total</p>
          <p className="text-3xl font-black text-indigo-600 tracking-tight">Rs. {totals.total.toLocaleString()}</p>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col h-full overflow-hidden relative">
        <header className="h-20 lg:h-24 border-b-2 border-slate-100 bg-white flex items-center justify-between px-8 lg:px-12 flex-none z-10">
          <h2 className="text-lg lg:text-2xl font-black tracking-tight text-slate-800">{CATEGORIES.find(c => c.id === activeTab)?.label}</h2>
          <div className="text-right">
             <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1">Portfolio Appraisal</p>
             <p className="text-base lg:text-xl font-black text-indigo-600 tracking-tight">Rs. {totals.total.toLocaleString()}</p>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-6 lg:p-14 pb-36 lg:pb-14 custom-scrollbar scroll-smooth">
          <div className="max-w-6xl mx-auto">
            {activeTab === 'dashboard' ? <Dashboard totals={totals} aiAdvice={aiAdvice} onCategoryClick={(tab: any) => setActiveTab(tab)} /> : (
              <CategoryView 
                category={activeTab} items={data[activeTab]} 
                categoryTotal={totals[activeTab as keyof typeof totals] || 0}
                buyTotal={activeTab === 'stocks' ? totals.stockBuy : 0}
                onAdd={(parsedItem?: any) => {
                  const defaultItem = { 
                    transactionType: 'Buy', 
                    amount: '5000', 
                    units: '10', 
                    buyPrice: '100', 
                    ltp: '100', 
                    expectedReturn: '12', 
                    timePeriodYears: '5', 
                    type: activeTab === 'preciousMetals' ? 'Gold' : activeTab === 'deposits' ? 'Fixed Deposit' : activeTab === 'pensionFunds' ? 'CIT' : '', 
                    bankName: '',
                    returnPercent: '8.5',
                    interestRate: '8.0',
                    interestAmount: '0',
                    durationMonths: '12',
                    monthlyContribution: '5000',
                    totalContributed: '0',
                    currentBalance: '0',
                    premium: '2000',
                    sumAssured: '500000',
                    frequency: 'Annual',
                    name: '',
                    category: 'Food',
                    description: '',
                    date: new Date().toISOString().split('T')[0],
                    purchaseDate: new Date().toISOString().split('T')[0], 
                    startDate: new Date().toISOString().split('T')[0],
                    manualTaxRate: 7.5,
                    attachments: [] 
                  };
                  const finalItem = parsedItem ? { ...defaultItem, ...parsedItem } : defaultItem;
                  // Stringify numbers for form
                  Object.keys(finalItem).forEach(k => { if(typeof (finalItem as any)[k] === 'number') (finalItem as any)[k] = (finalItem as any)[k].toString(); });
                  setEditingItem({ category: activeTab, item: finalItem });
                }}
                onEdit={(item: any) => { 
                  const stringified = { ...item }; 
                  Object.keys(stringified).forEach(k => { if(typeof stringified[k] === 'number') stringified[k] = stringified[k].toString(); });
                  setEditingItem({ category: activeTab, item: stringified }); 
                }}
                onRemove={(id: string) => setData(prev => ({...prev, [activeTab]: prev[activeTab].filter((i:any) => i.id !== id)}))}
                onImport={() => setShowImportModal(true)}
                onUpdate={(item: any) => handleSaveItem(activeTab as FinanceCategory, item)}
              />
            )}
          </div>
        </div>

        {/* Mobile Nav */}
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-lg border-t-2 border-slate-100 flex justify-around items-center px-6 h-20 pb-safe z-40 shadow-2xl">
          {CATEGORIES.slice(0, 4).map(cat => (
            <button key={cat.id} onClick={() => { setActiveTab(cat.id as any); setIsMoreMenuOpen(false); }} className={`flex flex-col items-center justify-center gap-1.5 min-w-[64px] transition-all duration-300 ${activeTab === cat.id ? 'text-indigo-600 scale-110' : 'text-slate-400'}`}>
              <cat.icon className="w-6 h-6" />
              <span className="text-[9px] font-black uppercase tracking-tighter">{cat.shortLabel}</span>
            </button>
          ))}
          <button onClick={() => setIsMoreMenuOpen(!isMoreMenuOpen)} className={`flex flex-col items-center justify-center gap-1.5 min-w-[64px] transition-all duration-300 ${isMoreMenuOpen ? 'text-indigo-600 scale-110' : 'text-slate-400'}`}>
            <div className="w-6 h-6 flex items-center justify-center gap-0.5"><div className="w-1.5 h-1.5 bg-current rounded-full" /><div className="w-1.5 h-1.5 bg-current rounded-full" /><div className="w-1.5 h-1.5 bg-current rounded-full" /></div>
            <span className="text-[9px] font-black uppercase tracking-tighter">More</span>
          </button>
        </nav>

        {/* More Menu (Mobile Overlay) */}
        {isMoreMenuOpen && (
          <div className="lg:hidden fixed bottom-20 left-0 right-0 bg-white border-t-2 border-slate-100 p-8 grid grid-cols-3 gap-6 z-50 animate-in slide-in-from-bottom duration-300 shadow-2xl rounded-t-[3rem]">
            {CATEGORIES.slice(4).map(cat => (
              <button key={cat.id} onClick={() => { setActiveTab(cat.id as any); setIsMoreMenuOpen(false); }} className={`flex flex-col items-center gap-3 p-6 rounded-[2rem] transition-all active:scale-90 ${activeTab === cat.id ? 'bg-indigo-50 text-indigo-600' : 'bg-slate-50 text-slate-500'}`}>
                <cat.icon className="w-8 h-8" />
                <span className="text-[10px] font-black uppercase tracking-widest">{cat.shortLabel}</span>
              </button>
            ))}
            <button 
              onClick={async () => { 
                setIsMoreMenuOpen(false);
                setIsAdviceLoading(true); 
                setAiAdvice(await getFinancialAdvice(data)); 
                setIsAdviceLoading(false); 
                setActiveTab('dashboard');
              }} 
              className="flex flex-col items-center gap-3 p-6 rounded-[2rem] text-amber-600 bg-amber-50 active:scale-95 transition-all border-2 border-amber-100"
            >
              <ICONS.Sparkles className={`w-8 h-8 ${isAdviceLoading ? 'animate-spin' : ''}`} />
              <span className="text-[10px] font-black uppercase tracking-widest">{isAdviceLoading ? '...' : 'Coach'}</span>
            </button>
          </div>
        )}
      </main>

      {editingItem && (
        <Modal onClose={() => setEditingItem(null)} title={editingItem.category.toUpperCase().slice(0, -1) === 'STOCK' ? 'STOCK' : editingItem.category.toUpperCase().slice(0, -1)}>
          <CalculatorForm category={editingItem.category} initial={editingItem.item} onSave={(val: any) => handleSaveItem(editingItem.category, val)} />
        </Modal>
      )}

      {showImportModal && (
        <Modal onClose={() => setShowImportModal(false)} title={`IMPORT ${activeTab === 'expenses' ? 'EXPENSE' : 'STOCK'} DATA`}>
          <DataImportForm onImported={handleImportItems} category={activeTab} />
        </Modal>
      )}
    </div>
  );
}
