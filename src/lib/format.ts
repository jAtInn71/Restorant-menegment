// Ported from the old src/utils/formatUtils.js — pure formatting helpers, framework-agnostic.

export const formatCurrency = (amount: number | string, currency = "INR", locale = "en-IN") => {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(amount));
};

export const formatDate = (dateInput: string | Date, options: Intl.DateTimeFormatOptions = {}) => {
  const date = new Date(dateInput);
  return new Intl.DateTimeFormat("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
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

export const formatDateTime = (dateInput: string | Date) => {
  const date = new Date(dateInput);
  return new Intl.DateTimeFormat("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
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
      return { text: "Pending", color: "bg-amber-100 text-amber-800" };
    case "preparing":
      return { text: "Preparing", color: "bg-blue-100 text-blue-800" };
    case "ready":
      return { text: "Ready for Pickup", color: "bg-emerald-100 text-emerald-800" };
    case "completed":
      return { text: "Completed", color: "bg-slate-100 text-slate-700" };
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
