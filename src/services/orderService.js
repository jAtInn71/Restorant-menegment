import { firestore } from './firebase';

// Order related services
export const orderService = {
  // Create a new order
  createOrder: async (orderData) => {
    try {
      // Add timestamp to order
      const orderWithTimestamp = {
        ...orderData,
        createdAt: new Date().toISOString(),
        status: orderData.status || 'pending'
      };
      
      const docRef = await firestore.collection('orders').add(orderWithTimestamp);
      return {
        id: docRef.id,
        ...orderWithTimestamp
      };
    } catch (error) {
      console.error('Error creating order:', error);
      throw error;
    }
  },
  
  // Get all orders
  getAllOrders: async () => {
    try {
      const snapshot = await firestore.collection('orders').get();
      return snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
    } catch (error) {
      console.error('Error fetching orders:', error);
      throw error;
    }
  },
  
  // Get orders by user ID
  getOrdersByUser: async (userId) => {
    try {
      const snapshot = await firestore.collection('orders')
        .where('userId', '==', userId)
        .get();
      
      return snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
    } catch (error) {
      console.error(`Error fetching orders for user ${userId}:`, error);
      throw error;
    }
  },
  
  // Get a specific order by ID
  getOrderById: async (id) => {
    try {
      const doc = await firestore.collection('orders').doc(id).get();
      if (!doc.exists) {
        throw new Error('Order not found');
      }
      return {
        id: doc.id,
        ...doc.data()
      };
    } catch (error) {
      console.error(`Error fetching order with id ${id}:`, error);
      throw error;
    }
  },
  
  // Update an order status
  updateOrderStatus: async (id, status) => {
    try {
      await firestore.collection('orders').doc(id).update({ 
        status,
        updatedAt: new Date().toISOString()
      });
      
      return {
        id,
        status
      };
    } catch (error) {
      console.error(`Error updating order status for id ${id}:`, error);
      throw error;
    }
  },
  
  // Get orders by status
  getOrdersByStatus: async (status) => {
    try {
      const snapshot = await firestore.collection('orders')
        .where('status', '==', status)
        .get();
      
      return snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
    } catch (error) {
      console.error(`Error fetching orders with status ${status}:`, error);
      throw error;
    }
  },
  
  // Delete an order
  deleteOrder: async (id) => {
    try {
      await firestore.collection('orders').doc(id).delete();
      return id;
    } catch (error) {
      console.error(`Error deleting order with id ${id}:`, error);
      throw error;
    }
  }
};

export default orderService;