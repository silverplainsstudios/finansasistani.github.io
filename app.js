/**
 * Kişisel Finans Asistanı - Çok Dilli (TR/DE/EN), Çoklu Döviz (TRY/EUR/USD) & Dekont Okuyucu Arayüzü
 */

const EXPENSE_CATEGORY_KEYS = [
  "housing", "bills", "groceries", "dining", "transport", "debt",
  "shopping", "health", "entertainment", "subscriptions", "education", "other_expense"
];

const INCOME_CATEGORY_KEYS = [
  "salary", "side_income", "investment", "other_income"
];

const CURRENCY_SYMBOLS = { TRY: "₺", EUR: "€", USD: "$" };
const MAX_STATEMENT_FILE_BYTES = 25 * 1024 * 1024;

const QUICK_ENTRY_PRESETS = {
  tr: [
    { label: "💼 Maaş", title: "Maaş", type: "income", category: "salary", recurrence: "fixed", priority: "essential" },
    { label: "✨ Ek gelir", title: "Ek gelir", type: "income", category: "side_income", recurrence: "variable", priority: "essential" },
    { label: "🛒 Market", title: "Market", type: "expense", category: "groceries", recurrence: "variable", priority: "essential" },
    { label: "🏠 Kira", title: "Kira", type: "expense", category: "housing", recurrence: "fixed", priority: "essential" },
    { label: "🧾 Fatura", title: "Fatura", type: "expense", category: "bills", recurrence: "fixed", priority: "essential" },
    { label: "☕ Dışarıda", title: "Yemek / kahve", type: "expense", category: "dining", recurrence: "variable", priority: "discretionary" }
  ],
  de: [
    { label: "💼 Gehalt", title: "Gehalt", type: "income", category: "salary", recurrence: "fixed", priority: "essential" },
    { label: "✨ Zusatzeinkommen", title: "Zusatzeinkommen", type: "income", category: "side_income", recurrence: "variable", priority: "essential" },
    { label: "🛒 Einkauf", title: "Einkauf", type: "expense", category: "groceries", recurrence: "variable", priority: "essential" },
    { label: "🏠 Miete", title: "Miete", type: "expense", category: "housing", recurrence: "fixed", priority: "essential" },
    { label: "🧾 Rechnung", title: "Rechnung", type: "expense", category: "bills", recurrence: "fixed", priority: "essential" },
    { label: "☕ Auswärts", title: "Essen / Kaffee", type: "expense", category: "dining", recurrence: "variable", priority: "discretionary" }
  ],
  en: [
    { label: "💼 Salary", title: "Salary", type: "income", category: "salary", recurrence: "fixed", priority: "essential" },
    { label: "✨ Extra income", title: "Extra income", type: "income", category: "side_income", recurrence: "variable", priority: "essential" },
    { label: "🛒 Groceries", title: "Groceries", type: "expense", category: "groceries", recurrence: "variable", priority: "essential" },
    { label: "🏠 Rent", title: "Rent", type: "expense", category: "housing", recurrence: "fixed", priority: "essential" },
    { label: "🧾 Bill", title: "Bill", type: "expense", category: "bills", recurrence: "fixed", priority: "essential" },
    { label: "☕ Dining", title: "Dining / coffee", type: "expense", category: "dining", recurrence: "variable", priority: "discretionary" }
  ]
};

const CHART_PALETTE = [
  "#18181b", "#52525b", "#71717a", "#3f3f46", "#a1a1aa",
  "#27272a", "#8e8e93", "#d4d4d8", "#636366", "#48484a"
];

const LOCAL_STORAGE_KEY = "kisisel_finans_asistani_v2";
const PREFS_STORAGE_KEY = "kisisel_finans_prefs_v2";

const SAMPLE_DE_RECEIPT = `Sparkasse KölnBonn — Überweisungsbeleg
Auftraggeber: Max Mustermann
Empfänger: REWE Markt GmbH / Einkauf & Lebensmittel
IBAN: DE89 3704 0044 0532 0130 00
Verwendungszweck: Wocheneinkauf REWE Filiale Ehrenfeld
Ausführungsdatum: 11.12.2026
Betrag: 84,60 EUR
Vielen Dank für Ihren Auftrag.`;

const SAMPLE_EN_INVOICE = `INVOICE & PAYMENT RECEIPT
Merchant: CloudHost Infrastructure Inc.
Description: Monthly Cloud Server & AI Subscription
Transaction Date: December 10, 2026
Subtotal: $24.00
Tax (VAT): $0.00
Total Amount Paid: $24.00 USD
Status: Paid — Thank you for your business!`;

const savedPrefs = JSON.parse(localStorage.getItem(PREFS_STORAGE_KEY) || "{}");

const state = {
  lang: savedPrefs.lang || "tr",
  theme: savedPrefs.theme || "light",
  baseCurrency: savedPrefs.baseCurrency || "TRY",
  ratesToTry: { TRY: 1.0, EUR: 38.50, USD: 35.80 },
  fxRateInfo: null,
  fxRateUnavailable: false,
  year: new Date().getFullYear(),
  month: new Date().getMonth() + 1,
  todayStr: formatISODate(new Date()),
  useApi: window.location.protocol.startsWith("http"),
  transactions: [],
  documents: [],
  localDocs: {},
  monthlySavingsGoal: 0,
  analysis: null,
  formType: "expense",
  editingId: "",
  pendingParsedDoc: null,
  activeView: "all",
  deferredInstallPrompt: null
};

function t() {
  return window.I18N[state.lang] || window.I18N.tr;
}

function catLabel(key) {
  const dict = t().categories || {};
  return dict[key] || key;
}

function savePrefs() {
  localStorage.setItem(
    PREFS_STORAGE_KEY,
    JSON.stringify({
      lang: state.lang,
      theme: state.theme,
      baseCurrency: state.baseCurrency
    })
  );
}

function formatISODate(d) {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${yr}-${mo}-${da}`;
}

function formatMoney(amount, currency = state.baseCurrency, decimals = 2) {
  const curr = (currency || "TRY").toUpperCase();
  const loc = t().locale || "tr-TR";
  return new Intl.NumberFormat(loc, {
    style: "currency",
    currency: curr,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(Number(amount || 0));
}

function convertCurrencyLocal(amount, fromCurr, toCurr, rates = state.ratesToTry) {
  const fc = (fromCurr || "TRY").toUpperCase();
  const tc = (toCurr || "TRY").toUpperCase();
  if (fc === tc) return Number(amount || 0);
  const src = Number(rates[fc] || 1);
  const dst = Number(rates[tc] || 1) || 1;
  return (Number(amount || 0) * src) / dst;
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

/* --- İstemci Tarafı Yedek Analiz ve Dekont Okuyucu (file:// çevrimdışı modu için) --- */
function analyzeMonthLocal(transactions, year, month, todayISO, monthlySavingsGoal, baseCurr, rates) {
  const [tYr, tMo, tDay] = todayISO.split("-").map(Number);
  const targetYm = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
  const totalDays = daysInMonth(year, month);

  let elapsedDays = 0, remainingDays = totalDays;
  let isCurrentMonth = false, isPastMonth = false;

  if (year === tYr && month === tMo) {
    elapsedDays = Math.max(1, Math.min(tDay, totalDays));
    remainingDays = Math.max(0, totalDays - tDay + 1);
    isCurrentMonth = true;
  } else if (year < tYr || (year === tYr && month < tMo)) {
    elapsedDays = totalDays;
    remainingDays = 0;
    isPastMonth = true;
  }

  const monthTxs = transactions.filter((tx) => String(tx.date || "").startsWith(targetYm));

  const pastVarByYm = {}, pastTotalByYm = {};
  for (const tx of transactions) {
    const ym = String(tx.date || "").slice(0, 7);
    if (ym && ym < targetYm && tx.type === "expense") {
      const amt = convertCurrencyLocal(tx.amount, tx.currency || "TRY", baseCurr, rates);
      pastTotalByYm[ym] = (pastTotalByYm[ym] || 0) + amt;
      if ((tx.recurrence || "variable") === "variable") {
        pastVarByYm[ym] = (pastVarByYm[ym] || 0) + amt;
      }
    }
  }
  const pastKeys = Object.keys(pastVarByYm);
  const histVarAvg = pastKeys.length
    ? pastKeys.reduce((a, k) => a + pastVarByYm[k], 0) / pastKeys.length
    : null;

  let totalIncome = 0, paidIncome = 0, pendingIncome = 0;
  let paidExpenses = 0, pendingFixed = 0, fixedTotal = 0, varPending = 0, varPaid = 0;
  let essentialExp = 0, discretionaryExp = 0;
  const byCurr = {
    TRY: { income: 0, expense: 0, net: 0 },
    EUR: { income: 0, expense: 0, net: 0 },
    USD: { income: 0, expense: 0, net: 0 }
  };
  const catMap = {};
  const dailyMap = {};
  for (let d = 1; d <= totalDays; d++) dailyMap[d] = 0;

  for (const tx of monthTxs) {
    const rawAmt = Number(tx.amount || 0);
    const txCurr = (tx.currency || "TRY").toUpperCase();
    const amt = convertCurrencyLocal(rawAmt, txCurr, baseCurr, rates);
    const txType = tx.type || "expense";
    const status = tx.status || "paid";
    const rec = tx.recurrence || "variable";
    const prio = tx.priority || "essential";
    const cat = tx.category || (txType === "income" ? "salary" : "other_expense");

    if (byCurr[txCurr]) {
      if (txType === "income") {
        byCurr[txCurr].income += rawAmt;
        byCurr[txCurr].net += rawAmt;
      } else {
        byCurr[txCurr].expense += rawAmt;
        byCurr[txCurr].net -= rawAmt;
      }
    }

    if (txType === "income") {
      totalIncome += amt;
      if (status === "pending") pendingIncome += amt;
      else paidIncome += amt;
    } else {
      if (rec === "fixed") {
        fixedTotal += amt;
        if (status === "pending") pendingFixed += amt;
        else paidExpenses += amt;
      } else {
        if (status === "pending") {
          pendingFixed += amt;
          varPending += amt;
        } else {
          paidExpenses += amt;
          varPaid += amt;
        }
      }
      if (prio === "discretionary") discretionaryExp += amt;
      else essentialExp += amt;

      if (!catMap[cat]) catMap[cat] = { category: cat, amount: 0, count: 0 };
      catMap[cat].amount += amt;
      catMap[cat].count += 1;

      const dayNum = Number(String(tx.date || "").slice(8, 10));
      if (dayNum >= 1 && dayNum <= totalDays) dailyMap[dayNum] += amt;
    }
  }

  const committed = paidExpenses + pendingFixed;
  const currentCash = paidIncome - paidExpenses;
  const rawRemaining = totalIncome - committed;
  const freeAfterGoal = rawRemaining - monthlySavingsGoal;

  let projVar = 0, method = "daily_run_rate";
  if (isPastMonth) {
    projVar = varPaid;
    method = "completed_month";
  } else if (isCurrentMonth) {
    const rate = elapsedDays > 0 ? varPaid / elapsedDays : 0;
    const pace = rate * totalDays;
    if (histVarAvg !== null && elapsedDays < 7) {
      const w = elapsedDays / 7;
      projVar = pace * w + histVarAvg * (1 - w);
      method = "blended_early_month";
    } else if (histVarAvg !== null && varPaid === 0) {
      projVar = histVarAvg;
      method = "historical_fallback";
    } else {
      projVar = pace;
    }
    projVar = Math.max(varPaid, projVar);
  } else {
    projVar = histVarAvg !== null ? histVarAvg : varPaid;
    method = "future_projection";
  }

  // Bekleyen değişken giderler de tahmine girmeli
  if (isCurrentMonth || isPastMonth) projVar += varPending;
  else projVar = Math.max(projVar, varPaid + varPending);

  const estMonthly = fixedTotal + projVar;
  const estEndRem = totalIncome - estMonthly;
  const dailyBurn = elapsedDays > 0 ? varPaid / elapsedDays : 0;
  const dailySafe = remainingDays > 0 ? Math.max(0, rawRemaining / remainingDays) : 0;

  const categories = Object.values(catMap)
    .sort((a, b) => b.amount - a.amount)
    .map((c) => ({
      ...c,
      share_of_expenses: committed > 0 ? Number(((c.amount / committed) * 100).toFixed(1)) : 0,
      share_of_income: totalIncome > 0 ? Number(((c.amount / totalIncome) * 100).toFixed(1)) : 0
    }));

  const prevYr = month > 1 ? year : year - 1;
  const prevMo = month > 1 ? month - 1 : 12;
  const prevYm = `${String(prevYr).padStart(4, "0")}-${String(prevMo).padStart(2, "0")}`;
  const prevExp = pastTotalByYm[prevYm] ?? null;
  const momPct = prevExp && prevExp > 0 ? Number((((estMonthly - prevExp) / prevExp) * 100).toFixed(1)) : null;

  return {
    period: targetYm, year, month, base_currency: baseCurr, rates_to_try: rates,
    by_original_currency: byCurr,
    total_days: totalDays, elapsed_days: elapsedDays, remaining_days: remainingDays,
    is_current_month: isCurrentMonth, is_past_month: isPastMonth,
    income: { total: totalIncome, paid: paidIncome, pending: pendingIncome },
    expenses: {
      paid: paidExpenses, pending_fixed: pendingFixed, committed_total: committed,
      fixed_total: fixedTotal, variable_paid: varPaid,
      essential: essentialExp, discretionary: discretionaryExp
    },
    raw_remaining: {
      current_cash_balance: currentCash,
      raw_remaining_money: rawRemaining,
      free_after_savings_goal: freeAfterGoal,
      daily_safe_spend_limit: dailySafe
    },
    forecast: {
      projected_variable_expense: projVar,
      estimated_monthly_expense: estMonthly,
      estimated_end_of_month_remaining: estEndRem,
      daily_variable_burn_rate: dailyBurn,
      mom_change_pct: momPct,
      estimation_method: method
    },
    categories,
    daily_expenses: Object.keys(dailyMap).map((d) => ({ day: Number(d), amount: dailyMap[d] }))
  };
}

function importWarning(messageKey) {
  const messages = {
    tr: {
      noRows: "Bu dosyadan güvenle okunabilen işlem satırı bulunamadı. Yanlış tutar üretmemek için içe aktarılacak kayıt oluşturmadım.",
      csv: "CSV başlıkları tanınmadı. Tarih ve tutar/borç/alacak sütunlarını içeren işlem tablosunu dışa aktarıp tekrar deneyin.",
      pdf: "PDF'de seçilebilir metin bulunamadı. Dosya taranmış olabilir; manuel giriş deneyin.",
      readError: "Dosya okunamadı. Bozuk veya şifreli olabilir; yeniden dışa aktarın ya da işlemleri manuel ekleyin.",
      fileTooLarge: "Dosya 25 MB sınırını aşıyor. Ekstreyi daha küçük bir tarih aralığıyla yeniden dışa aktarın."
    },
    de: {
      noRows: "Es wurden keine Buchungszeilen zuverlässig erkannt. Zum Schutz vor falschen Beträgen wurde kein Eintrag erstellt.",
      csv: "CSV-Spalten wurden nicht erkannt. Exportieren Sie die Buchungstabelle mit Datum und Betrag/Soll/Haben erneut.",
      pdf: "Im PDF wurde kein auswählbarer Text gefunden. Es ist möglicherweise ein Scan; bitte manuell erfassen.",
      readError: "Die Datei konnte nicht gelesen werden. Sie ist möglicherweise beschädigt oder verschlüsselt; exportieren Sie sie erneut oder erfassen Sie Buchungen manuell.",
      fileTooLarge: "Die Datei überschreitet 25 MB. Exportieren Sie einen kleineren Zeitraum."
    },
    en: {
      noRows: "No transaction rows could be read reliably. No entry was created to avoid inventing an amount.",
      csv: "CSV columns were not recognized. Export the transaction table with date and amount/debit/credit columns and try again.",
      pdf: "No selectable text was found in the PDF. It may be scanned; enter the transactions manually.",
      readError: "The file could not be read. It may be damaged or encrypted; export it again or enter transactions manually.",
      fileTooLarge: "The file exceeds 25 MB. Export a shorter statement period."
    }
  };
  return (messages[state.lang] || messages.tr)[messageKey] || messages.tr.noRows;
}

function detectTextLanguage(text) {
  const low = String(text || "").toLowerCase();
  if (/(überweisung|betrag|summe|rechnung|empfänger|mwst|einkauf|buchungstag)/.test(low)) return "de";
  if (/(dekont|tutar|toplam|fatura|alıcı|ödeme|kdv|işlem|hesap özeti)/.test(low)) return "tr";
  return "en";
}

function detectCurrency(text, fallback = state.baseCurrency) {
  const value = String(text || "");
  if (/(€|\beur\b|\beuro\b)/i.test(value)) return "EUR";
  if (/(\$|\busd\b)/i.test(value)) return "USD";
  if (/(₺|\btry\b|\btl\b)/i.test(value)) return "TRY";
  return fallback || "TRY";
}

function normalizeImportHeader(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function parseLocalizedMoney(value) {
  let text = String(value || "").trim();
  if (!text) return null;
  const negative = /^\s*\(.*\)\s*$/.test(text) || /^\s*[-−]/.test(text) || /\d\s*[-−]\s*(?:(?:EUR|USD|TRY|GBP|CHF)\s*)?$/i.test(text) || /\d\s*(?:(?:EUR|USD|TRY|GBP|CHF)\s*)?[-−]\s*(?:(?:EUR|USD|TRY|GBP|CHF)|€|\$|£)?\s*$/i.test(text);
  text = text.replace(/[()]/g, "").replace(/[^\d.,]/g, "");
  if (!/\d/.test(text)) return null;

  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    const decimal = comma > dot ? "," : ".";
    const thousands = decimal === "," ? /\./g : /,/g;
    text = text.replace(thousands, "");
    if (decimal === ",") text = text.replace(",", ".");
    else text = text.replace(/,/g, "");
  } else if (comma >= 0 || dot >= 0) {
    const sep = comma >= 0 ? "," : ".";
    const last = text.length - text.lastIndexOf(sep) - 1;
    if (last === 1 || last === 2) {
      text = text.replace(sep, ".");
      const other = sep === "," ? /,/g : /,/g;
      text = text.replace(other, "");
    } else {
      text = text.replace(/[,.]/g, "");
    }
  }
  const number = Number(text);
  if (!Number.isFinite(number)) return null;
  return negative ? -Math.abs(number) : number;
}

function parseDelimitedRows(rawText) {
  const sample = String(rawText || "").split(/\r?\n/).filter((line) => line.trim()).slice(0, 8).join("\n");
  const delimiters = [";", "\t", ","];
  let delimiter = ";", best = -1;
  for (const candidate of delimiters) {
    let count = 0, quoted = false;
    for (const ch of sample) {
      if (ch === '"') quoted = !quoted;
      else if (!quoted && ch === candidate) count++;
    }
    if (count > best) { best = count; delimiter = candidate; }
  }

  const rows = [];
  let row = [], cell = "", quoted = false;
  const text = String(rawText || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && ch === delimiter) {
      row.push(cell.trim()); cell = "";
    } else if (!quoted && (ch === "\n" || ch === "\r")) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

function parseStatementDate(value) {
  const text = String(value || "").trim();
  let match = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (match) return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  match = text.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2}|\d{2})\b/);
  if (!match) return "";
  const year = match[3].length === 2 ? `20${match[3]}` : match[3];
  return `${year}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
}

