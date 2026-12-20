"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Job, Employee, ManualEntry, JobAssignment, EmployeeProfile } from "@/types";
import {
  Briefcase, Users, PlusCircle, CheckCircle2, Clock,
  RefreshCw, LogOut, UserPlus, ChevronLeft, ChevronRight,
  Wallet, BadgeCheck, AlertCircle, CalendarDays, Trash2, Pencil,
  Search, Download, Copy, MessageSquare, X, Sparkles, Timer, Share2, ArrowUpDown,
  Save, CheckCircle, Loader2, FileSpreadsheet, XCircle,
} from "lucide-react";
import AssignRemaining from "./AssignRemaining";
import ProjectGrid from "./ProjectGrid";

type View = "LOGIN" | "DIRECTOR" | "EMPLOYEE";

const DIRECTOR_PASS = "123";

async function checkedFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || "Không thể hoàn tất yêu cầu. Vui lòng thử lại.");
  }
  return res;
}

async function loadData(url: string) {
  return (await checkedFetch(url, { cache: "no-store" })).json();
}

const VIETNAM_TIME_OFFSET_MS = 7 * 60 * 60 * 1000;

function getVietnamYearMonth(value: Date) {
  const vietnamTime = new Date(value.getTime() + VIETNAM_TIME_OFFSET_MS);
  return `${vietnamTime.getUTCFullYear()}-${String(vietnamTime.getUTCMonth() + 1).padStart(2, "0")}`;
}

