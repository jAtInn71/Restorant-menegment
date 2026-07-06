import React, { useState, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { useFirestore } from '../../hooks/useFirestore';
import { useAuth } from '../../hooks/useAuth';
import { generatePDF } from '../../utils/pdfGenerator';
import Header from '../common/Header';
import Sidebar from '../common/Sidebar';
import LoadingSpinner from '../common/LoadingSpinner';

const BillDownload = () => {
  const { orderId } = useParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [generating, setGenerating] = useState(false);
  const { getOrder } = useFirestore();
  const { currentUser } = useAuth();
  const billRef = useRef(null);
  
  React.useEffect(() => {
    const fetchOrder = async () => {
      try {
        const orderData = await getOrder(orderId);
        if (!orderData) {
          setError('Bill not found');
        } else {
          setOrder(orderData);
        }
      } catch (err) {
        setError('Failed to load bill details');
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    fetchOrder();
  }, [orderId, getOrder]);

  const handleDownloadPDF = async () => {
    setGenerating(true);
    try {
      await generatePDF(order, billRef.current, `bill-${orderId}.pdf`);
    } catch (err) {
      console.error('Error generating PDF:', err);
    } finally {
      setGenerating(false);
    }
  };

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

  const orderDate = order.createdAt ? new Date(order.createdAt.toDate ? order.createdAt.toDate() : order.createdAt) : new Date();
  const formattedDate = orderDate.toLocaleDateString('en-US', { 
    year: 'numeric', 
    month: 'long', 
    day: 'numeric' 
  });
  
  return (
    <div className="flex h-screen bg-gray-100">
      <Sidebar userRole="customer" />
      
      <div className="flex-1 flex flex-col overflow-hidden ml-64">
        <Header userRole="customer" />
        
        <main className="flex-1 overflow-y-auto p-5">
          <div className="max-w-7xl mx-auto">
            <div className="flex justify-between items-center mb-6">
              <h1 className="text-3xl font-bold text-gray-800">Bill Details</h1>
              <button
                onClick={handleDownloadPDF}
                disabled={generating}
                className="flex items-center px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded"
              >
                {generating ? (
                  <>
                    <LoadingSpinner size="sm" color="white" />
                    <span className="ml-2">Generating...</span>
                  </>
                ) : (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-2" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd" />
                    </svg>
                    Download Bill
                  </>
                )}
              </button>
            </div>
            
            <div ref={billRef} className="bg-white rounded-lg shadow p-8">
              {/* Bill Header */}
              <div className="border-b border-gray-200 pb-6 mb-6">
                <div className="flex justify-between items-start">
                  <div>
                    <h2 className="text-2xl font-bold text-gray-800">Restaurant Manager</h2>
                    <p className="text-gray-600">123 Restaurant St, Foodville</p>
                    <p className="text-gray-600">contact@restaurant.com</p>
                    <p className="text-gray-600">+1 (555) 123-4567</p>
                  </div>
                  <div className="text-right">
                    <h3 className="text-xl font-bold text-gray-800">INVOICE</h3>
                    <p className="text-gray-600">#{orderId}</p>
                    <p className="text-gray-600">{formattedDate}</p>
                  </div>
                </div>
              </div>
              
              {/* Bill To */}
              <div className="mb-8">
                <h3 className="text-lg font-semibold text-gray-800 mb-2">Bill To:</h3>
                <p className="text-gray-700">{order.customer.name}</p>
                <p className="text-gray-700">{order.customer.email}</p>
                <p className="text-gray-700">{order.customer.phone}</p>
                <p className="text-gray-700 mt-2">{order.deliveryAddress}</p>
              </div>
              
              {/* Order Items */}
              <div className="mb-8">
                <h3 className="text-lg font-semibold text-gray-800 mb-4">Order Items</h3>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="bg-gray-50">
                        <th className="px-4 py-2 text-left text-gray-600 text-sm font-medium">Item</th>
                        <th className="px-4 py-2 text-right text-gray-600 text-sm font-medium">Price</th>
                        <th className="px-4 py-2 text-right text-gray-600 text-sm font-medium">Quantity</th>
                        <th className="px-4 py-2 text-right text-gray-600 text-sm font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {order.items.map((item) => (
                        <tr key={item.id}>
                          <td className="px-4 py-3 text-gray-800">{item.name}</td>
                          <td className="px-4 py-3 text-right text-gray-800">${item.price.toFixed(2)}</td>
                          <td className="px-4 py-3 text-right text-gray-800">{item.quantity}</td>
                          <td className="px-4 py-3 text-right text-gray-800">${(item.price * item.quantity).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              
              {/* Bill Summary */}
              <div className="border-t border-gray-200 pt-4 mb-6">
                <div className="flex justify-end">
                  <div className="w-1/2 md:w-1/3">
                    <div className="flex justify-between mb-2">
                      <span className="text-gray-600">Subtotal</span>
                      <span className="text-gray-800">${order.total.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between mb-2">
                      <span className="text-gray-600">Delivery Fee</span>
                      <span className="text-gray-800">$5.00</span>
                    </div>
                    <div className="flex justify-between mb-2">
                      <span className="text-gray-600">Tax (10%)</span>
                      <span className="text-gray-800">${(order.total * 0.1).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between border-t border-gray-200 pt-2">
                      <span className="text-lg font-bold text-gray-800">Total</span>
                      <span className="text-lg font-bold text-gray-800">
                        ${(order.total + 5 + (order.total * 0.1)).toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              
              {/* Payment Method */}
              <div className="mb-8">
                <div className="flex items-center">
                  <div className="bg-gray-100 rounded-md px-4 py-2 inline-block">
                    <span className="text-sm text-gray-600">Payment Method:</span>
                    <span className="ml-2 text-sm font-medium text-gray-800">
                      {order.paymentMethod === 'card' ? 'Credit Card' : 'Cash on Delivery'}
                    </span>
                  </div>
                  <div className="ml-4 bg-gray-100 rounded-md px-4 py-2 inline-block">
                    <span className="text-sm text-gray-600">Status:</span>
                    <span className="ml-2 text-sm font-medium text-gray-800 capitalize">
                      {order.status}
                    </span>
                  </div>
                </div>
              </div>
              
              {/* Thank You Note */}
              <div className="text-center border-t border-gray-200 pt-6">
                <p className="text-gray-600">Thank you for your order!</p>
                <p className="text-sm text-gray-500 mt-2">
                  For any questions or concerns regarding this invoice, please contact our customer support.
                </p>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

export default BillDownload;