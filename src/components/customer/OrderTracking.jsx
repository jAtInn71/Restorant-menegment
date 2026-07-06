import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useFirestore } from '../../hooks/useFirestore';
import Header from '../common/Header';
import Sidebar from '../common/Sidebar';
import LoadingSpinner from '../common/LoadingSpinner';

const OrderTracking = () => {
  const { orderId } = useParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { getOrder } = useFirestore();

  useEffect(() => {
    const fetchOrder = async () => {
      try {
        const orderData = await getOrder(orderId);
        if (!orderData) {
          setError('Order not found');
        } else {
          setOrder(orderData);
        }
      } catch (err) {
        setError('Failed to load order details');
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    fetchOrder();
  }, [orderId, getOrder]);

  // Status steps for the order
  const orderSteps = [
    { key: 'pending', label: 'Order Placed', description: 'Your order has been received' },
    { key: 'preparing', label: 'Preparing', description: 'Your food is being prepared' },
    { key: 'ready', label: 'Ready', description: 'Your order is ready for delivery' },
    { key: 'delivering', label: 'Out for Delivery', description: 'Your order is on the way' },
    { key: 'delivered', label: 'Delivered', description: 'Your order has been delivered' },
  ];

  const getCurrentStep = () => {
    if (!order) return -1;
    return orderSteps.findIndex(step => step.key === order.status);
  };

  const currentStep = getCurrentStep();

  if (loading) {
    return (
      <div className="h-screen flex justify-center items-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-screen bg-gray-100">
        <Sidebar userRole="customer" />
        
        <div className="flex-1 flex flex-col overflow-hidden ml-64">
          <Header userRole="customer" />
          
          <main className="flex-1 overflow-y-auto p-5">
            <div className="max-w-7xl mx-auto">
              <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded relative" role="alert">
                <strong className="font-bold">Error:</strong>
                <span className="block sm:inline"> {error}</span>
              </div>
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-gray-100">
      <Sidebar userRole="customer" />
      
      <div className="flex-1 flex flex-col overflow-hidden ml-64">
        <Header userRole="customer" />
        
        <main className="flex-1 overflow-y-auto p-5">
          <div className="max-w-7xl mx-auto">
            <h1 className="text-3xl font-bold text-gray-800 mb-2">Order Tracking</h1>
            <p className="text-gray-600 mb-6">Order ID: {orderId}</p>
            
            <div className="bg-white rounded-lg shadow p-6 mb-8">
              <div className="mb-6">
                <h2 className="text-xl font-semibold text-gray-800 mb-4">Order Status</h2>
                
                <div className="relative">
                  {/* Progress Bar */}
                  <div className="overflow-hidden h-2 mb-4 text-xs flex rounded bg-gray-200">
                    <div 
                      className="shadow-none flex flex-col text-center whitespace-nowrap text-white justify-center bg-green-500"
                      style={{ width: `${((currentStep + 1) / orderSteps.length) * 100}%` }}
                    ></div>
                  </div>
                  
                  {/* Status Steps */}
                  <div className="flex justify-between">
                    {orderSteps.map((step, index) => {
                      const isCompleted = index <= currentStep;
                      const isCurrent = index === currentStep;
                      
                      return (
                        <div key={step.key} className="flex flex-col items-center">
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                            isCompleted ? 'bg-green-500' : 'bg-gray-300'
                          } ${isCurrent ? 'ring-2 ring-green-300' : ''}`}>
                            {isCompleted ? (
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-white" viewBox="0 0 20 20" fill="currentColor">
                                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                              </svg>
                            ) : (
                              <span className="text-white font-medium">{index + 1}</span>
                            )}
                          </div>
                          <div className="text-center mt-2">
                            <div className={`text-sm font-medium ${isCompleted ? 'text-green-600' : 'text-gray-500'}`}>{step.label}</div>
                            <div className="text-xs text-gray-500">{step.description}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                
                {order.estimatedDeliveryTime && (
                  <div className="mt-6 text-center">
                    <p className="text-gray-700">
                      Estimated delivery time: <span className="font-medium">{new Date(order.estimatedDeliveryTime).toLocaleTimeString()}</span>
                    </p>
                  </div>
                )}
              </div>
              
              {/* Order Details */}
              <div className="border-t border-gray-200 pt-6">
                <h2 className="text-xl font-semibold text-gray-800 mb-4">Order Details</h2>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <h3 className="text-sm font-medium text-gray-500 uppercase tracking-wider mb-3">Customer Information</h3>
                    <div className="text-gray-700">
                      <p>{order.customer.name}</p>
                      <p>{order.customer.email}</p>
                      <p>{order.customer.phone}</p>
                    </div>
                    
                    <h3 className="text-sm font-medium text-gray-500 uppercase tracking-wider mt-4 mb-3">Delivery Address</h3>
                    <p className="text-gray-700">{order.deliveryAddress}</p>
                  </div>
                  
                  <div>
                    <h3 className="text-sm font-medium text-gray-500 uppercase tracking-wider mb-3">Order Summary</h3>
                    <div className="space-y-2 mb-4">
                      {order.items.map((item) => (
                        <div key={item.id} className="flex justify-between">
                          <span className="text-gray-700">{item.quantity}x {item.name}</span>
                          <span className="text-gray-700">${(item.price * item.quantity).toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                    
                    <div className="border-t border-gray-200 pt-2 space-y-1">
                      <div className="flex justify-between">
                        <span className="text-gray-500">Subtotal</span>
                        <span className="text-gray-700">${order.total.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">Delivery Fee</span>
                        <span className="text-gray-700">$5.00</span>
                      </div>
                      <div className="flex justify-between pt-2 border-t border-gray-200">
                        <span className="text-lg font-semibold text-gray-800">Total</span>
                        <span className="text-lg font-semibold text-gray-800">${(order.total + 5).toFixed(2)}</span>
                      </div>
                    </div>
                  </div>
                </div>
                
                {order.notes && (
                  <div className="mt-6">
                    <h3 className="text-sm font-medium text-gray-500 uppercase tracking-wider mb-2">Additional Notes</h3>
                    <p className="text-gray-700 bg-gray-50 p-3 rounded">{order.notes}</p>
                  </div>
                )}
              </div>
            </div>
            
            {/* Support Section */}
            <div className="bg-white rounded-lg shadow p-6">
              <div className="flex items-start">
                <div className="flex-shrink-0">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div className="ml-3">
                  <h3 className="text-lg font-medium text-gray-900">Need help with your order?</h3>
                  <p className="mt-1 text-sm text-gray-600">
                    If you have any questions or concerns about your order, please contact our support team.
                  </p>
                  <div className="mt-3">
                    <a href="tel:+123456789" className="text-blue-600 hover:text-blue-800">
                      Call Support
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

export default OrderTracking;