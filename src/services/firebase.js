// Mock Firebase implementation
// In a real application, you would initialize Firebase here

// Mock Firebase auth object
export const auth = {
  // Mock methods for authentication
  currentUser: null,
  onAuthStateChanged: (callback) => {
    // Return an unsubscribe function
    return () => {};
  },
  signInWithEmailAndPassword: (email, password) => {
    return Promise.resolve({ user: { email, uid: 'mock-uid' } });
  },
  createUserWithEmailAndPassword: (email, password) => {
    return Promise.resolve({ user: { email, uid: 'mock-uid' } });
  },
  signOut: () => {
    return Promise.resolve();
  }
};

// Mock Firestore
export const firestore = {
  // Mock methods for Firestore database
  collection: (collectionName) => {
    return {
      doc: (id) => {
        return {
          get: () => Promise.resolve({
            exists: true,
            data: () => ({ id, name: 'Mock Data' }),
            id
          }),
          set: (data) => Promise.resolve(data),
          update: (data) => Promise.resolve(data),
          delete: () => Promise.resolve()
        };
      },
      add: (data) => Promise.resolve({ id: 'mock-doc-id', ...data }),
      where: () => ({
        get: () => Promise.resolve({
          docs: [
            {
              id: 'mock-doc-1',
              data: () => ({ name: 'Mock Item 1', price: 10 }),
              exists: true
            },
            {
              id: 'mock-doc-2',
              data: () => ({ name: 'Mock Item 2', price: 20 }),
              exists: true
            }
          ]
        })
      })
    };
  }
};

// Mock Storage
export const storage = {
  // Mock methods for Firebase storage
  ref: (path) => {
    return {
      put: (file) => {
        return {
          on: (event, progressCallback, errorCallback, completeCallback) => {
            // Simulate upload completion
            setTimeout(() => {
              completeCallback();
            }, 1000);
          },
          then: (callback) => {
            return {
              catch: () => {}
            };
          }
        };
      },
      getDownloadURL: () => Promise.resolve('https://via.placeholder.com/150')
    };
  }
};

// Default export for convenience
export default {
  auth,
  firestore,
  storage
};