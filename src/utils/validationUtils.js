// Email validation
export const isValidEmail = (email) => {
  const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return regex.test(email);
};

// Password validation (at least 6 characters)
export const isValidPassword = (password) => {
  return password && password.length >= 6;
};

// Phone number validation (Indian format)
export const isValidPhone = (phone) => {
  const regex = /^[6-9]\d{9}$/;
  return regex.test(phone);
};

// Required field validation
export const isRequired = (value) => {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  return true;
};

// Minimum length validation
export const minLength = (value, min) => {
  if (!value) return false;
  return value.length >= min;
};

// Maximum length validation
export const maxLength = (value, max) => {
  if (!value) return true; // Empty value doesn't violate max length
  return value.length <= max;
};

// Price validation (positive number)
export const isValidPrice = (price) => {
  return !isNaN(price) && Number(price) >= 0;
};

// Image file validation
export const isValidImageFile = (file) => {
  if (!file) return false;
  
  const validTypes = ['image/jpeg', 'image/png', 'image/jpg', 'image/gif'];
  return validTypes.includes(file.type);
};

// Form validation helper
export const validateForm = (data, rules) => {
  const errors = {};
  
  Object.entries(rules).forEach(([field, fieldRules]) => {
    fieldRules.forEach(rule => {
      const { type, message, value } = rule;
      
      if (type === 'required' && !isRequired(data[field])) {
        errors[field] = message || 'This field is required';
      } else if (type === 'email' && data[field] && !isValidEmail(data[field])) {
        errors[field] = message || 'Please enter a valid email';
      } else if (type === 'password' && data[field] && !isValidPassword(data[field])) {
        errors[field] = message || 'Password must be at least 6 characters';
      } else if (type === 'phone' && data[field] && !isValidPhone(data[field])) {
        errors[field] = message || 'Please enter a valid 10-digit phone number';
      } else if (type === 'minLength' && data[field] && !minLength(data[field], value)) {
        errors[field] = message || `Must be at least ${value} characters`;
      } else if (type === 'maxLength' && data[field] && !maxLength(data[field], value)) {
        errors[field] = message || `Cannot exceed ${value} characters`;
      } else if (type === 'price' && data[field] && !isValidPrice(data[field])) {
        errors[field] = message || 'Please enter a valid price';
      } else if (type === 'match' && data[field] !== data[value]) {
        errors[field] = message || 'Fields do not match';
      }
    });
  });
  
  return {
    isValid: Object.keys(errors).length === 0,
    errors
  };
};

// Example usage:
// const { isValid, errors } = validateForm(
//   { name: 'John', email: 'john@example.com', password: '123' },
//   {
//     name: [{ type: 'required', message: 'Name is required' }],
//     email: [
//       { type: 'required', message: 'Email is required' },
//       { type: 'email', message: 'Please enter a valid email' }
//     ],
//     password: [
//       { type: 'required', message: 'Password is required' },
//       { type: 'minLength', value: 6, message: 'Password must be at least 6 characters' }
//     ]
//   }
// );

export default {
  isValidEmail,
  isValidPassword,
  isValidPhone,
  isRequired,
  minLength,
  maxLength,
  isValidPrice,
  isValidImageFile,
  validateForm
};