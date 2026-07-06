import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import LoadingSpinner from '../common/LoadingSpinner';

const RoleSelector = () => {
  const [selectedRole, setSelectedRole] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  const { updateUserRole, currentUser } = useAuth();
  const navigate = useNavigate();

  const roles = [
    {
      id: 'customer',
      title: 'Customer',
      description: 'Browse menu, place orders, and track your order status',
      icon: '🍽️',
    },
    {
      id: 'manager',
      title: 'Restaurant Manager',
      description: 'Manage orders and daily operations',
      icon: '📋',
    },
    {
      id: 'owner',
      title: 'Restaurant Owner',
      description: 'Full control over menu, analytics, and business operations',
      icon: '👑',
    },
  ];

  const handleContinue = async () => {
    if (!selectedRole) {
      setError('Please select a role to continue');
      return;
    }
    
    setError('');
    setLoading(true);
    
    try {
      await updateUserRole(selectedRole);
      
      // Redirect based on selected role
      if (selectedRole === 'customer') {
        navigate('/customer/dashboard');
      } else if (selectedRole === 'manager') {
        navigate('/manager/dashboard');
      } else if (selectedRole === 'owner') {
        navigate('/owner/dashboard');
      } else {
        navigate('/');
      }
    } catch (err) {
      setError('Failed to set user role. Please try again.');
      console.error(err);
    }
    
    setLoading(false);
  };

  if (!currentUser) {
    navigate('/login');
    return null;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8">
        <div>
          <h2 className="mt-6 text-center text-3xl font-extrabold text-gray-900">Select Your Role</h2>
          <p className="mt-2 text-center text-sm text-gray-600">
            Choose how you'll be using our restaurant management system
          </p>
        </div>
        
        {error && (
          <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded relative" role="alert">
            <span className="block sm:inline">{error}</span>
          </div>
        )}
        
        <div className="mt-8 space-y-4">
          {roles.map((role) => (
            <div
              key={role.id}
              className={`relative rounded-lg border ${
                selectedRole === role.id
                  ? 'bg-blue-50 border-blue-500 ring-2 ring-blue-500'
                  : 'border-gray-300 hover:border-gray-400'
              } p-4 flex cursor-pointer focus:outline-none`}
              onClick={() => setSelectedRole(role.id)}
            >
              <div className="flex items-center">
                <div className="flex-shrink-0 text-3xl">{role.icon}</div>
                <div className="ml-4">
                  <h3 className="text-lg font-medium text-gray-900">{role.title}</h3>
                  <p className="text-sm text-gray-500">{role.description}</p>
                </div>
              </div>
              <div className="ml-auto flex items-center">
                <input
                  type="radio"
                  name="role"
                  checked={selectedRole === role.id}
                  onChange={() => setSelectedRole(role.id)}
                  className="h-5 w-5 text-blue-600 focus:ring-blue-500 border-gray-300"
                />
              </div>
            </div>
          ))}
        </div>
        
        <div>
          <button
            onClick={handleContinue}
            disabled={loading || !selectedRole}
            className="mt-6 w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? <LoadingSpinner size="sm" color="white" /> : 'Continue'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default RoleSelector;