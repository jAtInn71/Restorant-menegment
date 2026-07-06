import React, { useState, useEffect } from 'react';
import { useFirestore } from '../../hooks/useFirestore';
import Header from '../common/Header';
import Sidebar from '../common/Sidebar';
import LoadingSpinner from '../common/LoadingSpinner';

const RevenueCharts = () => {
  const [loading, setLoading] = useState(true);
  const [chartType, setChartType] = useState('monthly'); // 'daily', 'weekly', 'monthly', 'yearly'
  const [chartData, setChartData] = useState([]);
  const [comparison, setComparison] = useState({
    previousPeriod: 0,
    currentPeriod: 0,
    percentageChange: 0,
    isPositive: true
  });
  const [yearFilter, setYearFilter] = useState(new Date().getFullYear());
  const [monthFilter, setMonthFilter] = useState(new Date().getMonth());
  
  const { getOrders } = useFirestore();
  
  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      
      try {
        let startDate, endDate, previousStartDate, previousEndDate;
        
        const now = new Date();
        
        // Set up date ranges based on chart type
        switch (chartType) {
          case 'daily':
            // Last 30 days
            endDate = new Date(now);
            startDate = new Date(now);
            startDate.setDate(now.getDate() - 30);
            
            previousEndDate = new Date(startDate);
            previousStartDate = new Date(startDate);
            previousStartDate.setDate(startDate.getDate() - 30);
            break;
            
          case 'weekly':
            // Last 12 weeks
            endDate = new Date(now);
            startDate = new Date(now);
            startDate.setDate(now.getDate() - 84); // 12 weeks
            
            previousEndDate = new Date(startDate);
            previousStartDate = new Date(startDate);
            previousStartDate.setDate(startDate.getDate() - 84);
            break;
            
          case 'monthly':
            // Year to date or selected year
            startDate = new Date(yearFilter, 0, 1); // Jan 1
            endDate = yearFilter === now.getFullYear() 
              ? new Date(now)
              : new Date(yearFilter, 11, 31); // Dec 31
              
            previousStartDate = new Date(yearFilter - 1, 0, 1);
            previousEndDate = yearFilter === now.getFullYear()
              ? new Date(yearFilter - 1, now.getMonth(), now.getDate())
              : new Date(yearFilter - 1, 11, 31);
            break;
            
          case 'yearly':
            // Last 5 years
            const currentYear = now.getFullYear();
            startDate = new Date(currentYear - 4, 0, 1);
            endDate = new Date(now);
            
            previousStartDate = new Date(currentYear - 9, 0, 1);
            previousEndDate = new Date(currentYear - 5, 11, 31);
            break;
            
          default:
            // Monthly as default
            startDate = new Date(yearFilter, 0, 1);
            endDate = yearFilter === now.getFullYear() 
              ? new Date(now)
              : new Date(yearFilter, 11, 31);
              
            previousStartDate = new Date(yearFilter - 1, 0, 1);
            previousEndDate = yearFilter === now.getFullYear()
              ? new Date(yearFilter - 1, now.getMonth(), now.getDate())
              : new Date(yearFilter - 1, 11, 31);
        }
        
        // Get current period orders
        const currentOrders = await getOrders({
          startDate,
          endDate,
          status: 'completed'
        });
        
        // Get previous period orders for comparison
        const previousOrders = await getOrders({
          startDate: previousStartDate,
          endDate: previousEndDate,
          status: 'completed'
        });
        
        // Process data for charts
        processChartData(currentOrders, previousOrders, startDate, endDate);
        
        setLoading(false);
      } catch (error) {
        console.error('Error fetching revenue data:', error);
        setLoading(false);
      }
    };
    
    fetchData();
  }, [chartType, yearFilter, monthFilter, getOrders]);
  
  const processChartData = (currentOrders, previousOrders, startDate, endDate) => {
    // Process current period total
    const currentTotal = currentOrders.reduce((sum, order) => sum + order.total, 0);
    
    // Process previous period total
    const previousTotal = previousOrders.reduce((sum, order) => sum + order.total, 0);
    
    // Calculate percentage change
    let percentageChange = 0;
    if (previousTotal > 0) {
      percentageChange = ((currentTotal - previousTotal) / previousTotal) * 100;
    }
    
    setComparison({
      previousPeriod: previousTotal,
      currentPeriod: currentTotal,
      percentageChange: Math.abs(percentageChange.toFixed(2)),
      isPositive: percentageChange >= 0
    });
    
    // Process data based on chart type
    let processedData = [];
    
    switch (chartType) {
      case 'daily':
        // Group by day for the last 30 days
        processedData = processDataByDay(currentOrders, startDate, endDate);
        break;
        
      case 'weekly':
        // Group by week for the last 12 weeks
        processedData = processDataByWeek(currentOrders, startDate, endDate);
        break;
        
      case 'monthly':
        // Group by month for the selected year
        processedData = processDataByMonth(currentOrders, yearFilter);
        break;
        
      case 'yearly':
        // Group by year for the last 5 years
        processedData = processDataByYear(currentOrders, startDate.getFullYear(), endDate.getFullYear());
        break;
        
      default:
        // Monthly as default
        processedData = processDataByMonth(currentOrders, yearFilter);
    }
    
    setChartData(processedData);
  };
  
  // Process data for daily chart
  const processDataByDay = (orders, startDate, endDate) => {
    // Create array of dates between start and end
    const dates = [];
    const current = new Date(startDate);
    while (current <= endDate) {
      dates.push(new Date(current));
      current.setDate(current.getDate() + 1);
    }
    
    // Initialize data array with zeros
    const data = dates.map(date => ({
      date: new Date(date),
      label: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      value: 0
    }));
    
    // Fill in sales data
    orders.forEach(order => {
      const orderDate = new Date(order.createdAt.seconds * 1000);
      const dateIndex = data.findIndex(d => 
        d.date.getDate() === orderDate.getDate() && 
        d.date.getMonth() === orderDate.getMonth() &&
        d.date.getFullYear() === orderDate.getFullYear()
      );
      
      if (dateIndex !== -1) {
        data[dateIndex].value += order.total;
      }
    });
    
    return data;
  };
  
  // Process data for weekly chart
  const processDataByWeek = (orders, startDate, endDate) => {
    // Create array for weeks
    const weeks = [];
    const current = new Date(startDate);
    
    // Get to the start of the week (Sunday)
    const dayOfWeek = current.getDay();
    current.setDate(current.getDate() - dayOfWeek);
    
    while (current <= endDate) {
      const weekStart = new Date(current);
      const weekEnd = new Date(current);
      weekEnd.setDate(weekEnd.getDate() + 6);
      
      weeks.push({
        start: weekStart,
        end: weekEnd,
        label: `${weekStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} - ${weekEnd.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
      });
      
      current.setDate(current.getDate() + 7);
    }
    
    // Initialize data array with zeros
    const data = weeks.map(week => ({
      start: week.start,
      end: week.end,
      label: week.label,
      value: 0
    }));
    
    // Fill in sales data
    orders.forEach(order => {
      const orderDate = new Date(order.createdAt.seconds * 1000);
      const weekIndex = data.findIndex(w => orderDate >= w.start && orderDate <= w.end);
      
      if (weekIndex !== -1) {
        data[weekIndex].value += order.total;
      }
    });
    
    return data;
  };
  
  // Process data for monthly chart
  const processDataByMonth = (orders, year) => {
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    
    // Initialize data array with zeros
    const data = months.map((month, index) => ({
      month: index,
      label: month,
      value: 0
    }));
    
    // Fill in sales data
    orders.forEach(order => {
      const orderDate = new Date(order.createdAt.seconds * 1000);
      if (orderDate.getFullYear() === year) {
        const monthIndex = orderDate.getMonth();
        data[monthIndex].value += order.total;
      }
    });
    
    return data;
  };
  
  // Process data for yearly chart
  const processDataByYear = (orders, startYear, endYear) => {
    const years = [];
    for (let year = startYear; year <= endYear; year++) {
      years.push(year);
    }
    
    // Initialize data array with zeros
    const data = years.map(year => ({
      year,
      label: year.toString(),
      value: 0
    }));
    
    // Fill in sales data
    orders.forEach(order => {
      const orderDate = new Date(order.createdAt.seconds * 1000);
      const yearIndex = data.findIndex(d => d.year === orderDate.getFullYear());
      
      if (yearIndex !== -1) {
        data[yearIndex].value += order.total;
      }
    });
    
    return data;
  };
  
  // Format currency
  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD'
    }).format(amount);
  };
  
  const handleChartTypeChange = (e) => {
    setChartType(e.target.value);
  };
  
  const handleYearFilterChange = (e) => {
    setYearFilter(parseInt(e.target.value));
  };
  
  const handleMonthFilterChange = (e) => {
    setMonthFilter(parseInt(e.target.value));
  };
  
  const getChartHeight = () => {
    switch (chartType) {
      case 'daily':
        return 'h-96'; // Taller for more data points
      case 'weekly':
        return 'h-80'; // Medium height
      case 'monthly':
        return 'h-64'; // Standard height
      case 'yearly':
        return 'h-64'; // Standard height
      default:
        return 'h-64';
    }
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
            <h1 className="text-3xl font-bold text-gray-800 mb-6">Revenue Charts</h1>
            
            {/* Chart Controls */}
            <div className="bg-white rounded-lg shadow p-4 mb-6">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Chart Type</label>
                  <select 
                    value={chartType} 
                    onChange={handleChartTypeChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                  >
                    <option value="daily">Daily (Last 30 days)</option>
                    <option value="weekly">Weekly (Last 12 weeks)</option>
                    <option value="monthly">Monthly (By Year)</option>
                    <option value="yearly">Yearly (Last 5 years)</option>
                  </select>
                </div>
                
                {chartType === 'monthly' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Year</label>
                    <select 
                      value={yearFilter} 
                      onChange={handleYearFilterChange}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                    >
                      {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i).map(year => (
                        <option key={year} value={year}>{year}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
            
            {/* Comparison Stats */}
            <div className="bg-white rounded-lg shadow p-6 mb-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div>
                  <h2 className="text-lg font-medium text-gray-700">Current Period</h2>
                  <p className="text-3xl font-bold mt-2 text-blue-600">{formatCurrency(comparison.currentPeriod)}</p>
                </div>
                
                <div>
                  <h2 className="text-lg font-medium text-gray-700">Previous Period</h2>
                  <p className="text-3xl font-bold mt-2 text-gray-600">{formatCurrency(comparison.previousPeriod)}</p>
                </div>
                
                <div>
                  <h2 className="text-lg font-medium text-gray-700">Change</h2>
                  <div className="flex items-center mt-2">
                    <p className={`text-3xl font-bold ${comparison.isPositive ? 'text-green-600' : 'text-red-600'}`}>
                      {comparison.isPositive ? '+' : '-'}{comparison.percentageChange}%
                    </p>
                    
                    {comparison.isPositive ? (
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 ml-2 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                      </svg>
                    ) : (
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 ml-2 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    )}
                  </div>
                </div>
              </div>
            </div>
            
            {/* Main Chart */}
            <div className="bg-white rounded-lg shadow p-6 mb-6">
              <h2 className="text-xl font-semibold mb-6">
                {chartType === 'daily' && 'Daily Revenue (Last 30 Days)'}
                {chartType === 'weekly' && 'Weekly Revenue (Last 12 Weeks)'}
                {chartType === 'monthly' && `Monthly Revenue (${yearFilter})`}
                {chartType === 'yearly' && 'Yearly Revenue (Last 5 Years)'}
              </h2>
              
              <div className={`${getChartHeight()} flex items-end`}>
                {/* Bar Chart */}
                <div className="flex-1 flex items-end justify-between space-x-2">
                  {chartData.map((item, index) => {
                    // Find the maximum value for proper scaling
                    const maxValue = Math.max(...chartData.map(d => d.value));
                    
                    // Calculate height percentage (min 5% for visibility)
                    const heightPercentage = maxValue > 0 
                      ? Math.max(5, (item.value / maxValue) * 100) 
                      : 5;
                      
                    return (
                      <div 
                        key={index} 
                        className="flex flex-col items-center flex-1"
                      >
                        <div 
                          className="w-full bg-blue-500 hover:bg-blue-600 transition-all rounded-t-sm" 
                          style={{ height: `${heightPercentage}%` }}
                        >
                          <div className="invisible group-hover:visible absolute bottom-full mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-gray-800 px-2 py-1 text-xs text-white">
                            {formatCurrency(item.value)}
                          </div>
                        </div>
                        <div className="pt-2 text-xs text-gray-600 w-full text-center truncate">
                          {item.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            
            {/* Data Table */}
            <div className="bg-white rounded-lg shadow overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-200">
                <h2 className="text-xl font-semibold">Revenue Data</h2>
              </div>
              
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                  <thead className="bg-gray-50">
                    <tr>
                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Period</th>
                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {chartData.map((item, index) => (
                      <tr key={index} className={index % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{item.label}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{formatCurrency(item.value)}</td>
                      </tr>
                    ))}
                    
                    {chartData.length === 0 && (
                      <tr>
                        <td colSpan="2" className="px-6 py-4 text-center text-sm text-gray-500">
                          No revenue data available for this period
                        </td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot className="bg-gray-100">
                    <tr>
                      <th scope="row" className="px-6 py-3 text-left text-sm font-medium text-gray-900">Total</th>
                      <td className="px-6 py-3 text-left text-sm font-medium text-gray-900">
                        {formatCurrency(chartData.reduce((sum, item) => sum + item.value, 0))}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

export default RevenueCharts;