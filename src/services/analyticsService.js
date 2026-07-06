import { firestore } from './firebase';

// Analytics related services
export const analyticsService = {
  // Get sales data for a specific date range
  getSalesByDateRange: async (startDate, endDate) => {
    try {
      // In a real implementation, this would query Firestore with date filters
      // For this mock, we'll generate some random data
      
      const salesData = generateMockSalesData(startDate, endDate);
      return salesData;
    } catch (error) {
      console.error('Error fetching sales data:', error);
      throw error;
    }
  },
  
  // Get top selling dishes
  getTopSellingDishes: async (limit = 10) => {
    try {
      // In a real implementation, this would query Firestore and aggregate data
      // For this mock, we'll return some hardcoded data
      
      return [
        { id: 'dish1', name: 'Burger', count: 145, totalRevenue: 1450 },
        { id: 'dish2', name: 'Pizza', count: 120, totalRevenue: 1800 },
        { id: 'dish3', name: 'Salad', count: 95, totalRevenue: 950 },
        { id: 'dish4', name: 'French Fries', count: 80, totalRevenue: 320 },
        { id: 'dish5', name: 'Soda', count: 75, totalRevenue: 225 }
      ];
    } catch (error) {
      console.error('Error fetching top selling dishes:', error);
      throw error;
    }
  },
  
  // Get daily revenue for the past month
  getDailyRevenue: async (days = 30) => {
    try {
      // Generate mock daily revenue data
      const today = new Date();
      const dailyRevenue = [];
      
      for (let i = 0; i < days; i++) {
        const date = new Date();
        date.setDate(today.getDate() - i);
        
        dailyRevenue.unshift({
          date: date.toISOString().split('T')[0],
          revenue: Math.floor(Math.random() * 2000) + 500
        });
      }
      
      return dailyRevenue;
    } catch (error) {
      console.error('Error fetching daily revenue:', error);
      throw error;
    }
  },
  
  // Get monthly revenue data
  getMonthlyRevenue: async (months = 12) => {
    try {
      // Generate mock monthly revenue data
      const today = new Date();
      const monthlyRevenue = [];
      
      for (let i = 0; i < months; i++) {
        const date = new Date();
        date.setMonth(today.getMonth() - i);
        
        monthlyRevenue.unshift({
          month: date.toISOString().split('T')[0].substring(0, 7),
          revenue: Math.floor(Math.random() * 30000) + 10000
        });
      }
      
      return monthlyRevenue;
    } catch (error) {
      console.error('Error fetching monthly revenue:', error);
      throw error;
    }
  }
};

// Helper function to generate mock sales data
function generateMockSalesData(startDate, endDate) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  const days = Math.floor((end - start) / (24 * 60 * 60 * 1000)) + 1;
  
  const salesData = [];
  
  for (let i = 0; i < days; i++) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    
    salesData.push({
      date: date.toISOString().split('T')[0],
      totalSales: Math.floor(Math.random() * 100) + 20,
      revenue: Math.floor(Math.random() * 2000) + 500
    });
  }
  
  return salesData;
}

export default analyticsService;