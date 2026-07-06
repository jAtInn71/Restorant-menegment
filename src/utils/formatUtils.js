// Format a number as currency
export const formatCurrency = (amount, currency = 'INR', locale = 'en-IN') => {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(amount);
};

// Format a date string
export const formatDate = (dateString, options = {}) => {
  const date = new Date(dateString);
  return new Intl.DateTimeFormat('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...options
  }).format(date);
};

// Format a time string
export const formatTime = (dateString) => {
  const date = new Date(dateString);
  return new Intl.DateTimeFormat('en-IN', {
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
};

// Format a date and time string
export const formatDateTime = (dateString) => {
  const date = new Date(dateString);
  return new Intl.DateTimeFormat('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
};

// Calculate time elapsed since a given date
export const timeElapsed = (dateString) => {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now - date;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffDay > 0) {
    return `${diffDay} day${diffDay !== 1 ? 's' : ''} ago`;
  } else if (diffHour > 0) {
    return `${diffHour} hour${diffHour !== 1 ? 's' : ''} ago`;
  } else if (diffMin > 0) {
    return `${diffMin} minute${diffMin !== 1 ? 's' : ''} ago`;
  } else {
    return 'Just now';
  }
};

// Get order status text and color
export const getOrderStatusInfo = (status) => {
  switch (status?.toLowerCase()) {
    case 'pending':
      return { text: 'Pending', color: 'bg-yellow-100 text-yellow-800' };
    case 'preparing':
      return { text: 'Preparing', color: 'bg-blue-100 text-blue-800' };
    case 'ready':
      return { text: 'Ready for Pickup', color: 'bg-green-100 text-green-800' };
    case 'completed':
      return { text: 'Completed', color: 'bg-gray-100 text-gray-800' };
    case 'cancelled':
      return { text: 'Cancelled', color: 'bg-red-100 text-red-800' };
    default:
      return { text: status || 'Unknown', color: 'bg-gray-100 text-gray-800' };
  }
};

// Generate random ID (for demo purposes)
export const generateId = (prefix = '') => {
  return `${prefix}${Math.random().toString(36).substring(2, 10)}`;
};

// Truncate text to a certain length
export const truncateText = (text, maxLength = 50) => {
  if (!text) return '';
  if (text.length <= maxLength) return text;
  return `${text.substring(0, maxLength)}...`;
};

// Extract error message from Firebase error
export const getErrorMessage = (error) => {
  if (error?.message) {
    return error.message;
  }
  return 'An unknown error occurred';
};

export default {
  formatCurrency,
  formatDate,
  formatTime,
  formatDateTime,
  timeElapsed,
  getOrderStatusInfo,
  generateId,
  truncateText,
  getErrorMessage
};