function isBalanceSummaryText(value) {
  const text = normalizeImportHeader(value);
  return /(opening balance|closing balance|account balance|balance brought forward|balance carried forward|brought forward|carried forward|starting balance|ending balance|opening saldo|closing saldo|kontostand|anfangssaldo|eroeffnungssaldo|schlusssaldo|saldovortrag|saldo vortrag|saldo nach buchung|alter saldo|neuer saldo|acilis bakiyesi|kapanis bakiyesi|devreden bakiye|devir bakiyesi|bakiye devri|onceki bakiye|guncel bakiye|donem basi bakiyesi|donem sonu bakiyesi)/.test(text);
}

function inferImportedCategory(title, type) {
  const text = String(title || "").toLowerCase();
  if (type === "income") {
    return /(salary|payroll|gehalt|maaş|maas|ücret|ucret)/.test(text) ? "salary" : "side_income";
  }
  if (/(rent|miete|kira|konut)/.test(text)) return "housing";
  if (/(market|grocery|rewe|edeka|lidl|aldi|migros|bim|carrefour)/.test(text)) return "groceries";
  if (/(bill|utility|strom|fatura|elektrik|su|water|internet|telekom|vodafone)/.test(text)) return "bills";
  if (/(restaurant|dining|cafe|kahve|restoran|yemek)/.test(text)) return "dining";
  return "other_expense";
}

function explicitStatementSign(amountText) {
  const text = String(amountText || "").replace(/\u2212/g, "-").trim();
  if (/\([^)]*\d[^)]*\)/.test(text) || /(?:^|[\s(])-\s*(?:(?:EUR|USD|TRY|GBP|CHF|€|\$|£)\s*)?\d/i.test(text) || /\d\s*(?:(?:EUR|USD|TRY|GBP|CHF|€|\$|£)\s*)?-(?:\s|$)/i.test(text) || /\d\s*-\s*(?:(?:EUR|USD|TRY|GBP|CHF|€|\$|£)\s*)?$/i.test(text)) return "expense";
  if (/(?:^|[\s(])\+\s*(?:(?:EUR|USD|TRY|GBP|CHF|€|\$|£)\s*)?\d/i.test(text)) return "income";
  return "";
}

function inferStatementType(amount, amountText, context = "", columnType = "") {
  const signedType = explicitStatementSign(amountText);
  if (signedType) return signedType;
  if (columnType) return columnType;
  const normalized = normalizeImportHeader(context);
  if (/(lastschrift|kartenzahlung|kartenbelastung|abbuchung|belastung|auszahlung|gebuehr|entgelt|soll|debit|withdrawal|outgoing|borc|odeme|harcama|gider|expense)/.test(normalized)) return "expense";
  if (/(gutschrift|einzahlung|einnahme|haben|credit|deposit|incoming|income|alacak|gelir|salary|gehalt)/.test(normalized)) return "income";
  return Number(amount) < 0 ? "expense" : "income";
}

function createImportedTransaction(title, amount, currency, date, type) {
  const category = inferImportedCategory(title, type);
  return {
    id: crypto.randomUUID(),
    title: String(title || (type === "income" ? "Banka geliri" : "Banka işlemi")).slice(0, 120),
    amount: Math.abs(amount),
    currency,
    type,
    category,
    recurrence: type === "income" || ["housing", "bills", "subscriptions"].includes(category) ? "fixed" : "variable",
    priority: "essential",
    status: "paid",
    date: date || state.todayStr,
    notes: ""
  };
}

function parseBankStatementCsv(rawText, filename = "") {
  const rows = parseDelimitedRows(rawText);
  const normalized = (row) => row.map(normalizeImportHeader);
  const isDate = (header) => /(^| )(tarih|date|datum|buchungstag|buchungsdatum|booking date|transaction date|posting date|value date|settlement date|wertstellung|islem tarihi|valuta|valutadatum)( |$)/.test(header);
  const isBalance = (header) => /(bakiye|balance|saldo|available balance|kontostand)/.test(header);
  const isDebit = (header) => /(borc|debit|soll|belastung|lastschrift|abgang|ausgabe|withdrawal|auszahlung|outgoing|outflow)/.test(header);
  const isCredit = (header) => /(alacak|credit|haben|deposit|einzahlung|gutschrift|zugang|einnahme|incoming|inflow)/.test(header);
  const isAmount = (header) => !isBalance(header) && /(tutar|betrag|amount|umsatz(?!art)|transaction value|transfer amount|betrag)/.test(header);

  let headerRow = -1, headers = [], dateIndex = -1, amountIndex = -1, descriptionIndexes = [];
  let debitIndexes = [], creditIndexes = [];
  for (let r = 0; r < Math.min(rows.length, 25); r++) {
    const candidate = normalized(rows[r]);
    const d = candidate.findIndex(isDate);
    const debits = candidate.map((h, i) => isDebit(h) ? i : -1).filter((i) => i >= 0 && !isBalance(candidate[i]));
    const credits = candidate.map((h, i) => isCredit(h) ? i : -1).filter((i) => i >= 0 && !isBalance(candidate[i]));
    const amount = candidate.findIndex(isAmount);
    if (d >= 0 && (amount >= 0 || debits.length || credits.length)) {
      headerRow = r; headers = candidate; dateIndex = d; amountIndex = amount;
      debitIndexes = debits; creditIndexes = credits;
      descriptionIndexes = candidate.map((h, i) => /(aciklama|description|details|detail|merchant|payee|purpose|memo|reference|message|alici|gonderen|empfanger|sender|recipient|counterparty|auftraggeber|verwendungszweck|beschreibung|buchungstext|umsatztext|name zahlungsbeteiligter|beguenstigter|zahlungspflichtiger|islem adi|islem turu)/.test(h) ? i : -1).filter((i) => i >= 0);
      break;
    }
  }

  const currency = detectCurrency(`${filename} ${rows.slice(0, 25).flat().join(" ")}`);
  if (headerRow < 0) {
    return { ok: true, doc_id: crypto.randomUUID(), filename, detected_language: detectTextLanguage(rawText), detected_currency: currency, raw_text: rawText, transactions: [], warning: importWarning("csv") };
  }

  const transactions = [];
  for (const row of rows.slice(headerRow + 1)) {
    const date = parseStatementDate(row[dateIndex]) || parseStatementDate(row.join(" "));
    if (!date) continue;
    const title = descriptionIndexes.map((index) => row[index] || "").filter(Boolean).join(" ").trim();
    if (isBalanceSummaryText(title) || isBalanceSummaryText(row.join(" "))) continue;

    let amount = null, type = "";
    for (const index of debitIndexes) {
      const value = parseLocalizedMoney(row[index]);
      if (value !== null && value !== 0) { amount = Math.abs(value); type = inferStatementType(value, row[index], title, "expense"); break; }
    }
    if (amount === null) {
      for (const index of creditIndexes) {
        const value = parseLocalizedMoney(row[index]);
        if (value !== null && value !== 0) { amount = Math.abs(value); type = inferStatementType(value, row[index], title, "income"); break; }
      }
    }
    if (amount === null && amountIndex >= 0) {
      const value = parseLocalizedMoney(row[amountIndex]);
      if (value !== null && value !== 0) {
        amount = Math.abs(value);
        const rowText = row.join(" ").toLowerCase();
        type = inferStatementType(value, row[amountIndex], rowText);
      }
    }
    if (amount === null || !type) continue;
    const rowCurrency = detectCurrency(`${row.join(" ")} ${headers.join(" ")}`, currency);
    transactions.push(createImportedTransaction(title || "Banka işlemi", amount, rowCurrency, date, type));
  }

  return {
    ok: true, doc_id: crypto.randomUUID(), filename,
    detected_language: detectTextLanguage(rawText), detected_currency: currency,
    raw_text: rawText, transactions,
    warning: transactions.length ? "" : importWarning("noRows")
  };
}

