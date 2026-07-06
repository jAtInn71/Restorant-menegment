import React from 'react';
import { Link } from 'react-router-dom';

const Sidebar = ({ userRole }) => {
  return (
    <aside className="bg-gray-800 text-white h-screen w-64 fixed top-0 left-0 overflow-y-auto">
      <div className="p-5">
        <h2 className="text-2xl font-bold mb-10">Rest-Manager</h2>
        
        {userRole === 'customer' && (
          <ul className="space-y-3">
            <li>
              <Link to="/customer/dashboard" className="block p-2 rounded hover:bg-gray-700">Dashboard</Link>
            </li>
            <li>
              <Link to="/customer/menu" className="block p-2 rounded hover:bg-gray-700">Menu</Link>
            </li>
            <li>
              <Link to="/customer/cart" className="block p-2 rounded hover:bg-gray-700">Cart</Link>
            </li>
            <li>
              <Link to="/customer/orders" className="block p-2 rounded hover:bg-gray-700">Order Tracking</Link>
            </li>
            <li>
              <Link to="/customer/bills" className="block p-2 rounded hover:bg-gray-700">Bills</Link>
            </li>
          </ul>
        )}
        
        {userRole === 'manager' && (
          <ul className="space-y-3">
            <li>
              <Link to="/manager/dashboard" className="block p-2 rounded hover:bg-gray-700">Dashboard</Link>
            </li>
            <li>
              <Link to="/manager/orders" className="block p-2 rounded hover:bg-gray-700">Orders</Link>
            </li>
            <li>
              <Link to="/manager/sales" className="block p-2 rounded hover:bg-gray-700">Daily Sales</Link>
            </li>
          </ul>
        )}
        
        {userRole === 'owner' && (
          <ul className="space-y-3">
            <li>
              <Link to="/owner/dashboard" className="block p-2 rounded hover:bg-gray-700">Dashboard</Link>
            </li>
            <li>
              <Link to="/owner/menu" className="block p-2 rounded hover:bg-gray-700">Menu Management</Link>
            </li>
            <li>
              <Link to="/owner/dish/add" className="block p-2 rounded hover:bg-gray-700">Add Dish</Link>
            </li>
            <li>
              <Link to="/owner/sales" className="block p-2 rounded hover:bg-gray-700">Sales Analytics</Link>
            </li>
            <li>
              <Link to="/owner/revenue" className="block p-2 rounded hover:bg-gray-700">Revenue Charts</Link>
            </li>
          </ul>
        )}
        
        {userRole === 'admin' && (
          <ul className="space-y-3">
            <li>
              <Link to="/admin/dashboard" className="block p-2 rounded hover:bg-gray-700">Dashboard</Link>
            </li>
            <li>
              <Link to="/admin/users" className="block p-2 rounded hover:bg-gray-700">User Management</Link>
            </li>
          </ul>
        )}
        
        <div className="pt-10 mt-10 border-t border-gray-700">
          <Link to="/profile" className="block p-2 rounded hover:bg-gray-700">Profile</Link>
          <button className="w-full mt-2 p-2 text-white bg-red-600 hover:bg-red-700 rounded">Logout</button>
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;