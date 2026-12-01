import { useEffect, useState } from 'react';
import axios from 'axios';
import { API_BASE } from '../config/api';
import './NutritionTracker.css';


function getMealLogTimestamp() {
  return new Date();
}

function getMealLogId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function getLocalDate() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function getPatientAuthConfig() {
  const token = localStorage.getItem('aura_medical_records_token');
  return { headers: token ? { Authorization: `Bearer ${token}` } : {} };
}

function NutritionTracker() {
  const [activeTab, setActiveTab] = useState('scanner');
  const [detectedItems, setDetectedItems] = useState([]);
  const [mealName, setMealName] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [uploadedImageUrl, setUploadedImageUrl] = useState('');
  const [uploadedImagePublicId, setUploadedImagePublicId] = useState('');
  const [uploadStatus, setUploadStatus] = useState('');
  const [scanLoading, setScanLoading] = useState(false);
  const [customMicronutrients, setCustomMicronutrients] = useState('');
  const [aiObservation, setAiObservation] = useState('');
  const [allergenWarning, setAllergenWarning] = useState('');
  const [liveAnalysisReady, setLiveAnalysisReady] = useState(false);
  const [mealLogs, setMealLogs] = useState([]);
  const [mealSaveLoading, setMealSaveLoading] = useState(false);
  const [mealType, setMealType] = useState('Lunch');
  const [mealDate, setMealDate] = useState(getLocalDate);
  const [mealLogView, setMealLogView] = useState('today');

  const [pantryItems, setPantryItems] = useState([]);
  const [newPantryItem, setNewPantryItem] = useState('');
  const [recipes, setRecipes] = useState([]);
  const [recipesLoading, setRecipesLoading] = useState(false);
  const [recipesError, setRecipesError] = useState('');

  const [groceryList, setGroceryList] = useState([]);
  const [newGroceryItem, setNewGroceryItem] = useState('');
  const hasPatientToken = Boolean(localStorage.getItem('aura_medical_records_token'));
  const [mealLogsLoading, setMealLogsLoading] = useState(hasPatientToken);
  const [mealLogsError, setMealLogsError] = useState(
    hasPatientToken ? '' : 'Sign in again to load and save meal records.'
  );

  useEffect(() => {
    const token = localStorage.getItem('aura_medical_records_token');
    if (!token) return undefined;

    let active = true;
    axios
      .get(`${API_BASE}/patients/profile/${encodeURIComponent(localStorage.getItem('healthcare_user') || '')}`, getPatientAuthConfig())
      .then((response) => {
        if (active) setMealLogs(response.data?.user?.mealLogs || []);
      })
      .catch((error) => {
        if (active) {
          setMealLogsError(
            error.response?.data?.error || 'Could not load saved meal records.'
          );
        }
      })
      .finally(() => {
        if (active) setMealLogsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!previewUrl) return undefined;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadStatus('Choose a valid image file.');
      return;
    }

    setUploadedFileName(file.name);
    setPreviewUrl(URL.createObjectURL(file));
    setUploadedImageUrl('');
    setUploadedImagePublicId('');
    setDetectedItems([]);
    setMealName('');
    setCustomMicronutrients('');
    setAiObservation('');
    setAllergenWarning('');
    setLiveAnalysisReady(false);
    setUploadStatus('Sending image to Gemini for live analysis…');
    setScanLoading(true);

    try {
      const formData = new FormData();
      formData.append('image', file);
      const response = await axios.post(
        `${API_BASE}/ai/scan-food`,
        formData,
        getPatientAuthConfig()
      );
      if (response.data?.source !== 'gemini-live' || !Array.isArray(response.data.items)) {
        throw new Error('Gemini did not return a valid live analysis. Please try again.');
      }

      const detectedMealName = response.data.mealName || '';
      setDetectedItems(response.data.items);
      setMealName(detectedMealName);
      setCustomMicronutrients(response.data.micronutrients || '');
      setAiObservation(response.data.aiObservation || '');
      setAllergenWarning(response.data.allergenWarning || '');
      setLiveAnalysisReady(true);
      setUploadStatus('Live Gemini analysis complete. Saving meal photo to Cloudinary…');

      try {
        const cloudForm = new FormData();
        cloudForm.append('image', file);
        cloudForm.append('uploadedBy', localStorage.getItem('healthcare_user') || 'Patient');
        cloudForm.append('mealName', detectedMealName || file.name);
        cloudForm.append(
          'detectedNutrition',
          JSON.stringify({
            totalKcal: response.data.totalKcal,
            items: response.data.items,
            micronutrients: response.data.micronutrients || '',
          })
        );
        const cloudRes = await axios.post(
          `${API_BASE}/images/upload`,
          cloudForm,
          getPatientAuthConfig()
        );
        const savedImage = cloudRes.data?.image;
        if (savedImage?.url) {
          setUploadedImageUrl(savedImage.url);
          setUploadedImagePublicId(savedImage.public_id || '');
        }
        setUploadStatus('Live Gemini analysis complete · Photo saved to Cloudinary.');
      } catch {
        setUploadStatus('Live Gemini analysis complete (nutrition estimates ready; cloud photo backup unavailable).');
      }
    } catch (error) {
      setDetectedItems([]);
      setLiveAnalysisReady(false);
      setUploadStatus(
        error.response?.data?.error || error.message || 'Live food analysis failed. Please try again.'
      );
    } finally {
      setScanLoading(false);
    }
  };

  const handleItemCorrection = (id, field, value) => {
    setDetectedItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (field === 'grams') {
          const gramsNum = Math.max(0, Number(value) || 0);
          const ratio = item.grams > 0 ? gramsNum / item.grams : 1;
          return {
            ...item,
            grams: gramsNum,
            kcal: Math.round(item.kcal * ratio),
            protein: Math.round(item.protein * ratio),
            carbs: Math.round(item.carbs * ratio),
            fat: Math.round(item.fat * ratio),
          };
        }
        return { ...item, [field]: value };
      })
    );
  };

  const totals = detectedItems.reduce(
    (acc, item) => ({
      kcal: acc.kcal + Number(item.kcal || 0),
      protein: acc.protein + Number(item.protein || 0),
      carbs: acc.carbs + Number(item.carbs || 0),
      fat: acc.fat + Number(item.fat || 0),
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  );

  const visibleMealLogs = mealLogs.filter((log) => {
    if (mealLogView === 'all') return !log.archived;
    if (mealLogView === 'archived') return Boolean(log.archived);
    return log.date === getLocalDate() && !log.archived;
  });

  const saveMealLogs = async (nextLogs, successMessage) => {
    setMealSaveLoading(true);
    setMealLogsError('');
    try {
      const response = await axios.put(
        `${API_BASE}/patients/profile/${encodeURIComponent(localStorage.getItem('healthcare_user') || '')}`,
        { mealLogs: nextLogs },
        getPatientAuthConfig()
      );
      setMealLogs(response.data?.user?.mealLogs || nextLogs);
      setUploadStatus(successMessage);
    } catch (error) {
      setMealLogsError(error.response?.data?.error || 'Could not save your meal. Please try again.');
    } finally {
      setMealSaveLoading(false);
    }
  };

  const handleLogMeal = async () => {
    if (!liveAnalysisReady || !detectedItems.length) return;
    const now = getMealLogTimestamp();
    const entry = {
      id: getMealLogId(),
      title: mealName.trim() || `${mealType} meal`,
      mealType,
      kcal: Math.round(totals.kcal),
      time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      date: mealDate,
      archived: false,
      items: detectedItems.map(({ name, grams, kcal }) => ({ name, grams, kcal })),
      micronutrients: customMicronutrients,
      imageUrl: uploadedImageUrl,
      imagePublicId: uploadedImagePublicId,
    };
    const nextLogs = [entry, ...mealLogs].slice(0, 200);
    await saveMealLogs(nextLogs, 'Meal saved. Today\'s calories are updated on your dashboard.');
  };

  const handleArchiveMeal = async (id) => {
    const nextLogs = mealLogs.map((log) =>
      log.id === id ? { ...log, archived: !log.archived } : log
    );
    await saveMealLogs(nextLogs, 'Meal record updated.');
  };

  const handleGenerateRecipes = async () => {
    setRecipesLoading(true);
    setRecipesError('');
    setRecipes([]);
    try {
      const response = await axios.post(
        `${API_BASE}/ai/recipes`,
        { pantryItems: pantryItems.map((item) => item.name) },
        getPatientAuthConfig()
      );
      if (!Array.isArray(response.data?.recipes) || response.data.recipes.length !== 3) {
        throw new Error('Live AI returned an invalid recipe response.');
      }
      setRecipes(response.data.recipes);
    } catch (error) {
      setRecipesError(
        error.response?.data?.error || error.message || 'Live recipe generation failed. Please try again.'
      );
    } finally {
      setRecipesLoading(false);
    }
  };

  const handleAddPantry = (e) => {
    e.preventDefault();
    if (!newPantryItem.trim()) return;
    setPantryItems((prev) => [
      ...prev,
      { id: Date.now(), name: newPantryItem.trim(), expiry: 'Added today' },
    ]);
    setNewPantryItem('');
  };

  const handleAddGrocery = (e) => {
    e.preventDefault();
    if (!newGroceryItem.trim()) return;
    setGroceryList((prev) => [
      ...prev,
      { id: Date.now(), name: newGroceryItem.trim(), checked: false },
    ]);
    setNewGroceryItem('');
  };

  return (
    <div className="nutri-container">
      <div className="nutri-header">
        <div>
          <h1>AI Nutrition, Meal Planner &amp; Smart Pantry</h1>
          <p>
            Upload meal photos for AI food recognition, correct portions inline, and
            manage recipes, substitutions, and pantry waste reduction.
          </p>
        </div>

        <div className="nutri-tabs">
          <button
            type="button"
            className={`nutri-tab ${activeTab === 'scanner' ? 'active' : ''}`}
            onClick={() => setActiveTab('scanner')}
          >
            📸 AI Food Scanner
          </button>
          <button
            type="button"
            className={`nutri-tab ${activeTab === 'recipes' ? 'active' : ''}`}
            onClick={() => setActiveTab('recipes')}
          >
            🍲 Recipes &amp; Substitutions
          </button>
          <button
            type="button"
            className={`nutri-tab ${activeTab === 'pantry' ? 'active' : ''}`}
            onClick={() => setActiveTab('pantry')}
          >
            🛒 Pantry &amp; Grocery List
          </button>
        </div>
      </div>

      {activeTab === 'scanner' && (
        <div className="nutri-grid">
          <section className="nutri-card">
            <h2>AI-Assisted Food Recognition &amp; Portion Correction</h2>
            <p className="nutri-sub">
              Upload a photo for a live Gemini analysis. Nutrition values are estimates;
              review and correct the detected foods and portions before saving.
            </p>

            <div className="nutri-upload-box">
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                aria-label="Upload meal photograph"
                disabled={scanLoading}
              />
              {previewUrl && (
                <div className="nutri-preview-wrap">
                  <img
                    src={previewUrl}
                    alt="Meal preview"
                    className="nutri-preview-img"
                  />
                  {uploadStatus && (
                    <span className={`nutri-cloudinary-badge ${liveAnalysisReady ? '' : 'warning'}`}>
                      {uploadStatus}
                    </span>
                  )}
                </div>
              )}
              <p className="nutri-sub">
                The uploaded food image is analyzed live by Google Gemini and backed up securely to Cloudinary.
              </p>
            </div>

            {liveAnalysisReady && (
              <div className="nutri-meal-details">
                <label>
                  Meal name
                  <input
                    type="text"
                    className="nutri-inline-input"
                    value={mealName}
                    placeholder="e.g., Chicken salad"
                    onChange={(event) => setMealName(event.target.value)}
                  />
                </label>
                <label>
                  Meal type
                  <select value={mealType} onChange={(event) => setMealType(event.target.value)}>
                    <option>Breakfast</option>
                    <option>Lunch</option>
                    <option>Dinner</option>
                    <option>Snack</option>
                  </select>
                </label>
                <label>
                  Date
                  <input
                    type="date"
                    value={mealDate}
                    max={getLocalDate()}
                    onChange={(event) => setMealDate(event.target.value)}
                  />
                </label>
              </div>
            )}
            <div className="nutri-detected-list">
              {detectedItems.map((item) => (
                <div key={item.id} className="nutri-detected-row">
                  <input
                    type="text"
                    className="nutri-inline-input"
                    value={item.name}
                    onChange={(e) =>
                      handleItemCorrection(item.id, 'name', e.target.value)
                    }
                    aria-label="Correct food item name"
                  />
                  <input
                    type="number"
                    className="nutri-inline-input"
                    value={item.grams}
                    onChange={(e) =>
                      handleItemCorrection(item.id, 'grams', e.target.value)
                    }
                    aria-label="Correct portion size in grams"
                  />
                  <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f766e' }}>
                    {item.grams}g • {item.kcal} kcal
                  </span>
                </div>
              ))}
            </div>

            {liveAnalysisReady && (
              <>
                <div className="nutri-macro-badges">
                  <div className="nutri-macro-box">
                    <strong>{Math.round(totals.kcal)}</strong>
                    <span>Estimated calories</span>
                  </div>
                  <div className="nutri-macro-box">
                    <strong>{totals.protein}g</strong>
                    <span>Protein</span>
                  </div>
                  <div className="nutri-macro-box">
                    <strong>{totals.carbs}g</strong>
                    <span>Carbs</span>
                  </div>
                  <div className="nutri-macro-box">
                    <strong>{totals.fat}g</strong>
                    <span>Fats</span>
                  </div>
                </div>

                <p className="nutri-sub">
                  <strong>Estimated Micronutrients:</strong>{' '}
                  {customMicronutrients || 'Not returned by live analysis.'}
                </p>
                {allergenWarning && (
                  <p className="nutri-sub" role="status">
                    <strong>Potential allergen notice:</strong> {allergenWarning}
                  </p>
                )}
              </>
            )}

            {aiObservation && (
              <p
                className="nutri-sub"
                style={{
                  background: '#f0fdfa',
                  border: '1px solid #ccfbf1',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  color: '#0f766e',
                  fontWeight: 600,
                }}
              >
                Live Gemini insight: {aiObservation}
              </p>
            )}

            {mealLogsError && <p className="nutri-sub" role="alert">{mealLogsError}</p>}
            <button
              type="button"
              className="nutri-primary-btn"
              onClick={handleLogMeal}
              disabled={!liveAnalysisReady || mealSaveLoading}
            >
              {mealSaveLoading ? 'Saving…' : 'Save live analysis to meal records'}
            </button>
          </section>

          <section className="nutri-card">
            <h2>Saved Meal Records</h2>
            <p className="nutri-sub">
              Name each meal, save its type and date, and archive older records when you are done with them.
            </p>
            <div className="nutri-meal-filters" role="group" aria-label="Meal record filter">
              <button type="button" className={mealLogView === 'today' ? 'active' : ''} onClick={() => setMealLogView('today')}>
                Today&apos;s meals
              </button>
              <button type="button" className={mealLogView === 'all' ? 'active' : ''} onClick={() => setMealLogView('all')}>
                Show all logged meals
              </button>
              <button type="button" className={mealLogView === 'archived' ? 'active' : ''} onClick={() => setMealLogView('archived')}>
                Archived
              </button>
            </div>
            {mealLogsLoading ? (
              <div className="nutri-empty-log">Loading saved meal records…</div>
            ) : visibleMealLogs.length === 0 ? (
              <div className="nutri-empty-log">
                No saved meals yet. Analyze a food photo and save the live results to begin.
              </div>
            ) : (
              visibleMealLogs.map((log) => (
                <div key={log.id} className="nutri-list-item">
                  <div>
                    <div>
                      <strong>{log.mealType || 'Meal'}: {log.title}</strong>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        {log.date ? `${log.date} · ` : ''}Logged at {log.time}
                      </div>
                      {Array.isArray(log.items) && (
                        <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                          {log.items.map((item) => `${item.name} (${item.grams}g)`).join(', ')}
                        </div>
                      )}
                    </div>
                  </div>
                  <span style={{ fontWeight: 700, color: 'var(--accent-warm)' }}>
                    {log.kcal} kcal
                  </span>
                  <button
                    type="button"
                    className="nutri-chip-btn"
                    onClick={() => handleArchiveMeal(log.id)}
                    disabled={mealSaveLoading}
                  >
                    {log.archived ? 'Restore' : 'Archive'}
                  </button>
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {activeTab === 'recipes' && (
        <section className="nutri-card">
          <h2>Live AI Recipes &amp; Ingredient Substitutions</h2>
          <p className="nutri-sub">
            Gemini generates recipes using your saved dietary preferences, allergy information,
            and pantry items. Recommendations are estimates, not medical advice.
          </p>
          <button
            type="button"
            className="nutri-primary-btn"
            onClick={handleGenerateRecipes}
            disabled={recipesLoading}
          >
            {recipesLoading ? 'Generating live recipes…' : 'Generate recipes with Gemini'}
          </button>
          {recipesError && <p className="nutri-sub" role="alert">{recipesError}</p>}
          {recipes.map((recipe, index) => (
            <div key={`${index}-${recipe.title}`} className="nutri-recipe-card">
              <h3>
                {recipe.title} ({recipe.kcal} kcal • {recipe.prep})
              </h3>
              <p style={{ margin: '4px 0', fontSize: '13.5px', color: '#334155' }}>
                <strong>Ingredients:</strong> {recipe.ingredients}
              </p>
              <span className="nutri-sub-tag">🔄 {recipe.substitution}</span>
            </div>
          ))}
          {!recipesLoading && recipes.length === 0 && !recipesError && (
            <p className="nutri-empty-log">No generated recipes yet. Request live suggestions when you’re ready.</p>
          )}
        </section>
      )}

      {activeTab === 'pantry' && (
        <div className="nutri-grid">
          <section className="nutri-card">
            <h2>Pantry Inventory (Food Waste Reduction)</h2>
            <p className="nutri-sub">
              Track items on hand so AURA prioritizes ingredients nearing expiry.
            </p>
            <form className="nutri-add-row" onSubmit={handleAddPantry}>
              <input
                type="text"
                className="nutri-inline-input"
                placeholder="Add pantry item (e.g., Brown Rice 1kg)"
                value={newPantryItem}
                onChange={(e) => setNewPantryItem(e.target.value)}
              />
              <button type="submit" className="nutri-primary-btn">
                Add
              </button>
            </form>
            {pantryItems.length === 0 ? (
              <div className="nutri-empty-log">
                Your pantry is currently empty. Add staple ingredients you have at
                home to enable smart recipe suggestions and expiry alerts.
              </div>
            ) : (
              pantryItems.map((item) => (
                <div key={item.id} className="nutri-list-item">
                  <span>
                    <strong>{item.name}</strong> — {item.expiry}
                  </span>
                  <button
                    type="button"
                    className="nutri-chip-btn"
                    onClick={() =>
                      setPantryItems((prev) => prev.filter((p) => p.id !== item.id))
                    }
                  >
                    Used ✓
                  </button>
                </div>
              ))
            )}
          </section>

          <section className="nutri-card">
            <h2>Smart Grocery List</h2>
            <p className="nutri-sub">
              Auto-synced from your weekly meal plans and missing ingredients.
            </p>
            <form className="nutri-add-row" onSubmit={handleAddGrocery}>
              <input
                type="text"
                className="nutri-inline-input"
                placeholder="Add grocery item..."
                value={newGroceryItem}
                onChange={(e) => setNewGroceryItem(e.target.value)}
              />
              <button type="submit" className="nutri-primary-btn">
                Add
              </button>
            </form>
            {groceryList.length === 0 ? (
              <div className="nutri-empty-log">
                Your shopping list is clear. Add items needed for upcoming meals.
              </div>
            ) : (
              groceryList.map((item) => (
                <div key={item.id} className="nutri-list-item">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={() =>
                        setGroceryList((prev) =>
                          prev.map((g) =>
                            g.id === item.id ? { ...g, checked: !g.checked } : g
                          )
                        )
                      }
                    />
                    <span
                      style={{
                        textDecoration: item.checked ? 'line-through' : 'none',
                        color: item.checked ? 'var(--text-muted)' : 'var(--text-primary)',
                      }}
                    >
                      {item.name}
                    </span>
                  </label>
                </div>
              ))
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export default NutritionTracker;