function parseStatementPdfText(rawText, filename = "") {
  const statementProbe = normalizeImportHeader(`${filename} ${rawText.slice(0, 1800)}`).replace(/[_-]+/g, " ");
  const statementLike = /(hesap (ozeti|hareketleri)|ekstre|account statement|bank statement|kontoauszug|transactions)/.test(statementProbe);
  if (!statementLike) return null;
  const lines = String(rawText || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const transactions = [];
  const moneyPattern = /(?<![\d.,])[-+]?(?:\d{1,3}(?:[ .\u00a0,]\d{3})+|\d+)[,.]\d{2}(?![\d.,])/g;

  for (const line of lines) {
    const dateMatch = line.match(/\b(?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](?:20\d{2}|\d{2}))\b/);
    if (!dateMatch) continue;
    const date = parseStatementDate(dateMatch[0]);
    const rest = line.replace(dateMatch[0], " ");
    const amounts = [...rest.matchAll(moneyPattern)];
    if (amounts.length !== 1) continue;
    const amount = parseLocalizedMoney(amounts[0][0]);
    if (amount === null || amount === 0) continue;
    const title = rest.replace(amounts[0][0], " ").replace(/[|\t]+/g, " ").replace(/[()]/g, " ").replace(/(^|\s)[+-](?=\s|$)/g, " ").replace(/(^|\s)(?:EUR|USD|TRY|GBP|CHF|€|\$|£)(?=\s|$)/gi, " ").replace(/\s+/g, " ").trim();
    if (!title || isBalanceSummaryText(title)) continue;
    const type = inferStatementType(amount, line, title);
    transactions.push(createImportedTransaction(title, amount, detectCurrency(line, detectCurrency(rawText)), date, type));
  }

  return {
    ok: true, doc_id: crypto.randomUUID(), filename,
    detected_language: detectTextLanguage(rawText),
    detected_currency: detectCurrency(rawText),
    raw_text: rawText, transactions,
    warning: transactions.length ? "" : importWarning("noRows")
  };
}

async function extractPdfDocumentFromFile(file) {
  if (!window.pdfjsLib) throw new Error("PDF.js unavailable");
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("vendor/pdf.worker.min.js", document.baseURI).toString();
  const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const groups = new Map();
    for (const item of content.items) {
      const value = String(item.str || "").trim();
      if (!value) continue;
      const y = Number(item.transform?.[5] || 0);
      let baseline = [...groups.keys()].find((candidateY) => Math.abs(candidateY - y) <= 4);
      if (baseline === undefined) {
        baseline = y;
        groups.set(baseline, []);
      }
      groups.get(baseline).push({
        x: Number(item.transform?.[4] || 0),
        width: Number(item.width || 0),
        value
      });
    }
    const lines = [...groups.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([y, items]) => {
        items.sort((a, b) => a.x - b.x);
        return { y, items, text: items.map((item) => item.value).join("  ") };
      });
    pages.push(lines);
  }
  return { pages, text: pages.flatMap((page) => page.map((line) => line.text)).join("\n").trim() };
}

function phraseCenter(items, phrase) {
  const values = items.map((item) => normalizeImportHeader(item.value));
  for (let i = 0; i < items.length; i++) {
    if (values[i].includes(phrase)) return items[i].x + items[i].width / 2;
  }
  for (let i = 0; i + 1 < items.length; i++) {
    if (`${values[i]} ${values[i + 1]}`.includes(phrase)) {
      return (items[i].x + items[i + 1].x + items[i + 1].width) / 2;
    }
  }
  return null;
}

function parseBankStatementTextBlocks(rawText, filename = "") {
  const source = String(rawText || "");
  const probe = normalizeImportHeader(`${filename} ${source.slice(0, 2200)}`);
  if (!/(hesap (ozeti|hareketleri)|kontoauszug|account statement|bank statement|ekstre|buchungstag|buchungsdatum|statement)/.test(probe)) return null;
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const amountPattern = /(?<![\d.,])[-+]?(?:\d{1,3}(?:[ .\u00a0,]\d{3})+|\d+)[,.]\d{2}(?![\d.,])/g;
  const datePattern = /\b(?:\d{1,2}[./-]\d{1,2}[./-](?:20\d{2}|\d{2})|20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})\b/g;
  let inTransactions = false;
  let headerDateSeen = false, headerAmountSeen = false, headerDescriptionSeen = false;
  let dates = [];
  let titleParts = [];
  const transactions = [];
  for (const line of lines) {
    const normalized = normalizeImportHeader(line);
    if (!inTransactions) {
      headerDateSeen = headerDateSeen || /(buchungstag|buchungsdatum|datum|date|tarih)/.test(normalized);
      headerAmountSeen = headerAmountSeen || /(betrag|umsatz|amount|tutar|islem tutari|debit|credit|soll|haben|belastung|gutschrift|borc|alacak)/.test(normalized);
      headerDescriptionSeen = headerDescriptionSeen || /(buchungstext|verwendungszweck|description|details|aciklama)/.test(normalized);
      if (headerDateSeen && headerAmountSeen) {
        inTransactions = true;
        dates = []; titleParts = [];
      }
      continue;
    }
    if (isBalanceSummaryText(line)) {
      dates = []; titleParts = [];
      continue;
    }
    const foundDates = [...line.matchAll(datePattern)].map((match) => match[0]);
    if (foundDates.length) {
      if (titleParts.length) { dates = []; titleParts = []; }
      dates.push(...foundDates);
      const inlineAmounts = [...line.matchAll(amountPattern)];
      if (inlineAmounts.length === 1) {
        const amount = parseLocalizedMoney(inlineAmounts[0][0]);
        const inlineTitle = line.replace(datePattern, " ").replace(amountPattern, " ").replace(/[()]/g, " ").replace(/(^|\s)[+-](?=\s|$)/g, " ").replace(/(^|\s)(?:EUR|USD|TRY|GBP|CHF|€|\$|£)(?=\s|$)/gi, " ").replace(/\s+/g, " ").trim();
        const title = [...titleParts, inlineTitle].filter(Boolean).join(" ").trim();
        const normalizedTitle = normalizeImportHeader(title);
        if (amount !== null && amount !== 0 && !isBalanceSummaryText(title)) {
          const date = parseStatementDate(dates[0]);
          if (date) transactions.push(createImportedTransaction(title || "Banka işlemi", Math.abs(amount), detectCurrency(`${filename} ${line} ${source.slice(0, 2200)}`, "EUR"), date, inferStatementType(amount, line, title)));
        }
        dates = []; titleParts = [];
      }
      continue;
    }
    const amounts = [...line.matchAll(amountPattern)];
    if (amounts.length === 1 && dates.length) {
      const amount = parseLocalizedMoney(amounts[0][0]);
      const title = titleParts.join(" ").replace(/\s+/g, " ").trim();
      const normalizedTitle = normalizeImportHeader(title);
      if (amount !== null && amount !== 0 && !isBalanceSummaryText(title)) {
        const date = parseStatementDate(dates[0]);
        if (date) transactions.push(createImportedTransaction(title || "Banka işlemi", Math.abs(amount), detectCurrency(`${filename} ${line} ${source.slice(0, 2200)}`, "EUR"), date, inferStatementType(amount, line, titleParts.join(" "))));
      }
      dates = []; titleParts = [];
      continue;
    }
    if (dates.length && !/^(buchungstag|buchungsdatum|wertstellung|valutadatum|betrag|buchungstext|verwendungszweck)\b/.test(normalized)) {
      const cleaned = line.replace(/\s+/g, " ").trim();
      if (cleaned && !/^[0-9*xX -]+$/.test(cleaned)) titleParts.push(cleaned);
    }
  }
  if (!transactions.length) return null;
  return { ok: true, doc_id: crypto.randomUUID(), filename, detected_language: detectTextLanguage(source), detected_currency: detectCurrency(`${filename} ${source}`, "EUR"), raw_text: source, transactions, warning: "" };
}
function parseBankStatementPdfDocument(documentData, filename = "") {
  const transactions = [];
  let foundTable = false;
  const moneyPattern = /(?<![\d.,])[-+]?(?:\d{1,3}(?:[ .\u00a0,]\d{3})+|\d+)[,.]\d{2}(?![\d.,])/g;

  for (const lines of documentData.pages) {
    const header = lines.find((line) => {
      const normalized = normalizeImportHeader(line.text);
      const hasDate = /(tarih|datum|buchungstag|buchungsdatum|wertstellung|valuta|date|posting date)/.test(normalized);
      const hasDescription = /(aciklama|buchungstext|verwendungszweck|beschreibung|umsatztext|description|details|purpose|payee|merchant)/.test(normalized);
      const hasAmount = /(islem tutari|betrag|umsatz|amount)/.test(normalized);
      const hasDebitCredit = /(soll|haben|debit|credit|belastung|gutschrift|borc|alacak|abgang|zugang)/.test(normalized);
      return hasDate && hasDescription && (hasAmount || hasDebitCredit);
    });
    if (!header) continue;

    const dateX = phraseCenter(header.items, "tarih") ?? phraseCenter(header.items, "buchungstag") ?? phraseCenter(header.items, "buchungsdatum") ?? phraseCenter(header.items, "datum") ?? phraseCenter(header.items, "wertstellung") ?? phraseCenter(header.items, "valutadatum") ?? phraseCenter(header.items, "date");
    const valueDateX = phraseCenter(header.items, "valor tarihi") ?? phraseCenter(header.items, "wertstellung") ?? phraseCenter(header.items, "valutadatum");
    const descriptionX = phraseCenter(header.items, "aciklama") ?? phraseCenter(header.items, "buchungstext") ?? phraseCenter(header.items, "verwendungszweck") ?? phraseCenter(header.items, "beschreibung") ?? phraseCenter(header.items, "umsatztext") ?? phraseCenter(header.items, "description") ?? phraseCenter(header.items, "details") ?? phraseCenter(header.items, "purpose") ?? phraseCenter(header.items, "payee") ?? phraseCenter(header.items, "merchant");
    const channelX = phraseCenter(header.items, "kanal") ?? phraseCenter(header.items, "channel") ?? phraseCenter(header.items, "branch") ?? phraseCenter(header.items, "filiale");
    const transactionTypeX = phraseCenter(header.items, "islem tipi") ?? phraseCenter(header.items, "transaction type") ?? phraseCenter(header.items, "buchungsart") ?? phraseCenter(header.items, "umsatzart");
    const amountX = phraseCenter(header.items, "islem tutari") ?? phraseCenter(header.items, "betrag") ?? phraseCenter(header.items, "umsatz") ?? phraseCenter(header.items, "amount");
    const debitX = phraseCenter(header.items, "soll") ?? phraseCenter(header.items, "debit") ?? phraseCenter(header.items, "belastung") ?? phraseCenter(header.items, "borc") ?? phraseCenter(header.items, "abgang");
    const creditX = phraseCenter(header.items, "haben") ?? phraseCenter(header.items, "credit") ?? phraseCenter(header.items, "gutschrift") ?? phraseCenter(header.items, "alacak") ?? phraseCenter(header.items, "zugang");
    const balanceX = phraseCenter(header.items, "guncel bakiye") ?? phraseCenter(header.items, "bakiye") ?? phraseCenter(header.items, "saldo nach buchung") ?? phraseCenter(header.items, "kontostand") ?? phraseCenter(header.items, "balance") ?? phraseCenter(header.items, "saldo");
    if (dateX === null || descriptionX === null || (amountX === null && debitX === null && creditX === null)) continue;
    foundTable = true;

    const dateLimit = valueDateX !== null ? (dateX + valueDateX) / 2 : (dateX + descriptionX) / 2;
    const columnCenters = [...new Set([dateX, valueDateX, channelX, descriptionX, amountX, debitX, creditX, balanceX, transactionTypeX].filter((x) => x !== null))].sort((a, b) => a - b);
    const columnBounds = (center) => {
      const index = columnCenters.indexOf(center);
      return [
        index > 0 ? (columnCenters[index - 1] + center) / 2 : -Infinity,
        index >= 0 && index < columnCenters.length - 1 ? (center + columnCenters[index + 1]) / 2 : Infinity
      ];
    };
    const getColumnText = (line, center) => {
      if (center === null) return "";
      const [left, right] = columnBounds(center);
      return line.items.filter((item) => item.x + item.width / 2 >= left && item.x + item.width / 2 < right).map((item) => item.value).join(" ");
    };

    for (const line of lines) {
      const dateItem = line.items.find((item) => item.x < dateLimit && /\b\d{1,2}[./-]\d{1,2}[./-]20\d{2}\b/.test(item.value));
      if (!dateItem) continue;
      const date = parseStatementDate(dateItem.value);
      if (!date) continue;

      let amount = null, amountText = "", columnType = "";
      for (const [center, type] of [[debitX, "expense"], [creditX, "income"]]) {
        const text = getColumnText(line, center);
        const match = [...text.matchAll(moneyPattern)];
        if (match.length !== 1) continue;
        const value = parseLocalizedMoney(match[0][0]);
        if (value !== null && value !== 0) { amount = value; amountText = text; columnType = type; break; }
      }
      if (amount === null && amountX !== null) {
        const text = getColumnText(line, amountX);
        const match = [...text.matchAll(moneyPattern)];
        if (match.length === 1) { amount = parseLocalizedMoney(match[0][0]); amountText = text; }
      }
      if (amount === null || amount === 0) continue;

      const [descriptionLeft, descriptionRight] = columnBounds(descriptionX);
      const title = line.items
        .filter((item) => item.x + item.width / 2 >= descriptionLeft && item.x + item.width / 2 < descriptionRight)
        .map((item) => item.value).join(" ").replace(/\s+/g, " ").trim();
      if (!title || isBalanceSummaryText(title)) continue;

      const type = inferStatementType(amount, amountText, title, columnType);
      transactions.push(createImportedTransaction(title, Math.abs(amount), detectCurrency(amountText, detectCurrency(documentData.text || "", "EUR")), date, type));
    }
  }

  if (!foundTable || !transactions.length) {
    const sourceText = documentData.text || "";
    const textFallback = parseBankStatementTextBlocks(sourceText, filename) || parseStatementPdfText(sourceText, filename);
    if (textFallback) return textFallback;
  }
  const rawText = documentData.text || "";
  return { ok: true, doc_id: crypto.randomUUID(), filename, detected_language: detectTextLanguage(rawText), detected_currency: detectCurrency(rawText, "EUR"), raw_text: rawText, transactions, warning: transactions.length ? "" : importWarning("noRows") };
}

