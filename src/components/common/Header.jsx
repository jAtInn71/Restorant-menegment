import React from 'react';
import { Link } from 'react-router-dom';

const Header = ({ userRole }) => {
  return (
    <header className="bg-blue-600 text-white p-4 shadow-md">
      <div className="container mx-auto flex justify-between items-center">
        <Link to="/" className="text-2xl font-bold">Restaurant Manager</Link>
        <nav className="hidden md:flex space-x-4">
          {userRole === 'customer' && (
            <>
              <Link to="/menu" className="hover:text-blue-200">Menu</Link>
              <Link to="/cart" className="hover:text-blue-200">Cart</Link>
              <Link to="/orders" className="hover:text-blue-200">Orders</Link>
            </>
          )}
          {userRole === 'manager' && (
            <>
              <Link to="/manager/dashboard" className="hover:text-blue-200">Dashboard</Link>
              <Link to="/manager/orders" className="hover:text-blue-200">Orders</Link>
              <Link to="/manager/sales" className="hover:text-blue-200">Sales</Link>
            </>
          )}
          {userRole === 'owner' && (
            <>
              <Link to="/owner/dashboard" className="hover:text-blue-200">Dashboard</Link>
              <Link to="/owner/menu" className="hover:text-blue-200">Menu</Link>
              <Link to="/owner/analytics" className="hover:text-blue-200">Analytics</Link>
            </>
          )}
          {userRole === 'admin' && (
            <>
              <Link to="/admin/dashboard" className="hover:text-blue-200">Dashboard</Link>
              <Link to="/admin/users" className="hover:text-blue-200">Users</Link>
            </>
          )}
        </nav>
        <div className="flex items-center space-x-4">
          <Link to="/profile" className="hover:text-blue-200">Profile</Link>
          <button className="bg-red-500 hover:bg-red-600 px-4 py-2 rounded">Logout</button>
        </div>
      </div>
    </header>
  );
};

export default Header;