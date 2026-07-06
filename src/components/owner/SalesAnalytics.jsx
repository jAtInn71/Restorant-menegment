import React, { useState, useEffect } from 'react';
import { useFirestore } from '../../hooks/useFirestore';
import Header from '../common/Header';
import Sidebar from '../common/Sidebar';
import LoadingSpinner from '../common/LoadingSpinner';

const SalesAnalytics = () => {
  const [loading, setLoading] = useState(true);
  const [dateRange, setDateRange] = useState('week'); // 'week', 'month', 'quarter', 'year'
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [salesData, setSalesData] = useState([]);
  const [categories, setCategories] = useState([]);
  const [customDateRange, setCustomDateRange] = useState({
    startDate: '',
    endDate: ''
  });
  const [analytics, setAnalytics] = useState({
    totalSales: 0,
    totalOrders: 0,
    averageOrderValue: 0,
    bestSellingItems: [],
    salesByCategory: [],
    salesByHourly: [],
    salesByWeekday: []
  });
  
  const { getOrders, getCategories } = useFirestore();
  
  useEffect(() => {
    const fetchData = async () => {
      try {
        // Get categories
        const fetchedCategories = await getCategories();
        setCategories(fetchedCategories);
        
        // Get sales data based on date range
        let startDate, endDate;
        
        if (dateRange === 'custom' && customDateRange.startDate && customDateRange.endDate) {
          startDate = new Date(customDateRange.startDate);
          endDate = new Date(customDateRange.endDate);
          // Set end date to end of day
          endDate.setHours(23, 59, 59, 999);
        } else {
          endDate = new Date(); // Now
          
          switch (dateRange) {
            case 'week':
              startDate = new Date();
              startDate.setDate(endDate.getDate() - 7);
              break;
            case 'month':
              startDate = new Date();
              startDate.setMonth(endDate.getMonth() - 1);
              break;
            case 'quarter':
              startDate = new Date();
              startDate.setMonth(endDate.getMonth() - 3);
              break;
            case 'year':
              startDate = new Date();
              startDate.setFullYear(endDate.getFullYear() - 1);
              break;
            default:
              startDate = new Date();
              startDate.setDate(endDate.getDate() - 7);
          }
        }
        
        const orders = await getOrders({
          startDate,
          endDate,
          status: 'completed' // Only count completed orders
        });
        
        setSalesData(orders);
        
        // Process analytics data
        processAnalytics(orders, fetchedCategories);
        
        setLoading(false);
      } catch (error) {
        console.error('Error fetching sales data:', error);
        setLoading(false);
      }
    };
    
    fetchData();
  }, [dateRange, customDateRange, getOrders, getCategories]);
  
  // Process analytics when category filter changes
  useEffect(() => {
    if (salesData.length > 0) {
      processAnalytics(salesData, categories);
    }
  }, [categoryFilter, salesData, categories]);
  
  const processAnalytics = (orders, categoriesList) => {
    // Filter orders by category if needed
    let filteredOrders = orders;
    if (categoryFilter !== 'all') {
      filteredOrders = orders.filter(order => {
        return order.items.some(item => item.categoryId === categoryFilter);
      });
    }
    
    // Calculate total sales
    const totalSales = filteredOrders.reduce((sum, order) => sum + order.total, 0);
    
    // Calculate total orders
    const totalOrders = filteredOrders.length;
    
    // Calculate average order value
    const averageOrderValue = totalOrders > 0 ? totalSales / totalOrders : 0;
    
    // Find best selling items
    const itemSales = {};
    filteredOrders.forEach(order => {
      order.items.forEach(item => {
        if (!itemSales[item.id]) {
          itemSales[item.id] = {
            id: item.id,
            name: item.name,
            quantity: 0,
            revenue: 0
          };
        }
        itemSales[item.id].quantity += item.quantity;
        itemSales[item.id].revenue += item.price * item.quantity;
      });
    });
    
    const bestSellingItems = Object.values(itemSales)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 10);
    
    // Calculate sales by category
    const categorySales = {};
    filteredOrders.forEach(order => {
      order.items.forEach(item => {
        if (!categorySales[item.categoryId]) {
          const categoryName = categoriesList.find(c => c.id === item.categoryId)?.name || 'Unknown';
          categorySales[item.categoryId] = {
            id: item.categoryId,
            name: categoryName,
            revenue: 0,
            count: 0
          };
        }
        categorySales[item.categoryId].revenue += item.price * item.quantity;
        categorySales[item.categoryId].count += item.quantity;
      });
    });
    
    const salesByCategory = Object.values(categorySales)
      .sort((a, b) => b.revenue - a.revenue);
    
    // Calculate hourly sales distribution
    const hourlySales = Array(24).fill(0);
    filteredOrders.forEach(order => {
      const hour = new Date(order.createdAt.seconds * 1000).getHours();
      hourlySales[hour] += order.total;
    });
    
    // Format hourly data for charts
    const salesByHourly = hourlySales.map((revenue, hour) => ({
      hour,
      revenue,
      formattedHour: `${hour % 12 || 12}${hour < 12 ? 'AM' : 'PM'}`
    }));
    
    // Calculate weekday distribution
    const weekdaySales = Array(7).fill(0);
    filteredOrders.forEach(order => {
      const day = new Date(order.createdAt.seconds * 1000).getDay();
      weekdaySales[day] += order.total;
    });
    
    // Format weekday data for charts
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const salesByWeekday = weekdaySales.map((revenue, index) => ({
      day: days[index],
      revenue
    }));
    
    setAnalytics({
      totalSales,
      totalOrders,
      averageOrderValue,
      bestSellingItems,
      salesByCategory,
      salesByHourly,
      salesByWeekday
    });
  };
  
  // Format currency
  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD'
    }).format(amount);
  };
  
  const handleDateRangeChange = (e) => {
    setDateRange(e.target.value);
    setLoading(true);
  };
  
  const handleCustomDateChange = (e) => {
    const { name, value } = e.target;
    setCustomDateRange(prev => ({ ...prev, [name]: value }));
  };
  
  const handleApplyCustomDate = () => {
    if (customDateRange.startDate && customDateRange.endDate) {
      setLoading(true);
    }
  };
  
  const handleCategoryFilterChange = (e) => {
    setCategoryFilter(e.target.value);
  };
  
  if (loading) {
    return (
      <div className="flex h-screen bg-gray-100">
        <Sidebar userRole="owner" />
        
        <div className="flex-1 flex flex-col overflow-hidden ml-64">
          <Header userRole="owner" />
          
          <main className="flex-1 flex justify-center items-center">
            <LoadingSpinner size="lg" />
          </main>
        </div>
      </div>
    );
  }
  
  return (
    <div className="flex h-screen bg-gray-100">
      <Sidebar userRole="owner" />
      
      <div className="flex-1 flex flex-col overflow-hidden ml-64">
        <Header userRole="owner" />
        
        <main className="flex-1 overflow-y-auto p-5">
          <div className="max-w-7xl mx-auto">
            <h1 className="text-3xl font-bold text-gray-800 mb-6">Sales Analytics</h1>
            
            {/* Filters */}
            <div className="bg-white rounded-lg shadow p-4 mb-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Date Range</label>
                  <select 
                    value={dateRange} 
                    onChange={handleDateRangeChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                  >
                    <option value="week">Last 7 Days</option>
                    <option value="month">Last 30 Days</option>
                    <option value="quarter">Last 3 Months</option>
                    <option value="year">Last Year</option>
                    <option value="custom">Custom Range</option>
                  </select>
                </div>
                
                {dateRange === 'custom' && (
                  <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Start Date</label>
                      <input
                        type="date"
                        name="startDate"
                        value={customDateRange.startDate}
                        onChange={handleCustomDateChange}
                        className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">End Date</label>
                      <input
                        type="date"
                        name="endDate"
                        value={customDateRange.endDate}
                        onChange={handleCustomDateChange}
                        className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <button
                        onClick={handleApplyCustomDate}
                        className="w-full px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                )}
                
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Filter by Category</label>
                  <select 
                    value={categoryFilter} 
                    onChange={handleCategoryFilterChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                  >
                    <option value="all">All Categories</option>
                    {categories.map(category => (
                      <option key={category.id} value={category.id}>{category.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            
            {/* Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6 mb-6">
              <div className="bg-white rounded-lg shadow p-6">
                <h2 className="text-lg font-medium text-gray-700">Total Sales</h2>
                <p className="text-3xl font-bold mt-2 text-green-600">{formatCurrency(analytics.totalSales)}</p>
                <div className="flex items-center mt-4 text-sm text-gray-500">
                  <span>From {salesData.length} orders</span>
                </div>
              </div>
              
              <div className="bg-white rounded-lg shadow p-6">
                <h2 className="text-lg font-medium text-gray-700">Total Orders</h2>
                <p className="text-3xl font-bold mt-2 text-blue-600">{analytics.totalOrders}</p>
                <div className="flex items-center mt-4 text-sm text-gray-500">
                  <span>During selected period</span>
                </div>
              </div>
              
              <div className="bg-white rounded-lg shadow p-6">
                <h2 className="text-lg font-medium text-gray-700">Average Order Value</h2>
                <p className="text-3xl font-bold mt-2 text-purple-600">{formatCurrency(analytics.averageOrderValue)}</p>
                <div className="flex items-center mt-4 text-sm text-gray-500">
                  <span>Per transaction</span>
                </div>
              </div>
            </div>
            
            {/* Charts Section */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
              {/* Sales by Category Chart */}
              <div className="bg-white rounded-lg shadow p-6">
                <h2 className="text-xl font-semibold mb-4">Sales by Category</h2>
                <div className="h-80 flex items-center justify-center">
                  <div className="w-full h-full">
                    {/* Bar chart visualization would go here */}
                    <div className="space-y-4">
                      {analytics.salesByCategory.map((category, index) => (
                        <div key={category.id || index} className="flex flex-col">
                          <div className="flex justify-between items-center mb-1">
                            <span className="font-medium">{category.name}</span>
                            <span className="text-sm text-gray-600">{formatCurrency(category.revenue)}</span>
                          </div>
                          <div className="w-full bg-gray-200 rounded-full h-2.5">
                            <div 
                              className="bg-blue-600 h-2.5 rounded-full" 
                              style={{ 
                                width: `${Math.min(100, (category.revenue / analytics.salesByCategory[0]?.revenue || 1) * 100)}%` 
                              }}
                            ></div>
                          </div>
                          <span className="text-xs text-gray-500 mt-1">{category.count} items sold</span>
                        </div>
                      ))}
                      
                      {analytics.salesByCategory.length === 0 && (
                        <div className="flex justify-center items-center h-full text-gray-500">
                          No category data available
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
              
              {/* Sales by Day of Week Chart */}
              <div className="bg-white rounded-lg shadow p-6">
                <h2 className="text-xl font-semibold mb-4">Sales by Day of Week</h2>
                <div className="h-80 flex items-center justify-center">
                  <div className="w-full h-full">
                    {/* Line chart visualization would go here */}
                    <div className="grid grid-cols-7 gap-2 h-60 items-end">
                      {analytics.salesByWeekday.map((day, index) => (
                        <div key={index} className="flex flex-col items-center">
                          <div 
                            className="w-full bg-indigo-500 rounded-t-md" 
                            style={{ 
                              height: `${Math.max(10, (day.revenue / Math.max(...analytics.salesByWeekday.map(d => d.revenue)) * 100))}%` 
                            }}
                          ></div>
                          <span className="text-xs mt-2">{day.day.substring(0, 3)}</span>
                          <span className="text-xs text-gray-500 mt-1">{formatCurrency(day.revenue)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              
              {/* Hourly Sales Distribution */}
              <div className="bg-white rounded-lg shadow p-6">
                <h2 className="text-xl font-semibold mb-4">Hourly Sales Distribution</h2>
                <div className="h-80 flex items-center justify-center">
                  <div className="w-full h-full">
                    {/* Line chart visualization would go here */}
                    <div className="grid grid-cols-12 gap-1 h-60 items-end">
                      {analytics.salesByHourly.map((hour, index) => (
                        index % 2 === 0 && (
                          <div key={index} className="flex flex-col items-center col-span-1">
                            <div 
                              className="w-full bg-green-400 rounded-t-md" 
                              style={{ 
                                height: `${Math.max(10, (hour.revenue / Math.max(...analytics.salesByHourly.map(h => h.revenue)) * 100))}%` 
                              }}
                            ></div>
                            <span className="text-xs mt-2 whitespace-nowrap">{hour.formattedHour}</span>
                          </div>
                        )
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              
              {/* Best Selling Items */}
              <div className="bg-white rounded-lg shadow p-6">
                <h2 className="text-xl font-semibold mb-4">Best Selling Items</h2>
                <div className="overflow-y-auto" style={{ maxHeight: '320px' }}>
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                      <tr>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Item</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Quantity Sold</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                      {analytics.bestSellingItems.map((item, index) => (
                        <tr key={item.id || index} className={index % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="text-sm font-medium text-gray-900">{item.name}</div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="text-sm text-gray-900">{item.quantity}</div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="text-sm text-gray-900">{formatCurrency(item.revenue)}</div>
                          </td>
                        </tr>
                      ))}
                      
                      {analytics.bestSellingItems.length === 0 && (
                        <tr>
                          <td colSpan="3" className="px-6 py-4 text-center text-sm text-gray-500">
                            No items data available
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

export default SalesAnalytics;