function parseReceiptTextClientFallback(rawText, filename = "") {
  const text = String(rawText || "");
  const low = text.toLowerCase();
  const lang = detectTextLanguage(text);
  const currency = detectCurrency(text);
  const statement = parseStatementPdfText(text, filename);
  if (statement) return statement;

  let txDate = state.todayStr;
  const mDot = text.match(/\b([0-3]?\d)\.([0-1]?\d)\.(20\d{2})\b/);
  const mIso = text.match(/\b(20\d{2})-(0[1-9]|1[0-2])-([0-3]\d)\b/);
  if (mIso) txDate = mIso[0];
  else if (mDot) txDate = `${mDot[3]}-${mDot[2].padStart(2, "0")}-${mDot[1].padStart(2, "0")}`;

  const moneyPattern = /(?<![\d.,])[-+]?(?:\d{1,3}(?:[ .\u00a0,]\d{3})+|\d+)[,.]\d{2}(?![\d.,])/g;
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const labeled = [];
  for (const line of lines) {
    if (/subtotal|ara toplam|zwischenbetrag/i.test(line)) continue;
    if (!/(total|toplam|tutar|betrag|summe|amount paid|endbetrag|gesamtbetrag)/i.test(line)) continue;
    const values = [...line.matchAll(moneyPattern)];
    if (values.length === 1) {
      const label = normalizeImportHeader(line);
      const rank = /(total amount paid|amount paid|endbetrag|gesamtbetrag|toplam)/.test(label) ? 3 : 1;
      labeled.push({ amount: parseLocalizedMoney(values[0][0]), rank });
    }
  }

  let amount = null;
  if (labeled.length) {
    const highest = Math.max(...labeled.map((item) => item.rank));
    const top = labeled.filter((item) => item.rank === highest);
    if (top.length === 1) amount = top[0].amount;
  } else {
    const allValues = [...text.matchAll(moneyPattern)];
    if (allValues.length === 1) amount = parseLocalizedMoney(allValues[0][0]);
  }

  if (amount === null || amount === 0) {
    return {
      ok: true, doc_id: crypto.randomUUID(), filename,
      detected_language: lang, detected_currency: currency,
      raw_text: text, transactions: [], warning: importWarning("noRows")
    };
  }

  const title = lines[0] ? lines[0].slice(0, 75) : (filename || "Dekont");
  const isIncome = /(gehalt|gutschrift|salary|payroll|maaş|maas|salary|income)/.test(low);
  const category = inferImportedCategory(`${title} ${low}`, isIncome ? "income" : "expense");
  return {
    ok: true, doc_id: crypto.randomUUID(),
    detected_language: lang, detected_currency: currency,
    raw_text: text,
    transactions: [createImportedTransaction(title, amount, currency, txDate, isIncome ? "income" : "expense")],
    warning: ""
  };
}

function buildLocalSampleTransactions() {
  const now = new Date();
  const yr = now.getFullYear(), mo = now.getMonth() + 1;
  const prevYr = mo > 1 ? yr : yr - 1, prevMo = mo > 1 ? mo - 1 : 12;
  const ymCurr = `${yr}-${String(mo).padStart(2, "0")}`;
  const ymPrev = `${prevYr}-${String(prevMo).padStart(2, "0")}`;
  const pad = (n) => String(Math.max(1, Math.min(28, n))).padStart(2, "0");
  const d = now.getDate();

  return [
    { id: crypto.randomUUID(), title: "Aylık Net Maaş", amount: 65000, currency: "TRY", type: "income", category: "salary", recurrence: "fixed", priority: "essential", status: "paid", date: `${ymPrev}-01` },
    { id: crypto.randomUUID(), title: "Ev Kirası", amount: 22000, currency: "TRY", type: "expense", category: "housing", recurrence: "fixed", priority: "essential", status: "paid", date: `${ymPrev}-02` },
    { id: crypto.randomUUID(), title: "Market Alışverişleri", amount: 9800, currency: "TRY", type: "expense", category: "groceries", recurrence: "variable", priority: "essential", status: "paid", date: `${ymPrev}-14` },

    { id: crypto.randomUUID(), title: "Aylık Net Maaş", amount: 65000, currency: "TRY", type: "income", category: "salary", recurrence: "fixed", priority: "essential", status: "paid", date: `${ymCurr}-01` },
    { id: crypto.randomUUID(), title: "Freelance Projekt (DE)", amount: 220, currency: "EUR", type: "income", category: "side_income", recurrence: "variable", priority: "essential", status: "paid", date: `${ymCurr}-${pad(Math.min(d, 5))}` },
    { id: crypto.randomUUID(), title: "Ev Kirası", amount: 22000, currency: "TRY", type: "expense", category: "housing", recurrence: "fixed", priority: "essential", status: "paid", date: `${ymCurr}-02` },
    { id: crypto.randomUUID(), title: "Haftalık Market", amount: 2650, currency: "TRY", type: "expense", category: "groceries", recurrence: "variable", priority: "essential", status: "paid", date: `${ymCurr}-${pad(Math.min(d, 4))}` },
    { id: crypto.randomUUID(), title: "Restoran & Kahve", amount: 1350, currency: "TRY", type: "expense", category: "dining", recurrence: "variable", priority: "discretionary", status: "paid", date: `${ymCurr}-${pad(Math.min(d, 8))}` },
    { id: crypto.randomUUID(), title: "Kredi Taksiti", amount: 5500, currency: "TRY", type: "expense", category: "debt", recurrence: "fixed", priority: "essential", status: "pending", date: `${ymCurr}-18` },
    { id: crypto.randomUUID(), title: "Elektrik, Doğalgaz & İnternet", amount: 3900, currency: "TRY", type: "expense", category: "bills", recurrence: "fixed", priority: "essential", status: "pending", date: `${ymCurr}-20` },
    { id: crypto.randomUUID(), title: "Cloud & AI Subscription", amount: 20, currency: "USD", type: "expense", category: "subscriptions", recurrence: "fixed", priority: "discretionary", status: "pending", date: `${ymCurr}-26` }
  ];
}


const FX_CACHE_KEY = "finansasistani_fx_cache_v1";
const FX_CACHE_TTL_MS = 15 * 60 * 1000;

async function syncLiveExchangeRates(force = false) {
  const now = Date.now();
  let cached = null;
  try {
    cached = JSON.parse(localStorage.getItem(FX_CACHE_KEY) || "null");
  } catch (_) {}

  if (cached && cached.ratesToTry && Number(cached.ratesToTry.EUR) > 0 && Number(cached.ratesToTry.USD) > 0) {
    state.ratesToTry = { TRY: 1, EUR: Number(cached.ratesToTry.EUR), USD: Number(cached.ratesToTry.USD) };
    state.fxRateInfo = cached;
    state.fxRateUnavailable = false;
  }

  if (!force && cached && now - Number(cached.checkedAt || 0) < FX_CACHE_TTL_MS) return true;

  let timeoutId;
  try {
    const controller = new AbortController();
    timeoutId = setTimeout(() => controller.abort(), 9000);
    const response = await fetch(
      "https://api.frankfurter.dev/v2/providers/ecb/rates?base=EUR&quotes=TRY,USD",
      { signal: controller.signal, cache: "no-store" }
    );
    if (!response.ok) throw new Error("FX service returned " + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Unexpected FX response");

    const eurTryRow = rows.find((row) => row.base === "EUR" && row.quote === "TRY");
    const eurUsdRow = rows.find((row) => row.base === "EUR" && row.quote === "USD");
    const eurTry = Number(eurTryRow && eurTryRow.rate);
    const eurUsd = Number(eurUsdRow && eurUsdRow.rate);
    if (!Number.isFinite(eurTry) || eurTry <= 0 || !Number.isFinite(eurUsd) || eurUsd <= 0) {
      throw new Error("Required currencies are missing");
    }

    const record = {
      ratesToTry: { TRY: 1, EUR: Number(eurTry.toFixed(6)), USD: Number((eurTry / eurUsd).toFixed(6)) },
      rateDate: eurTryRow.date,
      checkedAt: now,
      source: "ECB via Frankfurter"
    };
    state.ratesToTry = record.ratesToTry;
    state.fxRateInfo = record;
    state.fxRateUnavailable = false;
    localStorage.setItem(FX_CACHE_KEY, JSON.stringify(record));
    localStorage.setItem("fx_last_sync_ts", String(now));

    if (state.useApi) {
      try {
        await fetch("/api/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rates_to_try: state.ratesToTry })
        });
      } catch (_) {}
    } else {
      saveLocalStore();
    }
    return true;
  } catch (_) {
    state.fxRateUnavailable = true;
    return false;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}
/* --- Veri Yükleme & Kaydetme --- */
async function loadState() {
  await syncLiveExchangeRates();
  if (state.useApi) {
    try {
      const res = await fetch(`/api/bootstrap?year=${state.year}&month=${state.month}&base_currency=${state.baseCurrency}`);
      if (!res.ok) throw new Error("API offline");
      const data = await res.json();
      const goalZeroMigrationKey = "kisisel_finans_goal_zero_v1";
      if (!localStorage.getItem(goalZeroMigrationKey)) {
        data.monthly_savings_goal = 0;
        try {
          const goalRes = await fetch("/api/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ monthly_savings_goal: 0 })
          });
          if (goalRes.ok) localStorage.setItem(goalZeroMigrationKey, "1");
        } catch (_) {}
      }
      state.transactions = data.transactions || [];
      state.documents = data.documents || [];
      state.monthlySavingsGoal = Number(data.monthly_savings_goal || 0);
      state.baseCurrency = data.base_currency || state.baseCurrency;
      if (!state.fxRateInfo) state.ratesToTry = { ...state.ratesToTry, ...(data.rates_to_try || {}) };
      state.todayStr = data.today || state.todayStr;
      state.analysis = data.analysis;
      renderAll();
      return;
    } catch (_) {
      state.useApi = false;
    }
  }

  let stored = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "null");
  if (!stored) {
    stored = {
      transactions: [],
      monthlySavingsGoal: 0,
      ratesToTry: state.ratesToTry,
      localDocs: {}
    };
  }
  const goalZeroMigrationKey = "kisisel_finans_goal_zero_v1";
  if (!localStorage.getItem(goalZeroMigrationKey)) {
    stored.monthlySavingsGoal = 0;
    localStorage.setItem(goalZeroMigrationKey, "1");
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(stored));
  } else if (!localStorage.getItem(LOCAL_STORAGE_KEY)) {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(stored));
  }
  state.transactions = stored.transactions || [];
  state.monthlySavingsGoal = Number(stored.monthlySavingsGoal || 0);
  if (!state.fxRateInfo) state.ratesToTry = { ...state.ratesToTry, ...(stored.ratesToTry || {}) };
  state.localDocs = stored.localDocs || {};
  state.documents = Object.entries(state.localDocs).map(([id, d]) => ({
    id,
    filename: d.filename || "Receipt",
    detected_language: d.detected_language || "tr",
    created_at: d.created_at || state.todayStr
  }));
  state.analysis = analyzeMonthLocal(
    state.transactions, state.year, state.month,
    state.todayStr, state.monthlySavingsGoal, state.baseCurrency, state.ratesToTry
  );
  renderAll();
}

function saveLocalStore() {
  localStorage.setItem(
    LOCAL_STORAGE_KEY,
    JSON.stringify({
      transactions: state.transactions,
      monthlySavingsGoal: state.monthlySavingsGoal,
      ratesToTry: state.ratesToTry,
      localDocs: state.localDocs
    })
  );
}

/* --- Tema & Dil Uygulama --- */
function applyTheme() {
  document.documentElement.setAttribute("data-theme", state.theme);
  const tr = t();
  document.getElementById("toggleThemeBtn").textContent =
    state.theme === "light" ? tr.themeDark : tr.themeLight;
}

function renderQuickEntryPresets() {
  const box = document.getElementById("quickEntryList");
  if (!box) return;
  const presets = QUICK_ENTRY_PRESETS[state.lang] || QUICK_ENTRY_PRESETS.tr;
  box.innerHTML = presets.map((item) =>
    "<button type=\"button\" class=\"quick-entry-btn\" data-quick-entry" +
    " data-type=\"" + item.type + "\" data-category=\"" + item.category + "\"" +
    " data-title=\"" + escapeHtml(item.title) + "\" data-recurrence=\"" + item.recurrence + "\"" +
    " data-priority=\"" + item.priority + "\">" + item.label + "</button>"
  ).join("");
}

