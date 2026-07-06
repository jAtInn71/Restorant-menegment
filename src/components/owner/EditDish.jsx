import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useFirestore } from '../../hooks/useFirestore';
import Header from '../common/Header';
import Sidebar from '../common/Sidebar';
import LoadingSpinner from '../common/LoadingSpinner';

const EditDish = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState([]);
  const [formData, setFormData] = useState({
    name: '',
    price: '',
    description: '',
    category: '',
    available: true,
    preparationTime: '',
    ingredients: '',
    nutritionalInfo: {
      calories: '',
      protein: '',
      carbs: '',
      fat: ''
    },
    isVegetarian: false,
    isVegan: false,
    isGlutenFree: false,
    spiceLevel: '1'
  });
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [currentImageUrl, setCurrentImageUrl] = useState('');
  const [errors, setErrors] = useState({});
  const [isImageChanged, setIsImageChanged] = useState(false);
  
  const { getDish, updateDish, getCategories } = useFirestore();
  
  // Fetch dish data and categories
  useEffect(() => {
    const fetchData = async () => {
      try {
        // Fetch categories
        const fetchedCategories = await getCategories();
        setCategories(fetchedCategories);
        
        // Fetch dish data
        const dishData = await getDish(id);
        
        if (!dishData) {
          // Dish not found
          navigate('/owner/menu');
          return;
        }
        
        // Format ingredients as comma-separated string
        const ingredientsStr = dishData.ingredients ? dishData.ingredients.join(', ') : '';
        
        // Set form data
        setFormData({
          name: dishData.name || '',
          price: dishData.price?.toString() || '',
          description: dishData.description || '',
          category: dishData.category || '',
          available: dishData.available !== undefined ? dishData.available : true,
          preparationTime: dishData.preparationTime?.toString() || '',
          ingredients: ingredientsStr,
          nutritionalInfo: {
            calories: dishData.nutritionalInfo?.calories?.toString() || '',
            protein: dishData.nutritionalInfo?.protein?.toString() || '',
            carbs: dishData.nutritionalInfo?.carbs?.toString() || '',
            fat: dishData.nutritionalInfo?.fat?.toString() || ''
          },
          isVegetarian: dishData.isVegetarian || false,
          isVegan: dishData.isVegan || false,
          isGlutenFree: dishData.isGlutenFree || false,
          spiceLevel: dishData.spiceLevel?.toString() || '1'
        });
        
        // Set image URL if available
        if (dishData.imageUrl) {
          setCurrentImageUrl(dishData.imageUrl);
          setImagePreview(dishData.imageUrl);
        }
        
        setLoading(false);
      } catch (error) {
        console.error('Error fetching dish data:', error);
        setLoading(false);
        setErrors(prev => ({ ...prev, fetch: 'Failed to load dish data. Please try again.' }));
      }
    };
    
    fetchData();
  }, [id, getDish, getCategories, navigate]);
  
  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    
    if (name.includes('.')) {
      const [parent, child] = name.split('.');
      setFormData(prev => ({
        ...prev,
        [parent]: {
          ...prev[parent],
          [child]: type === 'number' ? parseFloat(value) || '' : value
        }
      }));
    } else if (type === 'checkbox') {
      setFormData(prev => ({ ...prev, [name]: checked }));
    } else if (name === 'price' || name === 'preparationTime') {
      const numValue = value === '' ? '' : parseFloat(value);
      setFormData(prev => ({ ...prev, [name]: numValue }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
    
    // Clear error when field is edited
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: null }));
    }
  };
  
  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setImageFile(file);
      setIsImageChanged(true);
      
      // Create image preview
      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreview(reader.result);
      };
      reader.readAsDataURL(file);
      
      if (errors.image) {
        setErrors(prev => ({ ...prev, image: null }));
      }
    }
  };
  
  const validateForm = () => {
    const newErrors = {};
    
    if (!formData.name.trim()) {
      newErrors.name = 'Dish name is required';
    }
    
    if (!formData.price) {
      newErrors.price = 'Price is required';
    } else if (isNaN(formData.price) || formData.price <= 0) {
      newErrors.price = 'Price must be a positive number';
    }
    
    if (!formData.description.trim()) {
      newErrors.description = 'Description is required';
    }
    
    if (!formData.category) {
      newErrors.category = 'Category is required';
    }
    
    if (formData.preparationTime && (isNaN(formData.preparationTime) || formData.preparationTime <= 0)) {
      newErrors.preparationTime = 'Preparation time must be a positive number';
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };
  
  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!validateForm()) {
      return;
    }
    
    setLoading(true);
    
    try {
      // Convert ingredients string to array
      const ingredients = formData.ingredients
        ? formData.ingredients.split(',').map(item => item.trim())
        : [];
      
      // Filter out empty nutritional values
      const nutritionalInfo = {};
      for (const [key, value] of Object.entries(formData.nutritionalInfo)) {
        if (value) {
          nutritionalInfo[key] = parseFloat(value);
        }
      }
      
      const dishData = {
        ...formData,
        price: parseFloat(formData.price),
        preparationTime: formData.preparationTime ? parseFloat(formData.preparationTime) : null,
        ingredients,
        nutritionalInfo,
        updatedAt: new Date()
      };
      
      await updateDish(id, dishData, isImageChanged ? imageFile : null);
      navigate('/owner/menu');
    } catch (error) {
      console.error('Error updating dish:', error);
      setErrors(prev => ({ ...prev, submit: 'Failed to update dish. Please try again.' }));
      setLoading(false);
    }
  };
  
  if (loading && Object.keys(errors).length === 0) {
    return (
      <div className="flex h-screen bg-gray-100">
        <Sidebar userRole="owner" />
        
        <div className="flex-1 flex flex-col overflow-hidden ml-64">
          <Header userRole="owner" />
          
          <main className="flex-1 overflow-y-auto p-5">
            <div className="flex justify-center items-center h-full">
              <LoadingSpinner size="lg" />
            </div>
          </main>
        </div>
      </div>
    );
  }
  
  return (
    <div className="flex h-screen bg-gray-100">
      <Sidebar userRole="owner" />
      
      <div className="flex-1 flex flex-col overflow-hidden ml-64">
        <Header userRole="owner" />
        
        <main className="flex-1 overflow-y-auto p-5">
          <div className="max-w-4xl mx-auto">
            <div className="flex items-center justify-between mb-6">
              <h1 className="text-3xl font-bold text-gray-800">Edit Dish</h1>
              
              <button
                type="button"
                onClick={() => navigate('/owner/menu')}
                className="inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
            
            {errors.fetch ? (
              <div className="bg-white shadow-md rounded-lg p-6 text-center">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 mx-auto text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <h2 className="mt-4 text-xl font-semibold text-gray-700">Error Loading Dish</h2>
                <p className="mt-2 text-gray-500">{errors.fetch}</p>
                <button
                  onClick={() => navigate('/owner/menu')}
                  className="mt-6 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
                >
                  Back to Menu
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="bg-white shadow-md rounded-lg p-6">
                {errors.submit && (
                  <div className="mb-4 p-4 bg-red-50 text-red-600 border border-red-200 rounded-md">
                    {errors.submit}
                  </div>
                )}
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Basic Information */}
                  <div>
                    <h2 className="text-xl font-semibold mb-4 border-b pb-2">Basic Information</h2>
                    
                    <div className="mb-4">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Dish Name *
                      </label>
                      <input
                        type="text"
                        name="name"
                        value={formData.name}
                        onChange={handleChange}
                        className={`w-full px-3 py-2 border rounded-md focus:outline-none focus:ring-1 ${
                          errors.name ? 'border-red-300 focus:ring-red-500' : 'border-gray-300 focus:ring-blue-500'
                        }`}
                      />
                      {errors.name && <p className="mt-1 text-sm text-red-600">{errors.name}</p>}
                    </div>
                    
                    <div className="mb-4">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Price (USD) *
                      </label>
                      <input
                        type="number"
                        name="price"
                        value={formData.price}
                        onChange={handleChange}
                        min="0"
                        step="0.01"
                        className={`w-full px-3 py-2 border rounded-md focus:outline-none focus:ring-1 ${
                          errors.price ? 'border-red-300 focus:ring-red-500' : 'border-gray-300 focus:ring-blue-500'
                        }`}
                      />
                      {errors.price && <p className="mt-1 text-sm text-red-600">{errors.price}</p>}
                    </div>
                    
                    <div className="mb-4">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Description *
                      </label>
                      <textarea
                        name="description"
                        value={formData.description}
                        onChange={handleChange}
                        rows={3}
                        className={`w-full px-3 py-2 border rounded-md focus:outline-none focus:ring-1 ${
                          errors.description ? 'border-red-300 focus:ring-red-500' : 'border-gray-300 focus:ring-blue-500'
                        }`}
                      />
                      {errors.description && <p className="mt-1 text-sm text-red-600">{errors.description}</p>}
                    </div>
                    
                    <div className="mb-4">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Category *
                      </label>
                      <select
                        name="category"
                        value={formData.category}
                        onChange={handleChange}
                        className={`w-full px-3 py-2 border rounded-md focus:outline-none focus:ring-1 ${
                          errors.category ? 'border-red-300 focus:ring-red-500' : 'border-gray-300 focus:ring-blue-500'
                        }`}
                      >
                        {categories.map((category) => (
                          <option key={category.id} value={category.id}>{category.name}</option>
                        ))}
                      </select>
                      {errors.category && <p className="mt-1 text-sm text-red-600">{errors.category}</p>}
                    </div>
                    
                    <div className="mb-4">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Preparation Time (minutes)
                      </label>
                      <input
                        type="number"
                        name="preparationTime"
                        value={formData.preparationTime}
                        onChange={handleChange}
                        min="0"
                        className={`w-full px-3 py-2 border rounded-md focus:outline-none focus:ring-1 ${
                          errors.preparationTime ? 'border-red-300 focus:ring-red-500' : 'border-gray-300 focus:ring-blue-500'
                        }`}
                      />
                      {errors.preparationTime && <p className="mt-1 text-sm text-red-600">{errors.preparationTime}</p>}
                    </div>
                    
                    <div className="mb-4">
                      <label className="flex items-center">
                        <input
                          type="checkbox"
                          name="available"
                          checked={formData.available}
                          onChange={handleChange}
                          className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
                        />
                        <span className="ml-2 text-sm text-gray-700">Available for ordering</span>
                      </label>
                    </div>
                  </div>
                  
                  {/* Additional Information */}
                  <div>
                    <h2 className="text-xl font-semibold mb-4 border-b pb-2">Additional Information</h2>
                    
                    <div className="mb-4">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Dish Image {!currentImageUrl && <span className="text-red-500">*</span>}
                      </label>
                      <div 
                        onClick={() => fileInputRef.current.click()} 
                        className="border-2 border-dashed rounded-md p-4 text-center cursor-pointer hover:bg-gray-50 border-gray-300"
                      >
                        {imagePreview ? (
                          <div className="relative">
                            <img src={imagePreview} alt="Preview" className="mx-auto h-48 object-contain" />
                            <button 
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setImagePreview('');
                                setImageFile(null);
                                setIsImageChanged(true);
                                fileInputRef.current.value = null;
                              }}
                              className="absolute top-2 right-2 bg-white rounded-full p-1 shadow-md"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-red-500" viewBox="0 0 20 20" fill="currentColor">
                                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                              </svg>
                            </button>
                          </div>
                        ) : (
                          <div>
                            <svg xmlns="http://www.w3.org/2000/svg" className="mx-auto h-12 w-12 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                            <p className="mt-2 text-sm text-gray-500">Click to upload an image</p>
                            <p className="text-xs text-gray-400">PNG, JPG, GIF up to 5MB</p>
                          </div>
                        )}
                      </div>
                      <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleImageChange}
                        accept="image/*"
                        className="hidden"
                      />
                      <p className="mt-1 text-xs text-gray-500">Leave as is to keep current image, or upload a new one to replace.</p>
                    </div>
                    
                    <div className="mb-4">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Ingredients (comma separated)
                      </label>
                      <textarea
                        name="ingredients"
                        value={formData.ingredients}
                        onChange={handleChange}
                        rows={3}
                        placeholder="e.g. Chicken, Garlic, Olive Oil, Salt, Pepper"
                        className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                    
                    <div className="mb-4">
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Dietary Information
                      </label>
                      <div className="space-y-2">
                        <label className="flex items-center">
                          <input
                            type="checkbox"
                            name="isVegetarian"
                            checked={formData.isVegetarian}
                            onChange={handleChange}
                            className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
                          />
                          <span className="ml-2 text-sm text-gray-700">Vegetarian</span>
                        </label>
                        <label className="flex items-center">
                          <input
                            type="checkbox"
                            name="isVegan"
                            checked={formData.isVegan}
                            onChange={handleChange}
                            className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
                          />
                          <span className="ml-2 text-sm text-gray-700">Vegan</span>
                        </label>
                        <label className="flex items-center">
                          <input
                            type="checkbox"
                            name="isGlutenFree"
                            checked={formData.isGlutenFree}
                            onChange={handleChange}
                            className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
                          />
                          <span className="ml-2 text-sm text-gray-700">Gluten Free</span>
                        </label>
                      </div>
                    </div>
                    
                    <div className="mb-4">
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Spice Level
                      </label>
                      <select
                        name="spiceLevel"
                        value={formData.spiceLevel}
                        onChange={handleChange}
                        className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
                      >
                        <option value="1">Not Spicy</option>
                        <option value="2">Mild</option>
                        <option value="3">Medium</option>
                        <option value="4">Spicy</option>
                        <option value="5">Very Spicy</option>
                      </select>
                    </div>
                  </div>
                </div>
                
                {/* Nutritional Information */}
                <div className="mt-6">
                  <h2 className="text-xl font-semibold mb-4 border-b pb-2">Nutritional Information (Optional)</h2>
                  
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Calories (kcal)
                      </label>
                      <input
                        type="number"
                        name="nutritionalInfo.calories"
                        value={formData.nutritionalInfo.calories}
                        onChange={handleChange}
                        min="0"
                        className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Protein (g)
                      </label>
                      <input
                        type="number"
                        name="nutritionalInfo.protein"
                        value={formData.nutritionalInfo.protein}
                        onChange={handleChange}
                        min="0"
                        step="0.1"
                        className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Carbohydrates (g)
                      </label>
                      <input
                        type="number"
                        name="nutritionalInfo.carbs"
                        value={formData.nutritionalInfo.carbs}
                        onChange={handleChange}
                        min="0"
                        step="0.1"
                        className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Fat (g)
                      </label>
                      <input
                        type="number"
                        name="nutritionalInfo.fat"
                        value={formData.nutritionalInfo.fat}
                        onChange={handleChange}
                        min="0"
                        step="0.1"
                        className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                </div>
                
                <div className="mt-8 text-right">
                  <button
                    type="submit"
                    disabled={loading}
                    className={`px-6 py-2 bg-blue-600 text-white rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                      loading ? 'opacity-70 cursor-not-allowed' : 'hover:bg-blue-700'
                    }`}
                  >
                    {loading ? (
                      <span className="flex items-center">
                        <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg>
                        Saving...
                      </span>
                    ) : 'Update Dish'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};

export default EditDish;