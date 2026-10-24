# ElderHealth AI - Geriatric Health Risk & Care Requirement Prediction Platform

An intelligent, clinically oriented platform for predicting health risk categories, care requirements, and continuous health status scores based on elderly user input, Activities of Daily Living (ADL) assessments, cognitive vitality, and chronic comorbidity burdens.

---

## Key Features

1. **Activities of Daily Living (ADL) Interactive Assessment**:
   - 6 functional domains: *Eating, Bathing, Dressing, Toileting, Moving (Transferring), Walking (Mobility)*.
   - Dynamic scoring (0: Fully Dependent, 1: Partially Dependent, 2: Independent) auto-calculating `adl_score` (0-100%) and `adl_status` (*Independent / Partially Dependent / Fully Dependent*).

2. **Multidimensional Geriatric Assessment Intake**:
   - Demographics & Anthropometrics (Age, Gender, Weight, Height with live BMI gauge).
   - Cognitive Vitality & Geriatric Depression / Mood rating.
   - Pain Evaluation (VAS 0-10 severity slider + visual anatomical localization).
   - Chronic Comorbidities Checklist (Diabetes, Hypertension, Heart Disease, Arthritis, Stroke, Respiratory Disease, Kidney Disease, Other).
   - Prescription Medication Count with automatic **Polypharmacy Risk Alert** (5+ medications).

3. **Machine Learning Predictive Models**:
   - **Health Risk Stratifier**: Multi-class Random Forest predicting **Low**, **Moderate**, and **High** risk tiers with class probabilities.
   - **Care Requirement Navigator**: Gradient Boosting Classifier predicting **Basic Preventive Care**, **Assistance with Daily Activities**, or **High-Level Assistance & Frequent Monitoring**.
   - **Health Status Score Regressor**: Continuous 0-100 composite health index.

4. **Explainable AI (XAI) & Multidimensional Radar**:
   - Identifies individual risk accelerators (e.g. mobility loss, severe pain, polypharmacy, high comorbidity load) vs. protective assets.
   - Interactive 6-axis Resilience Radar chart.

5. **Actionable Care Protocols & Export**:
   - Standardized clinical caregiver directives, nursing review schedules, and fall precaution levels.
   - One-click **Print / Export Clinical Care Summary Sheet**.

6. **800-Resident Cohort Dataset Explorer**:
   - Search, filter, and inspect all 800 historical resident records.
   - Instant "Load into Assessment" capability to evaluate any resident case.

7. **Senior & Caregiver Accessibility**:
   - High-contrast, large font "Senior Mode" toggle.
   - Dark and Light theme modes.
   - Responsive, larger touch targets and clear completion guidance for older adults.

8. **Persistent bilingual assessment intake**:
   - Voice, typed transcript, audio upload, and manual form entry can be mixed in one assessment.
   - Answers persist in a browser draft until the user runs the final assessment; later answers do not erase earlier fields.
   - English/Hindi/Hinglish synonyms are recognized for common demographic, ADL, pain, medication, and disease terms. Unlisted conditions can be recorded under Other with their spoken name.
   - Final assessment remains locked until all required fields are explicitly provided. A completed ML assessment is saved to signed-in user history and a local browser history record.

---

## Project Structure

```
├── backend/
│   ├── app.py                 # Flask web & REST API application
│   ├── ml_engine.py           # Machine learning inference & clinical decision engine
│   ├── train_models.py        # ML training, cross-validation, and metrics exporter
│   └── artifacts/             # Serialized models, encoders, and performance metadata
├── data/
│   └── elder_health_data.csv  # 800-patient elder health dataset
├── static/
│   ├── index.html             # Single-page web application UI
│   ├── css/
│   │   └── styles.css         # Clinical wellness design system with dark/light mode
│   └── js/
│       └── app.js             # Interactive state management, calculations, Chart.js radar
├── requirements.txt           # Python dependencies
├── run.py                     # Root launcher
└── test_suite.py              # Automated unit and API test suite
```

---

## Quick Start Guide

### 1. Open the correct folder
Extract the ZIP, open the **ElderCare_AI_Fixed** folder in VS Code, then open a terminal in that same folder. It must contain `requirements.txt`, `run.py`, `backend/`, and `static/`.

### 2. Install Dependencies
```bash
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# Then install from the project root:
python -m pip install -r requirements.txt
```

### 3. Launch the Application
```bash
python run.py
```
Open your browser and navigate to: **http://localhost:5000**

### 4. Run Automated Tests
```bash
python test_suite.py
```

---

## REST API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/` | Web application single-page interface |
| `GET` | `/api/health` | Service healthcheck |
| `GET` | `/api/metadata` | Dataset distributions & ML model accuracy metrics |
| `POST` | `/api/predict` | Real-time ADL score, risk category, and care requirement prediction |
| `GET` | `/api/residents` | Query, filter, and paginate 800 historical resident records |
| `GET` | `/api/residents/<id>` | Retrieve full record for a specific resident by ID |
| `POST` | `/api/audio/extract-form` | Extract Katz ADL, age, pain, conditions & voice feedback from Hindi/English transcript |
| `POST` | `/api/audio/upload` | Upload audio file (.wav/.flac) and transcribe via backend SpeechRecognition |
| `GET` | `/api/tts` | High-fidelity neural Text-to-Speech MP3 streaming (Hindi & English) via gTTS |
| `POST` | `/api/sos/trigger` | Emergency SOS dispatch requiring voice transcript, GPS coordinates & hospital alert |

---

## Voice & Audio Assistant Architecture (100% Teammate-Ready)

The platform includes a 4-layer resilient voice architecture designed to work effortlessly across all teammate systems (Windows, Mac, Linux):

1. **Live Microphone (Speech-to-Text)**:
   - Uses Web Speech API built into Google Chrome and Microsoft Edge.
   - Real-time speech recognition for Hindi (`hi-IN`) and English (`en-US`).
   - Supports natural pauses (3.5s multi-clause auto-segmentation) and live audio waveform animation.

2. **Zero-Hardware Quick Voice Preset Chips**:
   - For teammates testing without a microphone or where mic permissions are disabled, clickable voice presets (*"Hindi Demo"*, *"Urdu/Hinglish Demo"*, *"Bilingual Demo"*, *"Katz ADL Demo"*) immediately run NLP extraction and speech responses in 1 click.

3. **Bilingual Clinical NLP Entity Extraction**:
   - Server parses conversational Hindi, Devanagari numerals, Hinglish, and English.
   - Maps speech directly to 6 Katz ADL functional scores (0: Dependent, 1: Assisted, 2: Independent), chronic diseases, pain VAS scores, and medications.
   - Detects missing clinical fields and formulates conversational follow-up questions.

4. **Dual-Layer High-Fidelity Text-to-Speech (TTS)**:
   - **Layer 1 (Neural MP3 Stream)**: Backend `/api/tts` endpoint powered by `gTTS` streams authentic MP3 audio with native Hindi and English accents.
   - **Layer 2 (Browser WebSpeech Fallback)**: Automatically activates `window.speechSynthesis` if browser blocks audio autoplay or when running offline.
   - **Interactive Voice Controls**: Includes *"Test Assistant Voice"* and *"Replay Speech"* buttons, allowing instant audio verification anytime.

