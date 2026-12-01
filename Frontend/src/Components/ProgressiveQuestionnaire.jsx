import { useEffect, useState } from 'react';
import axios from 'axios';
import { API_BASE } from '../config/api';
import './ProgressiveQuestionnaire.css';


function getPatientAuthConfig() {
  const token = localStorage.getItem('aura_medical_records_token');
  return { headers: token ? { Authorization: `Bearer ${token}` } : {} };
}

const QUESTIONNAIRE_MODULES = [
  {
    id: 'general',
    title: '1. Core & Life Stage',
    description:
      'Basic demographic and life-stage details used across AURA modules.',
    fields: [
      {
        name: 'ageGroup',
        label: 'Age Range',
        type: 'select',
        options: ['18-24', '25-34', '35-44', '45-54', '55+'],
      },
      {
        name: 'gender',
        label: 'Gender Identity',
        type: 'select',
        options: ['Female', 'Male', 'Non-binary', 'Prefer not to say'],
      },
      {
        name: 'lifeStage',
        label: 'Current Life Stage',
        type: 'select',
        options: [
          'Student / Early Career',
          'Active Professional',
          'Pregnancy / Postpartum',
          'Perimenopause / Menopause',
          'Healthy Aging',
        ],
      },
      {
        name: 'primaryGoal',
        label: 'Primary Wellness Goal',
        type: 'select',
        options: [
          'Balanced Energy & Longevity',
          'Weight & Metabolic Health',
          'Muscle & Strength Building',
          'Stress & Sleep Optimization',
          'Hormonal & Cycle Balance',
        ],
      },
    ],
  },
  {
    id: 'nutrition',
    title: '2. Meal Planning & Nutrition',
    description:
      'Dietary preferences, allergies, and calorie/macro goals for AI food tracking.',
    fields: [
      {
        name: 'dietaryPreference',
        label: 'Dietary Preference',
        type: 'select',
        options: [
          'Omnivore / Balanced',
          'Vegetarian',
          'Vegan',
          'Pescatarian',
          'Mediterranean',
          'High-Protein / Low-Carb',
        ],
      },
      {
        name: 'allergies',
        label: 'Food Allergies / Intolerances',
        type: 'text',
        placeholder: 'e.g., Peanuts, Lactose, Gluten (or None)',
      },
      {
        name: 'nutritionGoal',
        label: 'Nutrition Focus',
        type: 'select',
        options: [
          'Maintain Healthy Weight',
          'Calorie Deficit',
          'Lean Muscle Surplus',
          'Iron & Micronutrient Boost',
        ],
      },
      {
        name: 'cookingTime',
        label: 'Preferred Prep Time per Meal',
        type: 'select',
        options: ['Under 15 mins', '15-30 mins', '30-45 mins', 'Batch Meal Prep'],
      },
    ],
  },
  {
    id: 'fitness',
    title: '3. Fitness & Accessibility',
    description:
      'Exercise experience, available equipment, and accessibility requirements.',
    fields: [
      {
        name: 'fitnessLevel',
        label: 'Exercise Experience',
        type: 'select',
        options: ['Beginner', 'Intermediate', 'Advanced'],
      },
      {
        name: 'equipment',
        label: 'Available Equipment',
        type: 'select',
        options: [
          'No Equipment (Bodyweight)',
          'Dumbbells & Resistance Bands',
          'Full Commercial Gym',
          'Yoga Mat & Mobility Only',
        ],
      },
      {
        name: 'accessibilityNeeds',
        label: 'Accessibility / Mobility Considerations',
        type: 'select',
        options: [
          'None',
          'Low-Impact / Joint Friendly',
          'Seated / Wheelchair Accessible',
          'Post-Injury Rehab Pacing',
        ],
      },
      {
        name: 'workoutDays',
        label: 'Target Active Days per Week',
        type: 'select',
        options: ['2-3 days', '3-4 days', '5+ days', 'Daily gentle movement'],
      },
    ],
  },
  {
    id: 'lifestyle',
    title: '4. Sleep & Stress',
    description:
      'Sleep schedule, hydration habits, and mindfulness preferences.',
    fields: [
      {
        name: 'sleepTarget',
        label: 'Target Nightly Sleep',
        type: 'select',
        options: ['6-7 hours', '7-8 hours', '8-9 hours'],
      },
      {
        name: 'stressLevel',
        label: 'Typical Daily Stress Level',
        type: 'select',
        options: ['Low', 'Moderate', 'High'],
      },
      {
        name: 'workEnvironment',
        label: 'Daily Routine Style',
        type: 'select',
        options: ['Desk / Remote Work', 'On-Feet / Active Job', 'Shift Work'],
      },
    ],
  },
  {
    id: 'womensHealth',
    title: "5. Women's Health & Life-Stage (Optional)",
    description:
      "Personalized reproductive, hormonal, and life-stage care profile.",
    fields: [
      {
        name: 'enableWomensHealth',
        label: "Would you like to enable the Women's Health module in your workspace?",
        type: 'select',
        options: ['No, skip this module', 'Yes, personalize Women\'s Health for me'],
      },
      {
        name: 'womensHealthAge',
        label: 'Age Group',
        type: 'select',
        dependsOn: 'enableWomensHealth',
        options: ['Under 18', '18-24', '25-34', '35-44', '45-54', '55+'],
      },
      {
        name: 'womensHealthStage',
        label: 'Current Primary Life Stage / Focus',
        type: 'select',
        dependsOn: 'enableWomensHealth',
        options: [
          'Regular Cycling & Period Tracking',
          'Currently Pregnant',
          'Postpartum / Nursing',
          'Perimenopause / Menopause',
          'Trying to Conceive / Fertility',
          'Managing Gynecological / Hormonal Condition (PCOS/Endo/Thyroid)',
        ],
      },
      {
        name: 'cycleInfluencingFactors',
        label: 'Medications, Workout Intensity & Health Factors',
        type: 'text',
        dependsOn: 'enableWomensHealth',
        placeholder: 'e.g., Birth control, emergency contraceptive, high endurance training, high stress',
      },
    ],
  },
];