function getPreviousYearMonth(ym: string) {
  const [yearValue, monthValue] = ym.split("-").map(Number);
  if (!yearValue || !monthValue) return ym;
  const previous = new Date(Date.UTC(yearValue, monthValue - 2, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
}

function getSalaryMonthCloseUtcMs(ym: string) {
  const [yearValue, monthValue] = ym.split("-").map(Number);
  if (!yearValue || !monthValue) return Number.NaN;
  return Date.UTC(yearValue, monthValue - 1, 6, 0, 0, 0, 0) - VIETNAM_TIME_OFFSET_MS;
}

/** Trả về tháng lương (YYYY-MM) của 1 assignment.
 *  Nếu nhận và duyệt trước 24h ngày 5 theo giờ VN → tính vào tháng trước.
 *  Fallback: dùng month của job. */
function getSalaryMonth(jobMonth: string, approvedAt?: string, assignedAt?: string): string {
  if (!approvedAt) return jobMonth;
  const approved = new Date(approvedAt);
  const assigned = assignedAt ? new Date(assignedAt) : approved;
  if (!Number.isFinite(approved.getTime()) || !Number.isFinite(assigned.getTime())) return jobMonth;
  const approvedMonth = getVietnamYearMonth(approved);
  const cutoffUtcMs = getSalaryMonthCloseUtcMs(approvedMonth);
  if (!Number.isFinite(cutoffUtcMs)) return jobMonth;
  return assigned.getTime() < cutoffUtcMs && approved.getTime() < cutoffUtcMs ? getPreviousYearMonth(approvedMonth) : approvedMonth;
}

/** Tạo label "Tháng 2/2026" từ "2026-02" */
function monthLabel(ym: string) {
  const [y, m] = ym.split("-");
  return `Tháng ${Number(m)}/${y}`;
}

/** YYYY-MM của thời điểm hiện tại */
function currentYM() {
  return getVietnamYearMonth(new Date());
}

function normalizeYearMonth(value?: string | null) {
  const match = String(value ?? "").match(/^(\d{4})-(\d{1,2})/);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return "";
  return `${year}-${String(month).padStart(2, "0")}`;
}

function sortYearMonthsCurrentFirst(months: Iterable<string | null | undefined>) {
  const current = currentYM();
  const monthSet = new Set<string>([current]);
  Array.from(months).forEach((month) => {
    const normalized = normalizeYearMonth(month);
    if (normalized) monthSet.add(normalized);
  });
  return [
    current,
    ...Array.from(monthSet)
      .filter((month) => month !== current)
      .sort((left, right) => right.localeCompare(left)),
  ];
}

function currentISODate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function createClientId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function isExpiredForMarketplace(job: Job, now = new Date()) {
  if (!job.expiresAt) return false;
  const expiresAt = new Date(job.expiresAt).getTime();
  return Number.isFinite(expiresAt) && expiresAt < now.getTime();
}

const RECENT_JOB_MONTH_FILTER = "recent";
const ALL_JOB_MONTH_FILTER = "all";

function shiftYearMonth(ym: string, delta: number) {
  const normalized = normalizeYearMonth(ym);
  const [yearValue, monthValue] = normalized.split("-").map(Number);
  if (!yearValue || !monthValue) return ym;
  const date = new Date(Date.UTC(yearValue, monthValue - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function getRecentJobMonths(baseMonth = currentYM()) {
  const normalized = normalizeYearMonth(baseMonth) || currentYM();
  return new Set([normalized, shiftYearMonth(normalized, -1)]);
}

function getJobActivityMonth(job: Job) {
  if (job.workUnit === "day" && job.expiresAt) {
    const expiresAt = new Date(job.expiresAt);
    if (Number.isFinite(expiresAt.getTime())) return getVietnamYearMonth(expiresAt);
  }
  return normalizeYearMonth(job.month || job.createdAt.slice(0, 7)) || currentYM();
}

function matchesJobMonthFilter(month: string, filterValue: string) {
  if (filterValue === ALL_JOB_MONTH_FILTER) return true;
  const normalizedMonth = normalizeYearMonth(month);
  if (filterValue === RECENT_JOB_MONTH_FILTER) return getRecentJobMonths().has(normalizedMonth);
  return normalizedMonth === normalizeYearMonth(filterValue);
}

function matchesJobFilterMonth(job: Job, filterValue: string) {
  return matchesJobMonthFilter(getJobActivityMonth(job), filterValue);
}

const PAYROLL_DEFAULT_CONTRACT_SALARY = 5_400_000;
const PAYROLL_REGION_I_MIN_SALARY_2026 = 5_310_000;
const PAYROLL_REFERENCE_SALARY_FROM_2026_07 = 2_530_000;
const PAYROLL_BHXH_BHYT_CAP_2026 = PAYROLL_REFERENCE_SALARY_FROM_2026_07 * 20;
const PAYROLL_BHTN_CAP_REGION_I_2026 = PAYROLL_REGION_I_MIN_SALARY_2026 * 20;
const PAYROLL_PERSONAL_DEDUCTION = 15500000;
const PAYROLL_DEPENDENT_DEDUCTION = 6200000;
const PAYROLL_BHXH_RATE = 0.08;
const PAYROLL_BHYT_RATE = 0.015;
const PAYROLL_BHTN_RATE = 0.01;
const PAYROLL_MEAL_ALLOWANCE_CAP = 730_000;
const PAYROLL_PHONE_ALLOWANCE_CAP = 300_000;
const PAYROLL_UNIFORM_MONTHLY_CAP = Math.round(5_000_000 / 12);
const PAYROLL_TRANSPORT_ALLOWANCE = 500_000;
const PAYROLL_HOUSING_ALLOWANCE_CAP = 2_000_000;
const PAYROLL_HOUSING_TAXABLE_RATE = 0.15;

type PayrollContractSalaryByMonth = Record<string, Record<string, number>>;

function normalizePayrollContractSalary(value: unknown) {
  const amount = Math.round(Number(value));
  if (!Number.isFinite(amount) || amount <= 0) return PAYROLL_DEFAULT_CONTRACT_SALARY;
  return amount;
}

function normalizePayrollContractSalarySettings(raw: unknown): PayrollContractSalaryByMonth {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const normalized: PayrollContractSalaryByMonth = {};
  for (const [month, values] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}$/.test(month) || !values || typeof values !== "object" || Array.isArray(values)) continue;
    const monthValues: Record<string, number> = {};
    for (const [empId, salary] of Object.entries(values as Record<string, unknown>)) {
      const amount = Math.round(Number(salary));
      if (empId && Number.isFinite(amount) && amount > 0) monthValues[empId] = amount;
    }
    if (Object.keys(monthValues).length > 0) normalized[month] = monthValues;
  }
  return normalized;
}

function getEffectivePayrollContractSalary(settings: PayrollContractSalaryByMonth, empId: string, month: string) {
  let sourceMonth: string | null = null;
  let amount = PAYROLL_DEFAULT_CONTRACT_SALARY;
  for (const candidateMonth of Object.keys(settings).sort()) {
    if (candidateMonth > month) continue;
    const candidateAmount = settings[candidateMonth]?.[empId];
    if (Number.isFinite(candidateAmount) && candidateAmount > 0) {
      sourceMonth = candidateMonth;
      amount = candidateAmount;
    }
  }
  return { amount, sourceMonth };
}

function calcPersonalIncomeTax(taxableIncome: number) {
  if (taxableIncome <= 0) return 0;
  if (taxableIncome > 80000000) return (taxableIncome * 0.35) - 9850000;
  if (taxableIncome > 52000000) return (taxableIncome * 0.30) - 5850000;
  if (taxableIncome > 32000000) return (taxableIncome * 0.25) - 3250000;
  if (taxableIncome > 18000000) return (taxableIncome * 0.20) - 1650000;
  if (taxableIncome > 10000000) return (taxableIncome * 0.15) - 750000;
  if (taxableIncome > 5000000) return (taxableIncome * 0.10) - 250000;
  return taxableIncome * 0.05;
}

function allocatePayrollAllowances(grossIncome: number, baseSalary: number) {
  const shouldOptimize = grossIncome > PAYROLL_PERSONAL_DEDUCTION;
  let remaining = Math.max(0, grossIncome - baseSalary);
  const take = (cap: number) => {
    if (!shouldOptimize || remaining <= 0) return 0;
    const amount = Math.min(remaining, cap);
    remaining -= amount;
    return amount;
  };

  const mealAllowance = take(PAYROLL_MEAL_ALLOWANCE_CAP);
  const phoneAllowance = take(PAYROLL_PHONE_ALLOWANCE_CAP);
  const uniformAllowance = take(PAYROLL_UNIFORM_MONTHLY_CAP);
  const housingAllowance = take(PAYROLL_HOUSING_ALLOWANCE_CAP);
  const transportAllowance = take(PAYROLL_TRANSPORT_ALLOWANCE);
  const taxableBonus = remaining;
  const taxableIncomeWithoutHousing = baseSalary + transportAllowance + taxableBonus;
  const housingTaxable = Math.min(housingAllowance, taxableIncomeWithoutHousing * PAYROLL_HOUSING_TAXABLE_RATE);
  const housingExempt = Math.max(0, housingAllowance - housingTaxable);
  const taxExemptAllowances = mealAllowance + phoneAllowance + uniformAllowance + housingExempt;

  return {
    taxableBonus,
    mealAllowance,
    phoneAllowance,
    uniformAllowance,
    transportAllowance,
    housingAllowance,
    housingTaxable,
    housingExempt,
    taxExemptAllowances,
  };
}

function calcPayrollFromGross(grossIncome: number, dependentCount = 0, contractSalary = PAYROLL_DEFAULT_CONTRACT_SALARY) {
  const normalizedGrossIncome = Math.max(0, Number(grossIncome) || 0);
  const normalizedContractSalary = normalizePayrollContractSalary(contractSalary);
  const lcs = Math.min(normalizedGrossIncome, normalizedContractSalary);
  const allowanceBreakdown = allocatePayrollAllowances(normalizedGrossIncome, lcs);
  const thuongKPI = allowanceBreakdown.taxableBonus;
  const bhxhBase = Math.min(lcs, PAYROLL_BHXH_BHYT_CAP_2026);
  const bhytBase = Math.min(lcs, PAYROLL_BHXH_BHYT_CAP_2026);
  const bhtnBase = Math.min(lcs, PAYROLL_BHTN_CAP_REGION_I_2026);
  const bhxh = bhxhBase * PAYROLL_BHXH_RATE;
  const bhyt = bhytBase * PAYROLL_BHYT_RATE;
  const bhtn = bhtnBase * PAYROLL_BHTN_RATE;
  const tongBH = bhxh + bhyt + bhtn;

  const tnMienThue = allowanceBreakdown.taxExemptAllowances;
  const tnChiuThue = normalizedGrossIncome - tnMienThue;
  const gtBanThan = PAYROLL_PERSONAL_DEDUCTION;
  const gtNguoiPhuThuoc = dependentCount * PAYROLL_DEPENDENT_DEDUCTION;
  const tntt = Math.max(0, tnChiuThue - gtBanThan - gtNguoiPhuThuoc - tongBH);
  const thue = Math.max(0, Math.round(calcPersonalIncomeTax(tntt)));
  const thucLinh = normalizedGrossIncome - tongBH - thue;

  return {
    contractSalary: normalizedContractSalary,
    lcs,
    thuongKPI,
    ...allowanceBreakdown,
    tongThuNhap: normalizedGrossIncome,
    tnMienThue,
    tnChiuThue,
    bhxhBase,
    bhytBase,
    bhtnBase,
    bhxh,
    bhyt,
    bhtn,
    tongBH,
    gtBanThan,
    gtNguoiPhuThuoc,
    tntt,
    thue,
    thucLinh,
  };
}

/** Tính lương thử việc: không bắt buộc đóng BH (hợp đồng thử việc riêng) */
function calcPayrollProbation(grossIncome: number, dependentCount = 0) {
  const normalizedGrossIncome = Math.max(0, Number(grossIncome) || 0);
  const tongBH = 0;
  const tnMienThue = 0;
  const tnChiuThue = normalizedGrossIncome;
  const gtBanThan = PAYROLL_PERSONAL_DEDUCTION;
  const gtNguoiPhuThuoc = dependentCount * PAYROLL_DEPENDENT_DEDUCTION;
  const tntt = Math.max(0, tnChiuThue - gtBanThan - gtNguoiPhuThuoc - tongBH);
  const thue = Math.max(0, Math.round(calcPersonalIncomeTax(tntt)));
  const thucLinh = normalizedGrossIncome - thue;
  return {
    contractSalary: 0,
    lcs: 0,
    thuongKPI: normalizedGrossIncome,
    taxableBonus: normalizedGrossIncome,
    mealAllowance: 0,
    phoneAllowance: 0,
    uniformAllowance: 0,
    transportAllowance: 0,
    housingAllowance: 0,
    housingTaxable: 0,
    housingExempt: 0,
    taxExemptAllowances: 0,
    tongThuNhap: normalizedGrossIncome,
    tnMienThue,
    tnChiuThue,
    bhxhBase: 0,
    bhytBase: 0,
    bhtnBase: 0,
    bhxh: 0, bhyt: 0, bhtn: 0,
    tongBH,
    gtBanThan,
    gtNguoiPhuThuoc,
    tntt,
    thue,
    thucLinh,
  };
}

/** Chọn hàm tính lương phù hợp dựa theo trạng thái hợp đồng tháng đó */
function getPayroll(status: 'official' | 'probation' | undefined, grossIncome: number, dependentCount = 0, contractSalary = PAYROLL_DEFAULT_CONTRACT_SALARY) {
  if (status === 'probation') return calcPayrollProbation(grossIncome, dependentCount);
  return calcPayrollFromGross(grossIncome, dependentCount, contractSalary);
}

type StandardWorkUnit = "episode" | "day";
type ShootingProjectType = "aep" | "ads";

type ShootingCalendarDay = {
  dateKey: string;
  fullLabel: string;
  shortLabel: string;
  ym: string;
  day: number;
  projects: Set<string>;
  groups: Set<string>;
  jobs: Job[];
  jobCount: number;
  totalSalary: number;
  projectList?: string[];
  groupList?: string[];
};

interface ShootingScheduleItem {
  id: string;
  enabled: boolean;
  name: string;
  jobCategory: string;
  workUnit: StandardWorkUnit;
  quantity?: number;
  ratePerUnit: number;
}

const SHOOTING_PROJECT_TYPE_OPTIONS: Array<{ value: ShootingProjectType; label: string; note: string }> = [
  { value: "aep", label: "Anh Em Phim", note: "Kịch bản, dựng phim, đạo diễn" },
  { value: "ads", label: "Quảng cáo", note: "Thêm storyboard và hậu kỳ quảng cáo" },
];

const SHOOTING_SCHEDULE_PRESETS: Record<ShootingProjectType, Array<Omit<ShootingScheduleItem, "id" | "enabled">>> = {
  aep: [
    { name: "Kịch bản", jobCategory: "Kịch bản", workUnit: "episode", ratePerUnit: 2_000_000 },
    { name: "Dựng phim", jobCategory: "Hậu kỳ", workUnit: "episode", ratePerUnit: 3_000_000 },
    { name: "Đạo diễn", jobCategory: "Đạo diễn", workUnit: "day", ratePerUnit: 3_000_000 },
    { name: "Điều phối sản xuất", jobCategory: "Điều phối sản xuất", workUnit: "day", ratePerUnit: 3_000_000 },
  ],
  ads: [
    { name: "Kịch bản", jobCategory: "Kịch bản", workUnit: "episode", ratePerUnit: 2_000_000 },
    { name: "Storyboard vẽ tay", jobCategory: "Storyboard", workUnit: "episode", ratePerUnit: 2_000_000 },
    { name: "Storyboard AI", jobCategory: "Storyboard", workUnit: "episode", ratePerUnit: 1_000_000 },
    { name: "Dựng phim", jobCategory: "Hậu kỳ", workUnit: "episode", ratePerUnit: 2_000_000 },
    { name: "Đạo diễn", jobCategory: "Đạo diễn", workUnit: "day", ratePerUnit: 3_000_000 },
    { name: "Điều phối sản xuất", jobCategory: "Điều phối sản xuất", workUnit: "day", ratePerUnit: 3_000_000 },
  ],
};

function createShootingScheduleItems(projectType: ShootingProjectType): ShootingScheduleItem[] {
  return SHOOTING_SCHEDULE_PRESETS[projectType].map((item, index) => ({
    ...item,
    id: `${projectType}-${index}-${item.name}`,
    enabled: true,
  }));
}

function getShootingScheduleItemQuantity(item: ShootingScheduleItem, fallbackCount: number) {
  const quantity = Math.floor(Number(item.quantity));
  if (!Number.isFinite(quantity) || quantity <= 0) return fallbackCount;
  return Math.min(quantity, fallbackCount);
}

function getShootingDayStaffQuantity(item: ShootingScheduleItem) {
  const quantity = Math.floor(Number(item.quantity));
  if (!Number.isFinite(quantity) || quantity <= 0) return 1;
  return quantity;
}

function getShootingEpisodeUnitLabel(projectType: ShootingProjectType) {
  return projectType === "ads" ? "clip" : "tập";
}

const JOB_CATEGORY_OPTIONS = [
  "Hậu kỳ",
  "Kịch bản",
  "Storyboard",
  "Đạo diễn",
  "Điều phối sản xuất",
  "Quay phim",
  "Ánh sáng",
  "Thu âm",
  "Thiết kế",
  "VFX",
  "Khác",
] as const;

function getWorkUnitLabel(unit: StandardWorkUnit | undefined, count?: number) {
  const normalizedUnit = unit ?? "episode";
  if (normalizedUnit === "day") return count === 1 ? "ngày" : "ngày";
  return count === 1 ? "tập" : "tập";
}

function getWorkUnitRateLabel(unit: StandardWorkUnit | undefined) {
  return unit === "day" ? "ngày" : "tập";
}

function parseEpisodeLabelInput(value: string, startFrom?: number) {
  const normalized = value
    .replace(/[\n,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return { normalized: "", count: 0, items: [] as string[] };

  const isPlainCount = /^\d+$/.test(normalized);
  if (isPlainCount && startFrom !== undefined) {
    const count = Number(normalized);
    if (!Number.isSafeInteger(count) || count > 10000) return { normalized: "", count: 0, items: [] as string[] };
    const start = Math.max(1, Math.floor(Number(startFrom)) || 1);
    const items = Array.from({ length: count }, (_, index) => String(start + index));
    return {
      normalized: items.join(" "),
      count,
      items,
    };
  }

  const compact = normalized.replace(/^(tập|clip)\s*/i, "");
  const parts = compact
    .split(" ")
    .map((part) => part.trim())
    .filter(Boolean);

  return {
    normalized,
    count: parts.length,
    items: parts,
  };
}

function parseDayLabelInput(value: string) {
  const normalized = value
    .replace(/[\n,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return { normalized: "", count: 0, items: [] as string[] };

  const compact = normalized.replace(/^ngày\s*/i, "");
  const parts = compact
    .split(" ")
    .map((part) => part.trim())
    .filter(Boolean);

  return {
    normalized,
    count: parts.length,
    items: parts,
  };
}

function buildStandardJobTitle(category: string, projectName: string, episodeLabel?: string) {
  const normalizedCategory = category.trim();
  const normalizedProject = projectName.trim();
  const normalizedEpisodeLabel = episodeLabel?.trim();
  return [
    [normalizedCategory, normalizedProject].filter(Boolean).join(" "),
    normalizedEpisodeLabel ? `Tập ${normalizedEpisodeLabel.replace(/^tập\s*/i, "")}` : "",
  ].filter(Boolean).join(" · ");
}

function getIsoDateParts(dateValue: string) {
  const [yearValue, monthValue, dayValue] = dateValue.split("-").map(Number);
  if (!yearValue || !monthValue || !dayValue) return null;
  const date = new Date(yearValue, monthValue - 1, dayValue);
  if (Number.isNaN(date.getTime())) return null;
  const day = String(dayValue).padStart(2, "0");
  const month = String(monthValue).padStart(2, "0");
  return {
    year: yearValue,
    month: monthValue,
    day: dayValue,
    ym: `${yearValue}-${month}`,
    shortLabel: `${day}/${month}`,
    fullLabel: `${day}/${month}/${yearValue}`,
  };
}

type IsoDateParts = NonNullable<ReturnType<typeof getIsoDateParts>>;

type CalendarDateCell = IsoDateParts & {
  isoDate: string;
  inCurrentMonth: boolean;
  isToday: boolean;
};

function formatIsoDateParts(date: IsoDateParts) {
  return `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

function addMonthsToYM(ym: string, delta: number) {
  const [yearValue, monthValue] = ym.split("-").map(Number);
  const date = new Date(yearValue, (monthValue || 1) - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function getCalendarMonthCells(ym: string): CalendarDateCell[] {
  const [yearValue, monthValue] = ym.split("-").map(Number);
  const year = yearValue || new Date().getFullYear();
  const month = monthValue || new Date().getMonth() + 1;
  const firstDay = new Date(year, month - 1, 1);
  const leadingDays = (firstDay.getDay() + 6) % 7;
  const startDate = new Date(year, month - 1, 1 - leadingDays);
  const today = currentISODate();

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + index);
    const dateParts = getIsoDateParts(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`);
    const isoDate = dateParts ? formatIsoDateParts(dateParts) : currentISODate();
    return {
      ...(dateParts ?? getIsoDateParts(today)!),
      isoDate,
      inCurrentMonth: date.getMonth() === month - 1,
      isToday: isoDate === today,
    };
  });
}

function normalizeShootingDateToken(token: string, fallbackYear = new Date().getFullYear()) {
  const trimmed = token.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(trimmed)) {
    const [year, month, day] = trimmed.split("-").map(Number);
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  const slashMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
  if (!slashMatch) return "";
  const day = Number(slashMatch[1]);
  const month = Number(slashMatch[2]);
  const rawYear = slashMatch[3] ? Number(slashMatch[3]) : fallbackYear;
  const year = rawYear < 100 ? 2000 + rawYear : rawYear;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseShootingDateInput(value: string) {
  const normalized = value
    .replace(/[\n;]+/g, " ")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return { normalized: "", count: 0, items: [] as IsoDateParts[] };

  const seen = new Set<string>();
  const items = normalized
    .split(" ")
    .map((token) => normalizeShootingDateToken(token))
    .filter(Boolean)
    .map((date) => getIsoDateParts(date))
    .filter((date): date is IsoDateParts => !!date)
    .filter((date) => {
      const key = `${date.ym}-${String(date.day).padStart(2, "0")}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((left, right) => `${left.ym}-${String(left.day).padStart(2, "0")}`.localeCompare(`${right.ym}-${String(right.day).padStart(2, "0")}`));

  return {
    normalized: items.map((item) => `${item.year}-${String(item.month).padStart(2, "0")}-${String(item.day).padStart(2, "0")}`).join(" "),
    count: items.length,
    items,
  };
}

function buildShootingScheduleJobTitle(itemName: string, projectName: string, unitLabel: string, workUnit: StandardWorkUnit, episodeUnitLabel = "Tập") {
  const normalizedItem = itemName.trim();
  const normalizedProject = projectName.trim();
  const normalizedUnitLabel = unitLabel.trim();
  const suffix = workUnit === "episode"
    ? `${episodeUnitLabel} ${normalizedUnitLabel.replace(/^tập\s*/i, "").replace(/^clip\s*/i, "")}`
    : `Ngày quay ${normalizedUnitLabel}`;
  return [normalizedItem, normalizedProject, suffix].filter(Boolean).join(" · ");
}

function getShootingCalendarTheme(day: ShootingCalendarDay) {
  const haystack = [
    ...Array.from(day.groups),
    ...Array.from(day.projects),
    ...(day.groupList ?? []),
    ...(day.projectList ?? []),
    ...day.jobs.flatMap((job) => [job.groupName, job.description, job.projectName]),
  ].filter(Boolean).join(" ").toLowerCase();

  if (haystack.includes("quảng cáo")) {
    return {
      card: "border-teal-200 bg-teal-50/70",
      dateBox: "bg-teal-600 text-white",
      titleText: "text-teal-700",
      badge: "text-teal-700 bg-white border border-teal-200",
      button: "bg-teal-600 hover:bg-teal-700 text-white",
      icon: "text-teal-600",
    };
  }

  return {
    card: "border-orange-200 bg-orange-50/60",
    dateBox: "bg-orange-500 text-white",
    titleText: "text-orange-700",
    badge: "text-orange-700 bg-white border border-orange-200",
    button: "bg-orange-500 hover:bg-orange-600 text-white",
    icon: "text-orange-500",
  };
}

function getJobCategoryLabel(job: Job) {
  if (job.jobType === "mini") return "Mini";
  return job.jobCategory?.trim() || "Chưa phân loại";
}

function getJobCategoryBadgeClass(label: string) {
  const normalized = label.trim().toLowerCase();

  if (normalized === "mini") return "bg-purple-100 text-purple-700 border border-purple-200";
  if (normalized.includes("hậu kỳ")) return "bg-blue-100 text-blue-700 border border-blue-200";
  if (normalized.includes("đạo diễn")) return "bg-amber-100 text-amber-700 border border-amber-200";
  if (normalized.includes("kịch bản")) return "bg-emerald-100 text-emerald-700 border border-emerald-200";
  if (normalized.includes("storyboard")) return "bg-teal-100 text-teal-700 border border-teal-200";
  if (normalized.includes("quay phim")) return "bg-cyan-100 text-cyan-700 border border-cyan-200";
  if (normalized.includes("ánh sáng")) return "bg-yellow-100 text-yellow-700 border border-yellow-200";
  if (normalized.includes("thu âm")) return "bg-pink-100 text-pink-700 border border-pink-200";
  if (normalized.includes("thiết kế")) return "bg-rose-100 text-rose-700 border border-rose-200";
  if (normalized.includes("vfx")) return "bg-indigo-100 text-indigo-700 border border-indigo-200";
  return "bg-slate-100 text-slate-700 border border-slate-200";
}

function getJobCategorySurfaceClass(label: string) {
  const normalized = label.trim().toLowerCase();

  if (normalized === "mini") {
    return {
      cardBg: "bg-violet-50 border border-violet-200",
      accentText: "text-violet-700",
      barBg: "bg-violet-200",
      barFill: "bg-violet-400",
      btnClass: "bg-violet-500 hover:bg-violet-600 text-white",
    };
  }
  if (normalized.includes("hậu kỳ")) {
    return {
      cardBg: "bg-blue-50 border border-blue-200",
      accentText: "text-blue-700",
      barBg: "bg-blue-200",
      barFill: "bg-blue-500",
      btnClass: "bg-blue-600 hover:bg-blue-700 text-white",
    };
  }
  if (normalized.includes("đạo diễn")) {
    return {
      cardBg: "bg-amber-50 border border-amber-200",
      accentText: "text-amber-700",
      barBg: "bg-amber-200",
      barFill: "bg-amber-400",
      btnClass: "bg-amber-500 hover:bg-amber-600 text-white",
    };
  }
  if (normalized.includes("kịch bản") || normalized.includes("storyboard")) {
    return {
      cardBg: "bg-emerald-50 border border-emerald-200",
      accentText: "text-emerald-700",
      barBg: "bg-emerald-200",
      barFill: "bg-emerald-500",
      btnClass: "bg-emerald-600 hover:bg-emerald-700 text-white",
    };
  }
  if (normalized.includes("quay phim")) {
    return {
      cardBg: "bg-cyan-50 border border-cyan-200",
      accentText: "text-cyan-700",
      barBg: "bg-cyan-200",
      barFill: "bg-cyan-500",
      btnClass: "bg-cyan-600 hover:bg-cyan-700 text-white",
    };
  }
  if (normalized.includes("ánh sáng")) {
    return {
      cardBg: "bg-yellow-50 border border-yellow-200",
      accentText: "text-yellow-700",
      barBg: "bg-yellow-200",
      barFill: "bg-yellow-400",
      btnClass: "bg-yellow-500 hover:bg-yellow-600 text-white",
    };
  }
  if (normalized.includes("thu âm")) {
    return {
      cardBg: "bg-pink-50 border border-pink-200",
      accentText: "text-pink-700",
      barBg: "bg-pink-200",
      barFill: "bg-pink-400",
      btnClass: "bg-pink-500 hover:bg-pink-600 text-white",
    };
  }
  if (normalized.includes("thiết kế")) {
    return {
      cardBg: "bg-rose-50 border border-rose-200",
      accentText: "text-rose-700",
      barBg: "bg-rose-200",
      barFill: "bg-rose-400",
      btnClass: "bg-rose-500 hover:bg-rose-600 text-white",
    };
  }
  if (normalized.includes("vfx")) {
    return {
      cardBg: "bg-indigo-50 border border-indigo-200",
      accentText: "text-indigo-700",
      barBg: "bg-indigo-200",
      barFill: "bg-indigo-500",
      btnClass: "bg-indigo-600 hover:bg-indigo-700 text-white",
    };
  }
  return {
    cardBg: "bg-slate-50 border border-slate-200",
    accentText: "text-slate-700",
    barBg: "bg-slate-200",
    barFill: "bg-slate-500",
    btnClass: "bg-slate-600 hover:bg-slate-700 text-white",
  };
}

function toEndOfDayIso(dateValue: string) {
  if (!dateValue) return undefined;
  const date = new Date(`${dateValue}T23:59:59`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

type JobEditModalState = {
  id: string;
  jobType: "standard" | "mini";
  title: string;
  description: string;
  month: string;
  jobCategory: string;
  projectName: string;
  workUnit: StandardWorkUnit;
  episodeLabel: string;
  dayLabel: string;
  workUnits: string;
  ratePerUnit: string;
  unitPrice: string;
  totalUnits: string;
  expiresAt: string;
  hasExpiry: boolean;
};

export default function Home() {
  const [view, setView] = useState<View>("LOGIN");
  const [directorPassInput, setDirectorPassInput] = useState("");
  const [passError, setPassError] = useState(false);

  // ── Shared Data ──────────────────────────────────────
  const [jobs, setJobs] = useState<Job[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // ── Director State ───────────────────────────────────
  const [newJobCategory, setNewJobCategory] = useState<string>(JOB_CATEGORY_OPTIONS[0]);
  const [newJobCategoryCustom, setNewJobCategoryCustom] = useState<string>("");
  const [newJobProject, setNewJobProject] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [newJobDesc, setNewJobDesc] = useState("");
  const [newJobRate, setNewJobRate] = useState("");
  const [newJobWorkUnit, setNewJobWorkUnit] = useState<StandardWorkUnit>("episode");
  const [newJobEpisodeLabel, setNewJobEpisodeLabel] = useState("");
  const [newJobDayLabel, setNewJobDayLabel] = useState("");
  const [newJobWorkUnits, setNewJobWorkUnits] = useState("1");
  const [newJobExpiresAt, setNewJobExpiresAt] = useState("");
  const [newJobHasExpiry, setNewJobHasExpiry] = useState(false);
  const [newEmployeeName, setNewEmployeeName] = useState("");
  const [directorTab, setDirectorTab] = useState<"jobs" | "employees" | "approvals" | "salary">("jobs");

  // ── Employee State ───────────────────────────────────
  const [currentEmployee, setCurrentEmployee] = useState<Employee | null>(null);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [claimPercentage, setClaimPercentage] = useState<number>(100);
  const [customPercentage, setCustomPercentage] = useState<string>("");
  const [selectedMonth, setSelectedMonth] = useState<string>(currentYM());
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [employeeView, setEmployeeView] = useState<"market" | "profile">("market");

  // Load avatar từ localStorage khi đăng nhập
  useEffect(() => {
    if (currentEmployee) {
      const saved = localStorage.getItem(`avatar_${currentEmployee.id}`);
      setAvatarUrl(saved || null);
    } else {
      setAvatarUrl(null);
    }
  }, [currentEmployee]);

  // ── Director extra state ─────────────────────────────
  const [editingEmployee, setEditingEmployee] = useState<{ id: string; name: string } | null>(null);
  const [profileModal, setProfileModal] = useState<Employee | null>(null);
  const [profileForm, setProfileForm] = useState<Record<string, string>>({});
  const [directorMonth, setDirectorMonth] = useState<string>(currentYM());
  const [jobSearch, setJobSearch] = useState("");
  const [jobSort, setJobSort] = useState<"newest" | "oldest">("newest");
  const [selectedJobIds, setSelectedJobIds] = useState<Set<string>>(new Set());
  const [jobProjectFilter, setJobProjectFilter] = useState("all");
  // The grid, all jobs and jobs without a project are distinct views.
  const [directorProject, setDirectorProject] = useState<string | null | undefined>(undefined);
  const gridPosition = useRef<{ top: number; trigger: HTMLElement | null }>({ top: 0, trigger: null });
  const projectHeading = useRef<HTMLHeadingElement>(null);
  const [jobCategoryFilter, setJobCategoryFilter] = useState("all");
  const [directorJobMonthFilter, setDirectorJobMonthFilter] = useState(RECENT_JOB_MONTH_FILTER);
  const [employeeJobMonthFilter, setEmployeeJobMonthFilter] = useState(RECENT_JOB_MONTH_FILTER);
  const [marketFilter, setMarketFilter] = useState<"all" | "onsite" | "postprod" | "mini">("all");

  // ── Create mode: "none" | "postprod" | "mini" | "shooting" ──
  const [createMode, setCreateMode] = useState<"none" | "postprod" | "mini" | "shooting">("none");

  const inProjectGrid = directorProject === undefined && createMode === "none";

  // mini (hậu kỳ mini)
  const [newJobUnitPrice, setNewJobUnitPrice] = useState("");
  const [newJobTotalUnits, setNewJobTotalUnits] = useState("");
  const [miniTitle, setMiniTitle] = useState("");
  const [miniDesc, setMiniDesc] = useState("");

  // shooting schedule
  const [shootProjectType, setShootProjectType] = useState<ShootingProjectType>("aep");
  const [shootFilmName, setShootFilmName] = useState("");
  const [shootDateInput, setShootDateInput] = useState("");
  const [shootCalendarMonth, setShootCalendarMonth] = useState(currentYM());
  const [shootEpisodeLabel, setShootEpisodeLabel] = useState("1");
  const [shootEpisodeStart, setShootEpisodeStart] = useState("1");
  const [shootScheduleItems, setShootScheduleItems] = useState<ShootingScheduleItem[]>(() => createShootingScheduleItems("aep"));

  const [approvingItem, setApprovingItem] = useState<{ jobId: string; assignmentId: string; jobTitle: string; empName: string; salary: number } | null>(null);
  const [approveNote, setApproveNote] = useState("");
  const [copySuccess, setCopySuccess] = useState(false);
  const [staffingDayModal, setStaffingDayModal] = useState<ShootingCalendarDay | null>(null);
  const [staffingSelections, setStaffingSelections] = useState<Record<string, string>>({});

  // ── Manual salary entries ────────────────────────────
  const [manualEntries, setManualEntries] = useState<Record<string, ManualEntry[]>>({});
  const [manualModal, setManualModal] = useState<{ emp: Employee } | null>(null);
  const [manualTitle, setManualTitle] = useState("");
  const [manualAmount, setManualAmount] = useState("");
  const [manualNote, setManualNote] = useState("");

  const [showSalaryPreview, setShowSalaryPreview] = useState(false);
  const [qrPreview, setQrPreview] = useState<{ name: string; amount: number; url: string } | null>(null);
  const [empStatusByMonth, setEmpStatusByMonth] = useState<Record<string, Record<string, 'official' | 'probation'>>>({});
  const [payrollContractSalaryByMonth, setPayrollContractSalaryByMonth] = useState<PayrollContractSalaryByMonth>({});
  const [payrollContractSalaryDrafts, setPayrollContractSalaryDrafts] = useState<Record<string, string>>({});
  const [showContractModal, setShowContractModal] = useState(false);
  const [selectedContractEmps, setSelectedContractEmps] = useState<string[]>([]);

  // ── Share job state ──────────────────────────────────
  const [sharingItem, setSharingItem] = useState<{ jobId: string; assignmentId: string; jobTitle: string; currentPct: number; isMini?: boolean; currentUnits?: number } | null>(null);
  const [sharePercInput, setSharePercInput] = useState("");
  const [miniClaimJob, setMiniClaimJob] = useState<Job | null>(null);
  const [miniClaimUnits, setMiniClaimUnits] = useState("1");
  const [miniDoneModal, setMiniDoneModal] = useState<{ job: Job; assignment: JobAssignment } | null>(null);
  // Employee self-service profile state
  const [empProfileFormState, setEmpProfileFormState] = useState<Record<string, string>>({});
  const [empProfileSaving, setEmpProfileSaving] = useState(false);
  const [empProfileSaved, setEmpProfileSaved] = useState(false);
  const [miniDoneUnits, setMiniDoneUnits] = useState("");

  // ── Edit date modal (salary tab) ────────────────────
  const [dateEditModal, setDateEditModal] = useState<{
    job: Job; assignment: JobAssignment;
    createdAt: string; approvedAt: string;
  } | null>(null);
  const [jobEditModal, setJobEditModal] = useState<JobEditModalState | null>(null);

  // ── Bulk select (employee) ───────────────────────────
  const [bulkMode, setBulkMode] = useState<"claim" | "done" | null>(null);
  const [bulkSelected, setBulkSelected] = useState<Set<string>>(new Set());

  const [jobAiReclassifying, setJobAiReclassifying] = useState(false);
  const [jobAiReclassifyNotice, setJobAiReclassifyNotice] = useState<{ tone: "info" | "success" | "error"; text: string } | null>(null);

  const projectSuggestions = useMemo(
    () => Array.from(new Set(
      jobs
        .map((job) => job.projectName?.trim())
        .filter((value): value is string => !!value)
    )).sort((left, right) => left.localeCompare(right, "vi")),
    [jobs]
  );

  const jobCategoryOptions = useMemo(
    () => Array.from(new Set(jobs.map((job) => getJobCategoryLabel(job)))).sort((left, right) => left.localeCompare(right, "vi")),
    [jobs]
  );

  const jobMonthOptions = useMemo(() => {
    const monthSet = getRecentJobMonths();
    jobs.forEach((job) => monthSet.add(getJobActivityMonth(job)));
    return sortYearMonthsCurrentFirst(monthSet);
  }, [jobs]);

  const uncategorizedStandardJobs = useMemo(
    () => jobs.filter((job) => job.jobType !== "mini" && !job.jobCategory?.trim()),
    [jobs]
  );

  const parsedNewJobEpisodes = useMemo(
    () => parseEpisodeLabelInput(newJobEpisodeLabel),
    [newJobEpisodeLabel]
  );

  const parsedNewJobDays = useMemo(
    () => parseDayLabelInput(newJobDayLabel),
    [newJobDayLabel]
  );

  const standardJobTitlePreview = useMemo(
    () => buildStandardJobTitle(
      newJobCategory === "Khác" ? newJobCategoryCustom.trim() : newJobCategory,
      newJobProject,
      newJobWorkUnit === "episode"
        ? (parsedNewJobEpisodes.count === 1 ? parsedNewJobEpisodes.items[0] : "")
        : ""
    ),
    [newJobCategory, newJobCategoryCustom, newJobProject, newJobWorkUnit, parsedNewJobEpisodes]
  );

  const standardJobTotalPreview = useMemo(
    () => (Number(newJobRate) || 0) * (
      newJobWorkUnit === "episode"
        ? (parsedNewJobEpisodes.count > 0 ? parsedNewJobEpisodes.count : (Number(newJobWorkUnits) || 0))
        : (parsedNewJobDays.count > 0 ? parsedNewJobDays.count : (Number(newJobWorkUnits) || 0))
    ),
    [newJobRate, newJobWorkUnits, newJobWorkUnit, parsedNewJobDays, parsedNewJobEpisodes]
  );

  const parsedShootEpisodes = useMemo(
    () => parseEpisodeLabelInput(shootEpisodeLabel, shootProjectType === "aep" ? Number(shootEpisodeStart) : 1),
    [shootEpisodeLabel, shootEpisodeStart, shootProjectType]
  );

  const parsedShootDates = useMemo(
    () => parseShootingDateInput(shootDateInput),
    [shootDateInput]
  );

  const shootCalendarCells = useMemo(
    () => getCalendarMonthCells(shootCalendarMonth),
    [shootCalendarMonth]
  );

  const selectedShootDateKeys = useMemo(
    () => new Set(parsedShootDates.items.map(formatIsoDateParts)),
    [parsedShootDates]
  );

  const validShootScheduleItems = useMemo(
    () => shootScheduleItems.filter((item) => item.enabled && item.name.trim() && item.jobCategory.trim() && Number(item.ratePerUnit) > 0),
    [shootScheduleItems]
  );

  const hasShootEpisodeItems = validShootScheduleItems.some((item) => item.workUnit === "episode");
  const shootEpisodeUnitLabel = getShootingEpisodeUnitLabel(shootProjectType);
  const shootEpisodeCount = parsedShootEpisodes.count > 0 ? parsedShootEpisodes.count : 0;
  const shootDateCount = parsedShootDates.count > 0 ? parsedShootDates.count : 0;
  const shootScheduleJobCount = validShootScheduleItems.reduce(
    (total, item) => total + (item.workUnit === "episode" ? getShootingScheduleItemQuantity(item, shootEpisodeCount) : getShootingDayStaffQuantity(item) * shootDateCount),
    0
  );
  const shootScheduleTotalPreview = validShootScheduleItems.reduce(
    (total, item) => total + (Number(item.ratePerUnit) || 0) * (item.workUnit === "episode" ? getShootingScheduleItemQuantity(item, shootEpisodeCount) : getShootingDayStaffQuantity(item) * shootDateCount),
    0
  );

  const projectJobs = useMemo(() => directorProject == null
    ? jobs
    : jobs.filter(job => (job.projectName?.trim() ?? "") === directorProject), [jobs, directorProject]);

  const shootingCalendarDays = useMemo(() => {
    const byDate = new Map<string, ShootingCalendarDay>();
    const scheduleJobsByGroup = new Map<string, Job[]>();

    for (const job of projectJobs) {
      const isScheduleJob = job.groupName?.includes("Lịch quay") || job.description?.includes("Lịch quay");
      const groupKey = job.groupId || job.groupName;
      if (!isScheduleJob || !groupKey) continue;
      const groupJobs = scheduleJobsByGroup.get(groupKey) ?? [];
      groupJobs.push(job);
      scheduleJobsByGroup.set(groupKey, groupJobs);
    }

    for (const job of projectJobs) {
      const isScheduleJob = (job.groupName?.includes("Lịch quay") || job.description?.includes("Lịch quay")) && job.workUnit === "day";
      if (!isScheduleJob || !job.expiresAt) continue;
      const dateParts = getIsoDateParts(job.expiresAt.slice(0, 10));
      if (!dateParts) continue;
      const dateKey = `${dateParts.ym}-${String(dateParts.day).padStart(2, "0")}`;
      const existing = byDate.get(dateKey) ?? {
        dateKey,
        fullLabel: dateParts.fullLabel,
        shortLabel: dateParts.shortLabel,
        ym: dateParts.ym,
        day: dateParts.day,
        projects: new Set<string>(),
        groups: new Set<string>(),
        jobs: [],
        jobCount: 0,
        totalSalary: 0,
      };
      const groupKey = job.groupId || job.groupName;
      const relatedJobs = (groupKey ? scheduleJobsByGroup.get(groupKey) ?? [job] : [job])
        .filter((relatedJob) => {
          if (relatedJob.workUnit !== "day") return true;
          if (!relatedJob.expiresAt) return false;
          const relatedDateParts = getIsoDateParts(relatedJob.expiresAt.slice(0, 10));
          if (!relatedDateParts) return false;
          return `${relatedDateParts.ym}-${String(relatedDateParts.day).padStart(2, "0")}` === dateKey;
        });
      for (const relatedJob of relatedJobs) {
        if (existing.jobs.some((existingJob) => existingJob.id === relatedJob.id)) continue;
        if (relatedJob.projectName?.trim()) existing.projects.add(relatedJob.projectName.trim());
        if (relatedJob.groupName?.trim()) existing.groups.add(relatedJob.groupName.trim());
        existing.jobs.push(relatedJob);
        existing.totalSalary += Number(relatedJob.totalSalary) || 0;
      }
      existing.jobCount = existing.jobs.length;
      byDate.set(dateKey, existing);
    }

    return Array.from(byDate.values())
      .map((day) => ({
        ...day,
        projectList: Array.from(day.projects).sort((left, right) => left.localeCompare(right, "vi")),
        groupList: Array.from(day.groups).sort((left, right) => left.localeCompare(right, "vi")),
      }))
      .sort((left, right) => right.dateKey.localeCompare(left.dateKey));
  }, [projectJobs]);

  const filteredShootingCalendarDays = useMemo(
    () => shootingCalendarDays.filter((day) => matchesJobMonthFilter(day.ym, directorJobMonthFilter)),
    [shootingCalendarDays, directorJobMonthFilter]
  );

  const editJobTotalPreview = useMemo(() => {
    if (!jobEditModal) return 0;
    if (jobEditModal.jobType === "mini") {
      return (Number(jobEditModal.unitPrice) || 0) * (Number(jobEditModal.totalUnits) || 0);
    }
    const parsedEpisodes = parseEpisodeLabelInput(jobEditModal.episodeLabel);
    const parsedDays = parseDayLabelInput(jobEditModal.dayLabel);
    const effectiveWorkUnits = jobEditModal.workUnit === "episode"
      ? (parsedEpisodes.count > 0 ? parsedEpisodes.count : (Number(jobEditModal.workUnits) || 0))
      : (parsedDays.count > 0 ? parsedDays.count : (Number(jobEditModal.workUnits) || 0));
    return (Number(jobEditModal.ratePerUnit) || 0) * effectiveWorkUnits;
  }, [jobEditModal]);

  // ─────────────────────────────────────────────────────
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const requestNumber = useRef(0);
  const employeeId = currentEmployee?.id;
  const fetchAll = useCallback(async () => {
    const request = ++requestNumber.current;
    setLoading(true);
    try {
      if (view === "LOGIN") {
        const list: Employee[] = await loadData("/api/employees?directory=1");
        if (request !== requestNumber.current) return;
        setEmployees(list);
        const saved = localStorage.getItem("savedEmployeeId");
        const found = list.find((e) => e.id === saved && e.isActive !== false);
        if (found) {
          setCurrentEmployee(found);
          setView("EMPLOYEE");
        }
      } else {
        const [allJobs, list, manual, status, salaries] = await Promise.all([
          loadData("/api/jobs"),
          loadData(view === "DIRECTOR" ? "/api/employees" : "/api/employees?employeeId=" + encodeURIComponent(employeeId || "")),
          loadData(view === "DIRECTOR" ? "/api/manual-salary" : "/api/manual-salary?employeeId=" + encodeURIComponent(employeeId || "")),
          view === "DIRECTOR" ? loadData("/api/settings/employment_status") : null,
          view === "DIRECTOR" ? loadData("/api/settings/payroll_contract_salaries") : null,
        ]);
        if (request !== requestNumber.current) return;
        const grouped: Record<string, ManualEntry[]> = {};
        for (const entry of manual as ManualEntry[]) {
          (grouped[entry.month] ??= []).push(entry);
        }
        setJobs(allJobs);
        setEmployees(list);
        setManualEntries(grouped);
        if (view === "DIRECTOR") {
          setEmpStatusByMonth(status ?? {});
          setPayrollContractSalaryByMonth(normalizePayrollContractSalarySettings(salaries));
        } else {
          const current = list.find((e: Employee) => e.id === employeeId && e.isActive !== false);
          if (current) setCurrentEmployee(current);
          else {
            localStorage.removeItem("savedEmployeeId");
            setCurrentEmployee(null);
            setView("LOGIN");
          }
        }
      }
      setLoadError("");
    } catch {
      if (request === requestNumber.current) setLoadError("Không tải đủ dữ liệu. Vui lòng thử lại.");
    } finally {
      if (request === requestNumber.current) setLoading(false);
    }
  }, [view, employeeId]);

  useEffect(() => {
    if (localStorage.getItem("director_session") === "1") setView("DIRECTOR");
    setReady(true);
  }, []);

  useEffect(() => {
    if (ready) void fetchAll();
  }, [ready, fetchAll]);

  const loadWarning = loadError && (
    <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      {loadError}
      <button onClick={() => void fetchAll()} disabled={loading} className="ml-2 underline font-semibold">Tải lại</button>
    </div>
  );

  function resetJobFilters() {
    setDirectorJobMonthFilter(ALL_JOB_MONTH_FILTER);
    setJobCategoryFilter("all");
    setJobSearch("");
    setSelectedJobIds(new Set());
  }

  function focusProjectHeader() {
    requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      projectHeading.current?.focus({ preventScroll: true });
    });
  }

  function selectProject(name: string | null) {
    setDirectorProject(name);
    resetJobFilters();
    setAssigneeId("");
    focusProjectHeader();
  }

  function startProjectJob(project: string) {
    resetShootingScheduleForm();
    setNewJobProject(project);
    setShootFilmName(project);
    setAssigneeId("");
    setCreateMode("postprod");
    focusProjectHeader();
  }

  function returnToProjects() {
    setDirectorProject(undefined);
    setCreateMode("none");
    resetJobFilters();
    requestAnimationFrame(() => {
      window.scrollTo(0, gridPosition.current.top);
      gridPosition.current.trigger?.focus({ preventScroll: true });
    });
  }

  function cancelProjectJob() {
    if (directorProject === undefined) returnToProjects();
    else {
      setCreateMode("none");
      focusProjectHeader();
    }
  }

  const assigneeField = (
    <label className="block text-sm font-medium text-gray-700">
      Giao cho
      <select className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
        <option value="">Để nhân viên tự nhận</option>
        {employees.filter(e => e.isActive !== false).map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select>
    </label>
  );

  const savePayrollContractSalary = async (empId: string, month: string, rawValue: string | number) => {
    const amount = normalizePayrollContractSalary(rawValue);
    const draftKey = `${month}:${empId}`;
    const previous = payrollContractSalaryByMonth;
    const next = {
      ...payrollContractSalaryByMonth,
      [month]: {
        ...(payrollContractSalaryByMonth[month] ?? {}),
        [empId]: amount,
      },
    };
    setPayrollContractSalaryByMonth(next);
    setPayrollContractSalaryDrafts((prev) => {
      const updated = { ...prev };
      delete updated[draftKey];
      return updated;
    });
    try {
      const res = await fetch("/api/settings/payroll_contract_salaries", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!res.ok) throw new Error("save failed");
    } catch {
      setPayrollContractSalaryByMonth(previous);
      window.alert("Không lưu được Lương HĐ. Vui lòng thử lại.");
    }
  };

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(amount);

  // ─── Auth ────────────────────────────────────────────
  const handleDirectorLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (directorPassInput === DIRECTOR_PASS) {
      setLoading(true);
      setView("DIRECTOR");
      setPassError(false);
      setDirectorPassInput("");
      localStorage.setItem("director_session", "1");
    } else {
      setPassError(true);
    }
  };

  const handleEmployeeLogin = (emp: Employee) => {
    setCurrentEmployee(emp);
    setView("EMPLOYEE");
    localStorage.setItem("savedEmployeeId", emp.id);
  };

  const handleLogout = () => {
    requestNumber.current++;
    setLoading(true);
    setView("LOGIN");
    setDirectorTab("jobs");
    setDirectorMonth(currentYM());
    setSelectedMonth(currentYM());
    setPayrollContractSalaryDrafts({});
    setSelectedContractEmps([]);
    setCreateMode("none");
    setEmployeeView("market");
    setShowSalaryPreview(false);
    setSelectedJob(null);
    setEmployees([]);
    setJobs([]);
    setManualEntries({});
    setProfileModal(null);
    setEmployeeJobMonthFilter(RECENT_JOB_MONTH_FILTER);
    setBulkSelected(new Set());
    setBulkMode(null);
    setMiniDoneModal(null);
    setSharingItem(null);
    setMiniClaimJob(null);
    setQrPreview(null);
    setShowContractModal(false);
    setJobEditModal(null);
    setManualModal(null);
    setApprovingItem(null);
    setStaffingDayModal(null);
    setDateEditModal(null);
    setDirectorProject(undefined);
    setJobProjectFilter("all");
    resetJobFilters();
    gridPosition.current = { top: 0, trigger: null };
    setCurrentEmployee(null);
    localStorage.removeItem("savedEmployeeId");
    localStorage.removeItem("director_session");
  };

  // ─── Director: Create Job ───────────────────────────
  const handleCreateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    const projectName = newJobProject.trim();
    const effectiveCategory = newJobCategory === "Khác" ? newJobCategoryCustom.trim() : newJobCategory;
    const workUnits = newJobWorkUnit === "episode"
      ? (parsedNewJobEpisodes.count > 0 ? parsedNewJobEpisodes.count : Number(newJobWorkUnits))
      : (parsedNewJobDays.count > 0 ? parsedNewJobDays.count : Number(newJobWorkUnits));
    const ratePerUnit = Number(newJobRate);
    if (!effectiveCategory || !projectName || !Number.isFinite(workUnits) || workUnits <= 0 || !Number.isFinite(ratePerUnit) || ratePerUnit <= 0) return;

    const title = standardJobTitlePreview || buildStandardJobTitle(effectiveCategory, projectName, newJobWorkUnit === "episode" ? parsedNewJobEpisodes.normalized : "");
    const expiresAt = newJobHasExpiry ? toEndOfDayIso(newJobExpiresAt) : undefined;
    setSubmitting(true);
    try {
      if (newJobWorkUnit === "episode" && parsedNewJobEpisodes.count > 1) {
        await checkedFetch("/api/jobs/batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jobs: parsedNewJobEpisodes.items.map((episode) => ({
              title: buildStandardJobTitle(effectiveCategory, projectName, episode),
              description: newJobDesc.trim(),
              totalSalary: ratePerUnit,
              month: currentYM(),
              jobType: "standard",
              jobCategory: effectiveCategory,
              projectName,
              assigneeId: assigneeId || undefined,
              workUnit: "episode",
              episodeLabel: episode,
              workUnits: 1,
              ratePerUnit,
              ...(expiresAt ? { expiresAt } : {}),
            })),
          }),
        });
      } else {
        await checkedFetch("/api/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            description: newJobDesc.trim(),
            totalSalary: workUnits * ratePerUnit,
            jobType: "standard",
            jobCategory: effectiveCategory,
            projectName,
            assigneeId: assigneeId || undefined,
            workUnit: newJobWorkUnit,
            ...(newJobWorkUnit === "episode" && parsedNewJobEpisodes.normalized ? { episodeLabel: parsedNewJobEpisodes.normalized } : {}),
            ...(newJobWorkUnit === "day" && parsedNewJobDays.normalized ? { dayLabel: parsedNewJobDays.normalized } : {}),
            workUnits,
            ratePerUnit,
            ...(expiresAt ? { expiresAt } : {}),
          }),
        });
      }
      setNewJobCategory(JOB_CATEGORY_OPTIONS[0]);
      setNewJobCategoryCustom("");
      setNewJobProject("");
      selectProject(projectName);
      setNewJobDesc("");
      setNewJobRate("");
      setNewJobWorkUnit("episode");
      setNewJobEpisodeLabel("");
      setNewJobDayLabel("");
      setNewJobWorkUnits("1");
      setNewJobExpiresAt("");
      setNewJobHasExpiry(false);
      setCreateMode("none");
      await fetchAll();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Chưa tạo được công việc.");
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Director: Create Mini Clips job ─────────────────
  const handleCreateMiniJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newJobProject.trim() || !miniTitle.trim() || !newJobUnitPrice || !newJobTotalUnits) return;
    setSubmitting(true);
    try {
      await checkedFetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: miniTitle.trim(),
          projectName: newJobProject.trim(),
          assigneeId: assigneeId || undefined,
          description: miniDesc,
          totalSalary: Number(newJobUnitPrice) * Number(newJobTotalUnits),
          jobType: "mini",
          unitPrice: Number(newJobUnitPrice),
          totalUnits: Number(newJobTotalUnits),
        }),
      });
      setMiniTitle(""); setMiniDesc(""); setNewJobUnitPrice(""); setNewJobTotalUnits("");
      selectProject(newJobProject.trim());
      setNewJobProject("");
      setCreateMode("none");
      await fetchAll();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Chưa tạo được công việc.");
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Director: Create Shooting Day ───────────────────
  const resetShootingScheduleForm = () => {
    setShootFilmName("");
    setShootDateInput("");
    setShootCalendarMonth(currentYM());
    setShootEpisodeLabel("1");
    setShootEpisodeStart("1");
    setShootProjectType("aep");
    setShootScheduleItems(createShootingScheduleItems("aep"));
  };

  const handleToggleShootDate = (isoDate: string) => {
    const nextDates = new Set(parsedShootDates.items.map(formatIsoDateParts));
    if (nextDates.has(isoDate)) {
      nextDates.delete(isoDate);
    } else {
      nextDates.add(isoDate);
    }
    setShootDateInput(Array.from(nextDates).sort((left, right) => left.localeCompare(right)).join(" "));
  };

  const handleCreateShootingDay = async () => {
    const projectName = shootFilmName.trim();
    const shootDates = parsedShootDates.items;
    const activeItems = validShootScheduleItems;
    const hasEpisodeItems = activeItems.some((item) => item.workUnit === "episode");
    if (!projectName || shootDates.length === 0 || activeItems.length === 0 || (hasEpisodeItems && parsedShootEpisodes.count === 0)) return;
    setSubmitting(true);
    try {
      const groupId = createClientId();
      const projectTypeLabel = SHOOTING_PROJECT_TYPE_OPTIONS.find((option) => option.value === shootProjectType)?.label ?? "Lịch quay";
      const episodeUnitTitle = getShootingEpisodeUnitLabel(shootProjectType).replace(/^./, (letter) => letter.toUpperCase());
      const dateLabel = shootDates.length === 1 ? shootDates[0].shortLabel : `${shootDates[0].shortLabel} +${shootDates.length - 1} ngày`;
      const fullDateLabel = shootDates.map((date) => date.fullLabel).join(", ");
      const primaryMonth = shootDates[0].ym;
      const groupName = `Lịch quay ${projectTypeLabel} - ${projectName} ${dateLabel}`;
      const description = `Lịch quay ${fullDateLabel} - ${projectTypeLabel} - ${projectName}`;
      const jobsToCreate: Array<{
        title: string;
        description: string;
        totalSalary: number;
        month: string;
        expiresAt?: string;
        groupId: string;
        groupName: string;
        jobType: "standard";
        jobCategory: string;
        projectName: string;
        workUnit: StandardWorkUnit;
        episodeLabel?: string;
        dayLabel?: string;
        workUnits: number;
        ratePerUnit: number;
      }> = [];

      for (const item of activeItems) {
        const itemName = item.name.trim();
        const jobCategory = item.jobCategory.trim();
        const ratePerUnit = Number(item.ratePerUnit);
        if (item.workUnit === "episode") {
          const episodesToCreate = parsedShootEpisodes.items.slice(0, getShootingScheduleItemQuantity(item, parsedShootEpisodes.items.length));
          for (const episode of episodesToCreate) {
            jobsToCreate.push({
              title: buildShootingScheduleJobTitle(itemName, projectName, episode, "episode", episodeUnitTitle),
              description,
              totalSalary: ratePerUnit,
              month: primaryMonth,
              groupId,
              groupName,
              jobType: "standard",
              jobCategory,
              projectName,
              workUnit: "episode",
              episodeLabel: episode,
              workUnits: 1,
              ratePerUnit,
            });
          }
        } else {
          const quantityPerDay = getShootingDayStaffQuantity(item);
          for (const dateParts of shootDates) {
            const expiresAt = new Date(dateParts.year, dateParts.month - 1, dateParts.day, 23, 59, 59, 999).toISOString();
            for (let index = 1; index <= quantityPerDay; index += 1) {
              jobsToCreate.push({
                title: `${buildShootingScheduleJobTitle(itemName, projectName, dateParts.shortLabel, "day")}${quantityPerDay > 1 ? ` #${index}` : ""}`,
                description,
                totalSalary: ratePerUnit,
                month: dateParts.ym,
                expiresAt,
                groupId,
                groupName,
                jobType: "standard",
                jobCategory,
                projectName,
                workUnit: "day",
                dayLabel: dateParts.shortLabel,
                workUnits: 1,
                ratePerUnit,
              });
            }
          }
        }
      }

      const res = await fetch("/api/jobs/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobs: jobsToCreate }),
      });
      if (!res.ok) throw new Error("Không thể tạo lịch quay");
      const createdJobs = await res.json();
      if (!Array.isArray(createdJobs) || createdJobs.length !== jobsToCreate.length) {
        throw new Error(`Tạo thiếu job: ${Array.isArray(createdJobs) ? createdJobs.length : 0}/${jobsToCreate.length}`);
      }

      selectProject(projectName);
      resetShootingScheduleForm();
      setCreateMode("none");
      await fetchAll();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Không thể tạo lịch quay");
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Director: Create Employee ───────────────────────

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmployeeName.trim()) return;
    setSubmitting(true);
    try {
      await fetch("/api/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newEmployeeName.trim() }),
      });
      setNewEmployeeName("");
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Director: Approve ───────────────────────────────
  const handleApprove = async (jobId: string, assignmentId: string, note?: string) => {
    setSubmitting(true);
    try {
      await checkedFetch(`/api/jobs/${jobId}/assignments/${assignmentId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note }),
      });
      setApprovingItem(null);
      setApproveNote("");
      await fetchAll();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Không thể cập nhật. Hãy thử lại.");
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveAllPending = async () => {
    if (pendingApprovals.length === 0) return;
    if (!confirm(`Duyệt tất cả ${pendingApprovals.length} phần việc đang chờ duyệt?`)) return;

    setSubmitting(true);
    try {
      // Several approvals can affect the same job or employee balance.
      for (const { job, assignment } of pendingApprovals) {
        await checkedFetch("/api/jobs/" + job.id + "/assignments/" + assignment.id + "/approve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
      }
      setApprovingItem(null);
      setApproveNote("");
      await fetchAll();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Không thể cập nhật. Hãy thử lại.");
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Director: Reject (trả lại đang làm) ────────────────────────────────
  const handleReject = async (jobId: string, assignmentId: string) => {
    setSubmitting(true);
    try {
      await checkedFetch(`/api/jobs/${jobId}/assignments/${assignmentId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      await fetchAll();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Không thể cập nhật. Hãy thử lại.");
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Director: Delete Job ────────────────────────────
  const handleDeleteJob = async (jobId: string) => {
    if (!confirm("Xoá job này? Hành động không thể hoàn tác.")) return;
    setSubmitting(true);
    try {
      await fetch(`/api/jobs/${jobId}`, { method: "DELETE" });
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  const getShootingDayDeleteJobs = (day: ShootingCalendarDay) => {
    const scheduleGroupKeys = new Set(
      day.jobs
        .map((job) => job.groupId || job.groupName)
        .filter((groupKey): groupKey is string => !!groupKey)
    );

    return projectJobs.filter((job) => {
      const isScheduleJob = job.groupName?.includes("Lịch quay") || job.description?.includes("Lịch quay");
      const groupKey = job.groupId || job.groupName;
      return !!isScheduleJob && !!groupKey && scheduleGroupKeys.has(groupKey);
    });
  };

  const handleDeleteShootingDay = async (day: ShootingCalendarDay) => {
    const jobsToDelete = getShootingDayDeleteJobs(day);
    if (jobsToDelete.length === 0) return;
    const dateLabels = Array.from(new Set(jobsToDelete
      .filter((job) => job.workUnit === "day" && job.expiresAt)
      .map((job) => getIsoDateParts(job.expiresAt!.slice(0, 10))?.fullLabel)
      .filter(Boolean) as string[]
    )).sort((left, right) => left.localeCompare(right, "vi"));
    const preview = jobsToDelete.slice(0, 8).map((job) => `- ${job.title}`).join("\n");
    const more = jobsToDelete.length > 8 ? `\n...và ${jobsToDelete.length - 8} job khác` : "";
    const dateNote = dateLabels.length > 0 ? `\nCác ngày trong đợt: ${dateLabels.join(", ")}` : "";
    if (!confirm(`CẢNH BÁO: Xoá toàn bộ đợt quay ${day.groupList?.[0] ?? day.fullLabel}?${dateNote}\n\n${jobsToDelete.length} job sẽ bị xoá vĩnh viễn:\n${preview}${more}\n\nHành động này không thể hoàn tác.`)) return;

    setSubmitting(true);
    try {
      await Promise.all(jobsToDelete.map(async (job) => {
        const res = await fetch(`/api/jobs/${job.id}`, { method: "DELETE" });
        if (!res.ok) {
          const payload = await res.json().catch(() => null);
          throw new Error(payload?.error || `Không thể xoá job ${job.title}`);
        }
      }));
      setSelectedJobIds((prev) => {
        const next = new Set(prev);
        jobsToDelete.forEach((job) => next.delete(job.id));
        return next;
      });
      if (staffingDayModal?.dateKey === day.dateKey) setStaffingDayModal(null);
      await fetchAll();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Không thể xoá ngày quay");
    } finally {
      setSubmitting(false);
    }
  };

  const openJobEditModal = (job: Job) => {
    setJobEditModal({
      id: job.id,
      jobType: job.jobType === "mini" ? "mini" : "standard",
      title: job.title,
      description: job.description || "",
      month: job.month || job.createdAt.slice(0, 7),
      jobCategory: job.jobCategory || (job.jobType === "mini" ? "Mini" : JOB_CATEGORY_OPTIONS[0]),
      projectName: job.projectName || "",
      workUnit: job.workUnit === "day" ? "day" : "episode",
      episodeLabel: job.episodeLabel || "",
      dayLabel: job.dayLabel || "",
      workUnits: String(job.workUnits ?? 1),
      ratePerUnit: String(job.ratePerUnit ?? (job.workUnits ? Math.round(job.totalSalary / job.workUnits) : job.totalSalary ?? 0)),
      unitPrice: String(job.unitPrice ?? 0),
      totalUnits: String(job.totalUnits ?? 1),
      expiresAt: job.expiresAt ? new Date(job.expiresAt).toISOString().slice(0, 10) : "",
      hasExpiry: !!job.expiresAt,
    });
  };

  const handleSaveJobEdit = async () => {
    if (!jobEditModal) return;

    const expiresAt = jobEditModal.hasExpiry ? toEndOfDayIso(jobEditModal.expiresAt) : undefined;
    const parsedEditEpisodes = parseEpisodeLabelInput(jobEditModal.episodeLabel);
    const parsedEditDays = parseDayLabelInput(jobEditModal.dayLabel);
    const body = jobEditModal.jobType === "mini"
      ? {
          title: jobEditModal.title.trim(),
          description: jobEditModal.description,
          month: jobEditModal.month,
          projectName: jobEditModal.projectName.trim() || null,
          jobCategory: jobEditModal.jobCategory.trim() || null,
          totalUnits: Number(jobEditModal.totalUnits),
          unitPrice: Number(jobEditModal.unitPrice),
          totalSalary: (Number(jobEditModal.totalUnits) || 0) * (Number(jobEditModal.unitPrice) || 0),
          expiresAt: expiresAt ?? null,
        }
      : {
          title: jobEditModal.title.trim(),
          description: jobEditModal.description,
          month: jobEditModal.month,
          jobCategory: jobEditModal.jobCategory.trim() || null,
          projectName: jobEditModal.projectName.trim() || null,
          workUnit: jobEditModal.workUnit,
          ...(jobEditModal.workUnit === "episode" && parsedEditEpisodes.normalized
            ? { episodeLabel: parsedEditEpisodes.normalized }
            : { episodeLabel: null }),
          ...(jobEditModal.workUnit === "day" && parsedEditDays.normalized
            ? { dayLabel: parsedEditDays.normalized }
            : { dayLabel: null }),
          workUnits: jobEditModal.workUnit === "episode"
            ? (parsedEditEpisodes.count > 0 ? parsedEditEpisodes.count : Number(jobEditModal.workUnits))
            : (parsedEditDays.count > 0 ? parsedEditDays.count : Number(jobEditModal.workUnits)),
          ratePerUnit: Number(jobEditModal.ratePerUnit),
          totalSalary: (
            jobEditModal.workUnit === "episode"
              ? (parsedEditEpisodes.count > 0 ? parsedEditEpisodes.count : (Number(jobEditModal.workUnits) || 0))
              : (parsedEditDays.count > 0 ? parsedEditDays.count : (Number(jobEditModal.workUnits) || 0))
          ) * (Number(jobEditModal.ratePerUnit) || 0),
          expiresAt: expiresAt ?? null,
        };

    setSubmitting(true);
    try {
      const res = await fetch(`/api/jobs/${jobEditModal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(payload?.error || "Không thể cập nhật job.");
      }
      setJobEditModal(null);
      await fetchAll();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Không thể cập nhật job.");
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Director: Bulk Delete Jobs ──────────────────────
  const handleBulkDeleteJobs = async () => {
    if (selectedJobIds.size === 0) return;
    if (!confirm(`Xoá ${selectedJobIds.size} job đã chọn? Hành động không thể hoàn tác.`)) return;
    setSubmitting(true);
    try {
      await Promise.all([...selectedJobIds].map((id) => fetch(`/api/jobs/${id}`, { method: "DELETE" })));
      setSelectedJobIds(new Set());
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignStaffingDay = async () => {
    if (!staffingDayModal) return;
    const assignments = staffingDayModal.jobs
      .map((job) => {
        const employeeId = staffingSelections[job.id];
        const employee = employees.find((emp) => emp.id === employeeId);
        return { job, employee };
      })
      .filter((item): item is { job: Job; employee: Employee } => !!item.employee && item.job.assignments.reduce((sum, assignment) => sum + assignment.percentage, 0) < 100);

    if (assignments.length === 0) return;
    setSubmitting(true);
    try {
      await Promise.all(assignments.map(async ({ job, employee }) => {
        const res = await fetch(`/api/jobs/${job.id}/claim`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ employeeId: employee.id, employeeName: employee.name, percentage: 100 - job.assignments.reduce((sum, a) => sum + a.percentage, 0) }),
        });
        if (!res.ok) {
          const payload = await res.json().catch(() => null);
          throw new Error(payload?.error || "Không thể gán nhân sự");
        }
      }));
      setStaffingDayModal(null);
      setStaffingSelections({});
      await fetchAll();
    } catch (error) {
      alert(error instanceof Error ? error.message : "Không thể gán nhân sự");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAiReclassifyLegacyJobs = useCallback(async () => {
    if (uncategorizedStandardJobs.length === 0) {
      setJobAiReclassifyNotice({ tone: "info", text: "Không có job cũ nào chưa phân loại." });
      return;
    }

    setJobAiReclassifying(true);
    setJobAiReclassifyNotice({
      tone: "info",
      text: `AI đang phân loại lại ${uncategorizedStandardJobs.length} job cũ chưa phân loại...`,
    });

    try {
      const res = await fetch("/api/jobs/reclassify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobIds: uncategorizedStandardJobs.map((job) => job.id) }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        throw new Error(data?.error || "Không thể AI phân loại lại job cũ.");
      }

      await fetchAll();

      const updated = Number(data?.updated) || 0;
      const remaining = Number(data?.remaining) || 0;
      const warning = data?.warning ? ` ${data.warning}` : "";

      setJobAiReclassifyNotice({
        tone: updated > 0 ? "success" : "info",
        text: updated > 0
          ? `AI đã phân loại lại ${updated} job cũ.${remaining > 0 ? ` Còn ${remaining} job chưa chắc để bạn xem tay.` : ""}${warning}`
          : `AI chưa đủ chắc để phân loại thêm job nào.${warning}`,
      });
    } catch (error) {
      setJobAiReclassifyNotice({
        tone: "error",
        text: error instanceof Error ? error.message : "Không thể AI phân loại lại job cũ.",
      });
    } finally {
      setJobAiReclassifying(false);
    }
  }, [fetchAll, uncategorizedStandardJobs]);

  // ─── Director: Delete / Rename Employee ─────────────
  const handleDeleteEmployee = async (empId: string) => {
    if (!confirm("Xoá nhân viên này? Lịch sử công việc sẽ mất nếu có.")) return;
    setSubmitting(true);
    try {
      await fetch(`/api/employees/${empId}`, { method: "DELETE" });
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleEmployeeActive = async (emp: Employee) => {
    const action = emp.isActive === false ? "Cho nhân viên này làm lại?" : "Cho nhân viên này thôi việc?";
    if (!confirm(action)) return;
    setSubmitting(true);
    try {
      await fetch(`/api/employees/${emp.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: emp.isActive === false ? true : false }),
      });
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  const handleRenameEmployee = async () => {
    if (!editingEmployee || !editingEmployee.name.trim()) return;
    setSubmitting(true);
    try {
      await fetch(`/api/employees/${editingEmployee.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editingEmployee.name.trim() }),
      });
      setEditingEmployee(null);
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Employee: Claim Job ─────────────────────────────
  const handleClaimJob = async () => {
    if (!selectedJob || !currentEmployee) return;
    const isMini = selectedJob.jobType === "mini";
    if (!isMini) {
      const percentage = claimPercentage === -1 ? Number(customPercentage) : claimPercentage;
      if (percentage <= 0 || percentage > 100) { alert("Phần trăm không hợp lệ!"); return; }
    }
    setSubmitting(true);
    try {
      const body = isMini
        ? { employeeId: currentEmployee.id, employeeName: currentEmployee.name, units: 1 }
        : { employeeId: currentEmployee.id, employeeName: currentEmployee.name, percentage: claimPercentage === -1 ? Number(customPercentage) : claimPercentage };
      const res = await fetch(`/api/jobs/${selectedJob.id}/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) { alert(data.error || "Lỗi!"); return; }
      setSelectedJob(null); setClaimPercentage(100); setCustomPercentage("");
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Employee: Mark Done ─────────────────────────────
  const handleMarkDone = async (jobId: string, assignmentId: string, units?: number) => {
    setSubmitting(true);
    try {
      await checkedFetch(`/api/jobs/${jobId}/assignments/${assignmentId}/done`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(units !== undefined ? { units } : {}),
      });
      await fetchAll();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Không thể cập nhật. Hãy thử lại.");
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Employee: Bulk Claim ────────────────────────────
  const handleBulkClaim = async () => {
    if (!currentEmployee || bulkSelected.size === 0) return;
    setSubmitting(true);
    try {
      for (const jobId of bulkSelected) {
        await checkedFetch("/api/jobs/" + jobId + "/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ employeeId: currentEmployee.id, employeeName: currentEmployee.name, percentage: 100 }),
        });
      }
      setBulkMode(null);
      setBulkSelected(new Set());
      await fetchAll();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Không thể cập nhật. Hãy thử lại.");
      setBulkSelected(new Set());
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Employee: Bulk Done ─────────────────────────────
  const handleBulkDone = async () => {
    if (!currentEmployee || bulkSelected.size === 0) return;
    setSubmitting(true);
    try {
      for (const key of bulkSelected) {
        const [jobId, assignmentId] = key.split(":");
        await checkedFetch("/api/jobs/" + jobId + "/assignments/" + assignmentId + "/done", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
      }
      setBulkMode(null);
      setBulkSelected(new Set());
      await fetchAll();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Không thể cập nhật. Hãy thử lại.");
      setBulkSelected(new Set());
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Employee: Claim Mini Job (multi-clip) ─────────────
  const handleMiniClaim = async () => {
    if (!miniClaimJob || !currentEmployee) return;
    const units = Number(miniClaimUnits);
    const remaining = (miniClaimJob.totalUnits ?? 0) - miniClaimJob.assignments.reduce((s, a) => s + (a.units ?? 1), 0);
    if (!units || units < 1 || units > remaining) {
      alert(`Nhập số clip hợp lệ (1 – ${remaining})`); return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/jobs/${miniClaimJob.id}/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: currentEmployee.id, employeeName: currentEmployee.name, units }),
      });
      const data = await res.json();
      if (!res.ok) { alert(data.error || "Lỗi!"); return; }
      setMiniClaimJob(null); setMiniClaimUnits("1");
      await fetchAll();
    } finally { setSubmitting(false); }
  };

  // ─── Employee: Share Job ─────────────────────────────
  const handleShareJob = async () => {
    if (!sharingItem) return;
    // Mini: share by clip count
    if (sharingItem.isMini) {
      const units = Number(sharePercInput);
      if (!units || units <= 0 || units > (sharingItem.currentUnits ?? 1)) {
        alert(`Nhập số clip hợp lệ (1 – ${sharingItem.currentUnits})`); return;
      }
      setSubmitting(true);
      try {
        const res = await fetch(`/api/jobs/${sharingItem.jobId}/assignments/${sharingItem.assignmentId}/share`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ units }),
        });
        const data = await res.json();
        if (!res.ok) { alert(data.error || "Lỗi!"); return; }
        setSharingItem(null); setSharePercInput(""); await fetchAll();
      } finally { setSubmitting(false); }
      return;
    }
    const pct = Number(sharePercInput);
    if (!pct || pct <= 0 || pct > sharingItem.currentPct) {
      alert(`Nhập % hợp lệ (1 – ${sharingItem.currentPct})`);
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/jobs/${sharingItem.jobId}/assignments/${sharingItem.assignmentId}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ percentage: pct }),
      });
      const data = await res.json();
      if (!res.ok) { alert(data.error || "Lỗi!"); return; }
      setSharingItem(null);
      setSharePercInput("");
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  // ─────────────────────────────────────────────────────
  // Derived
  const pendingApprovals = jobs.flatMap((job) =>
    job.assignments
      .filter((a) => a.status === "PENDING_APPROVAL")
      .map((a) => ({ job, assignment: a }))
  );

  const myAssignments = jobs.flatMap((job) =>
    job.assignments
      .filter((a) => a.employeeId === currentEmployee?.id)
      .map((a) => ({ job, assignment: a }))
  );

  // Bao gồm cả tháng chỉ có lương nhập tay.
  const availableMonths = useMemo(() => {
    const monthSet = new Set<string>([currentYM(), ...Object.keys(manualEntries)]);
    jobs.forEach((job) => {
      const jm = job.month || job.createdAt.slice(0, 7);
      monthSet.add(jm);
      job.assignments.forEach((a) => {
        if (a.approvedAt) monthSet.add(getSalaryMonth(jm, a.approvedAt, a.assignedAt));
      });
    });
    return sortYearMonthsCurrentFirst(monthSet); // tháng hiện tại trước, sau đó mới nhất trước
  }, [jobs, manualEntries]);

  // ══════════════════════════════════════════════════════
  // LOGIN PAGE
  // ══════════════════════════════════════════════════════
  if (view === "LOGIN") {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md space-y-6">
          {/* Logo */}
          <div className="text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 bg-blue-600 rounded-2xl shadow-lg mb-4">
              <Briefcase className="w-8 h-8 text-white" />
            </div>
            <h1 className="text-3xl font-bold text-gray-900">Chợ Job Bình An</h1>
            <p className="text-gray-500 mt-1">Giao việc theo dự án và tính lương</p>
          </div>

          {/* Director Login */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
            <h2 className="font-semibold text-gray-700 mb-4 flex items-center gap-2">
              <BadgeCheck className="w-5 h-5 text-blue-500" />
              Đăng nhập Giám đốc
            </h2>
            <form onSubmit={handleDirectorLogin} className="space-y-3">
              <input
                type="password"
                value={directorPassInput}
                onChange={(e) => { setDirectorPassInput(e.target.value); setPassError(false); }}
                className={`w-full px-4 py-2.5 border rounded-lg outline-none focus:ring-2 focus:ring-blue-500 ${passError ? "border-red-400" : "border-gray-300"}`}
                placeholder="Nhập mật khẩu..."
              />
              {passError && (
                <p className="text-red-500 text-sm flex items-center gap-1">
                  <AlertCircle className="w-4 h-4" /> Mật khẩu không đúng!
                </p>
              )}
              <button type="submit" className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-lg font-medium transition-colors">
                Đăng nhập
              </button>
            </form>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
            <h2 className="font-semibold text-gray-700 mb-4 flex items-center gap-2">
              <Users className="w-5 h-5 text-green-500" />
              Đăng nhập Nhân viên
            </h2>
            <EmployeeList
              onLogin={handleEmployeeLogin}
              employees={employees}
              loading={loading}
              loadWarning={loadWarning}
            />
          </div>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════
  // DIRECTOR PAGE
  // ══════════════════════════════════════════════════════
  if (view === "DIRECTOR") {
    const gridActive = directorTab === "jobs" && inProjectGrid;
    const directorWidth = gridActive ? "max-w-7xl" : "max-w-5xl";
    return (
      <div className="min-h-screen bg-gray-50">
        <header className="bg-white shadow-sm border-b border-gray-200 sticky top-0 z-10">
          <div className={directorWidth + " mx-auto px-4 py-3 flex justify-between items-center"}>
            <div className="flex items-center gap-2 text-blue-600">
              <Briefcase className="w-5 h-5" />
              <h1 className="text-lg font-bold hidden sm:block">Chợ Job Bình An</h1>
              <span className="text-xs bg-blue-100 text-blue-700 font-medium px-2 py-0.5 rounded-full">Giám đốc</span>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => void fetchAll()} disabled={loading}
                aria-label="Làm mới dữ liệu"
                className="p-2 text-gray-400 hover:text-blue-600 hover:bg-gray-100 rounded-lg transition-colors disabled:opacity-50">
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              </button>
              <button aria-label="Đăng xuất" onClick={handleLogout} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-red-600 p-2 hover:bg-gray-100 rounded-lg transition-colors">
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Đăng xuất</span>
              </button>
            </div>
          </div>
          {/* Tabs */}
          <div className={directorWidth + " mx-auto px-3 sm:px-4 flex gap-1 pb-2 overflow-x-auto hide-scrollbar"}>
            {(["jobs", "approvals", "salary", "employees"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => {
                  if (directorTab === "jobs" && tab === "jobs" && !inProjectGrid) returnToProjects();
                  else setDirectorTab(tab);
                }}
                className={`shrink-0 flex-1 sm:flex-none px-3 py-1.5 rounded-md text-sm font-medium transition-colors relative ${directorTab === tab ? "bg-blue-600 text-white" : "text-gray-500 hover:bg-gray-100"}`}
              >
                {tab === "jobs" && "Dự án"}
                {tab === "employees" && "Nhân sự"}
                {tab === "salary" && <span><span className="sm:hidden">Lương</span><span className="hidden sm:inline">Bảng lương</span></span>}
                {tab === "approvals" && (
                  <span className="flex items-center justify-center gap-1">
                    <span>Duyệt<span className="hidden sm:inline"> việc</span></span>
                    {pendingApprovals.length > 0 && (
                      <span className="w-4 h-4 bg-red-500 text-white text-xs rounded-full flex items-center justify-center">
                        {pendingApprovals.length}
                      </span>
                    )}
                  </span>
                )}
              </button>
            ))}
          </div>
        </header>

        <main className={directorWidth + " mx-auto px-3 sm:px-4 py-4 sm:py-5 space-y-6"}>
          {loadWarning}
          {loading && jobs.length === 0 && !loadError && <LoadingBlock />}
          {!loadError && !(loading && jobs.length === 0) && <>
          {/* ── Jobs tab ── */}
          {directorTab === "jobs" && (
            <div>
              <div hidden={!inProjectGrid} onClickCapture={event => {
                const trigger = (event.target as Element).closest("button");
                if (trigger) gridPosition.current = { top: window.scrollY, trigger };
              }}>
                <ProjectGrid jobs={jobs} onOpen={selectProject} onCreate={startProjectJob} />
              </div>
              {!inProjectGrid && (
                <div className="mb-4 flex items-center gap-2 sm:gap-3">
                  <button type="button" onClick={createMode === "none" ? returnToProjects : cancelProjectJob}
                    aria-label={createMode === "none" || directorProject === undefined ? "Về lưới dự án" : "Quay lại công việc"}
                    className="grid size-9 shrink-0 place-items-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-blue-50 hover:text-blue-700">
                    <ChevronLeft className="size-5" />
                  </button>
                  <h2 ref={projectHeading} tabIndex={-1} className="min-w-0 flex-1 text-base sm:text-xl font-bold text-slate-900 [overflow-wrap:anywhere] outline-none">
                    {createMode !== "none" ? "Giao việc" : directorProject === null ? "Tất cả công việc" : directorProject || "Chưa có dự án"}
                  </h2>
                  {createMode === "none" ? (
                    <button type="button" onClick={() => startProjectJob(directorProject ?? "")}
                      className="inline-flex items-center gap-1.5 h-9 rounded-lg px-3 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700">
                      <PlusCircle className="size-4" /> Giao việc
                    </button>
                  ) : (
                    <button type="button" aria-label="Đóng biểu mẫu" className="p-2 rounded-lg hover:bg-gray-200" onClick={cancelProjectJob}><X className="size-5" /></button>
                  )}
                </div>
              )}
              <div className={createMode !== "none" ? "bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-gray-100" : ""}>
                <datalist id="project-name-options">
                  {projectSuggestions.map(project => <option key={project} value={project} />)}
                </datalist>
                {createMode !== "none" && (
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 mb-4">
                    {([["postprod", "Tập / ngày"], ["mini", "Theo clip"], ["shooting", "Lịch quay"]] as const).map(([mode, title]) => (
                      <button key={mode} type="button" aria-pressed={createMode === mode}
                        onClick={() => {
                          if (mode === "shooting") setShootFilmName(newJobProject);
                          if (createMode === "shooting") setNewJobProject(shootFilmName);
                          setCreateMode(mode);
                        }}
                        className={createMode === mode ? "rounded-lg bg-white font-semibold py-2 text-sm text-blue-700 shadow-sm" : "rounded-lg py-2 text-sm text-slate-600 hover:bg-slate-200"}>
                        {title}
                      </button>
                    ))}
                  </div>
                )}

                {/* ── Form: Thêm job ── */}
                {createMode === "postprod" && (
                  <form onSubmit={handleCreateJob} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Dự án</label>
                        <input type="text" list="project-name-options" required value={newJobProject} onChange={(e) => setNewJobProject(e.target.value)}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                          placeholder="Chọn hoặc nhập tên dự án mới" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Loại công việc</label>
                        <select value={newJobCategory} onChange={(e) => { setNewJobCategory(e.target.value); setNewJobCategoryCustom(""); }}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none bg-white">
                          {JOB_CATEGORY_OPTIONS.map((option) => (
                            <option key={option} value={option}>{option}</option>
                          ))}
                        </select>
                        {newJobCategory === "Khác" && (
                          <input
                            type="text"
                            autoFocus
                            required
                            value={newJobCategoryCustom}
                            onChange={(e) => setNewJobCategoryCustom(e.target.value)}
                            placeholder="Nhập cụ thể loại job..."
                            className="mt-2 w-full px-4 py-2 border border-blue-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                          />
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Đơn vị tính</label>
                        <div className="grid grid-cols-2 gap-2">
                          {([
                            { value: "episode", label: "Theo tập" },
                            { value: "day", label: "Theo ngày" },
                          ] as const).map((option) => (
                            <button
                              key={option.value}
                              type="button"
                              onClick={() => setNewJobWorkUnit(option.value)}
                              className={`px-4 py-2 rounded-lg border text-sm font-medium transition-colors ${
                                newJobWorkUnit === option.value
                                  ? "border-blue-600 bg-blue-50 text-blue-700"
                                  : "border-gray-300 text-gray-600 hover:border-blue-300"
                              }`}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {newJobWorkUnit === "episode" && (
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">Tên / số tập</label>
                          <input type="text" value={newJobEpisodeLabel} onChange={(e) => setNewJobEpisodeLabel(e.target.value)}
                            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                            placeholder="VD: 14 15 16 17 18" />
                          <p className="text-[11px] text-gray-400 mt-1">Nhập 14 để giao tập 14. Nhập 14 15 16 để tạo 3 việc riêng.</p>
                        </div>
                      )}
                      {newJobWorkUnit === "day" && (
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">Những ngày trong tháng</label>
                          <input type="text" value={newJobDayLabel} onChange={(e) => setNewJobDayLabel(e.target.value)}
                            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                            placeholder="VD: 14 15 16" />
                          <p className="text-[11px] text-gray-400 mt-1">Nhập các ngày quay cách nhau bằng dấu cách hoặc dấu phẩy. Hệ thống sẽ tự đếm số ngày.</p>
                        </div>
                      )}
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Số {getWorkUnitLabel(newJobWorkUnit)}</label>
                        <input type="number" inputMode="numeric" min="1" required value={newJobWorkUnit === "episode" ? (parsedNewJobEpisodes.count > 0 ? String(parsedNewJobEpisodes.count) : newJobWorkUnits) : (parsedNewJobDays.count > 0 ? String(parsedNewJobDays.count) : newJobWorkUnits)} onChange={(e) => setNewJobWorkUnits(e.target.value)}
                          readOnly={(newJobWorkUnit === "episode" && parsedNewJobEpisodes.count > 0) || (newJobWorkUnit === "day" && parsedNewJobDays.count > 0)}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                          placeholder={newJobWorkUnit === "day" ? "VD: 3" : "VD: 8"} />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Tiền / {getWorkUnitRateLabel(newJobWorkUnit)} (VNĐ)</label>
                        <input type="number" inputMode="numeric" min="1000" required value={newJobRate} onChange={(e) => setNewJobRate(e.target.value)}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                          placeholder={newJobWorkUnit === "day" ? "VD: 3000000" : "VD: 1500000"} />
                      </div>
                      <div>
                        <div className="flex items-center justify-between gap-3 mb-1">
                          <label className="block text-sm font-medium text-gray-700">Ngày hết hạn</label>
                          <label className="inline-flex items-center gap-2 text-xs text-gray-500">
                            <input
                              type="checkbox"
                              checked={newJobHasExpiry}
                              onChange={(e) => {
                                setNewJobHasExpiry(e.target.checked);
                                if (!e.target.checked) setNewJobExpiresAt("");
                              }}
                              className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                            />
                            Có hạn chót
                          </label>
                        </div>
                        <input type="date" value={newJobExpiresAt} onChange={(e) => setNewJobExpiresAt(e.target.value)}
                          disabled={!newJobHasExpiry}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed" />
                        <p className="text-[11px] text-gray-400 mt-1">Mặc định là không hết hạn. Chỉ bật khi job cần tự đóng.</p>
                      </div>
                    </div>
                    <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 space-y-1.5">
                      <p className="text-xs font-semibold text-blue-700 uppercase tracking-wide">Xem trước</p>
                      <p className="font-semibold text-gray-900">{standardJobTitlePreview || "Chưa nhập đủ thông tin"}</p>
                      {newJobWorkUnit === "episode" && parsedNewJobEpisodes.count > 1 && (
                        <p className="text-sm font-semibold text-blue-700">Sẽ tạo {parsedNewJobEpisodes.count} job riêng, mỗi tập 1 job.</p>
                      )}
                      <p className="text-sm text-blue-700">
                        {(newJobWorkUnit === "episode"
                          ? (parsedNewJobEpisodes.count > 0 ? parsedNewJobEpisodes.count : Number(newJobWorkUnits))
                          : (parsedNewJobDays.count > 0 ? parsedNewJobDays.count : Number(newJobWorkUnits))) > 0 && Number(newJobRate) > 0
                          ? `${newJobWorkUnit === "episode"
                            ? (parsedNewJobEpisodes.count > 0 ? parsedNewJobEpisodes.count : Number(newJobWorkUnits))
                            : (parsedNewJobDays.count > 0 ? parsedNewJobDays.count : Number(newJobWorkUnits))} ${getWorkUnitLabel(newJobWorkUnit, newJobWorkUnit === "episode"
                            ? (parsedNewJobEpisodes.count > 0 ? parsedNewJobEpisodes.count : Number(newJobWorkUnits))
                            : (parsedNewJobDays.count > 0 ? parsedNewJobDays.count : Number(newJobWorkUnits)))} × ${formatCurrency(Number(newJobRate))}/${getWorkUnitRateLabel(newJobWorkUnit)}`
                          : `Nhập số ${getWorkUnitLabel(newJobWorkUnit)} và đơn giá để tính tổng`}
                      </p>
                      {newJobWorkUnit === "episode" && parsedNewJobEpisodes.normalized && (
                        <p className="text-xs text-blue-600">Danh sách tập: {parsedNewJobEpisodes.normalized}</p>
                      )}
                      {newJobWorkUnit === "day" && parsedNewJobDays.normalized && (
                        <p className="text-xs text-blue-600">Danh sách ngày: {parsedNewJobDays.normalized}</p>
                      )}
                      {newJobWorkUnit === "episode" && parsedNewJobEpisodes.count > 1 && (
                        <div className="text-xs text-blue-700 space-y-1">
                          {parsedNewJobEpisodes.items.slice(0, 6).map((episode) => (
                            <p key={episode}>• {buildStandardJobTitle(newJobCategory, newJobProject, episode)} — {formatCurrency(Number(newJobRate) || 0)}</p>
                          ))}
                          {parsedNewJobEpisodes.items.length > 6 && <p>… và {parsedNewJobEpisodes.items.length - 6} job nữa</p>}
                        </div>
                      )}
                      <p className="text-base font-black text-blue-800">{formatCurrency(standardJobTotalPreview)}</p>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Ghi chú / mô tả (tuỳ chọn)</label>
                      <textarea value={newJobDesc} onChange={(e) => setNewJobDesc(e.target.value)}
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none h-16 resize-none"
                        placeholder="Ghi chú thêm..." />
                    </div>
                    {assigneeField}
                    <div className="flex gap-2">
                      <button type="button" onClick={cancelProjectJob} className="px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-600 hover:bg-gray-50">Huỷ</button>
                      <button type="submit" disabled={submitting} className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white px-6 py-2 rounded-lg font-medium transition-colors">
                        {submitting ? "Đang lưu..." : assigneeId ? "Tạo và giao việc" : "Đăng việc"}
                      </button>
                    </div>
                  </form>
                )}

                {/* ── Form: Hậu kỳ Mini ── */}
                {createMode === "mini" && (
                  <form onSubmit={handleCreateMiniJob} className="space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Dự án</label>
                        <input type="text" list="project-name-options" required value={newJobProject} onChange={(e) => setNewJobProject(e.target.value)}
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                          placeholder="Chọn hoặc nhập tên dự án mới" />
                      </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Tên loạt clip</label>
                      <input type="text" required value={miniTitle} onChange={(e) => setMiniTitle(e.target.value)}
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none"
                        placeholder="VD: Clip sức khoẻ ngắn — Tháng 3" />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Giá / clip (VNĐ)</label>
                        <input type="number" inputMode="numeric" required min="1000" value={newJobUnitPrice} onChange={(e) => setNewJobUnitPrice(e.target.value)}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                          placeholder="VD: 100000" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Số clip</label>
                        <input type="number" inputMode="numeric" required min="1" value={newJobTotalUnits} onChange={(e) => setNewJobTotalUnits(e.target.value)}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none text-sm"
                          placeholder="VD: 20" />
                      </div>
                    </div>
                    {newJobUnitPrice && newJobTotalUnits && (
                      <div className="bg-purple-50 border border-purple-200 rounded-xl px-4 py-3 flex justify-between items-center text-sm">
                        <span className="text-purple-600">Tổng tiền công</span>
                        <span className="font-black text-purple-700 text-base">{new Intl.NumberFormat("vi-VN").format(Number(newJobUnitPrice) * Number(newJobTotalUnits))}đ</span>
                      </div>
                    )}
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Mô tả (tuỳ chọn)</label>
                      <textarea value={miniDesc} onChange={(e) => setMiniDesc(e.target.value)}
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none h-14 resize-none"
                        placeholder="Nội dung, phong cách clip..." />
                    </div>
                    {assigneeField}
                    <div className="flex gap-2">
                      <button type="button" onClick={cancelProjectJob} className="px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-600 hover:bg-gray-50">Huỷ</button>
                      <button type="submit" disabled={submitting} className="bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white px-6 py-2 rounded-lg font-medium transition-colors">
                        {submitting ? "Đang lưu..." : assigneeId ? "Tạo và giao việc" : "Đăng việc"}
                      </button>
                    </div>
                  </form>
                )}

                {/* ── Form: Lịch quay ── */}
                {createMode === "shooting" && (
                  <div className="space-y-5">

                    <div className="p-4 bg-orange-50 border border-orange-200 rounded-xl space-y-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-orange-700">Thông tin lịch quay</p>
                          <p className="text-xs text-gray-500 mt-0.5">Chọn loại dự án, nhập tên và bấm trực tiếp lên lịch để đánh dấu ngày quay.</p>
                        </div>
                        {shootDateCount > 0 && (
                          <span className="text-xs font-bold text-orange-700 bg-white border border-orange-200 rounded-full px-2.5 py-1 shrink-0">
                            {shootDateCount} ngày
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {SHOOTING_PROJECT_TYPE_OPTIONS.map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() => {
                              setShootProjectType(option.value);
                              setShootScheduleItems(createShootingScheduleItems(option.value));
                            }}
                            className={`text-left rounded-xl border px-3 py-2 transition-colors ${shootProjectType === option.value ? "bg-orange-500 border-orange-500 text-white" : "bg-white border-orange-200 text-gray-700 hover:border-orange-400"}`}
                          >
                            <span className="block text-sm font-bold">{option.label}</span>
                            <span className={`block text-xs ${shootProjectType === option.value ? "text-orange-50" : "text-gray-500"}`}>{option.note}</span>
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start">
                        <div className="lg:col-span-2 space-y-3">
                          <div className="bg-white border border-orange-100 rounded-xl p-3 space-y-3">
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Dự án</label>
                              <input type="text" list="project-name-options" value={shootFilmName} onChange={(e) => setShootFilmName(e.target.value)}
                                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-orange-400 outline-none text-sm bg-white"
                                placeholder={shootProjectType === "aep" ? "VD: Sát Giới" : "VD: TVC mùa hè"} />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {shootProjectType === "aep" && (
                                <div>
                                  <label className="block text-xs font-semibold text-gray-600 mb-1">Từ tập</label>
                                  <input type="number" inputMode="numeric" min="1" value={shootEpisodeStart} onChange={(e) => setShootEpisodeStart(e.target.value)}
                                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-orange-400 outline-none text-sm bg-white"
                                    placeholder="VD: 15" />
                                </div>
                              )}
                              <div className={shootProjectType === "aep" ? "" : "sm:col-span-2"}>
                                <label className="block text-xs font-semibold text-gray-600 mb-1">{shootProjectType === "ads" ? "Số clip" : "Số tập"}</label>
                                <input type="text" value={shootEpisodeLabel} onChange={(e) => setShootEpisodeLabel(e.target.value)}
                                  className="w-full px-3 py-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-orange-400 outline-none text-sm bg-white"
                                  placeholder="VD: 5 hoặc 15 16 17" />
                              </div>
                              <p className="sm:col-span-2 text-[11px] text-gray-400 mt-0.5">
                                {shootProjectType === "aep"
                                  ? "VD: Từ tập 15, số tập 5 sẽ tạo tập 15-19. Nhập trực tiếp 15 16 17 nếu muốn chọn cụ thể."
                                  : "Nhập 5 để tạo clip 1-5; nhập “Clip 5” nếu chỉ tạo đúng clip số 5."}
                              </p>
                            </div>
                          </div>

                          <div className="bg-white border border-orange-100 rounded-xl p-3">
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <p className="text-xs font-bold text-gray-700">Ngày đã chọn</p>
                              {shootDateCount > 0 && (
                                <button type="button" onClick={() => setShootDateInput("")} className="text-[11px] font-semibold text-gray-400 hover:text-red-500">
                                  Xoá hết
                                </button>
                              )}
                            </div>
                            {parsedShootDates.count > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {parsedShootDates.items.map((date) => (
                                  <button
                                    key={`${date.ym}-${date.day}`}
                                    type="button"
                                    onClick={() => handleToggleShootDate(formatIsoDateParts(date))}
                                    className="inline-flex items-center gap-1 rounded-full bg-orange-50 border border-orange-200 px-2.5 py-1.5 text-[11px] font-bold text-orange-700 hover:border-red-300 hover:text-red-500 transition-colors"
                                  >
                                    {date.fullLabel}<X className="w-3 h-3" />
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <p className="text-xs text-gray-400 bg-gray-50 border border-dashed border-gray-200 rounded-lg px-3 py-3 text-center">Chưa chọn ngày quay.</p>
                            )}
                          </div>
                        </div>

                        <div className="lg:col-span-3">
                          <div className="rounded-xl border border-orange-200 bg-white overflow-hidden shadow-sm">
                            <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-orange-100 bg-orange-50/70">
                              <button
                                type="button"
                                onClick={() => setShootCalendarMonth((prev) => addMonthsToYM(prev, -1))}
                                className="p-2 rounded-lg text-orange-600 hover:bg-white border border-transparent hover:border-orange-200 transition-colors"
                                title="Tháng trước"
                              >
                                <ChevronLeft className="w-4 h-4" />
                              </button>
                              <div className="text-sm font-bold text-gray-900">{monthLabel(shootCalendarMonth)}</div>
                              <button
                                type="button"
                                onClick={() => setShootCalendarMonth((prev) => addMonthsToYM(prev, 1))}
                                className="p-2 rounded-lg text-orange-600 hover:bg-white border border-transparent hover:border-orange-200 transition-colors"
                                title="Tháng sau"
                              >
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="grid grid-cols-7 gap-1.5 px-3 pt-3 text-center text-[10px] font-bold text-gray-400">
                              {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((weekday) => <span key={weekday}>{weekday}</span>)}
                            </div>
                            <div className="grid grid-cols-7 gap-1.5 p-3">
                              {shootCalendarCells.map((date) => {
                                const isSelected = selectedShootDateKeys.has(date.isoDate);
                                return (
                                  <button
                                    key={date.isoDate}
                                    type="button"
                                    onClick={() => handleToggleShootDate(date.isoDate)}
                                    className={`h-10 sm:h-11 rounded-lg text-sm font-semibold border transition-all flex items-center justify-center ${isSelected ? "bg-orange-500 border-orange-500 text-white shadow-sm" : date.inCurrentMonth ? "bg-white border-orange-100 text-gray-800 hover:border-orange-400 hover:bg-orange-50" : "bg-gray-50 border-gray-100 text-gray-300 hover:text-gray-500"} ${date.isToday && !isSelected ? "ring-1 ring-orange-300" : ""}`}
                                  >
                                    {date.day}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="p-4 bg-white border border-gray-200 rounded-xl space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-gray-700 flex items-center gap-1.5"><Timer className="w-4 h-4 text-orange-500" /> Hạng mục tự tạo</p>
                        <button type="button" onClick={() => setShootScheduleItems(createShootingScheduleItems(shootProjectType))} className="text-xs font-semibold text-orange-600 hover:text-orange-700">
                          Nạp preset
                        </button>
                      </div>
                      <datalist id="shoot-category-options">
                        {JOB_CATEGORY_OPTIONS.map((option) => <option key={option} value={option} />)}
                      </datalist>
                      <div className="space-y-3">
                        {shootScheduleItems.map((item) => (
                          <div key={item.id} className={`rounded-xl border p-3 transition-colors ${item.enabled ? "border-orange-200 bg-orange-50/40" : "border-gray-200 bg-gray-50"}`}>
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
                              <label className="md:col-span-1 flex md:justify-center items-center gap-2 text-xs font-medium text-gray-500 pb-2 md:pb-2.5">
                                <input
                                  type="checkbox"
                                  checked={item.enabled}
                                  onChange={(e) => setShootScheduleItems((prev) => prev.map((row) => row.id === item.id ? { ...row, enabled: e.target.checked } : row))}
                                  className="rounded border-gray-300 text-orange-500 focus:ring-orange-400"
                                />
                                <span className="md:hidden">Tạo</span>
                              </label>
                              <div className="md:col-span-2">
                                <label className="block text-xs font-medium text-gray-600 mb-1">Tên job</label>
                                <input type="text" value={item.name} onChange={(e) => setShootScheduleItems((prev) => prev.map((row) => row.id === item.id ? { ...row, name: e.target.value } : row))}
                                  className="w-full px-2.5 py-2 border border-gray-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-400 outline-none bg-white" />
                              </div>
                              <div className="md:col-span-2">
                                <label className="block text-xs font-medium text-gray-600 mb-1">Loại job</label>
                                <input type="text" list="shoot-category-options" value={item.jobCategory} onChange={(e) => setShootScheduleItems((prev) => prev.map((row) => row.id === item.id ? { ...row, jobCategory: e.target.value } : row))}
                                  className="w-full px-2.5 py-2 border border-gray-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-400 outline-none bg-white" />
                              </div>
                              <div className="md:col-span-2">
                                <label className="block text-xs font-medium text-gray-600 mb-1">Đơn vị</label>
                                <select value={item.workUnit} onChange={(e) => setShootScheduleItems((prev) => prev.map((row) => row.id === item.id ? { ...row, workUnit: e.target.value as StandardWorkUnit } : row))}
                                  className="w-full px-2.5 py-2 border border-gray-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-400 outline-none bg-white">
                                  <option value="episode">Theo tập</option>
                                  <option value="day">Theo ngày</option>
                                </select>
                              </div>
                              <div className="md:col-span-2">
                                <label className="block text-xs font-medium text-gray-600 mb-1">Số lượng</label>
                                <input type="number" inputMode="numeric" min="1" max={item.workUnit === "episode" ? Math.max(shootEpisodeCount, 1) : undefined} value={item.quantity ?? ""}
                                  onChange={(e) => setShootScheduleItems((prev) => prev.map((row) => row.id === item.id ? { ...row, quantity: e.target.value === "" ? undefined : Number(e.target.value) } : row))}
                                  className="w-full px-2.5 py-2 border border-gray-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-400 outline-none bg-white"
                                  placeholder={item.workUnit === "episode" ? String(shootEpisodeCount || 1) : "1"} />
                              </div>
                              <div className="md:col-span-2">
                                <label className="block text-xs font-medium text-gray-600 mb-1">Đơn giá</label>
                                <input type="number" inputMode="numeric" min="0" value={Number.isFinite(item.ratePerUnit) ? item.ratePerUnit : 0}
                                  onChange={(e) => setShootScheduleItems((prev) => prev.map((row) => row.id === item.id ? { ...row, ratePerUnit: Number(e.target.value) } : row))}
                                  className="w-full px-2.5 py-2 border border-gray-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-400 outline-none bg-white" />
                              </div>
                              <div className="md:col-span-1 flex md:justify-end">
                                <button type="button" onClick={() => setShootScheduleItems((prev) => prev.filter((row) => row.id !== item.id))}
                                  className="p-2 text-gray-300 hover:text-red-500 hover:bg-white rounded-lg transition-colors" title="Xoá hạng mục">
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                            {item.enabled && item.workUnit === "episode" && shootEpisodeCount > 0 && (
                              <p className="text-xs text-orange-700 mt-2 pl-0 md:pl-[8.333%]">
                                {getShootingScheduleItemQuantity(item, shootEpisodeCount)} {shootEpisodeUnitLabel} x {formatCurrency(Number(item.ratePerUnit) || 0)} = {formatCurrency((Number(item.ratePerUnit) || 0) * getShootingScheduleItemQuantity(item, shootEpisodeCount))}
                              </p>
                            )}
                            {item.enabled && item.workUnit === "day" && shootDateCount > 0 && (
                              <p className="text-xs text-orange-700 mt-2 pl-0 md:pl-[8.333%]">
                                {getShootingDayStaffQuantity(item)} người x {shootDateCount} ngày x {formatCurrency(Number(item.ratePerUnit) || 0)} = {formatCurrency((Number(item.ratePerUnit) || 0) * getShootingDayStaffQuantity(item) * shootDateCount)}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                      <button type="button" onClick={() => setShootScheduleItems((prev) => [...prev, { id: `custom-${Date.now()}-${prev.length}`, enabled: true, name: "Hạng mục mới", jobCategory: "Khác", workUnit: "episode", ratePerUnit: 0 }])}
                        className="text-xs text-orange-600 hover:text-orange-700 flex items-center gap-1 font-medium mt-1">
                        <PlusCircle className="w-3.5 h-3.5" /> Thêm hạng mục
                      </button>
                      <div className="text-xs text-gray-500 bg-orange-50 rounded-lg px-3 py-2 flex justify-between mt-2">
                        <span>{validShootScheduleItems.length} hạng mục đang bật</span>
                        <span className="font-semibold text-orange-700">{shootScheduleJobCount} job</span>
                      </div>
                    </div>

                    <div className="bg-orange-500 text-white rounded-xl p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold flex items-center gap-1.5"><CalendarDays className="w-4 h-4" /> {shootFilmName.trim() || "Chưa nhập dự án"}</p>
                          <p className="text-xs text-orange-50 mt-1">
                            {shootDateCount > 0 ? `Ngày quay ${parsedShootDates.items.map((date) => date.fullLabel).join(", ")}` : "Chưa chọn ngày quay"}
                            {hasShootEpisodeItems && shootEpisodeCount > 0 ? ` - ${shootEpisodeCount} ${shootEpisodeUnitLabel}` : ""}
                          </p>
                        </div>
                        <span className="text-xs font-bold bg-white/20 px-2 py-1 rounded-full shrink-0">{shootScheduleJobCount} job</span>
                      </div>
                      <div className="mt-3 space-y-1.5 text-xs text-orange-50">
                        {validShootScheduleItems.length === 0 ? (
                          <p>Chưa có hạng mục hợp lệ.</p>
                        ) : validShootScheduleItems.map((item) => (
                          <p key={item.id} className="flex justify-between gap-3">
                            <span>{item.name} ({item.workUnit === "episode" ? `${getShootingScheduleItemQuantity(item, shootEpisodeCount)} ${shootEpisodeUnitLabel}` : `${getShootingDayStaffQuantity(item)} người x ${shootDateCount} ngày`})</span>
                            <span className="font-semibold text-white">{formatCurrency(item.ratePerUnit * (item.workUnit === "episode" ? getShootingScheduleItemQuantity(item, shootEpisodeCount) : getShootingDayStaffQuantity(item) * shootDateCount))}</span>
                          </p>
                        ))}
                      </div>
                      <p className="font-black text-lg mt-3">Tổng: {formatCurrency(shootScheduleTotalPreview)}</p>
                    </div>

                    <div className="flex gap-2">
                      <button type="button" onClick={cancelProjectJob} className="px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-600 hover:bg-gray-50">Huỷ</button>
                      <button
                        type="button"
                        disabled={submitting || !shootFilmName.trim() || shootDateCount === 0 || validShootScheduleItems.length === 0 || (hasShootEpisodeItems && shootEpisodeCount === 0)}
                        onClick={handleCreateShootingDay}
                        className="flex-1 bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-white py-2.5 rounded-xl font-bold text-sm transition-colors flex items-center justify-center gap-2">
                        {submitting ? <><RefreshCw className="w-4 h-4 animate-spin" /> Đang tạo...</> : <><CheckCircle2 className="w-4 h-4" /> Tạo lịch quay</>}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {directorProject !== undefined && createMode === "none" && (
              <>
              {(directorProject === null || shootingCalendarDays.length > 0) && (
              <details className="mb-4 bg-white rounded-xl border border-gray-200 px-4 py-3">
                <summary className="cursor-pointer text-sm font-medium text-gray-700">
                  {directorProject === null ? "Lịch quay các dự án" : "Lịch quay"} · {filteredShootingCalendarDays.length} ngày
                </summary>
                {filteredShootingCalendarDays.length === 0 ? (
                  <p className="text-sm text-gray-400">Không có ngày quay nào trong bộ lọc hiện tại.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {filteredShootingCalendarDays.map((day) => {
                      const theme = getShootingCalendarTheme(day);
                      return (
                      <div key={day.dateKey} className={`rounded-xl border p-3 ${theme.card}`}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-12 h-12 rounded-xl flex flex-col items-center justify-center shrink-0 ${theme.dateBox}`}>
                              <span className="text-lg font-black leading-none">{String(day.day).padStart(2, "0")}</span>
                              <span className="text-[10px] font-semibold">{day.ym.slice(5)}</span>
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-gray-900 truncate">{day.fullLabel}</p>
                              <p className={`text-xs truncate ${theme.titleText}`}>{day.projectList.join(", ") || "Chưa có dự án"}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${theme.badge}`}>{day.jobCount} job</span>
                            <button
                              type="button"
                              onClick={() => handleDeleteShootingDay(day)}
                              disabled={submitting}
                              className="p-1 text-gray-300 hover:text-red-500 hover:bg-white/70 rounded-lg disabled:opacity-40 transition-colors"
                              title="Xoá đợt quay"
                              aria-label="Xoá đợt quay"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-3 text-xs text-gray-500">
                          <span className="truncate">{day.groupList[0] ?? "Lịch quay"}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setStaffingDayModal(day);
                              setStaffingSelections(Object.fromEntries(day.jobs.map((job) => [job.id, job.assignments[0]?.employeeId ?? ""])));
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold shrink-0 ${theme.button}`}
                          >
                            <UserPlus className="w-3.5 h-3.5" /> Nhân sự
                          </button>
                        </div>
                      </div>
                    );
                    })}
                  </div>
                )}
              </details>
              )}

              <div>
                {/* ── Toolbar: search + sort ── */}
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <h3 className="text-sm font-semibold shrink-0">{projectJobs.length} công việc</h3>
                  <div className="relative flex-1 min-w-[140px] max-w-xs">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input type="text" value={jobSearch} onChange={(e) => { setJobSearch(e.target.value); setSelectedJobIds(new Set()); }}
                      className="w-full pl-9 pr-3 py-1.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                      placeholder="Tìm công việc..." />
                    {jobSearch && <button onClick={() => setJobSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"><X className="w-3.5 h-3.5" /></button>}
                  </div>
                  <button
                    onClick={() => setJobSort(s => s === "newest" ? "oldest" : "newest")}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-50 shrink-0">
                    <ArrowUpDown className="w-3.5 h-3.5" />
                    {jobSort === "newest" ? "Mới nhất" : "Cũ nhất"}
                  </button>
                  <select
                    value={directorJobMonthFilter}
                    onChange={(e) => { setDirectorJobMonthFilter(e.target.value); setSelectedJobIds(new Set()); }}
                    className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs font-medium text-gray-600 bg-white hover:bg-gray-50 shrink-0"
                  >
                    <option value={RECENT_JOB_MONTH_FILTER}>2 tháng gần nhất</option>
                    <option value={ALL_JOB_MONTH_FILTER}>Tất cả tháng</option>
                    {jobMonthOptions.map((ym) => (
                      <option key={ym} value={ym}>{monthLabel(ym)}</option>
                    ))}
                  </select>
                  <select
                    value={jobCategoryFilter}
                    onChange={(e) => { setJobCategoryFilter(e.target.value); setSelectedJobIds(new Set()); }}
                    className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs font-medium text-gray-600 bg-white hover:bg-gray-50 shrink-0"
                  >
                    <option value="all">Tất cả loại job</option>
                    {jobCategoryOptions.map((category) => (
                      <option key={category} value={category}>{category}</option>
                    ))}
                  </select>
                  {(jobSearch || jobCategoryFilter !== "all" || directorJobMonthFilter !== ALL_JOB_MONTH_FILTER) && (
                    <button
                      onClick={resetJobFilters}
                      className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs font-medium text-gray-500 hover:bg-gray-50 shrink-0"
                    >
                      Xoá lọc
                    </button>
                  )}
                  {directorProject === null && uncategorizedStandardJobs.length > 0 && (
                  <button
                    onClick={handleAiReclassifyLegacyJobs}
                    disabled={jobAiReclassifying || uncategorizedStandardJobs.length === 0}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-blue-200 rounded-lg text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    {jobAiReclassifying ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    AI phân loại job cũ
                    <span className="px-1.5 py-0.5 rounded-full bg-white/80 text-[10px] border border-blue-200">{uncategorizedStandardJobs.length}</span>
                  </button>
                  )}
                </div>

                {jobAiReclassifyNotice && (
                  <div className={`mb-3 px-3 py-2 rounded-xl border text-sm ${
                    jobAiReclassifyNotice.tone === "success"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                      : jobAiReclassifyNotice.tone === "error"
                        ? "bg-red-50 border-red-200 text-red-700"
                        : "bg-blue-50 border-blue-200 text-blue-700"
                  }`}>
                    {jobAiReclassifyNotice.text}
                  </div>
                )}

                {/* ── Bulk-delete bar ── */}
                {selectedJobIds.size > 0 && (
                  <div className="flex items-center gap-3 mb-3 px-3 py-2 bg-red-50 border border-red-200 rounded-xl">
                    <span className="text-sm font-medium text-red-700">Đã chọn {selectedJobIds.size} job</span>
                    <button
                      onClick={handleBulkDeleteJobs}
                      disabled={submitting}
                      className="flex items-center gap-1 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors">
                      <Trash2 className="w-3.5 h-3.5" /> Xoá tất cả đã chọn
                    </button>
                    <button onClick={() => setSelectedJobIds(new Set())} className="ml-auto text-gray-400 hover:text-gray-600">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {loading ? <LoadingBlock /> : jobs.length === 0 ? <EmptyBlock text="Chưa có job nào." /> : (() => {
                  const normalizedSearch = jobSearch.trim().toLowerCase();
                  const filtered = projectJobs
                    .filter((j) => {
                      if (!matchesJobFilterMonth(j, directorJobMonthFilter)) return false;
                      const haystack = [j.title, j.description, j.projectName, j.jobCategory, j.groupName, j.episodeLabel, j.dayLabel]
                        .filter(Boolean)
                        .join(" ")
                        .toLowerCase();
                      if (normalizedSearch && !haystack.includes(normalizedSearch)) return false;
                      if (jobCategoryFilter !== "all" && getJobCategoryLabel(j) !== jobCategoryFilter) return false;
                      return true;
                    })
                    .sort((a, b) => {
                      const ta = new Date(a.createdAt).getTime();
                      const tb = new Date(b.createdAt).getTime();
                      return jobSort === "newest" ? tb - ta : ta - tb;
                    });
                  const allFilteredIds = filtered.map(j => j.id);
                  const allSelected = allFilteredIds.length > 0 && allFilteredIds.every(id => selectedJobIds.has(id));
                  if (filtered.length === 0) return <EmptyBlock text={normalizedSearch ? `Không tìm thấy job nào cho "${jobSearch}".` : "Không có job nào khớp bộ lọc hiện tại."} />;
                  return (
                    <div className="space-y-2">
                      {/* ── Select-all row ── */}
                      <div className="flex items-center gap-2 px-1">
                        <input type="checkbox" id="selectAllJobs" checked={allSelected}
                          onChange={() => {
                            if (allSelected) {
                              setSelectedJobIds(prev => { const n = new Set(prev); allFilteredIds.forEach(id => n.delete(id)); return n; });
                            } else {
                              setSelectedJobIds(prev => new Set([...prev, ...allFilteredIds]));
                            }
                          }}
                          className="w-4 h-4 rounded accent-red-500 cursor-pointer" />
                        <label htmlFor="selectAllJobs" className="text-xs text-gray-500 cursor-pointer select-none">
                          {allSelected ? "Bỏ chọn tất cả" : `Chọn tất cả (${filtered.length})`}
                        </label>
                      </div>
                      {filtered.map((job) => {
                        const isMini = job.jobType === "mini";
                        const categoryLabel = getJobCategoryLabel(job);
                        const categoryBadgeClass = getJobCategoryBadgeClass(categoryLabel);
                        const categorySurfaceClass = getJobCategorySurfaceClass(categoryLabel);
                        const standardMeta = !isMini
                          ? [
                              job.projectName,
                              job.episodeLabel ? `Tập ${job.episodeLabel.replace(/^tập\s*/i, "")}` : null,
                              job.dayLabel ? `Ngày ${job.dayLabel.replace(/^ngày\s*/i, "")}` : null,
                              job.workUnits ? `${job.workUnits} ${getWorkUnitLabel(job.workUnit as StandardWorkUnit | undefined, job.workUnits)}` : null,
                              job.ratePerUnit ? `${formatCurrency(job.ratePerUnit)}/${getWorkUnitRateLabel(job.workUnit as StandardWorkUnit | undefined)}` : null,
                            ].filter(Boolean).join(" · ")
                          : [job.projectName, job.totalUnits ? `${job.totalUnits} clip` : null].filter(Boolean).join(" · ");
                        const pct = isMini
                          ? (job.assignments.reduce((s, a) => s + (a.units ?? 1), 0) / (job.totalUnits ?? 1)) * 100
                          : job.assignments.reduce((a, b) => a + b.percentage, 0);
                        const isSelected = selectedJobIds.has(job.id);
                        const remainingLabel = isMini
                          ? `Còn ${(job.totalUnits ?? 0) - job.assignments.reduce((sum, assignment) => sum + (assignment.units ?? 1), 0)} clip`
                          : `Còn ${Math.max(0, 100 - job.assignments.reduce((sum, assignment) => sum + assignment.percentage, 0))}%`;
                        const { cardBg, accentText, barBg, barFill } = categorySurfaceClass;
                        return (
                          <div key={job.id} className={`relative overflow-hidden rounded-xl px-3 py-2 shadow-sm transition-all ${cardBg} ${isSelected ? "ring-2 ring-red-300 ring-offset-1" : ""}`}>
                            <div className={`absolute -top-6 -right-6 w-14 h-14 rounded-full opacity-10 ${barFill}`} />
                            <div className="flex justify-between items-start gap-2 relative z-10">
                              <div className="flex items-start gap-2.5 flex-1 min-w-0">
                                <input type="checkbox" checked={isSelected}
                                  onChange={() => setSelectedJobIds(prev => {
                                    const n = new Set(prev);
                                    if (isSelected) n.delete(job.id); else n.add(job.id);
                                    return n;
                                  })}
                                  className="mt-1 w-3.5 h-3.5 rounded accent-red-500 cursor-pointer shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-2 mb-1">
                                    <span className={`text-xs leading-none ${accentText}`}>
                                      {isMini
                                        ? <svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 4v16M18 4v16M2 8h4M18 8h4M2 12h4M18 12h4M2 16h4M18 16h4"/></svg>
                                        : job.expiresAt
                                          ? <svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
                                          : <svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="6" width="20" height="14" rx="2"/><path d="M2 10h20M7 6V2M12 6V2M17 6V2"/></svg>}
                                    </span>
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 bg-white/70 text-orange-600 border border-white/60">
                                      {remainingLabel}
                                    </span>
                                  </div>
                                  <h3 className="font-bold text-gray-900 text-sm leading-snug line-clamp-1">{job.title}</h3>
                                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold shrink-0 ${categoryBadgeClass}`}>
                                      {categoryLabel}
                                    </span>
                                    {job.groupName && <span className="text-[10px] bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full shrink-0 border border-purple-200">{job.groupName}</span>}
                                    {job.expiresAt && <span className="text-[10px] bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0 border border-orange-200"><Timer className="w-2.5 h-2.5" />HH {new Date(job.expiresAt).toLocaleDateString("vi-VN")}</span>}
                                  </div>
                                  {standardMeta && <p className="text-[11px] text-gray-500 mt-1 line-clamp-1">{standardMeta}</p>}
                                  <p className="text-[10px] text-gray-400 mt-0.5 truncate">{job.description || monthLabel(job.month || job.createdAt.slice(0, 7))}</p>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 relative z-10">
                                <button onClick={() => openJobEditModal(job)} disabled={submitting}
                                  className="p-1.5 text-gray-400 hover:text-blue-500 hover:bg-white/70 rounded-lg transition-colors border border-white/60" title="Sửa job">
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => handleDeleteJob(job.id)} disabled={submitting}
                                  className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-white/70 rounded-lg transition-colors border border-white/60" title="Xoá job">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            <div className="relative z-10 flex items-center justify-between gap-3 mt-1.5">
                              <p className={`font-extrabold text-sm leading-none ${accentText}`}>
                                {isMini
                                  ? `${new Intl.NumberFormat("vi-VN").format(job.unitPrice ?? 0)}đ/clip`
                                  : formatCurrency(job.totalSalary)}
                              </p>
                              <p className="text-[10px] text-gray-500 shrink-0">
                                {job.assignments.length} người nhận
                              </p>
                            </div>
                            <div className={`w-full rounded-full h-1 mt-1.5 mb-1.5 relative z-10 ${barBg}`}>
                              <div className={`h-1 rounded-full transition-all ${barFill}`} style={{ width: `${Math.min(pct, 100)}%` }} />
                            </div>
                            {job.assignments.length > 0 && (
                              <div className="space-y-1 relative z-10 max-h-16 overflow-y-auto pr-1">
                                {job.assignments.map((a) => (
                                  <div key={a.id} className="flex flex-wrap justify-between items-center gap-1 text-xs bg-white/70 border border-white/80 px-2 py-1 rounded-lg backdrop-blur-[1px]">
                                    <span className="font-medium text-gray-800">{a.employeeName}</span>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      {isMini
                                        ? <span className="text-purple-600 font-medium">{a.units ?? 1} clip</span>
                                        : <span className={`font-medium ${accentText}`}>{a.percentage}%</span>}
                                      <span className={`font-semibold ${accentText}`}>{formatCurrency(a.salaryEarned)}</span>
                                      <StatusBadge status={a.status} />
                                      {a.note && <span className="text-gray-400 text-xs italic" title={a.note}><MessageSquare className="w-3 h-3 inline" /></span>}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                              {pct < 100 && <AssignRemaining job={job} employees={employees} onAssigned={fetchAll} />}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
              </>
              )}
            </div>
          )}

          {/* ── Employees tab ── */}
          {directorTab === "employees" && (
            <div className="space-y-6">
              <div className="bg-white p-5 sm:p-6 rounded-xl shadow-sm border border-gray-100">
                <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-green-500" /> Thêm Nhân viên
                </h2>
                <form onSubmit={handleCreateEmployee} className="flex gap-3">
                  <input type="text" required value={newEmployeeName} onChange={(e) => setNewEmployeeName(e.target.value)}
                    className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                    placeholder="Tên nhân viên..." />
                  <button type="submit" disabled={submitting}
                    className="bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white px-5 py-2 rounded-lg font-medium transition-colors">
                    {submitting ? "..." : "Thêm"}
                  </button>
                </form>
              </div>
              <div>
                <h2 className="text-lg font-semibold mb-4">Danh sách Nhân viên</h2>
                {loading ? <LoadingBlock /> : employees.length === 0 ? <EmptyBlock text="Chưa có nhân viên nào." /> : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {employees.map((emp) => (
                      <div key={emp.id} className="bg-white p-4 rounded-xl border border-gray-100">
                        {editingEmployee?.id === emp.id ? (
                          <div className="flex gap-2">
                            <input autoFocus type="text" value={editingEmployee.name}
                              onChange={(e) => setEditingEmployee({ ...editingEmployee, name: e.target.value })}
                              onKeyDown={(e) => { if (e.key === "Enter") handleRenameEmployee(); if (e.key === "Escape") setEditingEmployee(null); }}
                              className="flex-1 px-3 py-1.5 border border-blue-400 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm" />
                            <button onClick={handleRenameEmployee} disabled={submitting}
                              className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-sm font-medium disabled:opacity-60">Lưu</button>
                            <button onClick={() => setEditingEmployee(null)}
                              className="px-3 py-1.5 text-gray-500 hover:bg-gray-100 rounded-lg text-sm">Huỷ</button>
                          </div>
                        ) : (
                          <div className="flex justify-between items-start">
                            <div className="flex items-center gap-3">
                              <div className={`w-9 h-9 ${emp.isActive === false ? 'bg-gray-100 text-gray-400' : 'bg-blue-100 text-blue-600'} rounded-full flex items-center justify-center font-bold text-sm shrink-0`}>
                                {emp.name.charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <p className={`font-medium ${emp.isActive === false ? 'text-gray-400 line-through' : 'text-gray-800'}`}>{emp.name}</p>
                                <p className="text-xs text-green-600 flex items-center gap-0.5">
                                  <Wallet className="w-3 h-3" />{formatCurrency(emp.balance)}
                                </p>
                                {emp.profile?.stk && (
                                  <p className="text-xs text-gray-400 mt-0.5">
                                    <svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18M3 10h18M5 6l7-4 7 4M4 10v11M20 10v11M8 10v11M12 10v11M16 10v11"/></svg> {emp.profile.stk} · {emp.profile.nganHang ?? ""}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => {
                                  setProfileModal(emp);
                                  setProfileForm({
                                    cccd: emp.profile?.cccd ?? "",
                                    ngayCapCccd: emp.profile?.ngayCapCccd ?? "",
                                    noiCapCccd: emp.profile?.noiCapCccd ?? "",
                                    diaChi: emp.profile?.diaChi ?? "",
                                    mst: emp.profile?.mst ?? "",
                                    dienThoai: emp.profile?.dienThoai ?? "",
                                    stk: emp.profile?.stk ?? "",
                                    nganHang: emp.profile?.nganHang ?? "",
                                  });
                                }}
                                className="p-1.5 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors" title="Thông tin cá nhân">
                                <Users className="w-4 h-4" />
                              </button>
                              <button onClick={() => setEditingEmployee({ id: emp.id, name: emp.name })}
                                className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Đổi tên">
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button onClick={() => handleDeleteEmployee(emp.id)} disabled={submitting}
                                className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors" title="Xoá vĩnh viễn">
                                <Trash2 className="w-4 h-4" />
                              </button>
                              <button onClick={() => handleToggleEmployeeActive(emp)} disabled={submitting}
                                className={`p-1.5 ${emp.isActive === false ? 'text-green-500 hover:bg-green-50' : 'text-gray-400 hover:text-orange-500 hover:bg-orange-50'} rounded-lg transition-colors`} title={emp.isActive === false ? "Cho làm lại" : "Thôi việc"}>
                                <LogOut className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── Approvals tab ── */}
          {directorTab === "approvals" && (
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                <h2 className="text-lg font-semibold">Chờ Duyệt</h2>
                {pendingApprovals.length > 0 && (
                  <button
                    onClick={handleApproveAllPending}
                    disabled={submitting}
                    className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Duyệt tất cả ({pendingApprovals.length})
                  </button>
                )}
              </div>
              {loading ? <LoadingBlock /> : pendingApprovals.length === 0 ? (
                <EmptyBlock text="Không có phần việc nào chờ duyệt." />
              ) : (
                <div className="grid gap-4">
                  {/* Group mini job assignments by job */}
                  {(() => {
                    const miniGroups: Record<string, { job: Job; assignments: JobAssignment[] }> = {};
                    const standardItems: { job: Job; assignment: JobAssignment }[] = [];
                    pendingApprovals.forEach(({ job, assignment }) => {
                      if (job.jobType === "mini") {
                        if (!miniGroups[job.id]) miniGroups[job.id] = { job, assignments: [] };
                        miniGroups[job.id].assignments.push(assignment);
                      } else {
                        standardItems.push({ job, assignment });
                      }
                    });
                    return (
                      <>
                        {/* Mini job groups */}
                        {Object.values(miniGroups).map(({ job, assignments }) => (
                          <div key={job.id} className="bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-violet-200 bg-violet-50/30">
                            <div className="flex items-start justify-between gap-3 mb-3">
                              <div className="flex-1 min-w-0">
                                <p className="text-xs text-gray-500 mb-1">Job mini · {monthLabel(job.month || job.createdAt.slice(0, 7))}</p>
                                <h3 className="font-semibold">{job.title}</h3>
                                <p className="text-xs text-violet-600 font-medium mt-0.5">{new Intl.NumberFormat("vi-VN").format(job.unitPrice ?? 0)}đ/clip</p>
                              </div>
                              <button
                                onClick={async () => {
                                  setSubmitting(true);
                                  try {
                                    for (const a of assignments) {
                                      await fetch(`/api/jobs/${job.id}/assignments/${a.id}/approve`, {
                                        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}),
                                      });
                                    }
                                    await fetchAll();
                                  } finally { setSubmitting(false); }
                                }}
                                disabled={submitting}
                                className="flex items-center gap-1.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Duyệt tất cả ({assignments.reduce((s, a) => s + (a.units ?? 1), 0)} clip)
                              </button>
                            </div>
                            <div className="space-y-2">
                              {assignments.map((a) => (
                                <div key={a.id} className="flex items-center justify-between bg-white/70 rounded-lg px-3 py-2">
                                  <div>
                                    <span className="text-sm font-medium text-gray-800">{a.employeeName}</span>
                                    <span className="text-xs text-gray-400 ml-2">{a.units ?? 1} clip</span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="text-sm font-semibold text-green-600">{formatCurrency(a.salaryEarned)}</span>
                                    <button
                                      onClick={() => handleReject(job.id, a.id)}
                                      disabled={submitting}
                                      className="text-xs bg-red-100 hover:bg-red-200 text-red-700 px-2 py-1 rounded-lg font-medium transition-colors">
                                      Từ chối
                                    </button>
                                    <button
                                      onClick={() => {
                                        setApprovingItem({ jobId: job.id, assignmentId: a.id, jobTitle: job.title, empName: a.employeeName, salary: a.salaryEarned });
                                        setApproveNote("");
                                      }}
                                      disabled={submitting}
                                      className="text-xs bg-green-100 hover:bg-green-200 text-green-700 px-2 py-1 rounded-lg font-medium transition-colors">
                                      Duyệt
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                        {/* Standard jobs */}
                        {standardItems.map(({ job, assignment }) => (
                          <div key={assignment.id} className="bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-amber-200 bg-amber-50/30">
                            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3">
                              <div className="flex-1 min-w-0">
                                <p className="text-xs text-gray-500 mb-1">Job · {monthLabel(job.month || job.createdAt.slice(0, 7))}</p>
                                <h3 className="font-semibold">{job.title}</h3>
                                <p className="text-sm text-gray-600 mt-1 flex flex-wrap gap-1">
                                  <span>NV: <span className="font-medium">{assignment.employeeName}</span></span>
                                  <span>· {assignment.percentage}%</span>
                                  <span className="text-green-600 font-medium">· {formatCurrency(assignment.salaryEarned)}</span>
                                </p>
                              </div>
                              <div className="flex gap-2 w-full sm:w-auto">
                                <button
                                  onClick={() => handleReject(job.id, assignment.id)}
                                  disabled={submitting}
                                  className="flex items-center justify-center gap-1.5 bg-red-100 hover:bg-red-200 disabled:opacity-60 text-red-700 px-4 py-2 rounded-lg text-sm font-medium transition-colors flex-1 sm:flex-none shrink-0"
                                >
                                  <XCircle className="w-4 h-4" /> Từ chối
                                </button>
                                <button
                                  onClick={() => {
                                    setApprovingItem({ jobId: job.id, assignmentId: assignment.id, jobTitle: job.title, empName: assignment.employeeName, salary: assignment.salaryEarned });
                                    setApproveNote("");
                                  }}
                                  disabled={submitting}
                                  className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors flex-1 sm:flex-none shrink-0"
                                >
                                  <CheckCircle2 className="w-4 h-4" /> Duyệt
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* ── Bảng lương tab ── */}
          {directorTab === "salary" && (() => {
            const salaryMonths = availableMonths;

            // Tính bảng lương theo tháng đang chọn
            const monthManual = manualEntries[directorMonth] ?? [];
            const rows = employees.map((emp) => {
              const approved = jobs.flatMap((job) =>
                job.assignments.filter((a) => {
                  if (a.employeeId !== emp.id || a.status !== "APPROVED") return false;
                  const jm = job.month || job.createdAt.slice(0, 7);
                  return getSalaryMonth(jm, a.approvedAt, a.assignedAt) === directorMonth;
                }).map((a) => ({ job, assignment: a }))
              );
              const pending = jobs.flatMap((job) =>
                job.assignments.filter((a) => {
                  if (a.employeeId !== emp.id) return false;
                  if (a.status !== "WORKING" && a.status !== "PENDING_APPROVAL") return false;
                  const jm = job.month || job.createdAt.slice(0, 7);
                  return jm === directorMonth;
                }).map((a) => ({ job, assignment: a }))
              );
              const manual = monthManual.filter((e) => e.empId === emp.id);
              const totalApproved = approved.reduce((s, x) => s + x.assignment.salaryEarned, 0) + manual.reduce((s, e) => s + e.amount, 0);
              const totalPending = pending.reduce((s, x) => s + x.assignment.salaryEarned, 0);
              return { emp, approved, pending, manual, totalApproved, totalPending };
            }).filter((r) => r.approved.length > 0 || r.pending.length > 0 || r.manual.length > 0);

            const grandTotal = rows.reduce((s, r) => s + r.totalApproved, 0);

            return (
              <div className="space-y-5">
                {showSalaryPreview && (() => {
                  const BANK_BINS: [string[], string][] = [
                    [['vietcombank','vcb'], '970436'],
                    [['techcombank','tcb'], '970407'],
                    [['bidv'], '970418'],
                    [['vietinbank','ctg','viettinbank'], '970415'],
                    [['agribank'], '970405'],
                    [['mbbank','mb bank','mb'], '970422'],
                    [['vpbank','vp bank'], '970432'],
                    [['acb'], '970416'],
                    [['sacombank'], '970403'],
                    [['tpbank','tp bank'], '970423'],
                    [['vib'], '970441'],
                    [['hdbank','hd bank'], '970437'],
                    [['ocb'], '970448'],
                    [['seabank','sea bank'], '970440'],
                    [['shb'], '970443'],
                    [['msb'], '970426'],
                    [['lienvietpostbank','lienviệt','lpb'], '970449'],
                    [['eximbank','exim'], '970431'],
                    [['ncb'], '970419'],
                    [['pvcombank'], '970412'],
                    [['abbank'], '970425'],
                    [['vietbank'], '970433'],
                    [['baovietbank','bao viet'], '970438'],
                  ];
                  const getBankBin = (bankName?: string): string | null => {
                    if (!bankName) return null;
                    const lower = bankName.toLowerCase();
                    for (const [keys, bin] of BANK_BINS) {
                      if (keys.some(k => lower.includes(k))) return bin;
                    }
                    return null;
                  };
                  const tableRows = rows.map((r, i) => {
                    const status = (empStatusByMonth[directorMonth]?.[r.emp.id] ?? 'official') as 'official' | 'probation';
                    const contractSalarySetting = getEffectivePayrollContractSalary(payrollContractSalaryByMonth, r.emp.id, directorMonth);
                    const payroll = getPayroll(status, r.totalApproved, 0, contractSalarySetting.amount);
                    return { i, empId: r.emp.id, name: r.emp.name, cccd: r.emp.profile?.cccd ?? '', stk: r.emp.profile?.stk ?? '', nganHang: r.emp.profile?.nganHang ?? '', status, contractSalary: contractSalarySetting.amount, contractSalarySourceMonth: contractSalarySetting.sourceMonth, lcs: payroll.lcs, thuongKPI: payroll.thuongKPI, mealAllowance: payroll.mealAllowance, phoneAllowance: payroll.phoneAllowance, uniformAllowance: payroll.uniformAllowance, transportAllowance: payroll.transportAllowance, housingAllowance: payroll.housingAllowance, tnMienThue: payroll.tnMienThue, tnChiuThue: payroll.tnChiuThue, tongThuNhap: payroll.tongThuNhap, bhxh: payroll.bhxh, bhyt: payroll.bhyt, bhtn: payroll.bhtn, tongBH: payroll.tongBH, gtBanThan: payroll.gtBanThan, gtNguoiPhuThuoc: payroll.gtNguoiPhuThuoc, tntt: payroll.tntt, thue: payroll.thue, thucLinh: payroll.thucLinh };
                  });
                  const toggleStatus = async (empId: string, current: 'official' | 'probation') => {
                    const next = current === 'probation' ? 'official' : 'probation';
                    const updated = { ...empStatusByMonth, [directorMonth]: { ...(empStatusByMonth[directorMonth] ?? {}), [empId]: next } } as Record<string, Record<string, "official" | "probation">>;
                    setEmpStatusByMonth(updated);
                  try {
                      await checkedFetch('/api/settings/employment_status', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(updated) });
                  } catch {
                    setEmpStatusByMonth(empStatusByMonth);
                    window.alert("Không lưu được trạng thái nhân viên.");
                  }
                  };
                  const exportPayrollXlsx = async () => {
                    const headers = ["STT", "Họ và tên", "Loại HĐ", "Lương HĐ", "Lương chính", "Thưởng KPI chịu thuế", "Ăn ca miễn thuế", "Điện thoại miễn thuế", "Đồng phục phân bổ", "Đi lại chịu thuế", "Hỗ trợ nhà ở", "Tổng thu nhập", "Thu nhập miễn thuế", "Thu nhập chịu thuế", "BHXH (8%)", "BHYT (1.5%)", "BHTN (1%)", "Tổng khấu trừ BH", "Giảm trừ bản thân (2026)", "Giảm trừ NPT (2026)", "Thu nhập tính thuế", "Thuế TNCN", "Thực lĩnh"];
                    const dataRows = tableRows.map((tr) => {
                      const p = getPayroll(tr.status, tr.tongThuNhap, 0, tr.contractSalary);
                      return [tr.i + 1, tr.name, tr.status === 'probation' ? 'Thử việc' : 'Chính thức', tr.contractSalary, p.lcs, p.thuongKPI, p.mealAllowance, p.phoneAllowance, p.uniformAllowance, p.transportAllowance, p.housingAllowance, p.tongThuNhap, p.tnMienThue, p.tnChiuThue, p.bhxh, p.bhyt, p.bhtn, p.tongBH, p.gtBanThan, p.gtNguoiPhuThuoc, p.tntt, p.thue, p.thucLinh];
                    });
                    const totalRow = ["", "Tổng cộng", "", ...headers.slice(3).map((_, index) => {
                      const dataIndex = index + 3;
                      return dataRows.reduce((sum, row) => sum + (Number(row[dataIndex]) || 0), 0);
                    })];
                    const XLSX = await import("xlsx");
                    const worksheet = XLSX.utils.aoa_to_sheet([
                      [`BẢNG TỔNG HỢP THANH TOÁN LƯƠNG CBNV - ${monthLabel(directorMonth)}`],
                      [],
                      headers,
                      ...dataRows,
                      totalRow,
                    ]);
                    worksheet["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }];
                    worksheet["!cols"] = headers.map((header, index) => ({ wch: index === 1 ? 24 : Math.max(12, Math.min(22, header.length + 2)) }));
                    const range = XLSX.utils.decode_range(worksheet["!ref"] ?? "A1:W1");
                    for (let row = 3; row <= range.e.r; row += 1) {
                      for (let col = 3; col <= range.e.c; col += 1) {
                        const address = XLSX.utils.encode_cell({ r: row, c: col });
                        if (worksheet[address]) worksheet[address].z = "#,##0";
                      }
                    }
                    const workbook = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(workbook, worksheet, "BangLuong");
                    XLSX.writeFile(workbook, `Bang-Luong-Chuan-2026-${directorMonth}.xlsx`);
                  };
                  return (
                    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[60] p-4" onClick={() => setShowSalaryPreview(false)}>
                      <div className="bg-white rounded-2xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-4 border-b border-gray-100 bg-gray-50/50">
                          <h3 className="font-bold text-gray-800 text-lg flex items-center gap-2">
                            <FileSpreadsheet className="w-6 h-6 text-indigo-500" />
                            Bảng Lương Chuẩn (Luật 2026) — {monthLabel(directorMonth)}
                          </h3>
                          <button onClick={() => setShowSalaryPreview(false)} className="p-2 hover:bg-gray-200 rounded-full transition-colors bg-white shadow-sm border border-gray-100">
                            <X className="w-5 h-5 text-gray-500" />
                          </button>
                        </div>
                        <div className="overflow-auto flex-1 p-6 bg-slate-50">
                          <p className="text-xs text-slate-500 mb-2">Bấm vào cột <strong>Loại HĐ</strong> để chuyển trạng thái — lưu riêng theo từng tháng, không ảnh hưởng các tháng khác.</p>
                          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 mb-3">Các khoản phụ cấp miễn thuế chỉ nên dùng khi có điều kiện hưởng, mức khoán trong HĐLĐ/quy chế và chứng từ phù hợp. Phần không đủ điều kiện vẫn được tính vào thu nhập chịu thuế.</p>
                          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto shadow-sm">
                            <table className="w-full text-sm text-left">
                              <thead className="bg-slate-100 text-slate-600 text-xs font-bold whitespace-nowrap sticky top-0 uppercase tracking-wider z-10 shadow-sm">
                                <tr>
                                  <th className="px-4 py-4 border-b border-slate-200">STT</th>
                                  <th className="px-4 py-4 border-b border-slate-200 min-w-[150px]">Họ và tên</th>
                                  <th className="px-4 py-4 border-b border-slate-200">Loại HĐ</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right" title="Lương ghi trong HĐLĐ dùng làm nền đóng BH; sửa ở tháng này sẽ áp dụng cho các tháng sau đến khi đổi lại.">Lương HĐ</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right">Lương chính</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right text-orange-500" title="Phần còn lại chịu thuế sau khi phân bổ các phụ cấp hợp lệ.">KPI chịu thuế</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right" title="Tối đa 730.000đ/tháng không tính thuế khi đáp ứng điều kiện hồ sơ.">Ăn ca</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right" title="Khoán điện thoại theo quy chế/HĐLĐ; phần vượt quy chế phải tính thuế.">Điện thoại</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right" title="Phân bổ trần 5.000.000đ/năm cho trang phục bằng tiền.">Đồng phục</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right" title="Khoản đi lại/xăng xe cá nhân đang tính vào thu nhập chịu thuế.">Đi lại</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right" title="Hỗ trợ nhà ở chỉ được xử lý theo chứng từ/quy định phù hợp.">Nhà ở</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right text-slate-800 font-extrabold">Tổng thu nhập</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right text-emerald-500">Miễn thuế</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right">TN chịu thuế</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right">BHXH</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right">BHYT</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right">BHTN</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right" title="BHXH 8%, BHYT 1.5%, BHTN 1%; BHXH/BHYT áp trần theo mức tham chiếu, BHTN áp trần theo lương tối thiểu vùng.">Trừ BH</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right">Giảm trừ</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right text-indigo-400">TN Tính thuế</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right text-rose-400">Thuế TNCN</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-right text-emerald-400 text-base">Thực lĩnh</th>
                                  <th className="px-4 py-4 border-b border-slate-200 text-center">QR</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-100 text-slate-700">
                                {tableRows.map((tr) => (
                                  <tr key={tr.i} className="hover:bg-slate-50 transition-colors whitespace-nowrap group">
                                    <td className="px-4 py-3.5 text-slate-400 font-medium">{tr.i + 1}</td>
                                    <td className="px-4 py-3.5 font-bold text-slate-800">{tr.name}</td>
                                    <td className="px-4 py-3.5">
                                      <button onClick={() => toggleStatus(tr.empId, tr.status)} className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${ tr.status === 'probation' ? 'bg-amber-100 text-amber-700 border-amber-300 hover:bg-amber-200' : 'bg-blue-50 text-blue-600 border-blue-200 hover:bg-blue-100' }`}>
                                        {tr.status === 'probation' ?  'Thử việc' : empStatusByMonth[directorMonth]?.[tr.empId] ? 'Chính thức' : 'Chính thức (mặc định)' }
                                      </button>
                                    </td>
                                    <td className="px-4 py-3.5 text-right text-slate-500 min-w-[150px]">
                                      {(() => {
                                        const draftKey = `${directorMonth}:${tr.empId}`;
                                        const inputValue = payrollContractSalaryDrafts[draftKey] ?? String(tr.contractSalary);
                                        return (
                                          <div className="flex flex-col items-end gap-1">
                                            <input
                                              type="number"
                                              inputMode="numeric"
                                              min={PAYROLL_REFERENCE_SALARY_FROM_2026_07}
                                              step={100000}
                                              value={inputValue}
                                              disabled={tr.status === "probation"}
                                              onChange={(e) => setPayrollContractSalaryDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))}
                                              onBlur={(e) => savePayrollContractSalary(tr.empId, directorMonth, e.target.value)}
                                              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                                              className="w-32 rounded-lg border border-slate-200 px-2 py-1 text-right text-xs font-semibold text-slate-700 disabled:bg-slate-50 disabled:text-slate-300 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                                            />
                                            <span className="text-[10px] text-slate-400">
                                              {tr.status === "probation"
                                                ? "Không đóng BH"
                                                : tr.contractSalarySourceMonth && tr.contractSalarySourceMonth !== directorMonth
                                                  ? `Từ ${monthLabel(tr.contractSalarySourceMonth)}`
                                                  : formatCurrency(tr.contractSalary)}
                                            </span>
                                            {tr.status === "official" && tr.contractSalary < PAYROLL_REGION_I_MIN_SALARY_2026 && (
                                              <span className="text-[10px] font-semibold text-amber-600">Dưới sàn Vùng I 2026</span>
                                            )}
                                          </div>
                                        );
                                      })()}
                                    </td>
                                    <td className="px-4 py-3.5 text-right text-slate-500">{formatCurrency(tr.lcs)}</td>
                                    <td className="px-4 py-3.5 text-right text-orange-600 font-medium">{formatCurrency(tr.thuongKPI)}</td>
                                    <td className="px-4 py-3.5 text-right text-emerald-600">{formatCurrency(tr.mealAllowance)}</td>
                                    <td className="px-4 py-3.5 text-right text-emerald-600">{formatCurrency(tr.phoneAllowance)}</td>
                                    <td className="px-4 py-3.5 text-right text-emerald-600">{formatCurrency(tr.uniformAllowance)}</td>
                                    <td className="px-4 py-3.5 text-right text-slate-500">{formatCurrency(tr.transportAllowance)}</td>
                                    <td className="px-4 py-3.5 text-right text-slate-500">{formatCurrency(tr.housingAllowance)}</td>
                                    <td className="px-4 py-3.5 text-right font-bold text-black border-x border-slate-100 bg-slate-50/50 group-hover:bg-white">{formatCurrency(tr.tongThuNhap)}</td>
                                    <td className="px-4 py-3.5 text-right text-emerald-600 font-semibold">{formatCurrency(tr.tnMienThue)}</td>
                                    <td className="px-4 py-3.5 text-right text-slate-500">{formatCurrency(tr.tnChiuThue)}</td>
                                    <td className="px-4 py-3.5 text-right text-slate-500">{formatCurrency(tr.bhxh)}</td>
                                    <td className="px-4 py-3.5 text-right text-slate-500">{formatCurrency(tr.bhyt)}</td>
                                    <td className="px-4 py-3.5 text-right text-slate-500">{formatCurrency(tr.bhtn)}</td>
                                    <td className="px-4 py-3.5 text-right text-slate-500">{formatCurrency(tr.tongBH)}</td>
                                    <td className="px-4 py-3.5 text-right text-slate-500">{formatCurrency(tr.gtBanThan)}</td>
                                    <td className="px-4 py-3.5 text-right text-indigo-600 font-semibold border-x border-indigo-50/50">{formatCurrency(tr.tntt)}</td>
                                    <td className="px-4 py-3.5 text-right text-rose-600 font-bold border-r border-rose-50/50">{formatCurrency(tr.thue)}</td>
                                    <td className="px-4 py-3.5 text-right text-emerald-600 font-black text-base">{formatCurrency(tr.thucLinh)}</td>
                                    <td className="px-4 py-3.5 text-center">
                                      {(() => {
                                        const bin = getBankBin(tr.nganHang);
                                        if (!bin || !tr.stk) return <span className="text-[10px] text-slate-300">—</span>;
                                        const month = directorMonth.split('-')[1]?.replace(/^0/, '');
                                        const toAscii = (s: string) => s
                                          .replace(/[đĐ]/g, m => m === 'đ' ? 'd' : 'D')
                                          .normalize('NFD')
                                          .replace(/[\u0300-\u036f]/g, '')
                                          .replace(/[^A-Za-z0-9 ]/g, '')
                                          .toUpperCase();
                                        const addInfo = toAscii(`TT LUONG T${month} ${tr.cccd} ${tr.name}`);
                                        const accountName = toAscii(tr.name);
                                        const url = `https://img.vietqr.io/image/${bin}-${tr.stk}-compact2.png?amount=${Math.round(tr.thucLinh)}&addInfo=${encodeURIComponent(addInfo)}&accountName=${encodeURIComponent(accountName)}`;
                                        return (
                                          <button onClick={() => setQrPreview({ name: tr.name, amount: tr.thucLinh, url })} className="p-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition-colors" title="Xem QR thanh toán lương">
                                            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-indigo-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h.01M18 14h.01M14 18h.01M18 18h.01M14 21h.01M21 14v7"/></svg>
                                          </button>
                                        );
                                      })()}
                                    </td>
                                  </tr>
                                ))}
                                {tableRows.length === 0 && (
                                  <tr><td colSpan={23} className="px-4 py-8 text-center text-slate-400 font-medium">Chưa có dữ liệu tính lương trong tháng này</td></tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                        <div className="p-4 border-t border-gray-100 bg-gray-50 flex justify-end gap-3">
                          <button onClick={() => setShowSalaryPreview(false)} className="px-4 py-2 text-gray-600 font-medium hover:bg-gray-200 rounded-lg transition-colors">Đóng</button>
                          <button onClick={exportPayrollXlsx} className="flex items-center gap-2 px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-lg transition-colors shadow-sm">
                            <Download className="w-4 h-4" />
                            Xuất XLSX chuẩn 2026
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}
                {/* QR Payment Modal */}
                {qrPreview && (
                  <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[70]" onClick={() => setQrPreview(null)}>
                    <div className="bg-white rounded-2xl p-6 shadow-2xl flex flex-col items-center gap-4 max-w-xs w-full mx-4" onClick={e => e.stopPropagation()}>
                      <div className="text-center">
                        <p className="font-bold text-slate-800 text-base">{qrPreview.name}</p>
                        <p className="text-emerald-600 font-black text-xl mt-1">{formatCurrency(qrPreview.amount)}</p>
                      </div>
                      <img src={qrPreview.url} alt="VietQR" className="w-56 h-56 rounded-xl border border-slate-200 shadow" />
                      <p className="text-[11px] text-slate-400 text-center">Quét mã để thanh toán lương qua VietQR</p>
                      <button onClick={() => setQrPreview(null)} className="w-full py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-600 font-medium text-sm transition-colors">Đóng</button>
                    </div>
                  </div>
                )}
                {/* Chọn tháng */}
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-gray-400 shrink-0" />
                  <div className="flex gap-1 overflow-x-auto hide-scrollbar pb-0.5">
                    {salaryMonths.map((ym) => (
                      <button key={ym} onClick={() => setDirectorMonth(ym)}
                        className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${directorMonth === ym ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-500 hover:bg-gray-200"}`}>
                        {monthLabel(ym)}{ym === currentYM() ? " ●" : ""}
                      </button>
                    ))}
                  </div>
                </div>

                {/* ── Bảng lương nhân viên ── */}
                <div className="bg-blue-600 text-white rounded-xl p-4 flex justify-between items-center">
                  <div>
                    <p className="text-blue-200 text-sm">Tổng lương đã duyệt và nhập tay — {monthLabel(directorMonth)}</p>
                    <p className="text-2xl font-black tracking-tight">{formatCurrency(grandTotal)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => {
                      const lines = [`Bảng lương ${monthLabel(directorMonth)}`, ""];
                      rows.forEach(({ emp, approved, manual, totalApproved }) => {
                        lines.push(`${emp.name}: ${totalApproved.toLocaleString("vi-VN")} đ`);
                        approved.forEach(({ job, assignment }) => {
                          lines.push(`  - ${job.title} (${job.jobType === "mini" ? `${assignment.units ?? 1} clip` : `${assignment.percentage}%`}): ${assignment.salaryEarned.toLocaleString("vi-VN")} đ${assignment.note ? ` [${assignment.note}]` : ""}`);
                        });
                        manual.forEach(entry => lines.push("  - " + entry.title + " (nhập tay) · " + entry.amount.toLocaleString("vi-VN") + " đ"));
                        lines.push("");
                      });
                      lines.push(`Tổng: ${grandTotal.toLocaleString("vi-VN")} đ`);
                      navigator.clipboard.writeText(lines.join("\n"));
                      setCopySuccess(true);
                      setTimeout(() => setCopySuccess(false), 2000);
                    }} className="flex items-center gap-1.5 px-3 py-2 bg-blue-500 hover:bg-blue-400 rounded-lg transition-colors text-sm font-medium" title="Copy văn bản">
                      {copySuccess ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      <span>{copySuccess ? 'Copied!' : 'Copy'}</span>
                    </button>
                    <button onClick={() => {
                      const header = "Nhân viên,Dự án,Công việc,Phần trăm / Clip,Số tiền,Ngày duyệt,Ghi chú";
                      const cell = (value: string | number) => {
                        if (typeof value === "number") return String(value);
                        const safe = /^\s*[=+\-@]/.test(value) ? "'" + value : value;
                        return '"' + safe.replaceAll('"', '""') + '"';
                      };
                      const csvRows = rows.flatMap(({ emp, approved, manual }) => [
                        ...approved.map(({ job, assignment }) => [
                          emp.name, job.projectName || "", job.title,
                          job.jobType === "mini" ? (assignment.units ?? 1) + " clip" : assignment.percentage + "%",
                          assignment.salaryEarned, assignment.approvedAt ? new Date(assignment.approvedAt).toLocaleDateString("vi-VN") : "",
                          assignment.note || "",
                        ]),
                        ...manual.map(entry => [emp.name, "", entry.title, "Nhập tay", entry.amount, "", entry.note || ""]),
                      ].map(row => row.map(cell).join(",")));
                      const csv = [header, ...csvRows].join("\r\n");
                      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a"); a.href = url;
                      a.download = `bang-luong-${directorMonth}.csv`;
                      a.click(); URL.revokeObjectURL(url);
                    }} className="flex items-center gap-1.5 px-3 py-2 bg-blue-500 hover:bg-blue-400 rounded-lg transition-colors text-sm font-medium" title="Tải CSV">
                      <Download className="w-4 h-4" />
                      <span>CSV đơn giản</span>
                    </button>
                    <button onClick={() => setShowSalaryPreview(true)} className="flex items-center gap-1.5 px-3 py-2 bg-indigo-500 hover:bg-indigo-400 rounded-lg transition-colors text-sm font-medium" title="Xem trước Bảng Lương Chuẩn">
                      <Search className="w-4 h-4" />
                      <span>Xem trước</span>
                    </button>
                    <button onClick={() => {
                      setShowContractModal(true);
                      setSelectedContractEmps(rows.map(r => r.emp.id));
                    }} className="flex items-center gap-1.5 px-3 py-2 bg-blue-500 hover:bg-blue-400 rounded-lg transition-colors text-sm font-medium" title="Xuất hợp đồng (mail merge Word)">
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>Hợp đồng</span>
                    </button>
                  </div>
                </div>

                {showContractModal && (() => {
                  return (
                    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4" onClick={() => setShowContractModal(false)}>
                      <div className="bg-white rounded-2xl w-full max-w-lg flex flex-col overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between p-4 border-b border-gray-100 bg-gray-50/50">
                          <h3 className="font-bold text-gray-800 text-lg flex items-center gap-2">
                            <FileSpreadsheet className="w-6 h-6 text-blue-500" />
                            Chọn nhân viên xuất hợp đồng
                          </h3>
                          <button onClick={() => setShowContractModal(false)} className="p-2 hover:bg-gray-200 rounded-full transition-colors bg-white shadow-sm border border-gray-100">
                            <X className="w-5 h-5 text-gray-500" />
                          </button>
                        </div>
                        <div className="p-4 max-h-[60vh] overflow-auto">
                           {rows.map(r => (
                               <label key={r.emp.id} className="flex items-center gap-3 p-3 hover:bg-gray-50 rounded-xl cursor-pointer">
                                   <input type="checkbox" className="w-5 h-5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                     checked={selectedContractEmps.includes(r.emp.id)}
                                     onChange={(e) => {
                                         if (e.target.checked) setSelectedContractEmps([...selectedContractEmps, r.emp.id]);
                                         else setSelectedContractEmps(selectedContractEmps.filter(id => id !== r.emp.id));
                                     }}
                                   />
                                   <span className="font-medium text-gray-800">{r.emp.name}</span>
                               </label>
                           ))}
                        </div>
                        <div className="p-4 border-t border-gray-100 bg-gray-50 flex justify-end gap-3">
                           <button onClick={() => setShowContractModal(false)} className="px-4 py-2 text-gray-600 font-medium hover:bg-gray-200 rounded-lg transition-colors">
                             Hủy
                           </button>
                           <button onClick={async () => {
                              const filteredRows = rows.filter(r => selectedContractEmps.includes(r.emp.id));
                              type ContractItem =
                                | { kind: "job"; emp: Employee; job: Job; assignment: JobAssignment }
                                | { kind: "manual"; emp: Employee; entry: ManualEntry };
                              const rawContracts: ContractItem[] = [
                                ...filteredRows.flatMap(({ emp, approved }) =>
                                  approved.map(({ job, assignment }) => ({ kind: "job" as const, emp, job, assignment }))
                                ),
                                ...filteredRows.flatMap(({ emp, manual }) =>
                                  manual.map((entry) => ({ kind: "manual" as const, emp, entry }))
                                ),
                              ];
                              if (rawContracts.length === 0) {
                                  alert("Không có dữ liệu hợp đồng cho nhân viên đã chọn.");
                                  return;
                              }
                              
                              const empOfRaw = (c: ContractItem) => c.emp;
                              const getRawAmount = (c: ContractItem) => c.kind === "job" ? c.assignment.salaryEarned : c.entry.amount;
                              const getRawContent = (c: ContractItem) => c.kind === "job" ? (c.job.description || c.job.title) : c.entry.title + (c.entry.note ? ` — ${c.entry.note}` : "");

                              type ProcessedContract = {
                                  emp: Employee;
                                  amount: number;
                                  content: string;
                                  date: { dd: string; mm: string; yyyy: string };
                              };

                              let splitContracts: ProcessedContract[] = [];
                              const maxAmount = 1900000;
                              const [yyyyStr, mmStr] = directorMonth.split("-");
                              
                              const uniqueEmpIds = Array.from(new Set(rawContracts.map(c => empOfRaw(c).id)));
                              
                              for (const empId of uniqueEmpIds) {
                                  const empRawContracts = rawContracts.filter(c => empOfRaw(c).id === empId);
                                  const empChunks: ProcessedContract[] = [];
                                  
                                  for (const c of empRawContracts) {
                                      const totalAmt = getRawAmount(c);
                                      const content = getRawContent(c);
                                      let remaining = totalAmt;
                                      
                                      if (remaining <= maxAmount) {
                                          empChunks.push({
                                              emp: empOfRaw(c),
                                              amount: remaining,
                                              content: content,
                                              date: { dd: "01", mm: mmStr, yyyy: yyyyStr }
                                          });
                                        } else {
                                          while (remaining > 0) {
                                              const chunkAmt = Math.min(remaining, maxAmount);
                                              empChunks.push({
                                                  emp: empOfRaw(c),
                                                  amount: chunkAmt,
                                                  content: content,
                                                  date: { dd: "01", mm: mmStr, yyyy: yyyyStr }
                                              });
                                              remaining -= chunkAmt;
                                          }
                                      }
                                  }
                                  
                                  // Assign unique days for this employee's contracts
                                  let day = 1;
                                  for (const chunk of empChunks) {
                                      const dayStr = String(day).padStart(2, "0");
                                      chunk.date = { dd: dayStr, mm: mmStr, yyyy: yyyyStr };
                                      day++;
                                      if (day > 28) day = 1; // Wrap around safely for all months
                                  }
                                  
                                  splitContracts = splitContracts.concat(empChunks);
                              }

                              const varRows: string[][] = [
                                ["MÃ BIÊN (Dùng trong file Word) / (Không sửa cột này)", "DIỄN GIẢI (Hướng dẫn nhập liệu)", ...splitContracts.map(() => "")],
                                ["HO_TEN_BEN_B", "Họ và tên người ký (Bắt buộc)", ...splitContracts.map(c => c.emp.profile?.hoTen || c.emp.name)],
                                ["{CCCD_BEN_B}", "Nhập thông tin này", ...splitContracts.map(c => c.emp.profile?.cccd || "")],
                                ["{NGAY_CAP_CCCD_BEN_B}", "Nhập thông tin này", ...splitContracts.map(c => c.emp.profile?.ngayCapCccd || "")],
                                ["{NOI_CAP_CCCD_BEN_B}", "Nhập thông tin này", ...splitContracts.map(c => c.emp.profile?.noiCapCccd || "")],
                                ["{DIA_CHI_BEN_B}", "Nhập thông tin này", ...splitContracts.map(c => c.emp.profile?.diaChi || "")],
                                ["{MST_BEN_B}", "Nhập thông tin này", ...splitContracts.map(c => c.emp.profile?.mst || "")],
                                ["{DIEN_THOAI_BEN_B}", "Nhập thông tin này", ...splitContracts.map(c => c.emp.profile?.dienThoai || "")],
                                ["{STK_BEN_B}", "Nhập thông tin này", ...splitContracts.map(c => c.emp.profile?.stk || "")],
                                ["{NGAN_HANG_BEN_B}", "Nhập thông tin này", ...splitContracts.map(c => c.emp.profile?.nganHang || "")],
                                ["SO_TIEN_DOI_TAC_THUC_NHAN", "Số tiền thực nhận", ...splitContracts.map(c => String(c.amount))],
                                ["NOI_DUNG_CONG_VIEC", "Nội dung công việc", ...splitContracts.map(c => c.content)],
                                ["NGAY_KY_KET", "Ngày ký", ...splitContracts.map(c => c.date.dd)],
                                ["THANG_KY_KET", "Tháng ký", ...splitContracts.map(c => c.date.mm)],
                                ["NAM_KY_KET", "Năm ký", ...splitContracts.map(c => c.date.yyyy)],
                              ];
                              const XLSX = await import("xlsx");
                              const worksheet = XLSX.utils.aoa_to_sheet(varRows);
                              const stkRowIndex = varRows.findIndex((row) => row[0] === "{STK_BEN_B}");
                              if (stkRowIndex >= 0) {
                                for (let colIndex = 2; colIndex < varRows[stkRowIndex].length; colIndex++) {
                                  const cellAddress = XLSX.utils.encode_cell({ r: stkRowIndex, c: colIndex });
                                  const cell = worksheet[cellAddress];
                                  if (cell) {
                                    cell.t = "s";
                                    cell.v = splitContracts[colIndex - 2]?.emp.profile?.stk || "";
                                    cell.z = "@";
                                  }
                                }
                              }
                              worksheet["!cols"] = [
                                { wch: 42 },
                                { wch: 28 },
                                ...splitContracts.map(() => ({ wch: 20 })),
                              ];
                              const workbook = XLSX.utils.book_new();
                              XLSX.utils.book_append_sheet(workbook, worksheet, "HopDong");
                              XLSX.writeFile(workbook, `hop-dong-${directorMonth}.xlsx`);
                              setShowContractModal(false);
                           }} className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-lg transition-colors shadow-sm">
                             Xuất Hợp Đồng
                           </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Bảng từng nhân viên */}
                {rows.length === 0 ? (
                  <EmptyBlock text={`Không có dữ liệu lương tháng ${monthLabel(directorMonth)}.`} />
                ) : (
                  <div className="grid gap-4">
                    {rows.map(({ emp, approved, pending, manual, totalApproved, totalPending }) => (
                      <div key={emp.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden shadow-sm">
                        <div className="flex justify-between items-center px-4 py-3 bg-gray-50 border-b border-gray-100">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 font-bold text-sm shrink-0">
                              {emp.name.charAt(0).toUpperCase()}
                            </div>
                            <span className="font-semibold">{emp.name}</span>
                            <button
                              onClick={() => { setManualModal({ emp }); setManualTitle(""); setManualAmount(""); setManualNote(""); }}
                              className="w-5 h-5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-full flex items-center justify-center text-xs font-bold transition-colors shrink-0"
                              title="Thêm lương thủ công"
                            >+</button>
                          </div>
                          <div className="text-right">
                            <p className="text-green-700 font-black">{formatCurrency(totalApproved)}</p>
                            {totalPending > 0 && <p className="text-xs text-amber-600">+{formatCurrency(totalPending)} chờ duyệt</p>}
                          </div>
                        </div>
                        <div className="divide-y divide-gray-50">
                          {approved.map(({ job, assignment }) => (
                            <div key={assignment.id} className="px-4 py-2.5 text-sm">
                              <div className="flex justify-between items-start gap-2">
                                <div className="flex-1 min-w-0">
                                  <p className="font-medium truncate">{job.title}</p>
                                  <p className="text-gray-400 text-xs">
                                    {job.jobType === "mini" ? `${assignment.units ?? 1} clip` : `${assignment.percentage}%`} · Duyệt {assignment.approvedAt ? new Date(assignment.approvedAt).toLocaleDateString("vi-VN") : "—"}
                                  </p>
                                  {assignment.note && <p className="text-blue-600 text-xs mt-0.5 flex items-center gap-1"><MessageSquare className="w-3 h-3" />{assignment.note}</p>}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-green-600 font-semibold">{formatCurrency(assignment.salaryEarned)}</span>
                                  <button
                                    onClick={() => setDateEditModal({
                                      job,
                                      assignment,
                                      createdAt: job.createdAt.slice(0, 10),
                                      approvedAt: assignment.approvedAt ? assignment.approvedAt.slice(0, 10) : new Date().toISOString().slice(0, 10),
                                    })}
                                    className="text-gray-300 hover:text-blue-400 transition-colors"
                                    title="Sửa ngày tạo / ngày duyệt"
                                  ><Pencil className="w-3.5 h-3.5" /></button>
                                  <button
                                    onClick={async () => {
                                      if (!confirm(`Xoá "${job.title}" của ${emp.name}?\n${job.jobType === "mini" ? `${assignment.units ?? 1} clip` : `${assignment.percentage}%`} (${formatCurrency(assignment.salaryEarned)}) sẽ trở về chợ.`)) return;
                                      await fetch(`/api/jobs/${job.id}/assignments/${assignment.id}`, { method: "DELETE" });
                                      await fetchAll();
                                    }}
                                    className="text-gray-300 hover:text-red-400 transition-colors"
                                    title="Xoá & trả về chợ"
                                  ><X className="w-3.5 h-3.5" /></button>
                                </div>
                              </div>
                            </div>
                          ))}
                          {/* Manual entries */}
                          {manual.map((entry) => (
                            <div key={entry.id} className="px-4 py-2.5 text-sm bg-emerald-50/50">
                              <div className="flex justify-between items-start gap-2">
                                <div className="flex-1 min-w-0">
                                  <p className="font-medium truncate text-emerald-800">{entry.title}</p>
                                  <div className="flex items-center gap-2 mt-0.5">
                                    <span className="text-[10px] bg-emerald-100 text-emerald-600 px-1.5 py-0.5 rounded-full font-medium">Thủ công</span>
                                    {entry.note && <p className="text-emerald-600 text-xs">{entry.note}</p>}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-emerald-600 font-semibold">{formatCurrency(entry.amount)}</span>
                                  <button
                                    onClick={async () => {
                                      if (!confirm("Xoá khoản lương nhập tay này?")) return;
                                      try {
                                        await checkedFetch("/api/manual-salary/" + entry.id, { method: "DELETE" });
                                        await fetchAll();
                                      } catch {
                                        window.alert("Không xoá được khoản lương.");
                                      }
                                    }}
                                    className="text-gray-300 hover:text-red-400 transition-colors text-xs"
                                    title="Xoá"
                                  ><X className="w-3.5 h-3.5" /></button>
                                </div>
                              </div>
                            </div>
                          ))}
                          {pending.map(({ job, assignment }) => (
                            <div key={assignment.id} className="flex justify-between items-center px-4 py-2.5 text-sm bg-amber-50/40">
                              <div className="flex-1 min-w-0">
                                <p className="font-medium truncate text-gray-500">{job.title}</p>
                                <p className="text-amber-500 text-xs">{assignment.percentage}% · <StatusBadge status={assignment.status} /></p>
                              </div>
                              <span className="text-amber-500 font-semibold ml-3 shrink-0">{formatCurrency(assignment.salaryEarned)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* ── Nhân viên chưa có trong bảng lương tháng này ── */}
                {(() => {
                  const inRows = new Set(rows.map((r) => r.emp.id));
                  const missing = employees.filter((e) => !inRows.has(e.id));
                  if (missing.length === 0) return null;
                  return (
                    <div className="bg-gray-50 border border-dashed border-gray-200 rounded-xl p-3">
                      <p className="text-xs text-gray-400 font-medium mb-2">Chưa có lương tháng này — thêm thủ công:</p>
                      <div className="flex flex-wrap gap-2">
                        {missing.map((emp) => (
                          <button
                            key={emp.id}
                            onClick={() => { setManualModal({ emp }); setManualTitle(""); setManualAmount(""); setManualNote(""); }}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 hover:border-emerald-400 hover:bg-emerald-50 rounded-xl text-sm font-medium text-gray-700 transition-colors"
                          >
                            <span className="w-5 h-5 bg-emerald-500 text-white rounded-full flex items-center justify-center text-xs font-bold shrink-0">+</span>
                            {emp.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            );
          })()}

          </>}
        </main>

      {dateEditModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setDateEditModal(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div>
                <h2 className="font-bold text-gray-900"><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg> Sửa ngày ký kết</h2>
                <p className="text-xs text-gray-400 mt-0.5 truncate max-w-[220px]">{dateEditModal.job.title}</p>
              </div>
              <button onClick={() => setDateEditModal(null)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-500 mb-1 block">Ngày tạo job (ký kết hợp đồng)</label>
                <input
                  type="date"
                  value={dateEditModal.createdAt}
                  onChange={(e) => setDateEditModal((p) => p ? { ...p, createdAt: e.target.value } : p)}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 mb-1 block">Ngày duyệt (thanh toán)</label>
                <input
                  type="date"
                  value={dateEditModal.approvedAt}
                  onChange={(e) => setDateEditModal((p) => p ? { ...p, approvedAt: e.target.value } : p)}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
            </div>
            <div className="px-5 pb-5 flex gap-2">
              <button
                onClick={async () => {
                  if (!dateEditModal) return;
                  const { job, assignment, createdAt, approvedAt } = dateEditModal;
                  await fetch(`/api/jobs/${job.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      createdAt: new Date(createdAt).toISOString(),
                      assignmentId: assignment.id,
                      approvedAt: new Date(approvedAt).toISOString(),
                    }),
                  });
                  await fetchAll();
                  setDateEditModal(null);
                }}
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl font-semibold text-sm transition-colors"
              ><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Lưu</button>
              <button onClick={() => setDateEditModal(null)}
                className="px-4 py-2.5 text-gray-500 hover:bg-gray-100 rounded-xl text-sm transition-colors">Huỷ</button>
            </div>
          </div>
        </div>
      )}

      {staffingDayModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setStaffingDayModal(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100">
              <div>
                <h2 className="font-bold text-gray-900 flex items-center gap-2"><UserPlus className="w-4 h-4 text-orange-500" /> Gán nhanh nhân sự</h2>
                <p className="text-xs text-gray-400 mt-0.5">{staffingDayModal.fullLabel} · {staffingDayModal.projectList?.join(", ") || "Lịch quay"}</p>
              </div>
              <button onClick={() => setStaffingDayModal(null)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>

            <div className="p-5 space-y-3">
              {staffingDayModal.jobs.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-8">Không có job nào trong ngày này.</p>
              ) : staffingDayModal.jobs.map((job) => {
                const assignedPercent = job.assignments.reduce((sum, assignment) => sum + assignment.percentage, 0);
                const assignedNames = job.assignments.map((assignment) => assignment.employeeName).filter(Boolean);
                const isFull = assignedPercent >= 100;
                return (
                  <div key={job.id} className={`rounded-xl border p-3 ${isFull ? "border-emerald-200 bg-emerald-50" : "border-orange-200 bg-orange-50/40"}`}>
                    <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm text-gray-900 truncate">{job.title}</p>
                        <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span>{job.jobCategory || "Job"}</span>
                          <span>·</span>
                          <span>{formatCurrency(job.totalSalary)}</span>
                          {assignedPercent > 0 && <span>· {Math.min(assignedPercent, 100)}% đã gán</span>}
                        </p>
                        {assignedNames.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {job.assignments.map((assignment) => (
                              <span key={assignment.id} className="inline-flex items-center gap-1 rounded-full bg-white border border-emerald-200 text-emerald-700 px-2 py-1 text-[11px] font-bold">
                                <CheckCircle2 className="w-3 h-3" /> {assignment.employeeName}{assignment.percentage > 0 ? ` ${assignment.percentage}%` : ""}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      {isFull ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-white border border-emerald-200 rounded-full px-3 py-1.5 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Đã gán
                        </span>
                      ) : (
                        <select
                          value={staffingSelections[job.id] ?? ""}
                          onChange={(e) => setStaffingSelections((prev) => ({ ...prev, [job.id]: e.target.value }))}
                          className="w-full sm:w-56 px-3 py-2 border border-orange-200 rounded-lg text-sm bg-white focus:ring-2 focus:ring-orange-400 outline-none"
                        >
                          <option value="">Chọn nhân sự</option>
                          {employees.filter((employee) => employee.isActive !== false).map((employee) => (
                            <option key={employee.id} value={employee.id}>{employee.profile?.hoTen || employee.name}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-5 pb-5 flex gap-2">
              <button onClick={() => setStaffingDayModal(null)} className="px-4 py-2.5 text-gray-500 hover:bg-gray-100 rounded-xl text-sm transition-colors">Huỷ</button>
              <button
                type="button"
                onClick={handleAssignStaffingDay}
                disabled={submitting || !staffingDayModal.jobs.some((job) => (staffingSelections[job.id] ?? "") && job.assignments.reduce((sum, assignment) => sum + assignment.percentage, 0) < 100)}
                className="flex-1 bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-white py-2.5 rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2"
              >
                {submitting ? <><RefreshCw className="w-4 h-4 animate-spin" /> Đang gán...</> : <><UserPlus className="w-4 h-4" /> Gán nhân sự</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {jobEditModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setJobEditModal(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div>
                <h2 className="font-bold text-gray-900 flex items-center gap-2"><Pencil className="w-4 h-4 text-blue-600" /> Sửa job</h2>
                <p className="text-xs text-gray-400 mt-0.5">Cập nhật thông tin sau khi tạo</p>
              </div>
              <button onClick={() => setJobEditModal(null)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Tên job</label>
                  <input
                    type="text"
                    value={jobEditModal.title}
                    onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, title: e.target.value } : prev)}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Tháng tính lương</label>
                  <input
                    type="month"
                    value={jobEditModal.month}
                    onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, month: e.target.value } : prev)}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Loại job</label>
                  <select
                    value={JOB_CATEGORY_OPTIONS.includes(jobEditModal.jobCategory as typeof JOB_CATEGORY_OPTIONS[number]) ? jobEditModal.jobCategory : "Khác"}
                    onChange={(e) => {
                      if (e.target.value !== "Khác") {
                        setJobEditModal((prev) => prev ? { ...prev, jobCategory: e.target.value } : prev);
                      } else {
                        setJobEditModal((prev) => prev ? { ...prev, jobCategory: "" } : prev);
                      }
                    }}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                  >
                    {JOB_CATEGORY_OPTIONS.map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                  {(!JOB_CATEGORY_OPTIONS.includes(jobEditModal.jobCategory as typeof JOB_CATEGORY_OPTIONS[number]) || jobEditModal.jobCategory === "") && (
                    <input
                      type="text"
                      autoFocus
                      value={jobEditModal.jobCategory}
                      onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, jobCategory: e.target.value } : prev)}
                      placeholder="Nhập cụ thể loại job..."
                      className="mt-2 w-full px-3 py-2.5 border border-blue-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Dự án</label>
                  <input
                    type="text"
                    list="project-name-options"
                    value={jobEditModal.projectName}
                    onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, projectName: e.target.value } : prev)}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    placeholder="Tên dự án / phim"
                  />
                </div>
              </div>

              {jobEditModal.jobType === "mini" ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">Giá / clip</label>
                    <input
                      type="number"
                      min="0"
                      value={jobEditModal.unitPrice}
                      onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, unitPrice: e.target.value } : prev)}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">Tổng clip</label>
                    <input
                      type="number"
                      min="1"
                      value={jobEditModal.totalUnits}
                      onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, totalUnits: e.target.value } : prev)}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">Ngày hết hạn</label>
                    <input
                      type="date"
                      value={jobEditModal.expiresAt}
                      onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, expiresAt: e.target.value } : prev)}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">Đơn vị tính</label>
                      <select
                        value={jobEditModal.workUnit}
                        onChange={(e) => setJobEditModal((prev) => prev ? {
                          ...prev,
                          workUnit: e.target.value as StandardWorkUnit,
                          ...(e.target.value === "episode" ? { dayLabel: "" } : { episodeLabel: "" }),
                        } : prev)}
                        className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                      >
                        <option value="episode">Theo tập</option>
                        <option value="day">Theo ngày</option>
                      </select>
                    </div>
                    {jobEditModal.workUnit === "episode" && (
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Tên / số tập</label>
                        <input
                          type="text"
                          value={jobEditModal.episodeLabel}
                          onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, episodeLabel: e.target.value } : prev)}
                          className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                          placeholder="VD: 14 15 16 17 18"
                        />
                      </div>
                    )}
                    {jobEditModal.workUnit === "day" && (
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">Những ngày trong tháng</label>
                        <input
                          type="text"
                          value={jobEditModal.dayLabel}
                          onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, dayLabel: e.target.value } : prev)}
                          className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                          placeholder="VD: 14 15 16"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">Số {getWorkUnitLabel(jobEditModal.workUnit)}</label>
                      <input
                        type="number"
                        min="1"
                        value={jobEditModal.workUnit === "episode"
                          ? (parseEpisodeLabelInput(jobEditModal.episodeLabel).count > 0 ? String(parseEpisodeLabelInput(jobEditModal.episodeLabel).count) : jobEditModal.workUnits)
                          : (parseDayLabelInput(jobEditModal.dayLabel).count > 0 ? String(parseDayLabelInput(jobEditModal.dayLabel).count) : jobEditModal.workUnits)}
                        onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, workUnits: e.target.value } : prev)}
                        readOnly={(jobEditModal.workUnit === "episode" && parseEpisodeLabelInput(jobEditModal.episodeLabel).count > 0)
                          || (jobEditModal.workUnit === "day" && parseDayLabelInput(jobEditModal.dayLabel).count > 0)}
                        className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">Tiền / {getWorkUnitRateLabel(jobEditModal.workUnit)}</label>
                      <input
                        type="number"
                        min="0"
                        value={jobEditModal.ratePerUnit}
                        onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, ratePerUnit: e.target.value } : prev)}
                        className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-3 mb-1">
                      <label className="block text-xs font-semibold text-gray-500">Ngày hết hạn</label>
                      <label className="inline-flex items-center gap-2 text-[11px] text-gray-500">
                        <input
                          type="checkbox"
                          checked={jobEditModal.hasExpiry}
                          onChange={(e) => setJobEditModal((prev) => prev ? {
                            ...prev,
                            hasExpiry: e.target.checked,
                            expiresAt: e.target.checked ? prev.expiresAt : "",
                          } : prev)}
                          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                        />
                        Có hạn chót
                      </label>
                    </div>
                    <input
                      type="date"
                      value={jobEditModal.expiresAt}
                      onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, expiresAt: e.target.value } : prev)}
                      disabled={!jobEditModal.hasExpiry}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
                    />
                    <p className="text-[11px] text-gray-400 mt-1">Tắt mục này nếu job không có hạn chót.</p>
                  </div>
                </>
              )}

              <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex justify-between items-center text-sm">
                <div>
                  <span className="text-blue-700">Tổng tiền sau chỉnh sửa</span>
                  {jobEditModal.workUnit === "episode" && jobEditModal.episodeLabel && (
                    <p className="text-xs text-blue-600 mt-1">Danh sách tập: {parseEpisodeLabelInput(jobEditModal.episodeLabel).normalized}</p>
                  )}
                  {jobEditModal.workUnit === "day" && jobEditModal.dayLabel && (
                    <p className="text-xs text-blue-600 mt-1">Danh sách ngày: {parseDayLabelInput(jobEditModal.dayLabel).normalized}</p>
                  )}
                </div>
                <span className="font-black text-blue-800">{formatCurrency(editJobTotalPreview)}</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">Mô tả / ghi chú</label>
                <textarea
                  value={jobEditModal.description}
                  onChange={(e) => setJobEditModal((prev) => prev ? { ...prev, description: e.target.value } : prev)}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none h-24 resize-none"
                />
              </div>
            </div>

            <div className="px-5 pb-5 flex gap-2">
              <button
                onClick={handleSaveJobEdit}
                disabled={submitting}
                className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white py-2.5 rounded-xl font-semibold text-sm transition-colors"
              >
                {submitting ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
              <button onClick={() => setJobEditModal(null)} className="px-4 py-2.5 text-gray-500 hover:bg-gray-100 rounded-xl text-sm transition-colors">Huỷ</button>
            </div>
          </div>
        </div>
      )}

      {profileModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setProfileModal(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div>
                <h2 className="font-bold text-gray-900"><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20v-2a8 8 0 0 1 16 0v2"/></svg> Thông tin cá nhân</h2>
                <p className="text-xs text-gray-400 mt-0.5">{profileModal.name} · dùng để thanh toán & hợp đồng</p>
              </div>
              <button onClick={() => setProfileModal(null)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-3">
              {([
                { key: "hoTen",       label: "Họ và tên đầy đủ",  placeholder: "Nguyễn Văn A",  type: "text" },
                { key: "cccd",        label: "Số CCCD / CMND",     placeholder: "012345678901", type: "text" },
                { key: "ngayCapCccd", label: "Ngày cấp",           placeholder: "DD/MM/YYYY",  type: "text" },
                { key: "noiCapCccd",  label: "Nơi cấp",            placeholder: "Cục Cảnh sát QLHC về TTXH", type: "text" },
                { key: "diaChi",      label: "Địa chỉ thường trú", placeholder: "Số nhà, đường, phường, quận/huyện, tỉnh/TP", type: "text" },
                { key: "mst",         label: "Mã số thuế cá nhân", placeholder: "Để trống nếu chưa có", type: "text" },
                { key: "dienThoai",   label: "Số điện thoại",      placeholder: "0901234567", type: "tel" },
                { key: "stk",         label: "Số tài khoản NH",    placeholder: "1234567890123", type: "text" },
                { key: "nganHang",    label: "Ngân hàng",          placeholder: "VD: Techcombank, Vietcombank...", type: "text" },
              ] as {key:string;label:string;placeholder:string;type:string}[]).map(({ key, label, placeholder, type }) => (
                <div key={key}>
                  <label className="text-xs font-semibold text-gray-500 mb-1 block">{label}</label>
                  <input
                    type={type}
                    value={profileForm[key] ?? ""}
                    onChange={(e) => setProfileForm((prev) => ({ ...prev, [key]: e.target.value }))}
                    placeholder={placeholder}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              ))}
            </div>
            <div className="px-5 pb-5 flex gap-2">
              <button
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    const res = await fetch(`/api/employees/${profileModal.id}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        ...(profileForm.hoTen ? { name: profileForm.hoTen } : {}),
                        profile: profileForm,
                      }),
                    });
                    if (res.ok) { await fetchAll(); setProfileModal(null); }
                  } finally { setSubmitting(false); }
                }}
                disabled={submitting}
                className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white py-2.5 rounded-xl font-semibold text-sm transition-colors">
                {submitting ? "Đang lưu..." : <><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Lưu thông tin</>}
              </button>
              <button onClick={() => setProfileModal(null)}
                className="px-4 py-2.5 text-gray-500 hover:bg-gray-100 rounded-xl text-sm transition-colors">
                Huỷ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal thêm lương thủ công */}
      {manualModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setManualModal(null)}>
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 border-b border-gray-100 flex justify-between items-center">
              <div>
                <h3 className="font-bold text-base"><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg> Thêm lương thủ công</h3>
                <p className="text-xs text-gray-400 mt-0.5">{manualModal.emp.name} · {monthLabel(directorMonth)}</p>
              </div>
              <button onClick={() => setManualModal(null)} className="p-1 text-gray-400 hover:text-gray-600 rounded-lg"><X className="w-5 h-5" /></button>
            </div>
            <form
              className="p-4 space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const amt = Number(manualAmount.replace(/[^0-9]/g, ""));
                if (!manualTitle.trim() || !amt) return;
                const entry: ManualEntry = {
                  id: Date.now().toString(),
                  empId: manualModal.emp.id,
                  month: directorMonth,
                  title: manualTitle.trim(),
                  amount: amt,
                  note: manualNote.trim(),
                };
                setSubmitting(true);
                try {
                  await checkedFetch("/api/manual-salary", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(entry),
                  });
                  setManualModal(null);
                  await fetchAll();
                } catch {
                  window.alert("Không lưu được khoản lương. Kiểm tra lại trước khi thử lại.");
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Tên công việc / mô tả</label>
                <input
                  autoFocus
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="VD: Phụ cấp xăng xe, Quay thêm buổi..."
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Số tiền (VND)</label>
                <input
                  type="number"
                  min="0"
                  value={manualAmount}
                  onChange={(e) => setManualAmount(e.target.value)}
                  placeholder="VD: 500000"
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Ghi chú <span className="text-gray-400">(tuỳ chọn)</span></label>
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="Ghi chú thêm..."
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-400"
                />
              </div>
              <button
                type="submit"
                disabled={submitting || !manualTitle.trim() || !manualAmount}
                className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-semibold rounded-xl transition-colors text-sm"
              >
                Lưu
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Approve Modal - Director */}
      {approvingItem && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-xl">
            <div className="p-5">
              <div className="flex justify-between items-start mb-4">
                <h3 className="text-base font-bold">Duyệt phần việc</h3>
                <button onClick={() => { setApprovingItem(null); setApproveNote(""); }} className="p-1 text-gray-400 hover:text-gray-600 rounded-lg">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="bg-gray-50 rounded-xl p-3 mb-4 space-y-1 text-sm">
                <p className="font-medium text-gray-900 line-clamp-1">{approvingItem.jobTitle}</p>
                <p className="text-gray-500">Nhân viên: <span className="font-medium text-gray-700">{approvingItem.empName}</span></p>
                <p className="text-gray-500">Thưởng: <span className="font-semibold text-green-600">{new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(approvingItem.salary)}</span></p>
              </div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                <MessageSquare className="w-3.5 h-3.5 inline mr-1" />Ghi chú (tuỳ chọn)
              </label>
              <textarea value={approveNote} onChange={(e) => setApproveNote(e.target.value)}
                rows={3} placeholder="Nhận xét, phản hồi cho nhân viên..."
                className="w-full border border-gray-300 rounded-lg p-2.5 text-sm resize-none focus:ring-2 focus:ring-green-500 outline-none"
              />
              <div className="flex gap-2 mt-4">
                <button onClick={() => { setApprovingItem(null); setApproveNote(""); }}
                  className="flex-1 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors">
                  Huỷ
                </button>
                <button onClick={() => handleApprove(approvingItem.jobId, approvingItem.assignmentId, approveNote.trim() || undefined)}
                  disabled={submitting}
                  className="flex-1 py-2 bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Xác nhận duyệt
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    );
  }

  // ══════════════════════════════════════════════════════
  // EMPLOYEE PAGE
  // ══════════════════════════════════════════════════════
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow-sm border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 py-2.5 flex justify-between items-center">
          {/* Avatar + Tên */}
          <div className="flex items-center gap-3">
            <label className="relative cursor-pointer group shrink-0">
              <div className="w-9 h-9 rounded-full overflow-hidden bg-green-100 flex items-center justify-center text-green-700 font-bold text-sm ring-2 ring-white">
                {avatarUrl
                  ? <img src={avatarUrl} alt="avatar" className="w-full h-full object-cover" />
                  : currentEmployee?.name.charAt(0).toUpperCase()}
              </div>
              <div className="absolute inset-0 rounded-full bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <span className="text-white text-[9px] font-bold leading-tight text-center">UP<br/>LOAD</span>
              </div>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file || !currentEmployee) return;
                const reader = new FileReader();
                reader.onload = (ev) => {
                  const url = ev.target?.result as string;
                  localStorage.setItem(`avatar_${currentEmployee.id}`, url);
                  setAvatarUrl(url);
                };
                reader.readAsDataURL(file);
                e.target.value = "";
              }} />
            </label>
            <p className="font-semibold text-gray-900 text-sm">
                {currentEmployee?.profile?.hoTen || currentEmployee?.name}
              </p>
            </div>

          {/* Actions */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => {
                if (employeeView !== "profile") {
                  const p = currentEmployee?.profile ?? {};
                  setEmpProfileFormState({
                    hoTen: p.hoTen ?? "",
                    cccd: p.cccd ?? "",
                    ngayCapCccd: p.ngayCapCccd ?? "",
                    noiCapCccd: p.noiCapCccd ?? "",
                    diaChi: p.diaChi ?? "",
                    mst: p.mst ?? "",
                    dienThoai: p.dienThoai ?? "",
                    stk: p.stk ?? "",
                    nganHang: p.nganHang ?? "",
                  });
                }
                setEmployeeView(employeeView === "profile" ? "market" : "profile");
              }}
              className={`p-2 rounded-lg transition-colors ${
                employeeView === "profile"
                  ? "text-indigo-600 bg-indigo-50"
                  : "text-gray-400 hover:text-indigo-600 hover:bg-indigo-50"
              }`}
              disabled={loading || !!loadError || !currentEmployee || !("balance" in currentEmployee)}
              title="Thông tin cá nhân">
              <Users className="w-4 h-4" />
            </button>
            <button aria-label="Làm mới dữ liệu" onClick={() => fetchAll()} className="p-2 text-gray-400 hover:text-blue-600 hover:bg-gray-100 rounded-lg transition-colors">
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button aria-label="Đăng xuất" onClick={handleLogout} className="p-2 text-gray-400 hover:text-red-500 hover:bg-gray-100 rounded-lg transition-colors">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-3 sm:px-4 py-4 sm:py-8 space-y-6 sm:space-y-10">
        {loadWarning}

        {/* ── Bộ chọn tháng ── */}
        <div className="flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-gray-400 shrink-0" />
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 hide-scrollbar">
            {availableMonths.map((ym) => (
              <button
                key={ym}
                onClick={() => setSelectedMonth(ym)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  selectedMonth === ym
                    ? "bg-blue-600 text-white"
                    : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                }`}
              >
                {monthLabel(ym)}
                {ym === currentYM() && " ●"}
              </button>
            ))}
          </div>
        </div>

        {/* ══ PROFILE VIEW ══ */}
        {employeeView === "profile" && (() => {
          const empProfileForm = empProfileFormState;
          const empFields: { key: keyof EmployeeProfile; label: string; type?: string; placeholder: string }[] = [
            { key: "hoTen", label: "Họ và tên đầy đủ", placeholder: "Nguyễn Văn A" },
            { key: "cccd", label: "Số CCCD / CMND", placeholder: "012345678901" },
            { key: "ngayCapCccd", label: "Ngày cấp", type: "date", placeholder: "" },
            { key: "noiCapCccd", label: "Nơi cấp", placeholder: "Công an tỉnh Bình Định" },
            { key: "diaChi", label: "Địa chỉ thường trú", placeholder: "Số 1, đường ABC, phường XYZ..." },
            { key: "mst", label: "Mã số thuế (MST)", placeholder: "1234567890" },
            { key: "dienThoai", label: "Số điện thoại", placeholder: "0912 345 678" },
            { key: "stk", label: "Số tài khoản ngân hàng", placeholder: "1234567890" },
            { key: "nganHang", label: "Ngân hàng", placeholder: "Vietcombank, BIDV, VPBank..." },
          ];

          const handleSaveEmpProfile = async () => {
            if (!currentEmployee) return;
            setEmpProfileSaving(true);
            const body: Record<string, unknown> = { profile: empProfileForm };
            if (empProfileForm.hoTen?.trim()) body.name = empProfileForm.hoTen.trim();
            const res = await fetch(`/api/employees/${currentEmployee.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            });
            if (res.ok) {
              const updated = await res.json();
              setCurrentEmployee(updated);
              fetchAll();
              setEmpProfileSaving(false);
              setEmpProfileSaved(true);
              setTimeout(() => setEmpProfileSaved(false), 2500);
            } else {
              setEmpProfileSaving(false);
              alert("Lưu thất bại, vui lòng thử lại.");
            }
          };

          return (
            <div className="pb-8">
              {/* Header card */}
              <div className="relative overflow-hidden rounded-2xl mb-5 bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 p-5 shadow-lg">
                <div className="absolute -top-6 -right-6 w-32 h-32 rounded-full bg-white/10" />
                <div className="absolute -bottom-8 -left-4 w-24 h-24 rounded-full bg-white/10" />
                <div className="relative z-10 flex items-center gap-3">
                  <div className="text-4xl"><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="9" cy="12" r="2.5"/><path d="M14 10h5M14 14h3"/></svg></div>
                  <div>
                    <p className="text-white/80 text-xs font-medium">Hồ sơ cá nhân</p>
                    <h2 className="text-white font-black text-xl leading-tight">
                      {currentEmployee?.profile?.hoTen || currentEmployee?.name}
                    </h2>
                    <p className="text-white/70 text-xs mt-0.5">Cập nhật thông tin để nhận lương đúng hạn</p>
                  </div>
                </div>
              </div>

              {/* Form */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <div className="divide-y divide-gray-50">
                  {empFields.map((f) => {
                    const val = empProfileForm[f.key] ?? "";
                    return (
                      <div key={f.key} className="px-4 py-3">
                        <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider block mb-1">
                          {f.label}
                        </label>
                        <input
                          type={f.type ?? "text"}
                          className="w-full bg-gray-50 rounded-xl px-3 py-2.5 text-sm text-gray-800 border border-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-300 transition-all"
                          placeholder={f.placeholder}
                          value={val}
                          onChange={(e) => setEmpProfileFormState(prev => ({ ...prev, [f.key]: e.target.value }))}
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="px-4 py-4 bg-gray-50 border-t border-gray-100">
                  <button
                    onClick={handleSaveEmpProfile}
                    disabled={empProfileSaving}
                    className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 shadow-sm"
                  >
                    {empProfileSaving ? (
                      <><Loader2 className="w-4 h-4 animate-spin" /> Đang lưu...</>
                    ) : empProfileSaved ? (
                      <><CheckCircle className="w-4 h-4" /> Đã lưu thành công!</>
                    ) : (
                      <><Save className="w-4 h-4" /> Lưu thông tin</>
                    )}
                  </button>
                  <p className="text-center text-xs text-gray-400 mt-2">
                    Thông tin sẽ được dùng để xác minh và thanh toán lương
                  </p>
                </div>
              </div>
            </div>
          );
        })()}

        {/* ══ MARKET VIEW ══ */}
        {!loadError && <>
        {employeeView === "market" && (
        <>

        {/* ── Stats Banner ── */}
        {(() => {
          // Lọc assignment theo tháng lương được chọn
          const jobEarnedInMonth = myAssignments
            .filter(({ job, assignment }) => {
              if (assignment.status !== "APPROVED") return false;
              const jm = job.month || job.createdAt.slice(0, 7);
              return getSalaryMonth(jm, assignment.approvedAt, assignment.assignedAt) === selectedMonth;
            })
            .reduce((sum, { assignment }) => sum + assignment.salaryEarned, 0);
          // Cộng thêm lương thủ công của tháng đang xem
          const myManualBanner = (manualEntries[selectedMonth] ?? []).filter(e => e.empId === currentEmployee?.id);
          const earnedInMonth = jobEarnedInMonth + myManualBanner.reduce((s, e) => s + e.amount, 0);

          // Đang làm / chờ duyệt: tất cả assignment chưa được duyệt (không lọc theo tháng)
          const inProgress = myAssignments
            .filter(({ assignment }) =>
              assignment.status === "WORKING" || assignment.status === "PENDING_APPROVAL"
            )
            .reduce((sum, { assignment }) => sum + assignment.salaryEarned, 0);

          const availableJobs = jobs.filter((job) => {
            if (!matchesJobFilterMonth(job, employeeJobMonthFilter)) return false;
            if (jobProjectFilter !== "all" && job.projectName?.trim() !== jobProjectFilter) return false;
            if (isExpiredForMarketplace(job)) return false;
            if (job.jobType === "mini") {
              const claimedUnits = job.assignments.reduce((s, a) => s + (a.units ?? 1), 0);
              return (
                claimedUnits < (job.totalUnits ?? 0) &&
                !job.assignments.some((a) => a.employeeId === currentEmployee?.id)
              );
            }
            const claimed = job.assignments.reduce((a, b) => a + b.percentage, 0);
            return claimed < 100 && !job.assignments.some((a) => a.employeeId === currentEmployee?.id);
          });

          const availableValue = availableJobs.reduce((sum, job) => {
            if (job.jobType === "mini") {
              const remaining = (job.totalUnits ?? 0) - job.assignments.reduce((s, a) => s + (a.units ?? 1), 0);
              return sum + (job.unitPrice ?? 0) * remaining;
            }
            const claimed = job.assignments.reduce((a, b) => a + b.percentage, 0);
            return sum + (job.totalSalary * (100 - claimed)) / 100;
          }, 0);

          return (
            <div className="flex flex-col sm:grid sm:grid-cols-3 gap-3 sm:gap-4">
              {/* Đã nhận - full width trên mobile */}
              <div className="relative overflow-hidden rounded-2xl shadow-lg" style={{ aspectRatio: '21/9' }}>
                <img src="/job-done.webp" alt="" className="absolute inset-0 w-full h-full object-cover" />
                <div className="relative px-5 py-4 text-white h-full flex flex-col justify-center">
                  <p className="text-xs sm:text-sm font-medium mb-1 flex items-center gap-1.5 drop-shadow">
                    <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> Đã nhận — {monthLabel(selectedMonth)}
                  </p>
                  <p className="text-2xl sm:text-3xl font-black tracking-tight leading-none drop-shadow">
                    {new Intl.NumberFormat("vi-VN").format(earnedInMonth)}
                  </p>
                  <p className="text-xs mt-1 drop-shadow opacity-90">đồng</p>
                </div>
              </div>

              {/* 2 card nhỏ: cùng hàng trên mobile, tách cột trên sm+ */}
              <div className="grid grid-cols-2 sm:contents gap-3 sm:gap-0">
                {/* Đang làm */}
                <div className="relative overflow-hidden rounded-2xl shadow-lg" style={{ aspectRatio: '21/9' }}>
                  <img src="/working.webp" alt="" className="absolute inset-0 w-full h-full object-cover" />
                  <div className="relative px-3 sm:px-5 py-3 sm:py-4 text-white h-full flex flex-col justify-center">
                    <p className="text-[10px] sm:text-sm font-medium mb-0.5 sm:mb-1 flex items-center gap-1 drop-shadow leading-tight">
                      <Clock className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" />
                      <span>Đang làm<span className="hidden sm:inline"> / Chờ duyệt</span></span>
                    </p>
                    <p className="text-lg sm:text-3xl font-black tracking-tight leading-none drop-shadow">
                      {new Intl.NumberFormat("vi-VN").format(inProgress)}
                    </p>
                    <p className="text-[10px] sm:text-xs mt-0.5 sm:mt-1 drop-shadow opacity-90">đồng</p>
                  </div>
                </div>

                {/* Còn trên chợ */}
                <div className="relative overflow-hidden rounded-2xl shadow-lg" style={{ aspectRatio: '21/9' }}>
                  <img src="/job-market.webp" alt="" className="absolute inset-0 w-full h-full object-cover" />
                  <div className="relative px-3 sm:px-5 py-3 sm:py-4 text-white h-full flex flex-col justify-center">
                    <p className="text-[10px] sm:text-sm font-medium mb-0.5 sm:mb-1 flex items-center gap-1 drop-shadow leading-tight">
                      <Briefcase className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" />
                      <span>Trên chợ</span>
                    </p>
                    <p className="text-lg sm:text-3xl font-black tracking-tight leading-none drop-shadow">
                      {new Intl.NumberFormat("vi-VN").format(availableValue)}
                    </p>
                    <p className="text-[10px] sm:text-xs mt-0.5 sm:mt-1 drop-shadow opacity-90">đồng · {availableJobs.length} job</p>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Job Market */}
        {(() => {
          if (loading) return <LoadingBlock />;

          const openJobs = jobs.filter((job) => {
            if (!matchesJobFilterMonth(job, employeeJobMonthFilter)) return false;
            if (jobProjectFilter !== "all" && job.projectName?.trim() !== jobProjectFilter) return false;
            if (isExpiredForMarketplace(job)) return false;
            if (job.jobType === "mini") {
              // Mini: still open if total claimed units < totalUnits
              const claimedUnits = job.assignments.reduce((s, a) => s + (a.units ?? 1), 0);
              return claimedUnits < (job.totalUnits ?? 0);
            }
            const claimed = job.assignments.reduce((a, b) => a + b.percentage, 0);
            // Hiện trên chợ nếu còn % chưa được nhận (kể cả khi mình đang làm 1 phần)
            return claimed < 100;
          });

          const myActiveJobs = jobs.filter((job) =>
            matchesJobFilterMonth(job, employeeJobMonthFilter) &&
            (jobProjectFilter === "all" || job.projectName?.trim() === jobProjectFilter) &&
            job.assignments.some(
              (a) => a.employeeId === currentEmployee?.id && (a.status === "WORKING" || a.status === "PENDING_APPROVAL")
            )
          );

          const myDoneJobs = jobs.filter((job) =>
            matchesJobFilterMonth(job, employeeJobMonthFilter) &&
            (jobProjectFilter === "all" || job.projectName?.trim() === jobProjectFilter) &&
            job.assignments.some(
              (a) => a.employeeId === currentEmployee?.id && a.status === "APPROVED"
            )
          );

          // Lương thủ công của tháng đang chọn
          const myManualInMonth = (manualEntries[selectedMonth] ?? []).filter(e => e.empId === currentEmployee?.id);

          const JobCard = ({ job, theme }: { job: Job; theme: "amber" | "blue" | "green" }) => {
            const isMini = job.jobType === "mini";
            const categoryLabel = getJobCategoryLabel(job);
            const categoryBadgeClass = getJobCategoryBadgeClass(categoryLabel);
            const categorySurfaceClass = getJobCategorySurfaceClass(categoryLabel);
            const totalClaimed = isMini
              ? job.assignments.reduce((s, a) => s + (a.units ?? 1), 0)
              : job.assignments.reduce((a, b) => a + b.percentage, 0);
            const progressPct = isMini
              ? (totalClaimed / (job.totalUnits ?? 1)) * 100
              : totalClaimed;
            const mine = job.assignments.filter(a => a.employeeId === currentEmployee?.id);
            const myAssignment = theme === "green"
              ? mine.find(a => a.status === "APPROVED")
              : mine.find(a => a.status === "WORKING") ?? mine.find(a => a.status === "PENDING_APPROVAL") ?? mine[0];
            const myAssignments_job = job.assignments.filter((a) => a.employeeId === currentEmployee?.id);
            const myTotalUnits = myAssignments_job.reduce((s, a) => s + (a.units ?? 1), 0);
            const myApprovedAssignments = job.assignments.filter(
              (a) => a.employeeId === currentEmployee?.id && a.status === "APPROVED"
            );
            const myApprovedPct = isMini
              ? myApprovedAssignments.reduce((s, a) => s + (a.units ?? 1), 0)
              : myApprovedAssignments.reduce((s, a) => s + a.percentage, 0);

            const { cardBg, accentText, barBg, barFill, btnClass } = categorySurfaceClass;

            const badgeBg = theme === "amber"
              ? isMini ? "bg-violet-100 text-violet-700" : "bg-orange-100 text-orange-700"
              : theme === "blue"
              ? isMini ? "bg-violet-100 text-violet-700" : "bg-sky-100 text-sky-700"
              : isMini ? "bg-violet-100 text-violet-700" : "bg-emerald-100 text-emerald-700";

            const badgeLabel: React.ReactNode = theme === "green"
              ? <><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Xong</>
              : theme === "blue"
                ? isMini ? `${myTotalUnits} clip` : `${myAssignment?.percentage ?? 0}%`
                : isMini ? `Còn ${(job.totalUnits ?? 0) - totalClaimed}` : `Còn ${100 - totalClaimed}%`;

            const jobMeta = !isMini
              ? [
                  job.projectName,
                  job.episodeLabel ? `Tập ${job.episodeLabel.replace(/^tập\s*/i, "")}` : null,
                  job.dayLabel ? `Ngày ${job.dayLabel.replace(/^ngày\s*/i, "")}` : null,
                  job.workUnits ? `${job.workUnits} ${getWorkUnitLabel(job.workUnit as StandardWorkUnit | undefined, job.workUnits)}` : null,
                ].filter(Boolean).join(" · ")
              : [job.projectName, job.totalUnits ? `${job.totalUnits} clip` : null].filter(Boolean).join(" · ");

            return (
              <div className={`relative rounded-xl px-3 py-2 overflow-hidden ${cardBg}`}>
                {/* Subtle decorative circle */}
                <div className={`absolute -top-6 -right-6 w-16 h-16 rounded-full opacity-10 ${barFill}`} />

                {/* Top row: type icon + badge */}
                <div className="flex items-start justify-between gap-2 relative z-10">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <span className="text-sm leading-none mt-0.5 shrink-0">{isMini ? <svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 4v16M18 4v16M2 8h4M18 8h4M2 12h4M18 12h4M2 16h4M18 16h4"/></svg> : theme === "amber" && job.expiresAt ? <svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg> : <svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="6" width="20" height="14" rx="2"/><path d="M2 10h20M7 6V2M12 6V2M17 6V2"/></svg>}</span>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-bold text-gray-900 text-sm leading-snug line-clamp-1 relative z-10">
                        {job.title}
                      </h3>
                      <div className="relative z-10 mt-1 flex items-center gap-1.5 flex-wrap">
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${categoryBadgeClass}`}>
                          {categoryLabel}
                        </span>
                        {jobMeta && <span className="text-[11px] text-gray-500 line-clamp-1">{jobMeta}</span>}
                        {theme === "amber" && job.expiresAt && (
                          <span className={`text-[11px] font-medium ${accentText}`}>
                            {new Date(job.expiresAt).getDate()}/{new Date(job.expiresAt).getMonth() + 1}/{new Date(job.expiresAt).getFullYear()}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${badgeBg}`}>
                    {badgeLabel}
                  </span>
                </div>

                {/* Salary */}
                <p className={`font-extrabold text-sm mt-1.5 relative z-10 leading-tight ${accentText}`}>
                  {isMini
                    ? `${new Intl.NumberFormat("vi-VN").format(job.unitPrice ?? 0)}đ/clip`
                    : formatCurrency(job.totalSalary)}
                </p>

                {/* My earning / clip info */}
                {myAssignment && !isMini && (
                  <p className="text-gray-500 text-[11px] font-medium relative z-10">
                    → {formatCurrency(myAssignment.salaryEarned)} của tôi
                  </p>
                )}
                {isMini && myTotalUnits > 0 && (
                  <p className="text-gray-500 text-[11px] font-medium relative z-10">
                    → {myTotalUnits} clip · {formatCurrency(myTotalUnits * (job.unitPrice ?? 0))}
                  </p>
                )}
                {isMini && (
                  <p className="text-gray-400 text-[11px] relative z-10">
                    {totalClaimed}/{job.totalUnits} clip đã nhận
                  </p>
                )}

                {/* Progress bar */}
                <div className={`w-full rounded-full h-1 mt-1.5 relative z-10 ${barBg}`}>
                  <div className={`h-1 rounded-full transition-all ${barFill}`} style={{ width: `${Math.min(progressPct, 100)}%` }} />
                </div>

                {/* Action row */}
                <div className="flex items-center justify-between mt-2 gap-1.5 relative z-10">
                  {/* Bulk checkbox — claim mode (amber, non-mini only) */}
                  {bulkMode === "claim" && theme === "amber" && !isMini && (
                    <label className="flex items-center gap-1.5 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        className="w-4 h-4 accent-amber-500 cursor-pointer"
                        checked={bulkSelected.has(job.id)}
                        onChange={(e) => {
                          const next = new Set(bulkSelected);
                          if (e.target.checked) next.add(job.id); else next.delete(job.id);
                          setBulkSelected(next);
                        }}
                      />
                      <span className="text-xs font-medium text-gray-700">Chọn</span>
                    </label>
                  )}
                  {/* Bulk checkbox — done mode (blue, WORKING non-mini only) */}
                  {bulkMode === "done" && theme === "blue" && !isMini && myAssignment?.status === "WORKING" && (
                    <label className="flex items-center gap-1.5 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        className="w-4 h-4 accent-blue-500 cursor-pointer"
                        checked={bulkSelected.has(`${job.id}:${myAssignment.id}`)}
                        onChange={(e) => {
                          const key = `${job.id}:${myAssignment.id}`;
                          const next = new Set(bulkSelected);
                          if (e.target.checked) next.add(key); else next.delete(key);
                          setBulkSelected(next);
                        }}
                      />
                      <span className="text-xs font-medium text-gray-700">Chọn</span>
                    </label>
                  )}
                  <div className="flex items-center gap-1">
                    {theme === "amber" && myApprovedPct > 0 && (
                      <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${badgeBg}`}>
                        <svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg> {isMini ? `${myApprovedPct} clip` : `${myApprovedPct}%`}
                      </span>
                    )}
                    {theme === "green" && myApprovedAssignments[0]?.note && (
                      <span className="text-[11px] text-gray-500 flex items-center gap-0.5 max-w-[100px] truncate" title={myApprovedAssignments[0].note}>
                        <MessageSquare className="w-3 h-3 shrink-0" />{myApprovedAssignments[0].note}
                      </span>
                    )}
                    {theme === "blue" && myAssignment?.status === "PENDING_APPROVAL" && (
                      <span className="text-[11px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium"><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 2h14M5 22h14"/><path d="M5 2l7 10 7-10M5 22l7-10 7 10"/></svg> Chờ duyệt</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 ml-auto">
                    {theme === "amber" && (
                      isMini ? (
                        <button
                          onClick={() => { setMiniClaimJob(job); setMiniClaimUnits("1"); }}
                          className={`flex items-center gap-0.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors shadow-sm ${btnClass}`}>
                          Nhận <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button onClick={() => setSelectedJob(job)}
                          className={`flex items-center gap-0.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors shadow-sm ${btnClass}`}>
                          {myApprovedPct > 0 ? "Thêm" : "Nhận"} <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      )
                    )}
                    {theme === "blue" && myAssignment?.status === "WORKING" && (
                      <button onClick={() => {
                        if (isMini) {
                          setMiniDoneModal({ job, assignment: myAssignment });
                          setMiniDoneUnits(String(myAssignment.units ?? 1));
                        } else {
                          handleMarkDone(job.id, myAssignment.id);
                        }
                      }} disabled={submitting}
                        className={`flex items-center gap-0.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors shadow-sm disabled:opacity-60 ${btnClass}`}>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Xong
                      </button>
                    )}
                    {theme === "blue" && myAssignment?.status === "WORKING" && !isMini && (
                      <button
                        onClick={() => { setSharingItem({ jobId: job.id, assignmentId: myAssignment.id, jobTitle: job.title, currentPct: myAssignment.percentage }); setSharePercInput(""); }}
                        disabled={submitting}
                        className="flex items-center gap-0.5 bg-white hover:bg-gray-50 text-gray-600 border border-gray-200 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-colors">
                        <Share2 className="w-3 h-3" /> Nhường
                      </button>
                    )}
                    {theme === "blue" && isMini && myAssignment?.status === "WORKING" && (
                      <button
                        onClick={() => { setSharingItem({ jobId: job.id, assignmentId: myAssignment.id, jobTitle: job.title, currentPct: 0, isMini: true, currentUnits: myAssignment.units ?? 1 }); setSharePercInput(""); }}
                        disabled={submitting}
                        className="flex items-center gap-0.5 bg-white hover:bg-gray-50 text-gray-600 border border-gray-200 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-colors">
                        <Share2 className="w-3 h-3" /> Nhường
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          };

          return (
            <div className="space-y-8">
              <div className="flex items-center justify-between gap-3 flex-wrap bg-white border border-gray-100 rounded-2xl px-4 py-3 shadow-sm">
                <select aria-label="Lọc theo dự án" value={jobProjectFilter} onChange={e => {
                  setJobProjectFilter(e.target.value);
                  setEmployeeJobMonthFilter(e.target.value === "all" ? RECENT_JOB_MONTH_FILTER : ALL_JOB_MONTH_FILTER);
                  setBulkSelected(new Set());
                }} className="min-w-0 max-w-full flex-1 basis-40 text-sm rounded-lg bg-white border border-gray-200 px-3 py-2">
                  <option value="all">Tất cả dự án</option>
                  {projectSuggestions.map(project => <option key={project} value={project}>{project}</option>)}
                </select>
                <select
                  value={employeeJobMonthFilter}
                  onChange={(e) => { setEmployeeJobMonthFilter(e.target.value); setBulkSelected(new Set()); }}
                  className="px-3 py-2 border border-gray-200 rounded-xl text-xs font-semibold text-gray-600 bg-white hover:bg-gray-50 shrink-0"
                >
                  <option value={RECENT_JOB_MONTH_FILTER}>2 tháng gần nhất</option>
                  <option value={ALL_JOB_MONTH_FILTER}>Tất cả tháng</option>
                  {jobMonthOptions.map((ym) => (
                    <option key={ym} value={ym}>{monthLabel(ym)}</option>
                  ))}
                </select>
              </div>

              {/* Đang làm */}
              {myActiveJobs.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-base font-bold text-blue-700 flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full bg-blue-500 inline-block" />
                      Đang làm ({myActiveJobs.length})
                    </h2>
                    <button
                      onClick={() => {
                        if (bulkMode === "done") { setBulkMode(null); setBulkSelected(new Set()); }
                        else { setBulkMode("done"); setBulkSelected(new Set()); }
                      }}
                      className={`text-xs font-semibold px-3 py-1 rounded-full border transition-colors ${
                        bulkMode === "done"
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white text-blue-600 border-blue-300 hover:border-blue-500"
                      }`}
                    >
                      {bulkMode === "done" ? "Huỷ chọn" : "Chọn nhiều"}
                    </button>
                  </div>
                  <div className="space-y-2">
                    {myActiveJobs.map((job) => <JobCard key={job.id} job={job} theme="blue" />)}
                  </div>
                </div>
              )}

              {/* Chợ việc — nhóm theo ngày quay */}
              <div>
                <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
                  <h2 className="text-base font-bold text-amber-600 flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-amber-400 inline-block" />
                    Chợ Việc Làm ({openJobs.length})
                  </h2>
                  <div className="flex gap-1.5 flex-wrap items-center">
                    <button
                      onClick={() => {
                        if (bulkMode === "claim") { setBulkMode(null); setBulkSelected(new Set()); }
                        else { setBulkMode("claim"); setBulkSelected(new Set()); }
                      }}
                      className={`text-xs font-semibold px-3 py-1 rounded-full border transition-colors ${
                        bulkMode === "claim"
                          ? "bg-amber-500 text-white border-amber-500"
                          : "bg-white text-amber-600 border-amber-300 hover:border-amber-500"
                      }`}
                    >
                      {bulkMode === "claim" ? "Huỷ chọn" : "Chọn nhiều"}
                    </button>
                    {(["all", "onsite", "postprod", "mini"] as const).map((f) => (
                      <button key={f} onClick={() => setMarketFilter(f)}
                        className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                          marketFilter === f
                            ? f === "onsite" ? "bg-orange-500 text-white border-orange-500"
                              : f === "postprod" ? "bg-blue-600 text-white border-blue-600"
                              : f === "mini" ? "bg-purple-600 text-white border-purple-600"
                              : "bg-gray-800 text-white border-gray-800"
                            : "bg-white text-gray-500 border-gray-200 hover:border-gray-400"
                        }`}>
                        {f === "all" ? "Tất cả" : f === "onsite" ? <><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg> Đi quay</> : f === "postprod" ? <><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="6" width="20" height="14" rx="2"/><path d="M2 10h20M7 6V2M12 6V2M17 6V2"/></svg> Hậu kỳ</> : <><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 4v16M18 4v16M2 8h4M18 8h4M2 12h4M18 12h4M2 16h4M18 16h4"/></svg> Mini</>}
                      </button>
                    ))}
                  </div>
                </div>
                {(() => {
                  const filteredJobs = openJobs.filter(job =>
                    marketFilter === "all" ? true
                    : marketFilter === "onsite" ? !!job.expiresAt && job.jobType !== "mini"
                    : marketFilter === "postprod" ? !job.expiresAt && job.jobType !== "mini"
                    : job.jobType === "mini"
                  );
                  if (filteredJobs.length === 0) return <EmptyBlock text="Không có job nào phù hợp." />;
                  // Nhóm job theo groupId; job lẻ (không có groupId) vào nhóm "standalone"
                  const groups = new Map<string, { label: string; date?: string; jobs: Job[] }>();
                  for (const job of filteredJobs) {
                    if (job.groupId) {
                      if (!groups.has(job.groupId)) {
                        // Lấy ngày từ expiresAt của job tại chỗ trong nhóm (tìm trong toàn bộ openJobs)
                        const onSiteJob = openJobs.find(j => j.groupId === job.groupId && j.expiresAt);
                        let dateLabel = "";
                        if (onSiteJob?.expiresAt) {
                          const d = new Date(onSiteJob.expiresAt);
                          dateLabel = `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
                        }
                        groups.set(job.groupId, { label: job.groupName ?? job.groupId, date: dateLabel, jobs: [] });
                      }
                      groups.get(job.groupId)!.jobs.push(job);
                    } else {
                      const key = "__standalone__";
                      if (!groups.has(key)) groups.set(key, { label: "", jobs: [] });
                      groups.get(key)!.jobs.push(job);
                    }
                  }

                  return (
                    <div className="space-y-6">
                      {Array.from(groups.entries()).map(([groupId, group]) => (
                        <div key={groupId}>
                          {groupId !== "__standalone__" && (
                            <div className="flex items-center gap-2 mb-3">
                              <div className="flex items-center gap-2 bg-orange-50 border border-orange-200 rounded-xl px-3 py-2 flex-1">
                                <CalendarDays className="w-4 h-4 text-orange-500 shrink-0" />
                                <div>
                                  <p className="text-sm font-bold text-orange-700 leading-none">{group.label}</p>
                                  {group.date && (
                                    <p className="text-xs text-orange-500 mt-0.5"><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg> Ngày quay: {group.date}</p>
                                  )}
                                </div>
                                <span className="ml-auto text-xs text-orange-500 font-medium shrink-0">{group.jobs.length} job</span>
                              </div>
                            </div>
                          )}
                          <div className="space-y-2">
                            {group.jobs.map((job) => <JobCard key={job.id} job={job} theme="amber" />)}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* Đã hoàn thành */}
              {(myDoneJobs.length > 0 || myManualInMonth.length > 0) && (
                <div>
                  <h2 className="text-base font-bold text-green-700 mb-3 flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-green-500 inline-block" />
                    Đã hoàn thành ({myDoneJobs.length + myManualInMonth.length})
                  </h2>
                  {myDoneJobs.length > 0 && (
                    <div className="space-y-2 mb-4">
                      {myDoneJobs.map((job) => <JobCard key={job.id} job={job} theme="green" />)}
                    </div>
                  )}
                  {myManualInMonth.length > 0 && (
                    <div className="space-y-2">
                      {myManualInMonth.map((entry) => (
                        <div key={entry.id} className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
                          <div className="w-8 h-8 bg-emerald-100 rounded-lg flex items-center justify-center text-sm shrink-0"><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.5h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4.5"/></svg></div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-gray-800 truncate">{entry.title}</p>
                            {entry.note && <p className="text-xs text-gray-400 truncate">{entry.note}</p>}
                          </div>
                          <p className="text-sm font-bold text-emerald-700 shrink-0">+{new Intl.NumberFormat("vi-VN").format(entry.amount)}đ</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        </> /* end market view */
        )} {/* end employeeView === "market" */}

        {/* ── Floating Bulk Action Bar ── */}
        {bulkMode && bulkSelected.size > 0 && (
          <div className="fixed bottom-0 left-0 right-0 z-50 flex justify-center pb-4 px-4 pointer-events-none">
            <div className="pointer-events-auto bg-gray-900 text-white rounded-2xl shadow-2xl px-5 py-3 flex items-center gap-4 max-w-sm w-full">
              <span className="text-sm font-semibold flex-1">
                {bulkSelected.size} job đã chọn
              </span>
              {bulkMode === "claim" && (
                <button
                  onClick={handleBulkClaim}
                  disabled={submitting}
                  className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-white font-bold px-4 py-2 rounded-xl text-sm transition-colors"
                >
                  {submitting ? "Đang nhận..." : `Nhận ${bulkSelected.size} job`}
                </button>
              )}
              {bulkMode === "done" && (
                <button
                  onClick={handleBulkDone}
                  disabled={submitting}
                  className="flex items-center gap-1.5 bg-blue-500 hover:bg-blue-400 disabled:opacity-60 text-white font-bold px-4 py-2 rounded-xl text-sm transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {submitting ? "Đang xong..." : `Xong ${bulkSelected.size} job`}
                </button>
              )}
              <button
                onClick={() => { setBulkMode(null); setBulkSelected(new Set()); }}
                className="text-gray-400 hover:text-white p-1 transition-colors"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          </div>
        )}

        </>}
      </main>

      {/* Claim Modal */}
      {selectedJob && (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-md sm:m-4 shadow-xl">
            {/* drag handle mobile */}
            <div className="flex justify-center pt-3 pb-1 sm:hidden">
              <div className="w-10 h-1 bg-gray-300 rounded-full" />
            </div>
            <div className="px-5 pb-6 pt-3 sm:p-6">
              <h3 className="text-lg font-bold mb-0.5 leading-snug">{selectedJob.title}</h3>
              <p className="text-gray-500 text-sm mb-5">Ngân sách: <span className="font-semibold text-gray-900">{formatCurrency(selectedJob.totalSalary)}</span></p>
              <label className="block text-sm font-medium text-gray-700 mb-2">Chọn % công việc bạn đảm nhận:</label>
              <div className="grid grid-cols-4 gap-2 mb-4">
                {[25, 50, 75, 100].map((pct) => {
                  const claimed = selectedJob.assignments.reduce((a, b) => a + b.percentage, 0);
                  const disabled = claimed + pct > 100;
                  return (
                    <button key={pct} disabled={disabled} onClick={() => setClaimPercentage(pct)}
                      className={`py-2.5 rounded-xl text-sm font-semibold border-2 transition-colors ${
                        claimPercentage === pct ? "bg-blue-600 text-white border-blue-600"
                        : disabled ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed"
                        : "bg-white text-gray-700 border-gray-200 hover:border-blue-400 active:bg-blue-50"
                      }`}>
                      {pct}%
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-3 mb-4 p-3 bg-gray-50 rounded-xl">
                <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer shrink-0">
                  <input type="radio" checked={claimPercentage === -1} onChange={() => setClaimPercentage(-1)} className="accent-blue-600 w-4 h-4" />
                  Tự nhập:
                </label>
                <input type="number" inputMode="numeric" min="1" max="100" value={customPercentage}
                  onChange={(e) => { setClaimPercentage(-1); setCustomPercentage(e.target.value); }}
                  onFocus={() => setClaimPercentage(-1)}
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none text-sm"
                  placeholder="Nhập % (VD: 30)" />
              </div>
              <div className="bg-blue-50 p-3 rounded-xl mb-5 flex justify-between items-center">
                <span className="text-sm text-blue-700">Dự kiến thu nhập</span>
                <span className="text-lg font-black text-blue-600">
                  {formatCurrency((selectedJob.totalSalary * (claimPercentage === -1 ? Number(customPercentage) || 0 : claimPercentage)) / 100)}
                </span>
              </div>
              <div className="flex gap-3">
                <button onClick={() => { setSelectedJob(null); setClaimPercentage(100); setCustomPercentage(""); }}
                  className="flex-1 py-3 text-gray-600 hover:bg-gray-100 rounded-xl font-medium border border-gray-200 transition-colors">Hủy</button>
                <button onClick={handleClaimJob} disabled={submitting}
                  className="flex-2 px-5 py-3 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-60 text-white rounded-xl font-semibold transition-colors">
                  {submitting ? "Đang xử lý..." : "Xác nhận"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Mini Claim modal ── */}
      {miniClaimJob && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center z-50 p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-sm sm:rounded-2xl rounded-t-2xl shadow-2xl">
            <div className="flex justify-center pt-3 pb-1 sm:hidden">
              <div className="w-10 h-1 bg-gray-300 rounded-full" />
            </div>
            <div className="px-5 pb-6 pt-3 sm:p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 bg-purple-100 rounded-xl flex items-center justify-center text-xl"><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 4v16M18 4v16M2 8h4M18 8h4M2 12h4M18 12h4M2 16h4M18 16h4"/></svg></div>
                <div>
                  <h3 className="font-bold text-gray-900">Nhận clip</h3>
                  <p className="text-xs text-gray-500 truncate max-w-[200px]">{miniClaimJob.title}</p>
                </div>
              </div>
              {(() => {
                const remaining = (miniClaimJob.totalUnits ?? 0) - miniClaimJob.assignments.reduce((s, a) => s + (a.units ?? 1), 0);
                return (
                  <>
                    <p className="text-sm text-gray-600 mb-1">
                      Còn <span className="font-bold text-purple-600">{remaining} clip</span> · {new Intl.NumberFormat("vi-VN").format(miniClaimJob.unitPrice ?? 0)}đ/clip
                    </p>
                    {Number(miniClaimUnits) > 0 && (
                      <p className="text-xs text-green-600 mb-3 font-medium">
                        → Nhận {miniClaimUnits} clip · {formatCurrency(Number(miniClaimUnits) * (miniClaimJob.unitPrice ?? 0))}
                      </p>
                    )}
                    <div className="grid grid-cols-4 gap-2 mb-3">
                      {[1, 2, 3, Math.min(5, remaining), Math.min(10, remaining), remaining]
                        .filter((v, i, a) => v > 0 && v <= remaining && a.indexOf(v) === i)
                        .map((n) => (
                          <button key={n}
                            onClick={() => setMiniClaimUnits(String(n))}
                            className={`py-2.5 rounded-xl text-sm font-semibold border-2 transition-colors ${
                              Number(miniClaimUnits) === n ? "bg-purple-600 text-white border-purple-600"
                              : "bg-white text-gray-700 border-gray-200 hover:border-purple-400"
                            }`}>
                            {n}
                          </button>
                        ))}
                    </div>
                    <input type="number" min={1} max={remaining}
                      value={miniClaimUnits} onChange={(e) => setMiniClaimUnits(e.target.value)}
                      placeholder={`Hoặc nhập 1–${remaining}`}
                      className="w-full px-4 py-2.5 border border-gray-300 rounded-xl outline-none focus:ring-2 focus:ring-purple-400 text-sm mb-4" />
                  </>
                );
              })()}
              <div className="flex gap-3">
                <button onClick={() => { setMiniClaimJob(null); setMiniClaimUnits("1"); }}
                  className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-medium hover:bg-gray-50 transition-colors">
                  Huỷ
                </button>
                <button onClick={handleMiniClaim} disabled={submitting}
                  className="flex-1 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white text-sm font-bold transition-colors">
                  {submitting ? "Đang nhận…" : <><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Nhận</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Share / Nhường job modal ── */}
      {sharingItem && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center z-50 p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-sm sm:rounded-2xl rounded-t-2xl shadow-2xl">
            <div className="flex justify-center pt-3 pb-1 sm:hidden">
              <div className="w-10 h-1 bg-gray-300 rounded-full" />
            </div>
            <div className="px-5 pb-6 pt-3 sm:p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 bg-orange-100 rounded-xl flex items-center justify-center shrink-0">
                  <Share2 className="w-5 h-5 text-orange-500" />
                </div>
                <div>
                  <h3 className="font-bold text-gray-900 leading-snug">Nhường việc ra chợ</h3>
                  <p className="text-sm text-gray-500 line-clamp-1">{sharingItem.jobTitle}</p>
                </div>
              </div>
              {sharingItem.isMini ? (
                <>
                  <p className="text-sm text-gray-600 mb-4">
                    Bạn đang giữ <span className="font-bold text-purple-600">{sharingItem.currentUnits} clip</span>. Nhập số clip muốn nhường lại:
                  </p>
                  <div className="grid grid-cols-4 gap-2 mb-3">
                    {[1, Math.ceil((sharingItem.currentUnits ?? 1) / 2), sharingItem.currentUnits ?? 1]
                      .filter((v, i, a) => v > 0 && a.indexOf(v) === i)
                      .map((n) => (
                        <button key={n}
                          onClick={() => setSharePercInput(String(n))}
                          className={`py-2.5 rounded-xl text-sm font-semibold border-2 transition-colors ${
                            Number(sharePercInput) === n ? "bg-orange-500 text-white border-orange-500"
                            : "bg-white text-gray-700 border-gray-200 hover:border-orange-400"
                          }`}>
                          {n}
                        </button>
                      ))}
                  </div>
                  <input type="number" min={1} max={sharingItem.currentUnits ?? 1}
                    value={sharePercInput} onChange={(e) => setSharePercInput(e.target.value)}
                    placeholder={`Hoặc nhập 1–${sharingItem.currentUnits}`}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-xl outline-none focus:ring-2 focus:ring-orange-400 text-sm mb-4" />
                  {Number(sharePercInput) === (sharingItem.currentUnits ?? 1) && (
                    <p className="text-xs text-orange-600 bg-orange-50 rounded-lg px-3 py-2 mb-3">
                      <svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> Nhường hết {sharingItem.currentUnits} clip — bạn sẽ rời khỏi job này.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p className="text-sm text-gray-600 mb-4">
                    Bạn đang giữ <span className="font-bold text-blue-600">{sharingItem.currentPct}%</span>. Nhập % muốn nhường lại để người khác nhận:
                  </p>
                  <div className="grid grid-cols-4 gap-2 mb-3">
                    {[25, 50, 75, sharingItem.currentPct].filter((v, i, a) => a.indexOf(v) === i).map((pct) => {
                      const disabled = pct > sharingItem.currentPct;
                      return (
                        <button key={pct} disabled={disabled}
                          onClick={() => setSharePercInput(String(pct))}
                          className={`py-2.5 rounded-xl text-sm font-semibold border-2 transition-colors ${
                            Number(sharePercInput) === pct ? "bg-orange-500 text-white border-orange-500"
                            : disabled ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed"
                            : "bg-white text-gray-700 border-gray-200 hover:border-orange-400"
                          }`}>
                          {pct}%
                        </button>
                      );
                    })}
                  </div>
                  <input type="number" min={1} max={sharingItem.currentPct}
                    value={sharePercInput} onChange={(e) => setSharePercInput(e.target.value)}
                    placeholder={`Hoặc nhập 1–${sharingItem.currentPct}`}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-xl outline-none focus:ring-2 focus:ring-orange-400 text-sm mb-4" />
                  {Number(sharePercInput) === sharingItem.currentPct && (
                    <p className="text-xs text-orange-600 bg-orange-50 rounded-lg px-3 py-2 mb-3">
                      <svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> Nhường hết {sharingItem.currentPct}% — bạn sẽ rời khỏi job này.
                    </p>
                  )}
                </>
              )}
              <div className="flex gap-3">
                <button onClick={() => { setSharingItem(null); setSharePercInput(""); }}
                  className="flex-1 py-3 text-gray-600 hover:bg-gray-100 rounded-xl font-medium border border-gray-200 transition-colors">Hủy</button>
                <button onClick={handleShareJob} disabled={submitting || !sharePercInput}
                  className="flex-1 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white rounded-xl font-semibold transition-colors">
                  {submitting ? "Đang xử lý..." : "Nhường"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      
      {/* ── Modal báo xong clip mini ── */}
      {miniDoneModal && (() => {
        const maxUnits = miniDoneModal.assignment.units ?? 1;
        return (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center z-50 p-0 sm:p-4" onClick={() => setMiniDoneModal(null)}>
            <div className="bg-white w-full sm:max-w-sm sm:rounded-2xl rounded-t-2xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-center pt-3 pb-1 sm:hidden"><div className="w-10 h-1 bg-gray-300 rounded-full" /></div>
              <div className="px-5 pb-6 pt-3 sm:p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 bg-violet-100 rounded-xl flex items-center justify-center text-xl"><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 4v16M18 4v16M2 8h4M18 8h4M2 12h4M18 12h4M2 16h4M18 16h4"/></svg></div>
                  <div>
                    <h3 className="font-bold text-gray-900">Báo xong clip</h3>
                    <p className="text-xs text-gray-500 line-clamp-1">{miniDoneModal.job.title}</p>
                  </div>
                </div>
                <p className="text-sm text-gray-600 mb-1">Bạn đang giữ <span className="font-bold text-violet-700">{maxUnits} clip</span>. Nhập số clip đã xong:</p>
                {Number(miniDoneUnits) > 0 && (
                  <p className="text-xs text-green-600 mb-3 font-medium">
                    → {miniDoneUnits} clip · {formatCurrency(Number(miniDoneUnits) * (miniDoneModal.job.unitPrice ?? 0))}
                    {maxUnits - Number(miniDoneUnits) > 0 ? ` · còn ${maxUnits - Number(miniDoneUnits)} clip tiếp tục` : " · xong hết"}
                  </p>
                )}
                <div className="grid grid-cols-4 gap-2 mb-3">
                  {[1, Math.ceil(maxUnits / 2), maxUnits]
                    .filter((v, i, a) => v > 0 && v <= maxUnits && a.indexOf(v) === i)
                    .map((n) => (
                      <button key={n} onClick={() => setMiniDoneUnits(String(n))}
                        className={`py-2.5 rounded-xl text-sm font-semibold border-2 transition-colors ${
                          Number(miniDoneUnits) === n ? "bg-violet-600 text-white border-violet-600" : "bg-white text-gray-700 border-gray-200 hover:border-violet-400"
                        }`}>{n}</button>
                    ))}
                </div>
                <input type="number" min={1} max={maxUnits}
                  value={miniDoneUnits} onChange={(e) => setMiniDoneUnits(e.target.value)}
                  placeholder={`Hoặc nhập 1–${maxUnits}`}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl outline-none focus:ring-2 focus:ring-violet-400 text-sm mb-4" />
                <div className="flex gap-3">
                  <button onClick={() => setMiniDoneModal(null)}
                    className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-medium hover:bg-gray-50 transition-colors">Huỷ</button>
                  <button
                    onClick={async () => {
                      const units = Number(miniDoneUnits);
                      if (!units || units < 1 || units > maxUnits) { alert(`Nhập số clip hợp lệ (1–${maxUnits})`); return; }
                      await handleMarkDone(miniDoneModal.job.id, miniDoneModal.assignment.id, units);
                      setMiniDoneModal(null);
                    }}
                    disabled={submitting}
                    className="flex-1 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-bold transition-colors">
                    {submitting ? "Đang gửi…" : <><svg className="inline w-[1em] h-[1em] align-[-0.15em] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Gửi duyệt</>}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────

function EmployeeList({ onLogin, employees, loading, loadWarning }: {
  onLogin: (emp: Employee) => void;
  employees: Employee[];
  loading: boolean;
  loadWarning: React.ReactNode;
}) {

  if (loading) return <LoadingBlock />;
  if (loadWarning) return loadWarning;
  if (employees.length === 0)
    return <p className="text-sm text-gray-400 italic">Chưa có nhân viên nào. Giám đốc hãy thêm trước.</p>;

  return (
    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
      {employees.map((emp) => (
        <button key={emp.id} onClick={() => onLogin(emp)}
          className="w-full flex items-center justify-between p-3 rounded-lg border border-gray-200 hover:border-green-400 hover:bg-green-50 transition-colors group">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center text-green-700 font-bold text-sm">
              {emp.name.charAt(0).toUpperCase()}
            </div>
            <span className="font-medium text-gray-800">{emp.name}</span>
          </div>
          <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-green-600" />
        </button>
      ))}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === "WORKING") return <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-medium">Đang làm</span>;
  if (status === "PENDING_APPROVAL") return <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">Chờ duyệt</span>;
  if (status === "APPROVED") return <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium flex items-center gap-1"><CheckCircle2 className="w-3 h-3" />Đã duyệt</span>;
  return null;
}

function LoadingBlock() {
  return (
    <div className="text-center py-10 bg-white rounded-xl border border-gray-100">
      <RefreshCw className="w-6 h-6 animate-spin text-blue-400 mx-auto" />
      <p className="text-gray-400 mt-2 text-sm">Đang tải...</p>
    </div>
  );
}

function EmptyBlock({ text }: { text: string }) {
  return (
    <div className="text-center py-10 bg-white rounded-xl border border-gray-100 border-dashed">
      <p className="text-gray-500">{text}</p>
    </div>
  );
}
