import React, { createContext, useState, useEffect, useContext } from 'react';
import { auth } from '../services/firebase';

// Create the context
export const AuthContext = createContext();

// Custom hook to use the auth context
export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [userRole, setUserRole] = useState(null);

  // Function to sign up with email and password
  const signup = async (email, password) => {
    // This would use Firebase auth in a real implementation
    console.log('Signing up with:', email, password);
    // Mock signup functionality for now
    return Promise.resolve({ user: { email, uid: 'mock-uid' } });
  };

  // Function to log in with email and password
  const login = async (email, password) => {
    // This would use Firebase auth in a real implementation
    console.log('Logging in with:', email, password);
    // Mock login functionality for now
    setCurrentUser({ email, uid: 'mock-uid' });
    // For demonstration purposes, set role based on email
    if (email.includes('admin')) {
      setUserRole('admin');
    } else if (email.includes('owner')) {
      setUserRole('owner');
    } else if (email.includes('manager')) {
      setUserRole('manager');
    } else {
      setUserRole('customer');
    }
    return Promise.resolve({ user: { email, uid: 'mock-uid' } });
  };

  // Function to log out
  const logout = async () => {
    // This would use Firebase auth in a real implementation
    console.log('Logging out');
    setCurrentUser(null);
    setUserRole(null);
    return Promise.resolve();
  };

  // Function to update user profile
  const updateProfile = async (data) => {
    // This would update the user profile in Firebase in a real implementation
    console.log('Updating profile:', data);
    setCurrentUser(prevUser => ({ ...prevUser, ...data }));
    return Promise.resolve();
  };

  // Function to set user role
  const setRole = (role) => {
    setUserRole(role);
  };

  // Effect to handle auth state changes
  useEffect(() => {
    // This would listen to auth state changes in a real Firebase implementation
    // For now, just simulate the initial auth check completing
    const timeout = setTimeout(() => {
      setLoading(false);
    }, 1000);

    return () => clearTimeout(timeout);
  }, []);

  const value = {
    currentUser,
    userRole,
    loading,
    signup,
    login,
    logout,
    updateProfile,
    setRole
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading ? children : <div>Loading authentication...</div>}
    </AuthContext.Provider>
  );
};