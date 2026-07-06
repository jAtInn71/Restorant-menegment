import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { useEffect } from 'react'
import './App.css'

// Context providers
import { AuthProvider } from './context/AuthContext'
import { CartProvider } from './context/CartContext'

// Auth components
import Login from './components/auth/Login'
import Signup from './components/auth/Signup'
import RoleSelector from './components/auth/RoleSelector'

// Common components
import ProtectedRoute from './components/common/ProtectedRoute'
import Header from './components/common/Header'
import Sidebar from './components/common/Sidebar'

// Customer components
import CustomerDashboard from './components/customer/CustomerDashboard'
import MenuView from './components/customer/MenuView'
import Cart from './components/customer/Cart'
import Checkout from './components/customer/Checkout'
import OrderTracking from './components/customer/OrderTracking'
import BillDownload from './components/customer/BillDownload'

// Manager components
import ManagerDashboard from './components/manager/ManagerDashboard'
import OrderManagement from './components/manager/OrderManagement'
import DailySales from './components/manager/DailySales'

// Owner components
import OwnerDashboard from './components/owner/OwnerDashboard'
import MenuManagement from './components/owner/MenuManagement'
import AddDish from './components/owner/AddDish'
import EditDish from './components/owner/EditDish'
import SalesAnalytics from './components/owner/SalesAnalytics'
import RevenueCharts from './components/owner/RevenueCharts'

// Admin components
import AdminDashboard from './components/admin/AdminDashboard'
import UserManagement from './components/admin/UserManagement'

function App() {
  useEffect(() => {
    // Initialize any global settings or listeners here
    document.title = 'Restaurant Management App'
  }, [])

  return (
    <Router>
      <AuthProvider>
        <CartProvider>
          <Routes>
            {/* Public Routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/select-role" element={<RoleSelector />} />
            
            {/* Redirect root to appropriate dashboard or login */}
            <Route path="/" element={<Navigate to="/login" replace />} />
            
            {/* Customer Routes */}
            <Route path="/customer" element={
              <ProtectedRoute requiredRole="customer">
                <CustomerDashboard />
              </ProtectedRoute>
            } />
            <Route path="/customer/menu" element={
              <ProtectedRoute requiredRole="customer">
                <MenuView />
              </ProtectedRoute>
            } />
            <Route path="/customer/cart" element={
              <ProtectedRoute requiredRole="customer">
                <Cart />
              </ProtectedRoute>
            } />
            <Route path="/customer/checkout" element={
              <ProtectedRoute requiredRole="customer">
                <Checkout />
              </ProtectedRoute>
            } />
            <Route path="/customer/order/:orderId" element={
              <ProtectedRoute requiredRole="customer">
                <OrderTracking />
              </ProtectedRoute>
            } />
            <Route path="/customer/bill/:orderId" element={
              <ProtectedRoute requiredRole="customer">
                <BillDownload />
              </ProtectedRoute>
            } />
            
            {/* Manager Routes */}
            <Route path="/manager" element={
              <ProtectedRoute requiredRole="manager">
                <ManagerDashboard />
              </ProtectedRoute>
            } />
            <Route path="/manager/orders" element={
              <ProtectedRoute requiredRole="manager">
                <OrderManagement />
              </ProtectedRoute>
            } />
            <Route path="/manager/sales" element={
              <ProtectedRoute requiredRole="manager">
                <DailySales />
              </ProtectedRoute>
            } />
            
            {/* Owner Routes */}
            <Route path="/owner" element={
              <ProtectedRoute requiredRole="owner">
                <OwnerDashboard />
              </ProtectedRoute>
            } />
            <Route path="/owner/menu" element={
              <ProtectedRoute requiredRole="owner">
                <MenuManagement />
              </ProtectedRoute>
            } />
            <Route path="/owner/dish/add" element={
              <ProtectedRoute requiredRole="owner">
                <AddDish />
              </ProtectedRoute>
            } />
            <Route path="/owner/dish/edit/:id" element={
              <ProtectedRoute requiredRole="owner">
                <EditDish />
              </ProtectedRoute>
            } />
            <Route path="/owner/analytics" element={
              <ProtectedRoute requiredRole="owner">
                <SalesAnalytics />
              </ProtectedRoute>
            } />
            <Route path="/owner/revenue" element={
              <ProtectedRoute requiredRole="owner">
                <RevenueCharts />
              </ProtectedRoute>
            } />
            
            {/* Admin Routes */}
            <Route path="/admin" element={
              <ProtectedRoute requiredRole="admin">
                <AdminDashboard />
              </ProtectedRoute>
            } />
            <Route path="/admin/users" element={
              <ProtectedRoute requiredRole="admin">
                <UserManagement />
              </ProtectedRoute>
            } />
            
            {/* Catch all - 404 page */}
            <Route path="*" element={
              <div className="flex h-screen items-center justify-center bg-gray-50">
                <div className="text-center p-8 bg-white shadow-md rounded-lg">
                  <h1 className="text-6xl font-bold text-red-500">404</h1>
                  <p className="text-xl text-gray-600 mt-4">Page not found</p>
                  <p className="text-sm text-gray-500 mt-2">The page you're looking for doesn't exist or has been moved.</p>
                  <button 
                    onClick={() => window.history.back()} 
                    className="mt-6 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition duration-200"
                  >
                    Go Back
                  </button>
                </div>
              </div>
            } />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </Router>
  )
}

export default App