function applyStaticTranslations() {
  const tr = t();
  document.documentElement.lang = state.lang;
  applyTheme();

  document.querySelectorAll("[data-lang]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-lang") === state.lang);
  });
  document.querySelectorAll("[data-curr]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-curr") === state.baseCurrency);
  });

  document.getElementById("brandCurrencyIcon").textContent = CURRENCY_SYMBOLS[state.baseCurrency] || "₺";
  document.getElementById("goalCurrSymbol").textContent = CURRENCY_SYMBOLS[state.baseCurrency] || "₺";

  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el && val !== undefined) el.textContent = val;
  };

  setTxt("uiAppTitle", tr.appTitle);
  setTxt("uiAppSubtitle", tr.appSubtitle);
  setTxt("installPwaBtn", tr.installAppBtn);
  setTxt("uiNavAll", tr.navAll);
  setTxt("uiNavOverview", tr.navOverview);
  setTxt("uiNavReceipts", tr.navReceipts);
  setTxt("uiNavTransactions", tr.navTransactions);
  setTxt("uiNavGuide", tr.navGuide);
  setTxt("uiGuidePeekTitle", tr.guidePeekTitle);
  setTxt("uiGuidePeekText", tr.guidePeekText);
  setTxt("uiGuidePeekBtn", tr.guidePeekBtn);
  setTxt("uiQuickEntryLabel", tr.quickEntryLabel);
  setTxt("uiArchiveTitle", tr.archiveTitle);
  setTxt("uiFooterPrivacy", tr.footerPrivacy);
  setTxt("uiGuideTitle", tr.guideTitle);
  setTxt("uiGuideStep1Title", tr.guideStep1Title);
  setTxt("uiGuideStep1Desc", tr.guideStep1Desc);
  setTxt("uiGuideStep2Title", tr.guideStep2Title);
  setTxt("uiGuideStep2Desc", tr.guideStep2Desc);
  setTxt("uiGuideStep3Title", tr.guideStep3Title);
  setTxt("uiGuideStep3Desc", tr.guideStep3Desc);
  setTxt("toggleRatesBtn", tr.ratesBtn);
  setTxt("uiRatesTitle", tr.ratesTitle);
  setTxt("saveRatesBtn", tr.saveBtn);
  setTxt("saveGoalBtn", tr.saveBtn);
  setTxt("exportCsvBtn", tr.csvBtn);
  setTxt("resetSampleBtn", tr.sampleBtn);
  setTxt("clearAllBtn", tr.clearBtn);
  setTxt("storageBadge", state.useApi ? tr.storageSqlite : tr.storageLocal);
  setTxt("uiAssistantBadge", tr.assistantBadge);

  // Dekont yükleme alanı
  setTxt("uiDocSectionTitle", tr.docSectionTitle);
  setTxt("uiDocSectionSub", tr.docSectionSub);
  setTxt("tabUploadFileBtn", tr.tabUploadFile);
  setTxt("tabPasteTextBtn", tr.tabPasteText);
  setTxt("uiDropzoneTitle", tr.dropzoneTitle);
  setTxt("uiDropzoneHint", tr.dropzoneHint);
  setTxt("uiPdfImportAdvice", tr.pdfImportAdvice);
  setTxt("selectFileBtn", tr.selectFileBtn);
  setTxt("sampleDeReceiptBtn", tr.sampleDeBtn);
  setTxt("sampleEnReceiptBtn", tr.sampleEnBtn);
  document.getElementById("pasteReceiptTextarea").placeholder = tr.pastePlaceholder;
  setTxt("analyzePastedTextBtn", tr.analyzeTextBtn);
  setTxt("uiAnalyzingMsg", tr.analyzingMsg);
  setTxt("uiParsedPreviewTitle", tr.parsedPreviewTitle);
  setTxt("uiRawReadableTextTitle", tr.rawReadableTextTitle);
  setTxt("confirmImportTxsBtn", tr.confirmImportBtn);
  setTxt("importFeedback", "");
  setTxt("closeParsedPreviewBtn", tr.cancelImportBtn);
  setTxt("uiModalReceiptTitle", tr.modalReceiptTitle);

  // Kart 1 & 2 & 3
  setTxt("uiRawTag", tr.rawTag);
  setTxt("uiRawTitle", tr.rawTitle);
  setTxt("uiRawCaption", tr.rawCaption);
  setTxt("uiFTotalIncome", tr.fTotalIncome);
  setTxt("uiFPaidExpenses", tr.fPaidExpenses);
  setTxt("uiFPendingFixed", tr.fPendingFixed);
  setTxt("uiFRawRemaining", tr.fRawRemaining);
  setTxt("uiCurrentCashLabel", tr.currentCashLabel);
  setTxt("uiDailySafeLimitLabel", tr.dailySafeLimitLabel);

  setTxt("uiForecastTag", tr.forecastTag);
  setTxt("uiForecastTitle", tr.forecastTitle);
  setTxt("uiFFixedTotal", tr.fFixedTotal);
  setTxt("uiFVariablePaid", tr.fVariablePaid);
  setTxt("uiFProjectedVariable", tr.fProjectedVariable);
  setTxt("uiFEstimatedEndRemaining", tr.fEstimatedEndRemaining);
  setTxt("uiDailyBurnRateLabel", tr.dailyBurnRateLabel);
  setTxt("uiEstSavingsRateLabel", tr.estSavingsRateLabel);

  setTxt("uiStructureTag", tr.structureTag);
  setTxt("uiStructureTitle", tr.structureTitle);
  setTxt("uiCommittedRatioTitle", tr.committedRatioTitle);
  setTxt("uiPrioritySplitTitle", tr.prioritySplitTitle);
  setTxt("uiEssentialShort", tr.essentialShort);
  setTxt("uiDiscretionaryShort", tr.discretionaryShort);
  setTxt("uiRecurrenceSplitTitle", tr.recurrenceSplitTitle);
  setTxt("uiFixedShort", tr.fixedShort);
  setTxt("uiVariableShort", tr.variableShort);
  setTxt("uiSavingsGoalLabel", tr.savingsGoalLabel);
  setTxt("uiSimTitle", tr.simTitle);

  setTxt("uiCatSectionTitle", tr.catSectionTitle);
  setTxt("uiCatSectionSub", tr.catSectionSub);
  setTxt("uiDonutTotalLabel", tr.donutTotalLabel);
  setTxt("uiDailySectionTitle", tr.dailySectionTitle);
  setTxt("uiDailySectionSub", tr.dailySectionSub);

  // Form & Tablo
  setTxt("formHeading", state.editingId ? tr.formEditHeading : tr.formAddHeading);
  setTxt("uiFormSub", tr.formSub);
  setTxt("typeExpenseBtn", tr.btnExpense);
  setTxt("typeIncomeBtn", tr.btnIncome);
  setTxt("uiLblTitle", tr.lblTitle);
  document.getElementById("txTitle").placeholder = tr.phTitle;
  setTxt("uiLblAmount", tr.lblAmount);
  setTxt("uiLblCurrency", tr.lblCurrency);
  setTxt("uiLblDate", tr.lblDate);
  setTxt("uiLblCategory", tr.lblCategory);
  setTxt("uiLblRecurrence", tr.lblRecurrence);
  setTxt("uiOptVariable", tr.optVariable);
  setTxt("uiOptFixed", tr.optFixed);
  setTxt("uiLblPriority", tr.lblPriority);
  setTxt("uiOptEssential", tr.optEssential);
  setTxt("uiOptDiscretionary", tr.optDiscretionary);
  setTxt("uiLblStatus", tr.lblStatus);
  setTxt("uiOptPaid", tr.optPaid);
  setTxt("uiOptPending", tr.optPending);
  setTxt("submitTxBtn", state.editingId ? tr.submitEditBtn : tr.submitAddBtn);
  setTxt("cancelEditBtn", tr.cancelEditBtn);

  setTxt("uiTableHeading", tr.tableHeading);
  document.getElementById("searchFilter").placeholder = tr.searchPh;
  setTxt("uiFilterAll", tr.filterAll);
  setTxt("uiFilterExpense", tr.filterExpense);
  setTxt("uiFilterIncome", tr.filterIncome);
  setTxt("uiFilterPending", tr.filterPending);
  setTxt("uiFilterFixed", tr.filterFixed);
  setTxt("uiThDate", tr.thDate);
  setTxt("uiThDesc", tr.thDesc);
  setTxt("uiThStruct", tr.thStruct);
  setTxt("uiThStatus", tr.thStatus);
  setTxt("uiThAmount", tr.thAmount);
  setTxt("uiThActions", tr.thActions);

  const prevSelectedCat = document.getElementById("txCategory").value;
  populateCategoryOptions(state.formType, prevSelectedCat);
  renderQuickEntryPresets();
}

function renderFxRateStatus() {
  const el = document.getElementById("fxRateStatus");
  if (!el) return;
  const labels = {
    tr: { live: "Canlı ECB referans kuru •", stale: "Canlı kura ulaşılamadı; kayıtlı kur kullanılıyor •", none: "Canlı kura ulaşılamadı; kayıtlı ayarlar kullanılıyor.", checked: "Son kontrol", rateDate: "Kur tarihi", disclaimer: "Gösterge kurudur; banka/kart kuru ve komisyonu farklı olabilir.", refresh: "Şimdi güncelle" },
    de: { live: "Aktueller EZB-Referenzkurs •", stale: "EZB nicht erreichbar; gespeicherter Kurs •", none: "Live-Kurs nicht erreichbar; gespeicherte Einstellungen werden verwendet.", checked: "Zuletzt geprüft", rateDate: "Kursdatum", disclaimer: "Referenzkurs; Bank- und Kartenkurse sowie Gebühren können abweichen.", refresh: "Jetzt aktualisieren" },
    en: { live: "Live ECB reference rate •", stale: "ECB unavailable; using saved rate •", none: "Live rate unavailable; saved settings are in use.", checked: "Last checked", rateDate: "Rate date", disclaimer: "Reference rate only; bank/card rates and fees may differ.", refresh: "Refresh now" }
  };
  const words = labels[state.lang] || labels.tr;
  const button = document.getElementById("refreshRatesBtn");
  if (button && !button.disabled) button.textContent = words.refresh;
  const info = state.fxRateInfo;
  if (!info) {
    el.textContent = words.none;
    return;
  }
  const date = info.rateDate || "—";
  const checkedAt = Number(info.checkedAt || 0);
  const checked = checkedAt ? new Intl.DateTimeFormat(t().locale || "tr-TR", { dateStyle: "short", timeStyle: "short" }).format(new Date(checkedAt)) : "—";
  const status = state.fxRateUnavailable ? words.stale : words.live;
  el.textContent = `${status} ${words.rateDate}: ${date} • ${words.checked}: ${checked}. ${words.disclaimer}`;
}

/* --- Render Fonksiyonları --- */
function renderAll() {
  applyStaticTranslations();
  const a = state.analysis;
  const tr = t();
  if (!a) return;

  document.getElementById("rateEurInput").value = state.ratesToTry.EUR;
  document.getElementById("rateUsdInput").value = state.ratesToTry.USD;
  renderFxRateStatus();

  document.getElementById("currentPeriodLabel").textContent =
    `${tr.months[state.month - 1]} ${state.year}`;

  // Orijinal Döviz Şeridi
  const strip = document.getElementById("nativeCurrencyStrip");
  const byC = a.by_original_currency || {};
  const chips = ["TRY", "EUR", "USD"]
    .filter((c) => byC[c] && (byC[c].income > 0 || byC[c].expense > 0))
    .map((c) => `<span class="curr-chip">${c}: <span class="text-emerald">+${formatMoney(byC[c].income, c)}</span> / <span class="text-rose">−${formatMoney(byC[c].expense, c)}</span></span>`);
  strip.innerHTML = chips.length
    ? `<strong>${tr.currencyStripTitle}</strong> ${chips.join(" ")}`
    : `<span>${tr.currencyStripTitle} —</span>`;

  // KART 1: KALAN HAM PARA
  const rawVal = a.raw_remaining.raw_remaining_money;
  const rawEl = document.getElementById("rawRemainingValue");
  rawEl.textContent = formatMoney(rawVal);
  rawEl.className = `hero-value ${rawVal >= 0 ? "text-emerald" : "text-rose"}`;

  const pillEl = document.getElementById("remainingDaysPill");
  if (a.is_past_month) pillEl.textContent = tr.periodClosed;
  else if (a.is_current_month) pillEl.textContent = tr.remainingDaysFmt(a.remaining_days, a.elapsed_days, a.total_days);
  else pillEl.textContent = tr.plannedMonthFmt(a.total_days);

  document.getElementById("fTotalIncome").textContent = formatMoney(a.income.total);
  document.getElementById("fPaidExpenses").textContent = formatMoney(a.expenses.paid);
  document.getElementById("fPendingFixed").textContent = formatMoney(a.expenses.pending_fixed);
  document.getElementById("fRawRemaining").textContent = formatMoney(rawVal);
  document.getElementById("currentCashValue").textContent = formatMoney(a.raw_remaining.current_cash_balance);
  document.getElementById("dailySafeLimitValue").textContent =
    a.is_past_month ? tr.periodClosed : `${formatMoney(a.raw_remaining.daily_safe_spend_limit, state.baseCurrency, 0)} ${tr.perDay}`;

  // KART 2: AYLIK TAHMİNİ GİDER
  const estExp = a.forecast.estimated_monthly_expense;
  const estEndRem = a.forecast.estimated_end_of_month_remaining;
  document.getElementById("estimatedMonthlyExpenseValue").textContent = formatMoney(estExp);
  document.getElementById("fFixedTotal").textContent = formatMoney(a.expenses.fixed_total);
  document.getElementById("fVariablePaid").textContent = formatMoney(a.expenses.variable_paid);
  document.getElementById("fProjectedVariable").textContent = formatMoney(a.forecast.projected_variable_expense);

  const endRemEl = document.getElementById("fEstimatedEndRemaining");
  endRemEl.textContent = formatMoney(estEndRem);
  endRemEl.className = estEndRem >= 0 ? "text-emerald" : "text-rose";

  document.getElementById("dailyBurnRateValue").textContent =
    `${formatMoney(a.forecast.daily_variable_burn_rate, state.baseCurrency, 0)} ${tr.perDay}`;

  const estSavRate = a.income.total > 0 ? ((estEndRem / a.income.total) * 100).toFixed(1) : "0.0";
  const savRateEl = document.getElementById("estimatedSavingsRateValue");
  savRateEl.textContent = `${estSavRate}%`;
  savRateEl.className = `sub-val ${Number(estSavRate) >= 15 ? "text-emerald" : Number(estSavRate) >= 0 ? "text-amber" : "text-rose"}`;

  document.getElementById("momChangePill").textContent = tr.momChangeFmt(a.forecast.mom_change_pct);
  document.getElementById("forecastMethodCaption").textContent =
    tr.forecastMethods[a.forecast.estimation_method] || "";

  // KART 3: HARCAMA YAPISI & HEDEF
  const committedRatio = a.income.total > 0
    ? Math.min(100, (a.expenses.committed_total / a.income.total) * 100)
    : 0;
  document.getElementById("committedRatioLabel").textContent = `${committedRatio.toFixed(1)}%`;
  const cBar = document.getElementById("committedRatioBar");
  cBar.style.width = `${committedRatio}%`;
  cBar.className = `progress-fill ${committedRatio > 85 ? "fill-rose" : "fill-indigo"}`;

  const totalExp = a.expenses.committed_total || 0;
  const essPct = totalExp > 0 ? (a.expenses.essential / totalExp) * 100 : 50;
  const discPct = totalExp > 0 ? (a.expenses.discretionary / totalExp) * 100 : 50;
  document.getElementById("prioritySplitLabel").textContent =
    totalExp > 0 ? `${essPct.toFixed(0)}% / ${discPct.toFixed(0)}%` : "0% / 0%";
  document.getElementById("essentialBar").style.width = `${essPct}%`;
  document.getElementById("discretionaryBar").style.width = `${discPct}%`;
  document.getElementById("essentialAmtLabel").textContent = formatMoney(a.expenses.essential, state.baseCurrency, 0);
  document.getElementById("discretionaryAmtLabel").textContent = formatMoney(a.expenses.discretionary, state.baseCurrency, 0);

  const fixPct = totalExp > 0 ? (a.expenses.fixed_total / totalExp) * 100 : 50;
  const varPct = totalExp > 0 ? Math.max(0, 100 - fixPct) : 50;
  document.getElementById("recurrenceSplitLabel").textContent =
    totalExp > 0 ? `${fixPct.toFixed(0)}% / ${varPct.toFixed(0)}%` : "0% / 0%";
  document.getElementById("fixedBar").style.width = `${fixPct}%`;
  document.getElementById("variableBar").style.width = `${varPct}%`;
  document.getElementById("fixedAmtLabel").textContent = formatMoney(a.expenses.fixed_total, state.baseCurrency, 0);
  document.getElementById("variableAmtLabel").textContent = formatMoney(totalExp - a.expenses.fixed_total, state.baseCurrency, 0);

  document.getElementById("savingsGoalInput").value = state.monthlySavingsGoal;
  const afterGoal = a.raw_remaining.free_after_savings_goal;
  document.getElementById("goalStatusText").innerHTML = afterGoal >= 0
    ? tr.goalSurplusFmt(formatMoney(afterGoal))
    : tr.goalDeficitFmt(formatMoney(Math.abs(afterGoal)));

  updateSimulator();
  renderAssistantBanner(a);
  renderCategoryAnalysis(a);
  renderDailyBarChart(a);
  renderTransactionsTable();
  renderDocArchive();
  applyActiveView();
  if (state.pendingParsedDoc) renderParsedDocPreview(state.pendingParsedDoc);
}

