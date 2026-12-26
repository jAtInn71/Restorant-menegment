import { addDays } from "@/lib/day";
// Ported from the old src/utils/formatUtils.js — pure formatting helpers, framework-agnostic.

export const formatCurrency = (amount: number | string, currency = "INR", locale = "en-IN") => {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
    // ₹29.10 or ₹29, never ₹29.1.
    trailingZeroDisplay: "stripIfInteger",
  }).format(Number(amount));
};

/** Used when no restaurant time zone applies, e.g. platform admin screens. */
export const DEFAULT_TIME_ZONE = "Asia/Kolkata";

export const formatDate = (dateInput: string | Date, options: Intl.DateTimeFormatOptions = {}, locale = "en-IN") => {
  const date = new Date(dateInput);
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: DEFAULT_TIME_ZONE,
    ...options,
  }).format(date);
};

export const formatTime = (dateInput: string | Date) => {
  const date = new Date(dateInput);
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

/** Chart label for a plain "YYYY-MM-DD" day, which has no time zone of its own. */
export const formatDay = (day: string) =>
  new Intl.DateTimeFormat("en-IN", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(day));

/** Dates in the database are the first day that is not covered; people are told the last one that is. */
export const formatLastDay = (firstDayAfter: string) => formatDate(`${addDays(firstDayAfter, -1)}T12:00:00Z`);

export const formatDateTime = (dateInput: string | Date, timeZone = DEFAULT_TIME_ZONE, locale = "en-IN") => {
  const date = new Date(dateInput);
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(date);
};

export const timeElapsed = (dateInput: string | Date) => {
  const date = new Date(dateInput);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffDay > 0) return `${diffDay} day${diffDay !== 1 ? "s" : ""} ago`;
  if (diffHour > 0) return `${diffHour} hour${diffHour !== 1 ? "s" : ""} ago`;
  if (diffMin > 0) return `${diffMin} minute${diffMin !== 1 ? "s" : ""} ago`;
  return "Just now";
};

export type OrderStatus = "pending" | "preparing" | "ready" | "completed" | "cancelled";

export const getOrderStatusInfo = (status?: string | null) => {
  switch (status?.toLowerCase()) {
    case "pending":
      return { text: "Pending", color: "bg-violet-100 text-violet-800" };
    case "preparing":
      return { text: "Preparing", color: "bg-orange-100 text-orange-800" };
    case "ready":
      return { text: "Ready", color: "bg-emerald-100 text-emerald-800" };
    case "completed":
      return { text: "Completed", color: "bg-blue-100 text-blue-800" };
    case "cancelled":
      return { text: "Cancelled", color: "bg-red-100 text-red-800" };
    default:
      return { text: status || "Unknown", color: "bg-slate-100 text-slate-700" };
  }
};

export const truncateText = (text?: string | null, maxLength = 50) => {
  if (!text) return "";
  if (text.length <= maxLength) return text;
  return `${text.substring(0, maxLength)}...`;
};

export const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "An unknown error occurred";
};
