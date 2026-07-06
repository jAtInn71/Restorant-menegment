import { firestore, auth } from './firebase';

// User related services
export const userService = {
  // Create a new user profile
  createUserProfile: async (userData) => {
    try {
      const { uid, email } = auth.currentUser || userData;
      if (!uid) throw new Error('No user ID provided');
      
      const userProfile = {
        email,
        displayName: userData.displayName || email.split('@')[0],
        role: userData.role || 'customer',
        createdAt: new Date().toISOString(),
        ...userData
      };
      
      // Remove sensitive data
      delete userProfile.password;
      
      await firestore.collection('users').doc(uid).set(userProfile);
      
      return {
        uid,
        ...userProfile
      };
    } catch (error) {
      console.error('Error creating user profile:', error);
      throw error;
    }
  },
  
  // Get a user profile by ID
  getUserProfile: async (uid) => {
    try {
      const doc = await firestore.collection('users').doc(uid).get();
      if (!doc.exists) {
        throw new Error('User profile not found');
      }
      return {
        uid,
        ...doc.data()
      };
    } catch (error) {
      console.error(`Error fetching user profile for uid ${uid}:`, error);
      throw error;
    }
  },
  
  // Update a user profile
  updateUserProfile: async (uid, userData) => {
    try {
      // Remove sensitive data
      const { password, ...updateData } = userData;
      
      updateData.updatedAt = new Date().toISOString();
      
      await firestore.collection('users').doc(uid).update(updateData);
      
      return {
        uid,
        ...updateData
      };
    } catch (error) {
      console.error(`Error updating user profile for uid ${uid}:`, error);
      throw error;
    }
  },
  
  // Get all users (admin only)
  getAllUsers: async () => {
    try {
      const snapshot = await firestore.collection('users').get();
      return snapshot.docs.map(doc => ({
        uid: doc.id,
        ...doc.data()
      }));
    } catch (error) {
      console.error('Error fetching users:', error);
      throw error;
    }
  },
  
  // Get users by role
  getUsersByRole: async (role) => {
    try {
      const snapshot = await firestore.collection('users')
        .where('role', '==', role)
        .get();
      
      return snapshot.docs.map(doc => ({
        uid: doc.id,
        ...doc.data()
      }));
    } catch (error) {
      console.error(`Error fetching users with role ${role}:`, error);
      throw error;
    }
  },
  
  // Delete a user
  deleteUser: async (uid) => {
    try {
      await firestore.collection('users').doc(uid).delete();
      return uid;
    } catch (error) {
      console.error(`Error deleting user with uid ${uid}:`, error);
      throw error;
    }
  }
};

export default userService;