function applyActiveView() {
  const v = state.activeView || "all";
  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-view") === v);
  });

  const show = (id, cond) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("hidden", !cond);
  };

  show("secAssistant", v === "all" || v === "overview");
  show("secReceipts", v === "all" || v === "receipts");
  show("secOverviewHero", v === "all" || v === "overview");
  show("secOverviewCharts", v === "all" || v === "overview");
  show("secTransactions", v === "all" || v === "transactions");
  show("secGuide", v === "guide");
}

function renderDocArchive() {
  const tr = t();
  const listEl = document.getElementById("docArchiveList");
  if (!listEl) return;
  const docs = state.documents || [];
  if (!docs.length) {
    listEl.innerHTML = `<div class="muted-sm">${escapeHtml(tr.archiveEmpty)}</div>`;
    return;
  }
  const flagMap = { de: "🇩🇪 DE", en: "🇬🇧 EN", tr: "🇹🇷 TR" };
  listEl.innerHTML = docs
    .map(
      (d) => `
      <div class="archive-item">
        <div class="archive-info">
          <div class="archive-name" title="${escapeHtml(d.filename)}">${escapeHtml(d.filename)}</div>
          <div class="archive-meta">${flagMap[d.detected_language] || "📄"} • ${escapeHtml(String(d.created_at || "").slice(0, 10))}</div>
        </div>
        <div class="row-actions">
          <button type="button" class="mini-btn" data-archive-open="${escapeHtml(d.id)}">${tr.viewReceiptBtn}</button>
          <button type="button" class="mini-btn mini-btn-del" data-archive-del="${escapeHtml(d.id)}">✕</button>
        </div>
      </div>
    `
    )
    .join("");
}

async function deleteArchivedDoc(docId) {
  if (state.useApi) {
    await fetch(`/api/documents/${encodeURIComponent(docId)}`, { method: "DELETE" });
  } else {
    delete state.localDocs[docId];
    saveLocalStore();
  }
  await loadState();
}

function updateSimulator() {
  const a = state.analysis;
  if (!a) return;
  const tr = t();
  const cutPct = Number(document.getElementById("simSlider").value || 0);
  document.getElementById("simCutBadge").textContent = tr.simCutFmt(cutPct);

  const projVar = a.forecast.projected_variable_expense;
  const savedVar = projVar * (cutPct / 100);
  const newEstTotal = a.expenses.fixed_total + (projVar - savedVar);
  const newEndRem = a.income.total - newEstTotal;

  document.getElementById("simResultText").innerHTML = cutPct === 0
    ? tr.simZeroFmt(formatMoney(a.forecast.estimated_monthly_expense), formatMoney(a.forecast.estimated_end_of_month_remaining))
    : tr.simActiveFmt(cutPct, formatMoney(newEstTotal), formatMoney(savedVar), formatMoney(newEndRem));
}

function renderAssistantBanner(a) {
  const tr = t();
  const el = document.getElementById("assistantSummaryText");
  if (a.income.total === 0 && a.expenses.committed_total === 0) {
    el.innerHTML = tr.assistantEmpty;
    return;
  }
  const top = a.categories.length > 0 ? a.categories[0] : null;
  el.innerHTML = tr.assistantBuild({
    raw: a.raw_remaining.raw_remaining_money,
    rawFmt: formatMoney(a.raw_remaining.raw_remaining_money),
    rawAbsFmt: formatMoney(Math.abs(a.raw_remaining.raw_remaining_money)),
    pendingFmt: formatMoney(a.expenses.pending_fixed),
    burnFmt: `${formatMoney(a.forecast.daily_variable_burn_rate, state.baseCurrency, 0)} ${tr.perDay}`,
    estFmt: formatMoney(a.forecast.estimated_monthly_expense),
    endRem: a.forecast.estimated_end_of_month_remaining,
    endRemFmt: formatMoney(a.forecast.estimated_end_of_month_remaining),
    endRemAbsFmt: formatMoney(Math.abs(a.forecast.estimated_end_of_month_remaining)),
    safeFmt: `${formatMoney(a.raw_remaining.daily_safe_spend_limit, state.baseCurrency, 0)} ${tr.perDay}`,
    topCat: top ? catLabel(top.category) : null,
    topAmtFmt: top ? formatMoney(top.amount) : "",
    topShare: top ? top.share_of_expenses : 0
  });
}

function renderCategoryAnalysis(a) {
  const tr = t();
  const svg = document.getElementById("categoryDonutSvg");
  const listEl = document.getElementById("categoryListContainer");
  const totalExp = a.expenses.committed_total;
  document.getElementById("donutTotalVal").textContent = formatMoney(totalExp, state.baseCurrency, 0);

  svg.innerHTML = "";
  listEl.innerHTML = "";

  const r = 80, cx = 110, cy = 110;
  const circumference = 2 * Math.PI * r;

  if (!a.categories.length || totalExp <= 0) {
    svg.innerHTML = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--chart-empty)" stroke-width="26" />`;
    listEl.innerHTML = `<div class="empty-state">${tr.noExpenseData}</div>`;
    return;
  }

  let offset = 0;
  a.categories.forEach((cat, idx) => {
    const color = CHART_PALETTE[idx % CHART_PALETTE.length];
    const segLen = (cat.amount / totalExp) * circumference;

    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("cx", String(cx));
    circle.setAttribute("cy", String(cy));
    circle.setAttribute("r", String(r));
    circle.setAttribute("fill", "none");
    circle.setAttribute("stroke", color);
    circle.setAttribute("stroke-width", "26");
    circle.setAttribute("stroke-dasharray", `${Math.max(0, segLen - 2)} ${circumference}`);
    circle.setAttribute("stroke-dashoffset", String(-offset));
    svg.appendChild(circle);
    offset += segLen;

    const item = document.createElement("div");
    item.className = "cat-item";
    item.innerHTML = `
      <div class="cat-item-top">
        <span class="cat-name-wrap">
          <i class="cat-swatch" style="background:${color}"></i>
          ${escapeHtml(catLabel(cat.category))}
        </span>
        <strong>${formatMoney(cat.amount)}</strong>
      </div>
      <div class="cat-item-top cat-meta">
        <span>${tr.expenseShareLabel}: ${cat.share_of_expenses}% • ${tr.incomeShareLabel}: ${cat.share_of_income}%</span>
        <span>${cat.count} ${tr.txCountUnit}</span>
      </div>
      <div class="cat-bar-track">
        <div class="cat-bar-fill" style="width:${Math.min(100, cat.share_of_expenses)}%; background:${color}"></div>
      </div>
    `;
    listEl.appendChild(item);
  });
}

function renderDailyBarChart(a) {
  const tr = t();
  const container = document.getElementById("dailyChartContainer");
  const days = a.daily_expenses || [];
  if (!days.length) {
    container.innerHTML = `<div class="empty-state">${tr.noExpenseData}</div>`;
    return;
  }

  const maxAmt = Math.max(...days.map((d) => d.amount), a.raw_remaining.daily_safe_spend_limit || 100, 100);
  const w = 620, h = 235, padL = 54, padR = 14, padT = 18, padB = 30;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const step = plotW / days.length;
  const barW = Math.max(4, step * 0.62);
  const sym = CURRENCY_SYMBOLS[state.baseCurrency] || "";

  let barsSvg = "";
  for (let i = 0; i <= 3; i++) {
    const val = (maxAmt / 3) * i;
    const y = padT + plotH - (val / maxAmt) * plotH;
    const shortVal = val >= 1000 ? `${(val / 1000).toFixed(1)}k` : Math.round(val);
    barsSvg += `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="var(--chart-grid)" stroke-width="1" />`;
    barsSvg += `<text x="${padL - 6}" y="${y + 4}" fill="var(--text-muted)" font-size="10.5" text-anchor="end">${sym}${shortVal}</text>`;
  }

  const safeLim = a.raw_remaining.daily_safe_spend_limit;
  if (!a.is_past_month && safeLim > 0 && safeLim <= maxAmt) {
    const limY = padT + plotH - (safeLim / maxAmt) * plotH;
    barsSvg += `<line x1="${padL}" y1="${limY}" x2="${w - padR}" y2="${limY}" stroke="var(--emerald-strong)" stroke-dasharray="4 4" stroke-width="1.5" />`;
    barsSvg += `<text x="${w - padR - 4}" y="${limY - 5}" fill="var(--emerald)" font-weight="700" font-size="10.5" text-anchor="end">${tr.safeLimitLine}: ${formatMoney(safeLim, state.baseCurrency, 0)}</text>`;
  }

  days.forEach((d, idx) => {
    const bh = (d.amount / maxAmt) * plotH;
    const x = padL + idx * step + (step - barW) / 2;
    const y = padT + plotH - bh;
    const color = d.amount > safeLim && safeLim > 0 ? "#18181b" : "#71717a";
    barsSvg += `
      <g>
        <title>${d.day} ${tr.months[state.month - 1]}: ${formatMoney(d.amount)}</title>
        <rect x="${x}" y="${d.amount > 0 ? y : padT + plotH - 2}" width="${barW}" height="${Math.max(2, bh)}" rx="3" fill="${d.amount > 0 ? color : "var(--chart-empty)"}" />
      </g>
    `;
    if (d.day === 1 || d.day % 5 === 0 || d.day === days.length) {
      barsSvg += `<text x="${x + barW / 2}" y="${h - 8}" fill="var(--text-muted)" font-size="10.5" text-anchor="middle">${d.day}</text>`;
    }
  });

  container.innerHTML = `<svg viewBox="0 0 ${w} ${h}" style="width:100%; height:100%;">${barsSvg}</svg>`;
}

