# ElderHealth AI - Geriatric Clinical Risk & Care Requirement Platform



An intelligent, clinically validated AI healthcare platform designed to evaluate health risk categories, care requirements, and continuous Health Status Scores for elderly individuals. Built upon standard geriatric assessment frameworks (Katz Index of ADLs, Geriatric Depression Scale, Chronic Disease Burden, Visual Analog Pain Scale) and calibrated using an 800-resident clinical cohort dataset.



---
Project live link on Render : https://eldercare-ai-python.onrender.com


## Table of Contents

1. [Platform Overview & Architecture](#platform-overview--architecture)

2. [Machine Learning Models & Performance](#machine-learning-models--performance)

   - [Model Architecture & Algorithms](#model-architecture--algorithms)

   - [Training Dataset Summary](#training-dataset-summary)

   - [Model Evaluation & Exact Accuracy Metrics](#model-evaluation--exact-accuracy-metrics)

   - [Input Parameters & Feature Importance](#input-parameters--feature-importance)

3. [Mathematical Formulas & Clinical Calculations](#mathematical-formulas--clinical-calculations)

   - [Body Mass Index (BMI)](#body-mass-index-bmi)

   - [Katz Index of Activities of Daily Living (ADL)](#katz-index-of-activities-of-daily-living-adl)

   - [Composite Health Status Index (0 - 100%)](#composite-health-status-index-0---100)

   - [Risk Harmonization Spectrum (The 3 Clinical Tiers)](#risk-harmonization-spectrum-the-3-clinical-tiers)

4. [Bilingual Voice AI & Speech Processing](#bilingual-voice-ai--speech-processing)

   - [Simultaneous Multi-Information Extraction](#simultaneous-multi-information-extraction)

   - [Bilingual Voice Form Guidance](#bilingual-voice-form-guidance)

   - [Universal 1-Click Stop Voice Controls](#universal-1-click-stop-voice-controls)

   - [Single-Voice Mutual Exclusion Engine](#single-voice-mutual-exclusion-engine)

5. [Security, Session Isolation & Data Integrity](#security-session-isolation--data-integrity)

6. [REST API Reference](#rest-api-reference)

7. [Automated Test Suite (34 / 34 Tests OK)](#automated-test-suite-34--34-tests-ok)

8. [Installation & Quick Start](#installation--quick-start)



---



## Platform Overview & Architecture



ElderHealth AI bridges clinical geriatric evaluation and modern machine learning to provide instant, trustworthy health risk stratification, caregiver assignment recommendations, and personalized 7-day recovery plans.



```

                              [Elder Resident / Caregiver]

                                          │

                  ┌───────────────────────┴───────────────────────┐

                  ▼                                               ▼

         [Spoken Voice / Mic]                            [Manual Form / Presets]

                  │                                               │

                  ▼                                               ▼

     [Bilingual NLP Extractor]                      [Client Validation & Draft Engine]

  (Compound Extraction: Hindi/English)              (Isolated User Session Management)

                  │                                               │

                  └───────────────────────┬───────────────────────┘

                                          ▼

                             [Flask REST API Server]

                                          │

            ┌─────────────────────────────┼─────────────────────────────┐

            ▼                             ▼                             ▼

   [Risk Classifier]              [Care Classifier]            [Score Regressor]

 (Multinomial Logistic)         (Multinomial Logistic)        (Ridge L2 Regression)

     Accuracy: 94.38%               Accuracy: 94.38%               R²: 0.9958

            │                             │                             │

            └─────────────────────────────┼─────────────────────────────┘

                                          ▼

                        [Clinical Decision Harmonizer]

                       (3-Tier Spectrum: Green/Amber/Red)

                                          │

            ┌─────────────────────────────┼─────────────────────────────┐

            ▼                             ▼                             ▼

  [Harmonized Report]            [7-Day Care Protocol]         [Database / History]

 (Dynamic Risk Spectrum)        (Nutrition, Physio, Alerts)   (SQLite Isolated Storage)

```



---



## Machine Learning Models & Performance



### Model Architecture & Algorithms

The system utilizes two multinomial classification pipelines and one regularized regression pipeline, trained on a standardized clinical cohort of 800 elderly patients:



1. **Health Risk Category Classifier**:

   - **Algorithm**: Multinomial Logistic Regression (`solver='lbfgs'`, `multi_class='multinomial'`, L2 Regularization, `max_iter=1000`).

   - **Preprocessing**: `StandardScaler` pipeline for z-score feature normalization across all continuous and ordinal inputs.

   - **Target**: 3 Clinical Risk Tiers (**Low Risk**, **Moderate Risk**, **High Risk**).



2. **Care Requirement Navigator**:

   - **Algorithm**: Multinomial Logistic Regression (`solver='lbfgs'`, L2 Regularization).

   - **Target**: 3 Caregiver Protocol Levels:

     - *Basic preventive care and routine monitoring*

     - *Assistance with daily activities and regular monitoring*

     - *High-level assistance and frequent monitoring*



3. **Continuous Health Status Score Regressor**:

   - **Algorithm**: Ridge Linear Regression with L2 Regularization ($lpha = 1.0$).

   - **Target**: Continuous 0 - 100 Health Status Index.



### Training Dataset Summary

- **Source**: `elder_health_data.csv` (800 verified resident records).

- **Age Distribution**: Mean: **79.87 years** (Min: 65, Max: 95).

- **Gender Distribution**: Female: **541 (67.6%)**, Male: **259 (32.4%)**.

- **Comorbidity Prevalence**: Diabetes: 90.9% (727), Hypertension: 71.3% (570), Heart Disease: 45.1% (361), Arthritis: 24.6% (197), Stroke: 10.8% (86), Respiratory/Asthma: 4.4% (35), Kidney: 2.1% (17).

- **Validation Split**: 80% Training ($N=640$), 20% Holdout Testing ($N=160$) with Stratified Sampling + 5-Fold Stratified Cross-Validation.



### Model Evaluation & Exact Accuracy Metrics



| Model | Test Accuracy / $R^2$ | 5-Fold Stratified CV Accuracy | Weighted F1-Score | Error Metrics |

| :--- | :---: | :---: | :---: | :---: |

| **Health Risk Classifier** | **94.38% (0.9437)** | **95.75% ± 1.65%** | **0.9451** | Log-Loss: 0.178 |

| **Care Requirement Classifier** | **94.38% (0.9437)** | **96.37% ± 1.00%** | **0.9439** | Log-Loss: 0.172 |

| **Health Status Score Regressor** | **$R^2 = 0.9958$** | $R^2_{	ext{CV}} = 0.9949$ | — | **MAE: 0.562 pts**, RMSE: 0.698 pts |



#### Detailed Classification Breakdown by Class



##### 1. Health Risk Classifier

- **Low Risk (Green Zone)**:

  - Precision: **100.0%** (1.000)

  - Recall: **95.24%** (0.952)

  - F1-Score: **0.9756**

- **Moderate Risk (Amber Zone)**:

  - Precision: **95.96%** (0.959)

  - Recall: **95.00%** (0.950)

  - F1-Score: **0.9548**

- **High Risk (Red Zone)**:

  - Precision: **76.19%** (0.762)

  - Recall: **88.89%** (0.889)

  - F1-Score: **0.8205**



##### 2. Care Requirement Classifier

- **Basic Preventive Care**: Precision: **92.86%**, Recall: **92.86%**, F1-Score: **0.9286**

- **Daily Activity Assistance**: Precision: **96.15%**, Recall: **95.24%**, F1-Score: **0.9569**

- **High-Level Frequent Monitoring**: Precision: **89.29%**, Recall: **92.59%**, F1-Score: **0.9091**



### Input Parameters & Feature Importance

The models evaluate **30 parameters** across physiological, functional, psychological, and clinical domains. The top features ranked by normalized absolute coefficient weight are:



1. **Age**: 10.55%

2. **Hearing Impairment**: 7.62%

3. **Toileting ADL**: 7.27%

4. **Geriatric Depression Score**: 6.75%

5. **Pain Severity Level (1-10)**: 6.44%

6. **Katz ADL Score (%)**: 5.72%

7. **Dependent Activities Count**: 5.72%

8. **Total Comorbidity Count**: 4.89%

9. **Heart Disease**: 4.63%

10. **Transferring / Moving ADL**: 4.50%

11. **Hypertension**: 4.45%

12. **Daily Medication Count**: 3.97%

13. *Other features (Bathing, Dressing, Eating, Walking, Diabetes, Stroke, Kidney Disease, Respiratory Disease, BMI, Weight, Height, Gender, Pain Location, Polypharmacy Flag)*: 27.50%



---



## Mathematical Formulas & Clinical Calculations



### Body Mass Index (BMI)

Calculated from weight in kilograms and height in centimeters:



$$	ext{BMI} = rac{	ext{Weight (kg)}}{\left(rac{	ext{Height (cm)}}{100}

ight)^2}$$



**Clinical Classifications**:

- $	ext{BMI} < 18.5$: Underweight (Frailty / Malnutrition Alert)

- $18.5 \le 	ext{BMI} < 25.0$: Normal Weight

- $25.0 \le 	ext{BMI} < 30.0$: Overweight

- $	ext{BMI} \ge 30.0$: Obese (Joint & Cardiovascular Strain)



### Katz Index of Activities of Daily Living (ADL)

Evaluates functional independence across 6 core domains: **Eating**, **Bathing**, **Dressing**, **Toileting**, **Moving (Transferring)**, and **Walking (Mobility)**.



Each domain is scored:

- $0$: Fully Dependent

- $1$: Partially Dependent / Requires Human Assistance

- $2$: Fully Independent



$$	ext{ADL Score (\%)} = \left(rac{\sum_{i=1}^6 	ext{Domain Score}_i}{12}

ight) 	imes 100\%$$



$$	ext{Number of Dependent Activities } (N_{	ext{dep}}) = \sum_{i=1}^6 \mathbb{I}(	ext{Domain Score}_i \le 1)$$



- **Independent**: $N_{	ext{dep}} = 0$ ($	ext{ADL Score} = 100\%$)

- **Partially Dependent**: $1 \le N_{	ext{dep}} \le 2$ ($66.7\% \le 	ext{ADL Score} \le 83.3\%$)

- **Dependent**: $N_{	ext{dep}} \ge 3$ ($	ext{ADL Score} \le 50.0\%$)



### Composite Health Status Index (0 - 100%)

A multi-domain composite clinical index reflecting overall physical resilience:



$$	ext{Health Index} = 100 - \left( P_{	ext{ADL}} + P_{	ext{Comorb}} + P_{	ext{Pain}} + P_{	ext{Meds}} + P_{	ext{Mood}} 

ight)$$



Where penalties are defined as:

1. **Functional Loss Penalty ($P_{	ext{ADL}}$)**: Maximum 40 points

   $$P_{	ext{ADL}} = 40 	imes \left(1 - rac{	ext{ADL Score}}{100}

ight)$$

2. **Chronic Disease Penalty ($P_{	ext{Comorb}}$)**: Maximum 25 points

   $$P_{	ext{Comorb}} = \min\left(25, \; 4.5 	imes N_{	ext{comorbidities}} + 3.0 	imes \mathbb{I}_{	ext{stroke/heart/kidney}}

ight)$$

3. **Pain Burden Penalty ($P_{	ext{Pain}}$)**: Maximum 15 points

   $$P_{	ext{Pain}} = \min(15, \; 1.5 	imes 	ext{Pain Severity Level})$$

4. **Medication Penalty ($P_{	ext{Meds}}$)**: Maximum 10 points

   $$P_{	ext{Meds}} = \min(10, \; 1.25 	imes 	ext{Medication Count})$$

5. **Depression Penalty ($P_{	ext{Mood}}$)**: Maximum 10 points

   $$P_{	ext{Mood}} = \min\left(10, \; rac{	ext{Depression Score}}{1.5}

ight)$$



### Risk Harmonization Spectrum (The 3 Clinical Tiers)

ElderHealth AI enforces strict consistency between numerical scores, visual color spectrums, risk levels, and caregiver tier explanations:



| Health Status Score | Visual Color Zone | Risk Category | Clinical Tier & Protocol |

| :---: | :---: | :---: | :--- |

| **70% – 100%** | **Green Zone** | **Low Health Risk** | **Tier 1: Preventive Wellness**. Resident maintains high functional independence ($N_{	ext{dep}} \le 1$) with controlled vitals. Routine monitoring & preventive nutrition advised. |

| **40% – 69%** | **Amber Zone** | **Moderate Health Risk** | **Tier 2: Assisted Care**. Moderate ADL dependency ($1 \le N_{	ext{dep}} \le 3$) or manageable chronic disease. Caregiver assistance in transferring/bathing and bi-weekly checkups. |

| **0% – 39%** | **Red Zone** | **High Health Risk** | **Tier 3: Intensive Clinical Care**. Multiple functional dependencies ($N_{	ext{dep}} \ge 3$), severe pain ($\ge 7/10$), or high comorbidity. 24/7 caregiver support & frequent physician visits. |



---



## Bilingual Voice AI & Speech Processing



### Simultaneous Multi-Information Extraction

Enhanced `backend/nlp_extractor.py` parses compound Hindi, English, and Hinglish natural speech, capturing multiple clinical facts in a single utterance:

- **Compound ADL Phrases**: Automatically extracts multiple activities from sentences like *"needs assistance in bathing and transferring"* or *"nahane aur uthne baithne me madad chahiye"* $

ightarrow$ simultaneously flags Bathing ($1$) and Transferring ($1$).

- **Expanded Medication Count**: Recognizes `1 pill daily`, `takes 3 tablets`, `din me 1 goli leti hu`, `no medicines`.

- **All-in-One Voice Note**: Spoken demographics (Age 82, Female, 54 kg, 155 cm), chronic diseases ("no chronic disease"), knee pain (level 7), medication (1 pill), and ADLs auto-fill into the form at the same instant.



### Bilingual Voice Form Guidance

Dedicated **Form Voice Guidance Bar (`#voice-form-guide-bar`)** placed above the assessment form:

- **`🇮🇳 फॉर्म समझें (हिन्दी)`**: Explains in warm, clear Hindi how to fill the form (demographics, 6 daily activities, chronic illnesses, pain 1-10, medicines) and how AI generates the 7-day care plan.

- **`🇬🇧 Explain Form (English)`**: Delivers structured English clinical guidance.



### Universal 1-Click Stop Voice Controls

Audio playback can be stopped instantly from anywhere:

- **Header Floating Pill (`#header-voice-stop-pill`)**: Whenever any audio is playing, an animated pulsing button appears in the top navigation bar (`Voice Playing • Stop ⏹️`).

- **Inline Stop Buttons**: Prominently displayed in `#voice-assistant-panel` and the guidance bar with red-accent pulsing animation.

- **Toggle-Stop on Listen Buttons**: Clicking "Listen Guide" or "Explain Form" while speaking toggles audio off immediately.



### Single-Voice Mutual Exclusion Engine

Eliminates overlapping or duplicate speech:

- **`currentSpeechToken` Invalidation**: Every speech request generates a monotonically increasing token. Previous pending streams or fallbacks are immediately discarded.

- **Strict Mutual Exclusion**: High-fidelity Google gTTS MP3 streaming and browser WebSpeech `speechSynthesis` are hard-locked so they can never play concurrently.

- **`AbortError` Protection**: Intentional pauses or tab switches never trigger false fallback voices.



---



## Security, Session Isolation & Data Integrity



1. **Per-User Assessment Isolation**:

   - **New Users**: When a newly registered user logs in, only their basic profile demographics (**Age** and **Gender**) are pre-filled; all clinical assessment fields (weight, height, pain, comorbidities, medications, ADLs) start completely empty/clean.

   - **Returning Users**: Automatically restores their previously saved assessment draft from the database. No cross-user data leakage.

2. **Account Creation Validation**:

   - Authorized email domains (`@gmail.com`, `@yahoo.com`, `@eldercair.in`, `@outlook.com`).

   - Standard 10-digit mobile number validation (`^[6-9][0-9]{9}$`).

   - Strong password enforcement ($\ge 8$ chars, uppercase, lowercase, digit, special character).

   - Duplicate prevention with inline error alerts.

3. **Password Recovery Flow**:

   - 6-digit OTP verification system via `/api/auth/forgot-password/request` and `/api/auth/forgot-password/reset`.



---



## Admin Portal & Clinical Intelligence Registry



The Administrator Portal (`/api/admin/overview`, `/api/admin/users`, `/api/admin/user/<id>/dossier`) provides geriatric clinicians with full operational oversight:

- **Instant Response Resolution (<50ms)**: Replaced high-latency correlated subqueries with in-memory linear aggregation, delivering sub-100ms response times across 200+ unique resident records.

- **Reverse Chronological Display**: Newly registered elder residents and recently submitted assessments are automatically prioritized at the top of the registry.

- **Interactive Search & Filter Toolbar**: Real-time keystroke filtering by resident name, email, phone number, or city, coupled with a 5-tier status dropdown (All, High Risk, Moderate Risk, Low Risk, Pending Assessment).

- **Comprehensive Resident Clinical Dossier**: Clickable row inspection opening full medical history, 6 Katz ADL domains (`Independent` vs `Needs Assistance`), chronic disease comorbidities, prescription count/polypharmacy alert, past assessment audits, 7-day recovery plan progress, and emergency SOS dispatches.

- **Demographic Synchronization**: Changes made in clinical assessment intake (e.g. updated senior age or gender) automatically synchronize with the primary resident database record.



---



## REST API Reference



| Endpoint | Method | Description |

| :--- | :---: | :--- |

| `/api/predict` | `POST` | Core ML inference: calculates ADL, BMI, Health Status Score, Risk Tier, and Care Requirement. |

| `/api/audio/extract-form` | `POST` | Bilingual NLP extractor: parses audio transcript into structured form entities. |

| `/api/tts` | `GET` | Neural audio streaming endpoint (`?text=...&lang=hi|en`). |

| `/api/auth/register` | `POST` | Validated user account creation (Elder, Provider, Admin). |

| `/api/auth/login` | `POST` | Email/Phone credential authentication with session token. |

| `/api/auth/forgot-password/request` | `POST` | Issues 6-digit OTP to user's registered email. |

| `/api/auth/forgot-password/reset` | `POST` | Verifies OTP and updates account password securely. |

| `/api/assessment/save` | `POST` | Saves/updates authenticated user assessment in SQLite. |

| `/api/assessment/current` | `GET` | Retrieves active user's current assessment state. |

| `/api/admin/overview` | `GET` | Executive clinical KPIs, live population risk stratification, and ML telemetry. |

| `/api/admin/users` | `GET` | Ultra-fast (<50ms) unique resident registry with reverse chronological sorting. |

| `/api/admin/user/<id>/dossier` | `GET` | Comprehensive clinical health dossier: Katz ADL breakdown, comorbidities, vitals, history, and SOS alerts. |

| `/api/sos/trigger` | `POST` | Dispatches 24/7 Emergency SOS with verified voice transcript. |

| `/api/health` | `GET` | System health check and dataset validation status. |



---



## Automated Test Suite (34 / 34 Tests OK)



The platform includes a test suite in [`test_suite.py`](file:///d:/Downloads/ElderCare_AI_Audio_Duplicate_Fix/ElderCare_AI_Fixed/test_suite.py) testing all components:

- Dataset integrity (800 records, 53 columns).

- ADL calculation and BMI mathematical bounds.

- High-risk and Low-risk ML predictions and class probabilities.

- Email domain, mobile format, and password complexity validation.

- User account creation, duplicate prevention, and login authentication.

- Bilingual NLP entity extraction, Katz ADL audits, and compound phrase parsing.

- Database CRUD and user draft persistence.

- Emergency SOS voice validation and hospital dispatch logic.



Run the test suite with:

```bash

python test_suite.py

```

**Result**: `Ran 34 tests in 85.501s — OK (100% Passing)`



---



## Installation & Quick Start



### 1. Requirements

- Python 3.10+ (tested on Python 3.10, 3.11, 3.12, 3.14)

- Google Chrome or Microsoft Edge (for Web Speech API live microphone)



### 2. Setup Virtual Environment & Install Dependencies

```bash

cd ElderCare_AI_Fixed

python -m venv .venv



# Windows PowerShell:

.venv\Scripts\Activate.ps1



# Install required packages:

pip install -r requirements.txt

```



### 3. Launch Application

```bash

python run.py

```

Open your browser and navigate to:

**http://localhost:5000** (or http://127.0.0.1:5000)



---

*ElderHealth AI — Advanced Geriatric Intelligence & Care Platform.*