function ProgressiveQuestionnaire() {
  const [profile, setProfile] = useState(() => {
    try {
      const raw = localStorage.getItem('aura_master_questionnaire');
      return raw ? JSON.parse(raw) : { completedSections: {} };
    } catch {
      return { completedSections: {} };
    }
  });

  const [activeModuleId, setActiveModuleId] = useState('general');
  const [showMasterReview, setShowMasterReview] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    const username = localStorage.getItem('healthcare_user');
    if (!username) return undefined;
    let active = true;
    axios
      .get(`${API_BASE}/patients/profile/${encodeURIComponent(username)}`, getPatientAuthConfig())
      .then((res) => {
        if (!active) return;
        const remote = res.data?.user?.questionnaire;
        if (remote && typeof remote === 'object') {
          const normalized = {
            ...remote,
            completedSections: remote.completedSections || {},
          };
          setProfile(normalized);
          localStorage.setItem('aura_master_questionnaire', JSON.stringify(normalized));
          window.dispatchEvent(new Event('aura-profile-updated'));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const visibleModules = QUESTIONNAIRE_MODULES;

  const completedCount = visibleModules.filter(
    (m) => profile.completedSections?.[m.id]
  ).length;
  const activeModule =
    visibleModules.find((m) => m.id === activeModuleId) || visibleModules[0];

  const handleFieldChange = (name, value) => {
    setProfile((prev) => {
      const next = {
        ...prev,
        [name]: value,
      };
      if (name === 'gender' || name === 'enableWomensHealth') {
        localStorage.setItem('aura_master_questionnaire', JSON.stringify(next));
        window.dispatchEvent(new Event('aura-profile-updated'));
      }
      return next;
    });
    if (savedNotice) setSavedNotice('');
  };

  const syncToBackend = async (updatedQuestionnaire) => {
    const username = localStorage.getItem('healthcare_user');
    if (!username) return;
    try {
      await axios.put(`${API_BASE}/patients/profile/${username}`, {
        questionnaire: updatedQuestionnaire,
        gender: updatedQuestionnaire.gender,
      }, getPatientAuthConfig());
    } catch {
    }
  };

  const handleSaveSection = (e) => {
    e.preventDefault();
    const updated = {
      ...profile,
      completedSections: {
        ...(profile.completedSections || {}),
        [activeModule.id]: true,
      },
    };
    setProfile(updated);
    localStorage.setItem('aura_master_questionnaire', JSON.stringify(updated));
    window.dispatchEvent(new Event('aura-profile-updated'));
    syncToBackend(updated);
    setSavedNotice(
      `Saved "${activeModule.title}" to your central profile & Master Questionnaire!`
    );
  };

  const handleSaveMaster = (e) => {
    e.preventDefault();
    const nextCompleted = { ...(profile.completedSections || {}) };
    for (const mod of QUESTIONNAIRE_MODULES) {
      const hasAnswer = mod.fields
        .filter((field) => !field.dependsOn)
        .some((field) => String(profile[field.name] || '').trim().length > 0);
      if (hasAnswer) {
        nextCompleted[mod.id] = true;
      }
    }
    const updated = {
      ...profile,
      completedSections: nextCompleted,
    };
    setProfile(updated);
    localStorage.setItem('aura_master_questionnaire', JSON.stringify(updated));
    window.dispatchEvent(new Event('aura-profile-updated'));
    syncToBackend(updated);
    setSavedNotice('Master Questionnaire updated across all AURA modules!');
  };

  return (
    <div className="pq-container">
      <div className="pq-header-card">
        <div>
          <h1>Progressive Questionnaire System</h1>
          <p>
            Instead of a lengthy registration form, complete only the feature-specific
            mini-questionnaires you need. Answers automatically sync to your Central
            Master Questionnaire.
          </p>
        </div>

        {completedCount > 0 && (
          <button
            type="button"
            className={`pq-master-btn ${showMasterReview ? 'active' : ''}`}
            onClick={() => {
              setShowMasterReview((prev) => !prev);
              setSavedNotice('');
            }}
          >
            {showMasterReview
              ? '← Back to Mini-Questionnaires'
              : `Review & Update Master Questionnaire (${completedCount}/${visibleModules.length})`}
          </button>
        )}
      </div>

      {!showMasterReview ? (
        <>
          <div className="pq-modules-grid">
            {visibleModules.map((mod) => {
              const isDone = Boolean(profile.completedSections?.[mod.id]);
              return (
                <button
                  key={mod.id}
                  type="button"
                  className={`pq-module-tab ${
                    activeModuleId === mod.id ? 'active' : ''
                  }`}
                  onClick={() => {
                    setActiveModuleId(mod.id);
                    setSavedNotice('');
                  }}
                >
                  <div className="pq-module-tab-top">
                    <span>{mod.title}</span>
                    <span className={`pq-status-pill ${isDone ? 'done' : ''}`}>
                      {isDone ? 'Saved ✓' : 'Optional'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <form className="pq-form-card" onSubmit={handleSaveSection}>
            <h2>{activeModule.title}</h2>
            <p className="pq-sub">{activeModule.description}</p>

            <div className="pq-fields-grid">
              {activeModule.fields
                .filter((field) => {
                  if (!field.dependsOn) return true;
                  const parentVal = profile[field.dependsOn] || '';
                  return typeof parentVal === 'string' && parentVal.toLowerCase().startsWith('yes');
                })
                .map((field) => (
                <div key={field.name} className="pq-field">
                  <label htmlFor={`pq-${field.name}`}>{field.label}</label>
                  {field.type === 'select' ? (
                    <select
                      id={`pq-${field.name}`}
                      className="pq-select"
                      value={profile[field.name] || ''}
                      onChange={(e) =>
                        handleFieldChange(field.name, e.target.value)
                      }
                    >
                      <option value="">Select an option...</option>
                      {field.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={`pq-${field.name}`}
                      type="text"
                      className="pq-input"
                      placeholder={field.placeholder || ''}
                      value={profile[field.name] || ''}
                      onChange={(e) =>
                        handleFieldChange(field.name, e.target.value)
                      }
                    />
                  )}
                </div>
              ))}
            </div>

            <div className="pq-actions">
              <button type="submit" className="pq-save-btn">
                Save to Central Profile
              </button>
              {savedNotice && (
                <span className="pq-saved-banner">{savedNotice}</span>
              )}
            </div>
          </form>
        </>
      ) : (
        <form className="pq-form-card" onSubmit={handleSaveMaster}>
          <h2>Master Questionnaire Review &amp; Editor</h2>
          <p className="pq-sub">
            Review and update all your saved responses or complete unanswered
            sections in one unified view.
          </p>

          {visibleModules.map((mod) => (
            <div key={mod.id} className="pq-master-section">
              <h3>{mod.title}</h3>
              <div className="pq-fields-grid">
                {mod.fields
                  .filter((field) => {
                    if (!field.dependsOn) return true;
                    const parentVal = profile[field.dependsOn] || '';
                    return typeof parentVal === 'string' && parentVal.toLowerCase().startsWith('yes');
                  })
                  .map((field) => (
                  <div key={field.name} className="pq-field">
                    <label htmlFor={`master-${field.name}`}>
                      {field.label}{' '}
                      {!profile[field.name] && (
                        <span style={{ color: '#d97706', fontWeight: 500 }}>
                          (Unanswered)
                        </span>
                      )}
                    </label>
                    {field.type === 'select' ? (
                      <select
                        id={`master-${field.name}`}
                        className="pq-select"
                        value={profile[field.name] || ''}
                        onChange={(e) =>
                          handleFieldChange(field.name, e.target.value)
                        }
                      >
                        <option value="">Select an option...</option>
                        {field.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={`master-${field.name}`}
                        type="text"
                        className="pq-input"
                        placeholder={field.placeholder || ''}
                        value={profile[field.name] || ''}
                        onChange={(e) =>
                          handleFieldChange(field.name, e.target.value)
                        }
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div className="pq-actions">
            <button type="submit" className="pq-save-btn">
              Update Master Questionnaire
            </button>
            {savedNotice && (
              <span className="pq-saved-banner">{savedNotice}</span>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

export default ProgressiveQuestionnaire;