function renderTransactionsTable() {
  const tr = t();
  const tbody = document.getElementById("txTableBody");
  const targetYm = `${state.year}-${String(state.month).padStart(2, "0")}`;
  const q = document.getElementById("searchFilter").value.trim().toLowerCase();
  const filterType = document.getElementById("typeFilter").value;

  const filtered = state.transactions.filter((tx) => {
    if (!String(tx.date || "").startsWith(targetYm)) return false;
    if (filterType === "expense" && tx.type !== "expense") return false;
    if (filterType === "income" && tx.type !== "income") return false;
    if (filterType === "pending" && tx.status !== "pending") return false;
    if (filterType === "fixed" && (tx.type !== "expense" || tx.recurrence !== "fixed")) return false;
    if (q) {
      const hay = `${tx.title} ${catLabel(tx.category)} ${tx.currency}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  document.getElementById("txCountLabel").textContent = tr.txListedFmt(filtered.length);

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state">${tr.emptyFilter}</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((tx) => {
      const isInc = tx.type === "income";
      const amtClass = isInc ? "text-emerald" : "text-rose";
      const sign = isInc ? "+" : "−";
      const txCurr = (tx.currency || "TRY").toUpperCase();

      let convertedSub = "";
      if (txCurr !== state.baseCurrency) {
        const conv = convertCurrencyLocal(tx.amount, txCurr, state.baseCurrency);
        convertedSub = `<span class="converted-sub">≈ ${formatMoney(conv, state.baseCurrency)}</span>`;
      }

      const recBadge = isInc
        ? `<span class="badge badge-income-tag">${tr.btnIncome.replace(" (+)", "")}</span>`
        : `<span class="badge ${tx.recurrence === "fixed" ? "badge-fixed" : "badge-variable"}">${tx.recurrence === "fixed" ? tr.fixedShort : tr.variableShort}</span>
           <span class="badge ${tx.priority === "discretionary" ? "badge-discretionary" : "badge-essential"}">${tx.priority === "discretionary" ? tr.discretionaryShort : tr.essentialShort}</span>`;

      const statusLabel = tx.status === "pending" ? tr.statusPending : tr.statusPaid;
      const statusCls = tx.status === "pending" ? "status-pending" : "status-paid";
      const receiptBtn = tx.doc_id
        ? `<button type="button" class="mini-btn" data-doc-id="${escapeHtml(tx.doc_id)}">${tr.viewReceiptBtn}</button>`
        : "";

      return `
        <tr>
          <td><strong>${escapeHtml(tx.date)}</strong></td>
          <td>
            <div class="tx-title-cell">${escapeHtml(tx.title)}</div>
            <div class="tx-cat-sub">${escapeHtml(catLabel(tx.category))}${tx.notes ? ` • ${escapeHtml(tx.notes)}` : ""}</div>
          </td>
          <td>${recBadge}</td>
          <td>
            <button type="button" class="status-btn ${statusCls}" data-toggle-id="${escapeHtml(tx.id)}">
              ${statusLabel}
            </button>
          </td>
          <td class="text-right">
            <strong class="${amtClass}">${sign}${formatMoney(tx.amount, txCurr)}</strong>
            ${convertedSub}
          </td>
          <td class="text-right">
            <div class="row-actions">
              ${receiptBtn}
              <button type="button" class="mini-btn" data-edit-id="${escapeHtml(tx.id)}">${tr.editBtn}</button>
              <button type="button" class="mini-btn mini-btn-del" data-del-id="${escapeHtml(tx.id)}">${tr.delBtn}</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

/* --- Dekont / Döküman Okuma ve Önizleme --- */
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function analyzeUploadedFile(file) {
  if (!file) return;
  const bar = document.getElementById("docAnalyzingStatus");
  if (Number(file.size || 0) > MAX_STATEMENT_FILE_BYTES) {
    const tooLarge = { ok: true, doc_id: crypto.randomUUID(), filename: file.name || "", detected_language: "tr", detected_currency: state.baseCurrency, raw_text: "", transactions: [], warning: importWarning("fileTooLarge") };
    state.pendingParsedDoc = tooLarge;
    renderParsedDocPreview(tooLarge);
    bar.classList.add("hidden");
    return;
  }
  bar.classList.remove("hidden");

  try {
    const lowerName = String(file.name || "").toLowerCase();
    const isCsv = lowerName.endsWith(".csv") || file.type === "text/csv";
    const isPdf = lowerName.endsWith(".pdf") || file.type === "application/pdf";
    let rawText = "";
    let localParsed = null;

    if (isCsv) {
      const csvBytes = await file.arrayBuffer();
      try { rawText = new TextDecoder("utf-8", { fatal: true }).decode(csvBytes); }
      catch (_) { rawText = new TextDecoder("windows-1252").decode(csvBytes); }
      localParsed = parseBankStatementCsv(rawText, file.name);
    } else if (isPdf) {
      try {
        const pdfDocument = await extractPdfDocumentFromFile(file);
        rawText = pdfDocument.text;
        localParsed = parseBankStatementPdfDocument(pdfDocument, file.name);
        if (!localParsed) {
          localParsed = rawText
            ? parseReceiptTextClientFallback(rawText, file.name)
            : {
                ok: true, doc_id: crypto.randomUUID(), filename: file.name,
                detected_language: "tr", detected_currency: state.baseCurrency,
                raw_text: "", transactions: [], warning: importWarning("pdf")
              };
        }
        if (!localParsed.transactions.length && !localParsed.warning) localParsed.warning = importWarning("noRows");
      } catch (_) {
        localParsed = {
          ok: true, doc_id: crypto.randomUUID(), filename: file.name,
          detected_language: "tr", detected_currency: state.baseCurrency,
          raw_text: "", transactions: [], warning: importWarning("readError")
        };
      }
    } else if (lowerName.endsWith(".txt") || file.type.startsWith("text/")) {
      rawText = await file.text();
      localParsed = parseReceiptTextClientFallback(rawText, file.name);
    } else {
      localParsed = {
        ok: true, doc_id: crypto.randomUUID(), filename: file.name,
        detected_language: "tr", detected_currency: state.baseCurrency,
        raw_text: "", transactions: [], warning: importWarning("noRows")
      };
    }

    const parsed = localParsed || {
      ok: true, doc_id: crypto.randomUUID(), filename: file.name,
      detected_language: "tr", detected_currency: state.baseCurrency,
      raw_text: rawText, transactions: [], warning: importWarning("noRows")
    };

    if (!parsed.transactions.length && !parsed.warning) parsed.warning = importWarning("noRows");

    if (!state.useApi) {
      const b64 = await fileToBase64(file);
      state.localDocs[parsed.doc_id] = {
        filename: file.name,
        extracted_text: parsed.raw_text || rawText || "",
        detected_language: parsed.detected_language || "tr",
        created_at: state.todayStr,
        file_url: b64.length < 1800000 ? b64 : ""
      };
      saveLocalStore();
    }
    state.pendingParsedDoc = parsed;
    renderParsedDocPreview(parsed);
  } catch (_) {
    const failed = { ok: true, doc_id: crypto.randomUUID(), filename: file.name || "", detected_language: "tr", detected_currency: state.baseCurrency, raw_text: "", transactions: [], warning: importWarning("readError") };
    state.pendingParsedDoc = failed;
    renderParsedDocPreview(failed);
  } finally {
    bar.classList.add("hidden");
  }
}
async function analyzeRawReceiptText(rawText, demoName = "dekont_metni.txt") {
  if (!rawText.trim()) return;
  const bar = document.getElementById("docAnalyzingStatus");
  bar.classList.remove("hidden");
  try {
    if (state.useApi) {
      const res = await fetch("/api/documents/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: demoName,
          mime_type: "text/plain",
          raw_text: rawText,
          default_currency: state.baseCurrency
        })
      });
      const parsed = await res.json();
      state.pendingParsedDoc = parsed;
      renderParsedDocPreview(parsed);
    } else {
      const parsed = parseReceiptTextClientFallback(rawText, demoName);
      state.localDocs[parsed.doc_id] = { filename: demoName, extracted_text: rawText, file_url: "" };
      saveLocalStore();
      state.pendingParsedDoc = parsed;
      renderParsedDocPreview(parsed);
    }
  } finally {
    bar.classList.add("hidden");
  }
}

function renderParsedDocPreview(parsed) {
  const tr = t();
  const box = document.getElementById("parsedDocPreview");
  const container = document.getElementById("parsedCandidatesContainer");
  const pre = document.getElementById("parsedRawTextPre");
  const langBadge = document.getElementById("detectedLangBadge");

  box.classList.remove("hidden");
  const feedback = document.getElementById("importFeedback");
  if (feedback) { feedback.textContent = ""; feedback.classList.add("hidden"); }

  const langNames = {
    de: "🇩🇪 Deutsch (Almanca)",
    en: "🇬🇧 English (İngilizce)",
    tr: "🇹🇷 Türkçe"
  };
  langBadge.textContent = `${tr.detectedLangLabel}: ${langNames[parsed.detected_language] || parsed.detected_language}`;
  pre.textContent = parsed.raw_text || "(Metin bulunamadı — lütfen alanları kontrol edin)";

  const txs = parsed.transactions || [];
  const confirmButton = document.getElementById("confirmImportTxsBtn");
  if (!txs.length) {
    container.innerHTML = `<div class="empty-state">${escapeHtml(parsed.warning || importWarning("noRows"))}</div>`;
    confirmButton.disabled = true;
    return;
  }
  confirmButton.disabled = false;

  const allCatKeys = [...EXPENSE_CATEGORY_KEYS, ...INCOME_CATEGORY_KEYS];
  const catOptionsHtml = (selected) =>
    allCatKeys
      .map((k) => `<option value="${k}" ${k === selected ? "selected" : ""}>${escapeHtml(catLabel(k))}</option>`)
      .join("");

  container.innerHTML = txs
    .map(
      (item, idx) => `
      <div class="candidate-card" data-cand-idx="${idx}">
        <div class="candidate-top">
          <input type="checkbox" class="cand-check" checked />
          <input type="text" class="cand-title" value="${escapeHtml(item.title)}" />
        </div>
        <div class="candidate-grid">
          <input type="number" class="cand-amount" step="0.01" min="0" value="${Number(item.amount || 0)}" />
          <select class="cand-currency">
            <option value="EUR" ${item.currency === "EUR" ? "selected" : ""}>EUR (€)</option>
            <option value="USD" ${item.currency === "USD" ? "selected" : ""}>USD ($)</option>
            <option value="TRY" ${item.currency === "TRY" ? "selected" : ""}>TRY (₺)</option>
          </select>
          <select class="cand-type">
            <option value="expense" ${item.type === "expense" ? "selected" : ""}>${tr.btnExpense}</option>
            <option value="income" ${item.type === "income" ? "selected" : ""}>${tr.btnIncome}</option>
          </select>
          <input type="date" class="cand-date" value="${escapeHtml(item.date || state.todayStr)}" />
        </div>
        <div class="candidate-grid-sub">
          <select class="cand-category">${catOptionsHtml(item.category)}</select>
          <select class="cand-recurrence">
            <option value="variable" ${item.recurrence === "variable" ? "selected" : ""}>${tr.variableShort}</option>
            <option value="fixed" ${item.recurrence === "fixed" ? "selected" : ""}>${tr.fixedShort}</option>
          </select>
          <select class="cand-priority">
            <option value="essential" ${item.priority === "essential" ? "selected" : ""}>${tr.essentialShort}</option>
            <option value="discretionary" ${item.priority === "discretionary" ? "selected" : ""}>${tr.discretionaryShort}</option>
          </select>
          <select class="cand-status">
            <option value="paid" ${item.status === "paid" ? "selected" : ""}>${tr.statusPaid}</option>
            <option value="pending" ${item.status === "pending" ? "selected" : ""}>${tr.statusPending}</option>
          </select>
        </div>
      </div>
    `
    )
    .join("");
}

async function confirmImportCandidates() {
  if (!state.pendingParsedDoc) return;
  const docId = state.pendingParsedDoc.doc_id || "";
  const feedback = document.getElementById("importFeedback");
  const button = document.getElementById("confirmImportTxsBtn");
  const tr = t();
  const showFeedback = (message) => {
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.remove("hidden");
  };
  if (feedback) { feedback.textContent = ""; feedback.classList.add("hidden"); }
  let selectedCount = 0;
  const cards = document.querySelectorAll("#parsedCandidatesContainer .candidate-card");
  const selectedTxs = [];

  cards.forEach((card) => {
    if (!card.querySelector(".cand-check").checked) return;
    selectedCount++;
    const title = card.querySelector(".cand-title").value.trim() || "Receipt";
    const amount = Math.abs(Number(card.querySelector(".cand-amount").value || "0"));
    if (!Number.isFinite(amount) || amount <= 0) return;
    selectedTxs.push({
      id: crypto.randomUUID(),
      title,
      amount,
      currency: card.querySelector(".cand-currency").value,
      type: card.querySelector(".cand-type").value,
      date: card.querySelector(".cand-date").value || state.todayStr,
      category: card.querySelector(".cand-category").value,
      recurrence: card.querySelector(".cand-recurrence").value,
      priority: card.querySelector(".cand-priority").value,
      status: card.querySelector(".cand-status").value,
      doc_id: docId,
      notes: ""
    });
  });

  if (!selectedCount) {
    showFeedback(tr.importNothingSelected);
    return;
  }
  if (selectedTxs.length !== selectedCount) {
    showFeedback(tr.importInvalidAmount);
    return;
  }

  if (button) button.disabled = true;
  const previousYear = state.year;
  const previousMonth = state.month;
  const previousTransactions = state.transactions;
  try {
    if (state.useApi) {
      const response = await fetch("/api/transactions/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doc_id: docId, transactions: selectedTxs })
      });
      if (!response.ok) throw new Error("Transaction import failed");
    } else {
      state.transactions = [...selectedTxs, ...state.transactions];
      saveLocalStore();
    }
  } catch (error) {
    state.year = previousYear;
    state.month = previousMonth;
    state.transactions = previousTransactions;
    if (button) button.disabled = false;
    showFeedback(tr.importSaveFailed);
    return;
  }

  const firstDate = selectedTxs[0].date;
  if (firstDate && firstDate.length >= 7) {
    state.year = Number(firstDate.slice(0, 4));
    state.month = Number(firstDate.slice(5, 7));
  }
  state.pendingParsedDoc = null;
  document.getElementById("parsedDocPreview").classList.add("hidden");
  document.getElementById("pasteReceiptTextarea").value = "";
  await loadState();
}
async function openReceiptModal(docId) {
  const modal = document.getElementById("receiptViewerModal");
  const body = document.getElementById("receiptModalBody");
  modal.classList.remove("hidden");
  body.innerHTML = `<p>${t().analyzingMsg}</p>`;

  let doc = null;
  if (state.useApi) {
    const res = await fetch(`/api/documents/${encodeURIComponent(docId)}`);
    if (res.ok) doc = await res.json();
  } else {
    doc = state.localDocs[docId];
  }

  if (!doc) {
    body.innerHTML = `<p>Document not found.</p>`;
    return;
  }

  let leftPreview = `<div class="readable-pre">${escapeHtml(doc.filename || "Dekont")}</div>`;
  if (doc.file_url) {
    const low = doc.file_url.toLowerCase();
    if (low.endsWith(".pdf")) {
      leftPreview = `<iframe src="${escapeHtml(doc.file_url)}" class="modal-preview-frame" title="PDF"></iframe>`;
    } else if (/\.(png|jpg|jpeg|webp|gif|bmp)$/.test(low)) {
      leftPreview = `<img src="${escapeHtml(doc.file_url)}" class="modal-preview-frame" alt="Receipt" />`;
    } else {
      leftPreview = `<a href="${escapeHtml(doc.file_url)}" target="_blank" class="btn btn-primary">${escapeHtml(doc.filename)}</a>`;
    }
  }

  body.innerHTML = `
    <div>
      <div class="readable-box-title">${escapeHtml(doc.filename || "Document")}</div>
      ${leftPreview}
    </div>
    <div>
      <div class="readable-box-title">${escapeHtml(t().rawReadableTextTitle)}</div>
      <pre class="readable-pre">${escapeHtml(doc.extracted_text || "")}</pre>
    </div>
  `;
}

