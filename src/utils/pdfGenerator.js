// import { jsPDF } from 'jspdf'; - Commented out to avoid requiring the actual library
// This is a mock implementation that doesn't require the jsPDF library

/**
 * Generates a PDF bill/invoice for a completed order
 * @param {Object} orderData - The order data including items, prices, etc.
 * @param {Object} userData - Customer information
 * @param {Object} restaurantData - Restaurant information
 * @returns {Blob} The generated PDF as a Blob
 */
export const generatePDF = (orderData, userData, restaurantData = defaultRestaurantData) => {
  try {
    // Mock implementation that doesn't require jsPDF
    console.log('Generating PDF for order:', orderData.id);
    
    // In a real implementation, you would use jsPDF like this:
    // const doc = new jsPDF();
    
    // Create a mock method for demonstration
    const mockGeneratePDF = () => {
      // Create a simulated PDF structure
      const pdfStructure = {
        header: {
          restaurant: restaurantData.name,
          address: restaurantData.address,
          contact: restaurantData.phone,
          logo: restaurantData.logoUrl
        },
        customer: {
          name: userData.displayName || userData.email,
          email: userData.email,
          phone: userData.phone || 'N/A'
        },
        order: {
          id: orderData.id,
          date: new Date(orderData.createdAt).toLocaleString(),
          items: orderData.items.map(item => ({
            name: item.name,
            quantity: item.quantity,
            price: formatCurrency(item.price),
            total: formatCurrency(item.price * item.quantity)
          })),
          subtotal: formatCurrency(orderData.subtotal),
          tax: formatCurrency(orderData.tax),
          total: formatCurrency(orderData.total)
        },
        footer: {
          thankYouMessage: 'Thank you for your order!',
          policyNote: 'All prices include applicable taxes.',
          website: restaurantData.website
        }
      };

      console.log('PDF Structure:', pdfStructure);
      
      // Return a fake blob URL for demonstration
      return URL.createObjectURL(
        new Blob(
          [JSON.stringify(pdfStructure, null, 2)], 
          { type: 'application/pdf' }
        )
      );
    };

    return {
      blobUrl: mockGeneratePDF(),
      download: () => {
        console.log('Downloading PDF for order:', orderData.id);
        // In a real app, this would trigger the download
        
        // Create a fake promise that resolves after a short delay
        return new Promise(resolve => {
          setTimeout(() => {
            resolve({ success: true, message: 'PDF downloaded successfully' });
          }, 1000);
        });
      },
      print: () => {
        console.log('Printing PDF for order:', orderData.id);
        // In a real app, this would open the print dialog
        
        return new Promise(resolve => {
          setTimeout(() => {
            resolve({ success: true, message: 'PDF sent to printer' });
          }, 1000);
        });
      }
    };
  } catch (error) {
    console.error('Error generating PDF:', error);
    throw new Error('Failed to generate PDF: ' + error.message);
  }
};

/**
 * Helper function to format currency values
 * @param {number} amount - The amount to format
 * @returns {string} Formatted currency string
 */
const formatCurrency = (amount) => {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2
  }).format(amount);
};

// Default restaurant data to use if not provided
const defaultRestaurantData = {
  name: 'Tasty Delights Restaurant',
  address: '123 Food Street, Flavortown, India',
  phone: '+91 98765 43210',
  email: 'info@tastydelights.com',
  website: 'www.tastydelights.com',
  logoUrl: '/logo.png',
  taxId: 'GSTIN: 12ABCDE3456F7Z8'
};

/**
 * Generates a receipt for a completed order (simpler than full invoice)
 * @param {Object} orderData - The order data
 * @returns {string} HTML string of the receipt
 */
export const generateReceiptHTML = (orderData) => {
  try {
    const date = new Date(orderData.createdAt).toLocaleString();
    
    // Generate HTML for the receipt
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 400px; padding: 20px; border: 1px solid #ccc;">
        <h2 style="text-align: center; margin-bottom: 10px;">Tasty Delights Restaurant</h2>
        <p style="text-align: center; margin-top: 0; color: #666;">123 Food Street, Flavortown</p>
        <p style="text-align: center; margin-top: 0; color: #666;">+91 98765 43210</p>
        
        <div style="border-top: 1px dashed #ccc; border-bottom: 1px dashed #ccc; padding: 10px 0; margin: 15px 0;">
          <p><strong>Order #:</strong> ${orderData.id}</p>
          <p><strong>Date:</strong> ${date}</p>
          <p><strong>Customer:</strong> ${orderData.customerName}</p>
        </div>
        
        <table style="width: 100%; border-collapse: collapse;">
          <thead>
            <tr style="border-bottom: 1px solid #ddd;">
              <th style="text-align: left; padding: 8px;">Item</th>
              <th style="text-align: right; padding: 8px;">Qty</th>
              <th style="text-align: right; padding: 8px;">Price</th>
              <th style="text-align: right; padding: 8px;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${orderData.items.map(item => `
              <tr style="border-bottom: 1px solid #eee;">
                <td style="text-align: left; padding: 8px;">${item.name}</td>
                <td style="text-align: right; padding: 8px;">${item.quantity}</td>
                <td style="text-align: right; padding: 8px;">${formatCurrency(item.price)}</td>
                <td style="text-align: right; padding: 8px;">${formatCurrency(item.price * item.quantity)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        
        <div style="margin-top: 15px;">
          <p style="display: flex; justify-content: space-between; margin: 5px 0;">
            <span>Subtotal:</span>
            <span>${formatCurrency(orderData.subtotal)}</span>
          </p>
          <p style="display: flex; justify-content: space-between; margin: 5px 0;">
            <span>Tax (10%):</span>
            <span>${formatCurrency(orderData.tax)}</span>
          </p>
          <p style="display: flex; justify-content: space-between; font-weight: bold; margin: 10px 0; border-top: 1px solid #ccc; padding-top: 10px;">
            <span>Total:</span>
            <span>${formatCurrency(orderData.total)}</span>
          </p>
        </div>
        
        <div style="text-align: center; margin-top: 20px; color: #666; font-size: 14px;">
          <p>Thank you for your order!</p>
          <p>Visit us again soon</p>
        </div>
      </div>
    `;
    
    return html;
  } catch (error) {
    console.error('Error generating receipt HTML:', error);
    return `<p>Error generating receipt: ${error.message}</p>`;
  }
};

export default {
  generatePDF,
  generateReceiptHTML
};