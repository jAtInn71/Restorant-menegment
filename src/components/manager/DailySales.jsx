import React, { useState, useEffect } from 'react';
import { useFirestore } from '../../hooks/useFirestore';
import Header from '../common/Header';
import Sidebar from '../common/Sidebar';
import LoadingSpinner from '../common/LoadingSpinner';

const DailySales = () => {
  const [salesData, setSalesData] = useState({
    today: {
      totalSales: 0,
      orderCount: 0,
      averageOrder: 0,
      itemsSold: 0,
      topSellingItems: []
    },
    weeklyData: [],
    categoryBreakdown: []
  });
  
  const [dateRange, setDateRange] = useState('today');
  const [loading, setLoading] = useState(true);
  const { getDailySales, getWeeklySales } = useFirestore();
  
  useEffect(() => {
    const fetchSalesData = async () => {
      try {
        setLoading(true);
        
        if (dateRange === 'today' || dateRange === 'yesterday') {
          const date = dateRange === 'today' ? new Date() : new Date(Date.now() - 86400000); // today or yesterday
          const data = await getDailySales(date);
          setSalesData(prevData => ({ ...prevData, today: data }));
        } else {
          // Get weekly or monthly data
          const days = dateRange === 'week' ? 7 : 30;
          const data = await getWeeklySales(days);
          setSalesData(prevData => ({ ...prevData, weeklyData: data.dailyData, categoryBreakdown: data.categoryBreakdown }));
        }
      } catch (error) {
        console.error('Error fetching sales data:', error);
      } finally {
        setLoading(false);
      }
    };
    
    fetchSalesData();
  }, [dateRange, getDailySales, getWeeklySales]);
  
  // Format currency
  const formatCurrency = (amount) => {
    return `$${amount.toFixed(2)}`;
  };
  
  if (loading) {
    return (
      <div className="h-screen flex justify-center items-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }
  
  return (
    <div className="flex h-screen bg-gray-100">
      <Sidebar userRole="manager" />
      
      <div className="flex-1 flex flex-col overflow-hidden ml-64">
        <Header userRole="manager" />
        
        <main className="flex-1 overflow-y-auto p-5">
          <div className="max-w-7xl mx-auto">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-6">
              <h1 className="text-3xl font-bold text-gray-800 mb-4 md:mb-0">Daily Sales Report</h1>
              
              <div>
                <select
                  value={dateRange}
                  onChange={(e) => setDateRange(e.target.value)}
                  className="py-2 px-4 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="today">Today</option>
                  <option value="yesterday">Yesterday</option>
                  <option value="week">Last 7 Days</option>
                  <option value="month">Last 30 Days</option>
                </select>
              </div>
            </div>
            
            {/* Sales Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
              <div className="bg-white rounded-lg shadow p-6">
                <div className="flex items-center">
                  <div className="p-3 rounded-full bg-blue-100 text-blue-600">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <div className="ml-4">
                    <h2 className="text-sm font-medium text-gray-500">Total Sales</h2>
                    <p className="text-xl font-semibold text-gray-800">{formatCurrency(salesData.today.totalSales)}</p>
                  </div>
                </div>
              </div>
              
              <div className="bg-white rounded-lg shadow p-6">
                <div className="flex items-center">
                  <div className="p-3 rounded-full bg-green-100 text-green-600">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                    </svg>
                  </div>
                  <div className="ml-4">
                    <h2 className="text-sm font-medium text-gray-500">Orders</h2>
                    <p className="text-xl font-semibold text-gray-800">{salesData.today.orderCount}</p>
                  </div>
                </div>
              </div>
              
              <div className="bg-white rounded-lg shadow p-6">
                <div className="flex items-center">
                  <div className="p-3 rounded-full bg-yellow-100 text-yellow-600">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <div className="ml-4">
                    <h2 className="text-sm font-medium text-gray-500">Average Order</h2>
                    <p className="text-xl font-semibold text-gray-800">{formatCurrency(salesData.today.averageOrder)}</p>
                  </div>
                </div>
              </div>
              
              <div className="bg-white rounded-lg shadow p-6">
                <div className="flex items-center">
                  <div className="p-3 rounded-full bg-purple-100 text-purple-600">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
                    </svg>
                  </div>
                  <div className="ml-4">
                    <h2 className="text-sm font-medium text-gray-500">Items Sold</h2>
                    <p className="text-xl font-semibold text-gray-800">{salesData.today.itemsSold}</p>
                  </div>
                </div>
              </div>
            </div>
            
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Daily/Weekly Sales Chart */}
              <div className="lg:col-span-2">
                <div className="bg-white rounded-lg shadow p-6">
                  <h2 className="text-xl font-semibold text-gray-800 mb-4">
                    {dateRange === 'today' || dateRange === 'yesterday' ? 'Hourly Sales' : 
                     dateRange === 'week' ? 'Weekly Sales' : 'Monthly Sales'}
                  </h2>
                  
                  {dateRange === 'today' || dateRange === 'yesterday' ? (
                    <div className="h-80">
                      <p className="text-gray-500 text-center h-full flex items-center justify-center">
                        Hourly sales chart would be displayed here
                      </p>
                    </div>
                  ) : (
                    <div className="h-80">
                      {salesData.weeklyData.length > 0 ? (
                        <div className="relative h-full">
                          <div className="flex h-full items-end">
                            {salesData.weeklyData.map((day, index) => (
                              <div key={index} className="flex-1 flex flex-col items-center">
                                <div 
                                  className="w-full bg-blue-500 rounded-t"
                                  style={{ 
                                    height: `${(day.totalSales / Math.max(...salesData.weeklyData.map(d => d.totalSales))) * 100}%`,
                                    minHeight: '10px'
                                  }}
                                ></div>
                                <div className="mt-2 text-xs text-gray-500">{day.date}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="text-gray-500 text-center h-full flex items-center justify-center">
                          No data available for the selected period
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
              
              {/* Top Selling Items */}
              <div>
                <div className="bg-white rounded-lg shadow p-6">
                  <h2 className="text-xl font-semibold text-gray-800 mb-4">Top Selling Items</h2>
                  
                  {salesData.today.topSellingItems.length > 0 ? (
                    <div className="space-y-4">
                      {salesData.today.topSellingItems.map((item, index) => (
                        <div key={index} className="flex items-center">
                          <div className="h-10 w-10 bg-gray-200 rounded-md flex items-center justify-center">
                            <span className="text-gray-600 font-medium">{index + 1}</span>
                          </div>
                          <div className="ml-4 flex-1">
                            <h3 className="text-sm font-medium text-gray-800">{item.name}</h3>
                            <div className="flex items-center justify-between mt-1">
                              <span className="text-xs text-gray-500">{item.quantity} sold</span>
                              <span className="text-xs font-medium text-gray-700">{formatCurrency(item.totalSales)}</span>
                            </div>
                            <div className="w-full bg-gray-200 rounded-full h-1 mt-2">
                              <div 
                                className="bg-blue-500 h-1 rounded-full" 
                                style={{ width: `${(item.totalSales / salesData.today.topSellingItems[0].totalSales) * 100}%` }}
                              ></div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-gray-500 text-center py-8">No sales data available</p>
                  )}
                </div>
              </div>
            </div>
            
            {/* Category Breakdown */}
            <div className="mt-6">
              <div className="bg-white rounded-lg shadow p-6">
                <h2 className="text-xl font-semibold text-gray-800 mb-4">Sales by Category</h2>
                
                {salesData.categoryBreakdown.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-gray-200">
                      <thead className="bg-gray-50">
                        <tr>
                          <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                            Category
                          </th>
                          <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                            Items Sold
                          </th>
                          <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                            Revenue
                          </th>
                          <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                            % of Total
                          </th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-gray-200">
                        {salesData.categoryBreakdown.map((category, index) => {
                          const percentage = (category.totalSales / salesData.today.totalSales) * 100;
                          return (
                            <tr key={index}>
                              <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                                {category.name}
                              </td>
                              <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                {category.itemsSold}
                              </td>
                              <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                {formatCurrency(category.totalSales)}
                              </td>
                              <td className="px-6 py-4 whitespace-nowrap">
                                <div className="flex items-center">
                                  <span className="text-sm text-gray-900 mr-2">{percentage.toFixed(1)}%</span>
                                  <div className="w-24 bg-gray-200 rounded-full h-2">
                                    <div 
                                      className="bg-blue-500 h-2 rounded-full" 
                                      style={{ width: `${percentage}%` }}
                                    ></div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-gray-500 text-center py-8">No category data available</p>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

export default DailySales;