/* --- CRUD & Form Yardımcıları --- */
async function upsertTransaction(tx) {
  if (state.useApi) {
    await fetch("/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tx)
    });
  } else {
    const idx = state.transactions.findIndex((x) => x.id === tx.id);
    if (idx >= 0) state.transactions[idx] = tx;
    else state.transactions.unshift(tx);
    saveLocalStore();
  }
  await loadState();
}

async function deleteTransaction(id) {
  if (state.useApi) {
    await fetch(`/api/transactions/${encodeURIComponent(id)}`, { method: "DELETE" });
  } else {
    state.transactions = state.transactions.filter((x) => x.id !== id);
    saveLocalStore();
  }
  await loadState();
}

async function toggleTransactionStatus(id) {
  if (state.useApi) {
    await fetch("/api/transactions/toggle-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id })
    });
  } else {
    const item = state.transactions.find((x) => x.id === id);
    if (item) {
      item.status = item.status === "pending" ? "paid" : "pending";
      saveLocalStore();
    }
  }
  await loadState();
}

function populateCategoryOptions(type, selectedKey = null) {
  const select = document.getElementById("txCategory");
  const keys = type === "income" ? INCOME_CATEGORY_KEYS : EXPENSE_CATEGORY_KEYS;
  select.innerHTML = keys.map((k) => `<option value="${k}">${escapeHtml(catLabel(k))}</option>`).join("");
  if (selectedKey && keys.includes(selectedKey)) select.value = selectedKey;
}

function setFormType(type) {
  state.formType = type;
  const expBtn = document.getElementById("typeExpenseBtn");
  const incBtn = document.getElementById("typeIncomeBtn");
  const meta = document.getElementById("expenseMetaFields");

  if (type === "income") {
    incBtn.className = "seg-btn active-income";
    expBtn.className = "seg-btn";
    meta.classList.add("hidden");
  } else {
    expBtn.className = "seg-btn active-expense";
    incBtn.className = "seg-btn";
    meta.classList.remove("hidden");
  }
  populateCategoryOptions(type);
}

function resetForm() {
  state.editingId = "";
  document.getElementById("txIdInput").value = "";
  document.getElementById("txTitle").value = "";
  document.getElementById("txAmount").value = "";
  document.getElementById("txCurrency").value = state.baseCurrency;
  const defDay = String(Math.min(new Date().getDate(), daysInMonth(state.year, state.month))).padStart(2, "0");
  document.getElementById("txDate").value = `${state.year}-${String(state.month).padStart(2, "0")}-${defDay}`;
  document.getElementById("txRecurrence").value = "variable";
  document.getElementById("txPriority").value = "essential";
  document.getElementById("txStatus").value = "paid";
  document.getElementById("cancelEditBtn").classList.add("hidden");
  setFormType("expense");
  applyStaticTranslations();
}

function startEditTransaction(id) {
  const tx = state.transactions.find((x) => x.id === id);
  if (!tx) return;
  state.editingId = tx.id;
  setFormType(tx.type);
  populateCategoryOptions(tx.type, tx.category);
  document.getElementById("txIdInput").value = tx.id;
  document.getElementById("txTitle").value = tx.title;
  document.getElementById("txAmount").value = tx.amount;
  document.getElementById("txCurrency").value = tx.currency || "TRY";
  document.getElementById("txDate").value = tx.date;
  document.getElementById("txRecurrence").value = tx.recurrence || "variable";
  document.getElementById("txPriority").value = tx.priority || "essential";
  document.getElementById("txStatus").value = tx.status || "paid";
  document.getElementById("cancelEditBtn").classList.remove("hidden");
  applyStaticTranslations();
  populateCategoryOptions(tx.type, tx.category);
  document.getElementById("txTitle").focus();
}

function exportCSV() {
  const headers = ["Date", "Title", "Type", "Category", "Recurrence", "Priority", "Status", "Amount", "Currency"];
  const rows = state.transactions.map((tx) => [
    tx.date,
    `"${String(tx.title || "").replace(/"/g, '""')}"`,
    tx.type,
    `"${catLabel(tx.category)}"`,
    tx.recurrence,
    tx.priority,
    tx.status,
    tx.amount,
    tx.currency || "TRY"
  ]);
  const csv = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `finance-report-${state.year}-${String(state.month).padStart(2, "0")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* --- Başlatma ve Olay Dinleyicileri --- */
const initializeApp = () => {
  applyTheme();
  resetForm();

  // Dil değiştirici
  document.querySelectorAll("[data-lang]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.lang = btn.getAttribute("data-lang");
      savePrefs();
      renderAll();
    });
  });

  // Ana Para Birimi değiştirici (TRY / EUR / USD)
  document.querySelectorAll("[data-curr]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.baseCurrency = btn.getAttribute("data-curr");
      document.getElementById("txCurrency").value = state.baseCurrency;
      savePrefs();
      await loadState();
    });
  });

  // Tema değiştirici
  document.getElementById("toggleThemeBtn").addEventListener("click", () => {
    state.theme = state.theme === "light" ? "dark" : "light";
    savePrefs();
    applyTheme();
  });

  // Döviz Kurları paneli
  document.getElementById("toggleRatesBtn").addEventListener("click", () => {
    document.getElementById("ratesPanel").classList.toggle("hidden");
  });

  document.getElementById("refreshRatesBtn").addEventListener("click", async () => {
    const button = document.getElementById("refreshRatesBtn");
    button.disabled = true;
    button.textContent = state.lang === "de" ? "Wird aktualisiert…" : state.lang === "en" ? "Refreshing…" : "Güncelleniyor…";
    await syncLiveExchangeRates(true);
    button.disabled = false;
    button.textContent = state.lang === "de" ? "Jetzt aktualisieren" : state.lang === "en" ? "Refresh now" : "Şimdi güncelle";
    await loadState();
  });

  // Ay gezgini
  document.getElementById("prevMonthBtn").addEventListener("click", () => {
    if (state.month === 1) { state.month = 12; state.year -= 1; }
    else state.month -= 1;
    resetForm();
    loadState();
  });
  document.getElementById("nextMonthBtn").addEventListener("click", () => {
    if (state.month === 12) { state.month = 1; state.year += 1; }
    else state.month += 1;
    resetForm();
    loadState();
  });

  // Dekont yükleme sekmeleri & Dropzone
  const tabUp = document.getElementById("tabUploadFileBtn");
  const tabPaste = document.getElementById("tabPasteTextBtn");
  const paneUp = document.getElementById("uploadFilePane");
  const panePaste = document.getElementById("pasteTextPane");

  tabUp.addEventListener("click", () => {
    tabUp.className = "btn btn-sm btn-primary";
    tabPaste.className = "btn btn-sm btn-ghost";
    paneUp.classList.remove("hidden");
    panePaste.classList.add("hidden");
  });
  tabPaste.addEventListener("click", () => {
    tabPaste.className = "btn btn-sm btn-primary";
    tabUp.className = "btn btn-sm btn-ghost";
    panePaste.classList.remove("hidden");
    paneUp.classList.add("hidden");
  });

  const fileInput = document.getElementById("receiptFileInput");
  const dropzone = document.getElementById("receiptDropzone");

  document.getElementById("selectFileBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    fileInput.click();
  });
  dropzone.addEventListener("click", (e) => {
    if (e.target.closest("button")) return;
    fileInput.click();
  });
  fileInput.addEventListener("change", () => {
    if (fileInput.files && fileInput.files[0]) {
      analyzeUploadedFile(fileInput.files[0]);
      fileInput.value = "";
    }
  });

  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("dragover");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragover");
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      analyzeUploadedFile(e.dataTransfer.files[0]);
    }
  });

  document.getElementById("sampleDeReceiptBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    analyzeRawReceiptText(SAMPLE_DE_RECEIPT, "Sparkasse_REWE_Beleg_DE.txt");
  });
  document.getElementById("sampleEnReceiptBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    analyzeRawReceiptText(SAMPLE_EN_INVOICE, "CloudHost_Invoice_EN.txt");
  });

  document.getElementById("analyzePastedTextBtn").addEventListener("click", () => {
    const txt = document.getElementById("pasteReceiptTextarea").value;
    analyzeRawReceiptText(txt, "Pasted_Receipt.txt");
  });

  document.getElementById("confirmImportTxsBtn").addEventListener("click", confirmImportCandidates);
  document.getElementById("closeParsedPreviewBtn").addEventListener("click", () => {
    state.pendingParsedDoc = null;
    document.getElementById("parsedDocPreview").classList.add("hidden");
  });

  // Dekont Modal Kapatma
  document.getElementById("closeReceiptModalBtn").addEventListener("click", () => {
    document.getElementById("receiptViewerModal").classList.add("hidden");
  });
  document.getElementById("receiptViewerModal").addEventListener("click", (e) => {
    if (e.target.id === "receiptViewerModal") {
      document.getElementById("receiptViewerModal").classList.add("hidden");
    }
  });

  // Manuel Form
  document.getElementById("typeExpenseBtn").addEventListener("click", () => setFormType("expense"));
  document.getElementById("typeIncomeBtn").addEventListener("click", () => setFormType("income"));
  document.getElementById("quickEntryList").addEventListener("click", (e) => {
    const button = e.target.closest("[data-quick-entry]");
    if (!button) return;
    const type = button.dataset.type;
    setFormType(type);
    populateCategoryOptions(type, button.dataset.category);
    document.getElementById("txTitle").value = button.dataset.title;
    document.getElementById("txRecurrence").value = button.dataset.recurrence;
    document.getElementById("txPriority").value = button.dataset.priority;
    document.getElementById("txStatus").value = "paid";
    document.getElementById("txAmount").focus();
  });
  document.getElementById("cancelEditBtn").addEventListener("click", resetForm);

  document.getElementById("transactionForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("txIdInput").value || crypto.randomUUID();
    const title = document.getElementById("txTitle").value.trim();
    const amount = parseFloat(document.getElementById("txAmount").value);
    const currency = document.getElementById("txCurrency").value;
    const dateVal = document.getElementById("txDate").value;
    const category = document.getElementById("txCategory").value;
    const recurrence = state.formType === "income" ? "fixed" : document.getElementById("txRecurrence").value;
    const priority = state.formType === "income" ? "essential" : document.getElementById("txPriority").value;
    const status = document.getElementById("txStatus").value;

    if (!title || isNaN(amount) || amount <= 0 || !dateVal) return;

    await upsertTransaction({
      id, title, amount, currency, type: state.formType,
      category, recurrence, priority, status, date: dateVal
    });
    resetForm();
  });

  // Tablo aksiyonları
  document.getElementById("txTableBody").addEventListener("click", async (e) => {
    const docBtn = e.target.closest("[data-doc-id]");
    if (docBtn) {
      await openReceiptModal(docBtn.getAttribute("data-doc-id"));
      return;
    }
    const toggleBtn = e.target.closest("[data-toggle-id]");
    if (toggleBtn) {
      await toggleTransactionStatus(toggleBtn.getAttribute("data-toggle-id"));
      return;
    }
    const editBtn = e.target.closest("[data-edit-id]");
    if (editBtn) {
      startEditTransaction(editBtn.getAttribute("data-edit-id"));
      return;
    }
    const delBtn = e.target.closest("[data-del-id]");
    if (delBtn) {
      await deleteTransaction(delBtn.getAttribute("data-del-id"));
    }
  });

  document.getElementById("saveGoalBtn").addEventListener("click", async () => {
    const goal = Math.max(0, Number(document.getElementById("savingsGoalInput").value || 0));
    state.monthlySavingsGoal = goal;
    if (state.useApi) {
      await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthly_savings_goal: goal })
      });
    } else {
      saveLocalStore();
    }
    await loadState();
  });

  document.getElementById("simSlider").addEventListener("input", updateSimulator);
  document.getElementById("searchFilter").addEventListener("input", renderTransactionsTable);
  document.getElementById("typeFilter").addEventListener("change", renderTransactionsTable);
  document.getElementById("exportCsvBtn").addEventListener("click", exportCSV);

  document.getElementById("resetSampleBtn").addEventListener("click", async () => {
    if (!confirm(t().confirmSample)) return;
    if (state.useApi) {
      await fetch("/api/reset-sample", { method: "POST", body: "{}" });
    } else {
      state.transactions = buildLocalSampleTransactions();
      saveLocalStore();
    }
    await loadState();
  });

  document.getElementById("clearAllBtn").addEventListener("click", async () => {
    if (!confirm(t().confirmClear)) return;
    if (state.useApi) {
      await fetch("/api/clear-all", { method: "POST", body: "{}" });
    } else {
      state.transactions = [];
      saveLocalStore();
    }
    await loadState();
  });

  // Web sitesi navigasyon sekmeleri
  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeView = btn.getAttribute("data-view");
      applyActiveView();
    });
  });

  // Yüklenen dekont arşivi tıklamaları
  const archList = document.getElementById("docArchiveList");
  if (archList) {
    archList.addEventListener("click", async (e) => {
      const openBtn = e.target.closest("[data-archive-open]");
      if (openBtn) {
        await openReceiptModal(openBtn.getAttribute("data-archive-open"));
        return;
      }
      const delBtn = e.target.closest("[data-archive-del]");
      if (delBtn) {
        await deleteArchivedDoc(delBtn.getAttribute("data-archive-del"));
      }
    });
  }

  // PWA (Uygulama Olarak Yükle) Desteği & Service Worker
  const installBtn = document.getElementById("installPwaBtn");
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    if (installBtn) installBtn.classList.remove("hidden");
  });
  if (installBtn) {
    installBtn.addEventListener("click", async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      installBtn.classList.add("hidden");
    });
  }
  if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  loadState();
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeApp, { once: true });
} else {
  initializeApp();
}
