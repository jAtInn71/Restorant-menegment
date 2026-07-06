import { firestore } from './firebase';

// Menu related services
export const menuService = {
  // Get all menu items
  getAllDishes: async () => {
    try {
      const snapshot = await firestore.collection('menu').get();
      return snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
    } catch (error) {
      console.error('Error fetching dishes:', error);
      throw error;
    }
  },
  
  // Get a specific dish by ID
  getDishById: async (id) => {
    try {
      const doc = await firestore.collection('menu').doc(id).get();
      if (!doc.exists) {
        throw new Error('Dish not found');
      }
      return {
        id: doc.id,
        ...doc.data()
      };
    } catch (error) {
      console.error(`Error fetching dish with id ${id}:`, error);
      throw error;
    }
  },
  
  // Add a new dish
  addDish: async (dishData) => {
    try {
      const docRef = await firestore.collection('menu').add(dishData);
      return {
        id: docRef.id,
        ...dishData
      };
    } catch (error) {
      console.error('Error adding dish:', error);
      throw error;
    }
  },
  
  // Update an existing dish
  updateDish: async (id, dishData) => {
    try {
      await firestore.collection('menu').doc(id).update(dishData);
      return {
        id,
        ...dishData
      };
    } catch (error) {
      console.error(`Error updating dish with id ${id}:`, error);
      throw error;
    }
  },
  
  // Delete a dish
  deleteDish: async (id) => {
    try {
      await firestore.collection('menu').doc(id).delete();
      return id;
    } catch (error) {
      console.error(`Error deleting dish with id ${id}:`, error);
      throw error;
    }
  }
};

export default menuService;