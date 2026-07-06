import { useState, useEffect } from 'react';
import { firestore } from '../services/firebase';

/**
 * Custom hook for Firestore operations
 * @param {string} collection - The collection name to operate on
 * @returns {Object} Firestore operations and state
 */
export const useFirestore = (collection) => {
  const [documents, setDocuments] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(null);

  // Reset success message after 3 seconds
  useEffect(() => {
    let timer;
    if (success) {
      timer = setTimeout(() => {
        setSuccess(null);
      }, 3000);
    }
    return () => clearTimeout(timer);
  }, [success]);

  // Get all documents from a collection
  const getDocuments = async (queryConstraints = []) => {
    setLoading(true);
    setError(null);
    
    try {
      console.log(`Fetching documents from ${collection} collection...`);
      
      // In a real implementation, we would use queryConstraints with Firestore
      // For now, we simulate the data retrieval
      const snapshot = await firestore.collection(collection).get();
      
      const results = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      
      setDocuments(results);
      setLoading(false);
      return results;
    } catch (err) {
      console.error(`Error fetching ${collection} documents:`, err);
      setError(`Failed to fetch ${collection}: ${err.message}`);
      setLoading(false);
      return [];
    }
  };

  // Get a single document by ID
  const getDocument = async (id) => {
    setLoading(true);
    setError(null);
    
    try {
      console.log(`Fetching document ${id} from ${collection}...`);
      
      const doc = await firestore.collection(collection).doc(id).get();
      
      if (!doc.exists) {
        setError(`Document not found in ${collection}`);
        setLoading(false);
        return null;
      }
      
      setLoading(false);
      return {
        id: doc.id,
        ...doc.data()
      };
    } catch (err) {
      console.error(`Error fetching ${collection} document ${id}:`, err);
      setError(`Failed to fetch document: ${err.message}`);
      setLoading(false);
      return null;
    }
  };

  // Add a document to a collection
  const addDocument = async (data) => {
    setLoading(true);
    setError(null);
    
    try {
      console.log(`Adding document to ${collection}...`);
      
      const docRef = await firestore.collection(collection).add({
        ...data,
        createdAt: new Date().toISOString()
      });
      
      setSuccess(`Successfully added to ${collection}`);
      setLoading(false);
      return {
        id: docRef.id,
        ...data
      };
    } catch (err) {
      console.error(`Error adding document to ${collection}:`, err);
      setError(`Failed to add document: ${err.message}`);
      setLoading(false);
      return null;
    }
  };

  // Update a document
  const updateDocument = async (id, data) => {
    setLoading(true);
    setError(null);
    
    try {
      console.log(`Updating document ${id} in ${collection}...`);
      
      await firestore.collection(collection).doc(id).update({
        ...data,
        updatedAt: new Date().toISOString()
      });
      
      setSuccess(`Successfully updated document in ${collection}`);
      setLoading(false);
      return {
        id,
        ...data
      };
    } catch (err) {
      console.error(`Error updating ${collection} document ${id}:`, err);
      setError(`Failed to update document: ${err.message}`);
      setLoading(false);
      return null;
    }
  };

  // Delete a document
  const deleteDocument = async (id) => {
    setLoading(true);
    setError(null);
    
    try {
      console.log(`Deleting document ${id} from ${collection}...`);
      
      await firestore.collection(collection).doc(id).delete();
      
      setSuccess(`Successfully deleted from ${collection}`);
      setLoading(false);
      
      // Update documents state by filtering out the deleted document
      setDocuments(prevDocs => prevDocs.filter(doc => doc.id !== id));
      
      return id;
    } catch (err) {
      console.error(`Error deleting ${collection} document ${id}:`, err);
      setError(`Failed to delete document: ${err.message}`);
      setLoading(false);
      return null;
    }
  };

  return {
    documents,
    error,
    loading,
    success,
    getDocuments,
    getDocument,
    addDocument,
    updateDocument,
    deleteDocument
  };
};

export default useFirestore;